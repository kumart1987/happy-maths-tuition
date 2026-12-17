import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { writeAuditLog } from '../middleware/audit.js';
import { optionalPhone10Schema, phone10Schema, rupeesToPaise, todayIST } from '../utils/validation.js';

const router = Router();

const tutorSchema = z.object({
  name: z.string().trim().min(1, 'Tutor name is required'),
  mobile: phone10Schema,
  email: z.string().trim().optional().default(''),
  dob: z.string().trim().optional().default(''),
  address: z.string().trim().optional().default(''),
  qualification: z.string().trim().optional().default(''),
  experience: z.string().trim().optional().default(''),
  subjects: z.string().trim().optional().default(''),
  joiningDate: z.string().trim().optional().default(''),
  emergencyName: z.string().trim().optional().default(''),
  emergencyMobile: optionalPhone10Schema,
  paymentDetails: z.string().trim().optional().default(''),
  payType: z.enum(['Monthly', 'Hourly']),
  rateRupees: z.coerce.number().positive('Salary rate must be greater than zero'),
  hoursThisMonth: z.coerce.number().min(0).optional().default(0),
  effectiveFrom: z.string().trim().optional(),
  tempPassword: z.string().min(6).optional(),
});

router.get('/', requireAuth, requireRole('admin', 'tutor'), async (req, res, next) => {
  try {
    if (req.user!.role === 'tutor') {
      const { rows } = await query(
        `SELECT t.*, p.mobile AS login_mobile
         FROM tutors t
         LEFT JOIN profiles p ON p.id = t.profile_id
         WHERE t.id = $1 AND t.deleted_at IS NULL`,
        [req.user!.tutorId]
      );
      return res.json({ tutors: rows, deleted: [] });
    }

    const { rows } = await query(
      `SELECT t.*,
              (SELECT COUNT(*)::integer FROM batches b WHERE b.tutor_id = t.id AND b.deleted_at IS NULL) AS batch_count
       FROM tutors t
       ORDER BY t.name`
    );

    res.json({
      tutors: rows.filter((r) => !r.deleted_at),
      deleted: rows.filter((r) => Boolean(r.deleted_at)),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const data = tutorSchema.parse(req.body);
    const ratePaise = rupeesToPaise(data.rateRupees);
    const tempPwd = data.tempPassword || 'hmt12345';
    const hash = await bcrypt.hash(tempPwd, 10);

    const tutor = await withTransaction(async (client) => {
      const { rows: profileRows } = await client.query<{ id: string }>(
        `INSERT INTO profiles (role, full_name, mobile, password_hash, must_change_password)
         VALUES ('tutor', $1, $2, $3, true)
         ON CONFLICT (role, mobile)
         DO UPDATE SET full_name = EXCLUDED.full_name, active = true
         RETURNING id`,
        [data.name, data.mobile, hash]
      );
      const profileId = profileRows[0].id;

      const { rows } = await client.query(
        `INSERT INTO tutors (
          profile_id, name, mobile, email, dob, address, qualification, experience,
          subjects, joining_date, emergency_name, emergency_mobile, payment_details,
          pay_type, rate_paise, hours_this_month
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
        RETURNING *`,
        [
          profileId,
          data.name,
          data.mobile,
          data.email || null,
          data.dob || null,
          data.address || null,
          data.qualification || null,
          data.experience || null,
          data.subjects || null,
          data.joiningDate || todayIST(),
          data.emergencyName || null,
          data.emergencyMobile || null,
          data.paymentDetails || null,
          data.payType,
          ratePaise,
          data.hoursThisMonth,
        ]
      );

      await client.query(
        `INSERT INTO tutor_rates (tutor_id, pay_type, amount_paise, effective_from)
         VALUES ($1, $2, $3, $4)`,
        [rows[0].id, data.payType, ratePaise, data.effectiveFrom || data.joiningDate || todayIST()]
      );

      return rows[0];
    });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'create',
      tableName: 'tutors',
      recordId: tutor.id as string,
      afterData: tutor,
    });

    res.status(201).json({ tutor });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const data = tutorSchema.parse(req.body);
    const ratePaise = rupeesToPaise(data.rateRupees);

    const updated = await withTransaction(async (client) => {
      const { rows: beforeRows } = await client.query('SELECT * FROM tutors WHERE id = $1', [req.params.id]);
      if (!beforeRows[0]) return null;
      const before = beforeRows[0];

      const { rows } = await client.query(
        `UPDATE tutors SET
          name = $1, mobile = $2, email = $3, dob = $4, address = $5,
          qualification = $6, experience = $7, subjects = $8, joining_date = $9,
          emergency_name = $10, emergency_mobile = $11, payment_details = $12,
          pay_type = $13, rate_paise = $14, hours_this_month = $15
        WHERE id = $16
        RETURNING *`,
        [
          data.name,
          data.mobile,
          data.email || null,
          data.dob || null,
          data.address || null,
          data.qualification || null,
          data.experience || null,
          data.subjects || null,
          data.joiningDate || null,
          data.emergencyName || null,
          data.emergencyMobile || null,
          data.paymentDetails || null,
          data.payType,
          ratePaise,
          data.hoursThisMonth,
          req.params.id,
        ]
      );

      if (before.profile_id) {
        await client.query('UPDATE profiles SET full_name = $1, mobile = $2 WHERE id = $3', [
          data.name,
          data.mobile,
          before.profile_id,
        ]);
      }

      if (before.pay_type !== data.payType || before.rate_paise !== ratePaise) {
        await client.query(
          `INSERT INTO tutor_rates (tutor_id, pay_type, amount_paise, effective_from)
           VALUES ($1, $2, $3, $4)`,
          [req.params.id, data.payType, ratePaise, data.effectiveFrom || todayIST()]
        );
      }

      return { before, after: rows[0] };
    });

    if (!updated) return res.status(404).json({ error: 'Tutor not found' });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'update',
      tableName: 'tutors',
      recordId: req.params.id,
      beforeData: updated.before,
      afterData: updated.after,
    });

    res.json({ tutor: updated.after });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    await query('SELECT delete_tutor($1)', [req.params.id]);
    await writeAuditLog({
      actorId: req.user!.id,
      action: 'soft_delete',
      tableName: 'tutors',
      recordId: req.params.id,
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/restore', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const { rows } = await query(
      'UPDATE tutors SET deleted_at = NULL WHERE id = $1 RETURNING *',
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Tutor not found' });
    await writeAuditLog({
      actorId: req.user!.id,
      action: 'restore',
      tableName: 'tutors',
      recordId: req.params.id,
    });
    res.json({ tutor: rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;
