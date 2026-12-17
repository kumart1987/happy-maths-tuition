import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { writeAuditLog } from '../middleware/audit.js';
import { currentMonthIST, optionalPhone10Schema, phone10Schema, todayIST } from '../utils/validation.js';

const router = Router();

const studentSchema = z
  .object({
    name: z.string().trim().min(1, 'Student name is required'),
    classLevel: z.string().trim().min(1).default('Class 6'),
    dob: z.string().trim().optional().default(''),
    school: z.string().trim().optional().default(''),
    studentMobile: optionalPhone10Schema,
    parentName: z.string().trim().min(1, 'Parent or guardian name is required'),
    parentMobile: phone10Schema,
    address: z.string().trim().optional().default(''),
    emergencyName: z.string().trim().optional().default(''),
    emergencyMobile: optionalPhone10Schema,
    healthNotes: z.string().trim().optional().default(''),
    joiningDate: z.string().trim().optional().default(''),
    batchId: z.string().uuid().nullable().optional(),
    discountType: z.enum(['₹', '%']).default('₹'),
    discountValue: z.coerce.number().min(0).default(0),
    discountReason: z.string().trim().optional().default(''),
    hoursThisMonth: z.coerce.number().min(0).default(0),
    consentMethod: z.string().trim().optional().default('verbal_in_person'),
    tempPassword: z.string().min(6).optional(),
  })
  .refine((d) => d.discountValue === 0 || d.discountReason.length > 0, {
    message: 'Enter a reason for the discount',
    path: ['discountReason'],
  })
  .refine((d) => d.discountType !== '%' || d.discountValue <= 100, {
    message: 'Discount percentage cannot exceed 100%',
    path: ['discountValue'],
  });

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const month = typeof req.query.month === 'string' ? req.query.month : currentMonthIST();

    if (req.user!.role === 'tutor') {
      // Tutors NEVER see fees or payment status (Section 4.3)
      const { rows } = await query(
        `SELECT s.id, s.name, s.class_level, s.dob, s.school, s.student_mobile,
                s.emergency_name, s.emergency_mobile, s.health_notes, s.joining_date,
                s.batch_id, s.hours_this_month,
                b.name AS batch_name,
                f.parent_name, f.whatsapp_mobile AS parent_mobile, f.opted_out
         FROM students s
         JOIN batches b ON b.id = s.batch_id
         JOIN families f ON f.id = s.family_id
         WHERE s.deleted_at IS NULL AND b.deleted_at IS NULL AND b.tutor_id = $1
         ORDER BY s.name`,
        [req.user!.tutorId]
      );
      return res.json({ students: rows, deleted: [] });
    }

    if (req.user!.role === 'family') {
      const { rows } = await query(
        `SELECT s.id, s.name, s.class_level, s.dob, s.school, s.student_mobile,
                s.joining_date, s.batch_id, s.discount_type, s.discount_value, s.discount_reason,
                b.name AS batch_name, b.fee_type, b.fee_amount_paise,
                f.parent_name, f.whatsapp_mobile AS parent_mobile,
                vis.pending_paise, vis.fee_status
         FROM students s
         JOIN families f ON f.id = s.family_id
         LEFT JOIN batches b ON b.id = s.batch_id AND b.deleted_at IS NULL
         LEFT JOIN v_invoice_summary vis ON vis.student_id = s.id AND vis.month = $2
         WHERE s.family_id = $1 AND s.deleted_at IS NULL
         ORDER BY s.name`,
        [req.user!.familyId, month]
      );
      return res.json({ students: rows, deleted: [] });
    }

    // Admin sees all active + deleted with current month fee summary
    const { rows } = await query(
      `SELECT s.*,
              b.name AS batch_name, b.fee_type, b.fee_amount_paise,
              f.parent_name, f.whatsapp_mobile AS parent_mobile, f.address AS family_address,
              f.consent_at, f.consent_method, f.opted_out,
              COALESCE(vis.pending_paise, 0) AS pending_paise,
              COALESCE(vis.fee_status, 'Due') AS fee_status
       FROM students s
       JOIN families f ON f.id = s.family_id
       LEFT JOIN batches b ON b.id = s.batch_id AND b.deleted_at IS NULL
       LEFT JOIN v_invoice_summary vis ON vis.student_id = s.id AND vis.month = $1
       ORDER BY s.name`,
      [month]
    );

    res.json({
      students: rows.filter((r) => !r.deleted_at),
      deleted: rows.filter((r) => Boolean(r.deleted_at)),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const data = studentSchema.parse(req.body);
    const tempPwd = data.tempPassword || 'hmt12345';
    const hash = await bcrypt.hash(tempPwd, 10);

    const student = await withTransaction(async (client) => {
      // Upsert family by parent WhatsApp mobile (supports multiple siblings sharing one family login)
      const { rows: existingFam } = await client.query<{ id: string; profile_id: string | null }>(
        'SELECT id, profile_id FROM families WHERE whatsapp_mobile = $1',
        [data.parentMobile]
      );

      let familyId: string;
      if (existingFam[0]) {
        familyId = existingFam[0].id;
        await client.query(
          'UPDATE families SET parent_name = $1, address = COALESCE(NULLIF($2, \'\'), address) WHERE id = $3',
          [data.parentName, data.address, familyId]
        );
      } else {
        const { rows: profileRows } = await client.query<{ id: string }>(
          `INSERT INTO profiles (role, full_name, mobile, password_hash, must_change_password)
           VALUES ('family', $1, $2, $3, true)
           ON CONFLICT (role, mobile)
           DO UPDATE SET full_name = EXCLUDED.full_name, active = true
           RETURNING id`,
          [data.parentName, data.parentMobile, hash]
        );
        const { rows: famRows } = await client.query<{ id: string }>(
          `INSERT INTO families (profile_id, parent_name, whatsapp_mobile, address, consent_at, consent_method)
           VALUES ($1, $2, $3, $4, now(), $5)
           RETURNING id`,
          [profileRows[0].id, data.parentName, data.parentMobile, data.address || null, data.consentMethod]
        );
        familyId = famRows[0].id;
      }

      const { rows } = await client.query(
        `INSERT INTO students (
          family_id, batch_id, name, class_level, dob, school, student_mobile,
          address, emergency_name, emergency_mobile, health_notes, joining_date,
          discount_type, discount_value, discount_reason, hours_this_month
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
        RETURNING *`,
        [
          familyId,
          data.batchId || null,
          data.name,
          data.classLevel,
          data.dob || null,
          data.school || null,
          data.studentMobile || null,
          data.address || null,
          data.emergencyName || null,
          data.emergencyMobile || null,
          data.healthNotes || null,
          data.joiningDate || todayIST(),
          data.discountType,
          data.discountValue,
          data.discountReason || null,
          data.hoursThisMonth,
        ]
      );

      // Ensure current month invoice is generated for the new student
      await client.query('SELECT generate_invoices($1)', [currentMonthIST()]);

      return rows[0];
    });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'create',
      tableName: 'students',
      recordId: student.id as string,
      afterData: student,
    });

    res.status(201).json({ student });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const data = studentSchema.parse(req.body);

    const result = await withTransaction(async (client) => {
      const { rows: beforeRows } = await client.query('SELECT * FROM students WHERE id = $1', [req.params.id]);
      if (!beforeRows[0]) return null;
      const before = beforeRows[0];

      await client.query(
        `UPDATE families SET parent_name = $1, whatsapp_mobile = $2, address = COALESCE(NULLIF($3, ''), address)
         WHERE id = $4`,
        [data.parentName, data.parentMobile, data.address, before.family_id]
      );

      const { rows } = await client.query(
        `UPDATE students SET
          batch_id = $1, name = $2, class_level = $3, dob = $4, school = $5,
          student_mobile = $6, address = $7, emergency_name = $8, emergency_mobile = $9,
          health_notes = $10, joining_date = $11, discount_type = $12,
          discount_value = $13, discount_reason = $14, hours_this_month = $15
        WHERE id = $16
        RETURNING *`,
        [
          data.batchId || null,
          data.name,
          data.classLevel,
          data.dob || null,
          data.school || null,
          data.studentMobile || null,
          data.address || null,
          data.emergencyName || null,
          data.emergencyMobile || null,
          data.healthNotes || null,
          data.joiningDate || null,
          data.discountType,
          data.discountValue,
          data.discountReason || null,
          data.hoursThisMonth,
          req.params.id,
        ]
      );

      return { before, after: rows[0] };
    });

    if (!result) return res.status(404).json({ error: 'Student not found' });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'update',
      tableName: 'students',
      recordId: req.params.id,
      beforeData: result.before,
      afterData: result.after,
    });

    res.json({ student: result.after });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const { rows } = await query(
      'UPDATE students SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING *',
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Student not found' });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'soft_delete',
      tableName: 'students',
      recordId: req.params.id,
      beforeData: rows[0],
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/restore', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const { rows } = await query(
      'UPDATE students SET deleted_at = NULL WHERE id = $1 RETURNING *',
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Student not found' });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'restore',
      tableName: 'students',
      recordId: req.params.id,
    });
    res.json({ student: rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;
