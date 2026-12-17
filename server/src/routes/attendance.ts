import { Router } from 'express';
import { z } from 'zod';
import { query } from '../config/db.js';
import { requireAuth, requireRole, tutorHasBatch, tutorHasStudent } from '../middleware/auth.js';
import { writeAuditLog } from '../middleware/audit.js';
import { isoDateSchema, todayIST } from '../utils/validation.js';

const router = Router();

router.get('/', requireAuth, requireRole('admin', 'tutor'), async (req, res, next) => {
  try {
    const batchId = z.string().uuid().parse(req.query.batchId);
    const date = isoDateSchema.parse(req.query.date || todayIST());

    if (req.user!.role === 'tutor') {
      const ok = await tutorHasBatch(req.user!.tutorId!, batchId);
      if (!ok) return res.status(403).json({ error: 'You do not teach this batch' });
    }

    const { rows } = await query(
      `SELECT
         s.id AS student_id,
         s.name,
         s.class_level,
         f.parent_name,
         f.whatsapp_mobile AS parent_mobile,
         a.status AS marked_status,
         a.hours,
         EXISTS (
           SELECT 1 FROM leave_requests lr
           WHERE lr.student_id = s.id AND lr.status = 'approved'
             AND $2::date BETWEEN lr.from_date AND lr.to_date
         ) AS has_approved_leave,
         EXISTS (
           SELECT 1 FROM leave_requests lr
           WHERE lr.student_id = s.id AND lr.status = 'pending'
             AND $2::date BETWEEN lr.from_date AND lr.to_date
         ) AS has_pending_leave
       FROM students s
       JOIN families f ON f.id = s.family_id
       LEFT JOIN attendance a ON a.student_id = s.id AND a.batch_id = $1 AND a.attendance_date = $2::date
       WHERE s.batch_id = $1 AND s.deleted_at IS NULL
       ORDER BY s.name`,
      [batchId, date]
    );

    const students = rows.map((r) => ({
      ...r,
      effective_status: r.marked_status || (r.has_approved_leave ? 'leave' : null),
    }));

    res.json({ date, batchId, students });
  } catch (err) {
    next(err);
  }
});

router.get('/student/:studentId', requireAuth, async (req, res, next) => {
  try {
    const studentId = z.string().uuid().parse(req.params.studentId);

    if (req.user!.role === 'family') {
      const { rows: own } = await query(
        'SELECT 1 FROM students WHERE id = $1 AND family_id = $2 AND deleted_at IS NULL',
        [studentId, req.user!.familyId]
      );
      if (!own[0]) return res.status(403).json({ error: 'Access denied' });
    } else if (req.user!.role === 'tutor') {
      const ok = await tutorHasStudent(req.user!.tutorId!, studentId);
      if (!ok) return res.status(403).json({ error: 'Access denied' });
    }

    const [records, summary] = await Promise.all([
      query(
        `SELECT a.*, b.name AS batch_name
         FROM attendance a
         LEFT JOIN batches b ON b.id = a.batch_id
         WHERE a.student_id = $1
         ORDER BY a.attendance_date DESC`,
        [studentId]
      ),
      query('SELECT * FROM v_student_attendance_summary WHERE student_id = $1', [studentId]),
    ]);

    res.json({
      records: records.rows,
      summary: summary.rows[0] || { total_classes: 0, attended_classes: 0, attendance_pct: null },
    });
  } catch (err) {
    next(err);
  }
});

const saveAttendanceSchema = z.object({
  batchId: z.string().uuid(),
  date: isoDateSchema,
  rows: z
    .array(
      z.object({
        student_id: z.string().uuid(),
        status: z.enum(['present', 'absent', 'late', 'leave']),
        hours: z.coerce.number().min(0).optional().default(1),
      })
    )
    .min(1, 'At least one student row is required'),
});

router.post('/', requireAuth, requireRole('admin', 'tutor'), async (req, res, next) => {
  try {
    const data = saveAttendanceSchema.parse(req.body);
    if (data.date > todayIST()) {
      return res.status(400).json({ error: 'Future dates cannot be marked' });
    }

    if (req.user!.role === 'tutor') {
      const ok = await tutorHasBatch(req.user!.tutorId!, data.batchId);
      if (!ok) return res.status(403).json({ error: 'You do not teach this batch' });
    }

    // Verify all active students in the batch are included
    const { rows: roster } = await query<{ id: string }>(
      'SELECT id FROM students WHERE batch_id = $1 AND deleted_at IS NULL',
      [data.batchId]
    );
    const submittedIds = new Set(data.rows.map((r) => r.student_id));
    if (roster.some((s) => !submittedIds.has(s.id))) {
      return res.status(400).json({ error: 'Mark every student first before saving' });
    }

    await query('SELECT save_attendance($1, $2, $3::jsonb, $4)', [
      data.batchId,
      data.date,
      JSON.stringify(data.rows),
      req.user!.id,
    ]);

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'save_attendance',
      tableName: 'attendance',
      recordId: data.batchId,
      afterData: { date: data.date, count: data.rows.length },
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
