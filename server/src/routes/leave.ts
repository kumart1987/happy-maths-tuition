import { Router } from 'express';
import { z } from 'zod';
import { query } from '../config/db.js';
import { requireAuth, requireRole, tutorHasStudent } from '../middleware/auth.js';
import { writeAuditLog } from '../middleware/audit.js';
import { isoDateSchema } from '../utils/validation.js';

const router = Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    if (req.user!.role === 'family') {
      const { rows } = await query(
        `SELECT lr.*, s.name AS student_name
         FROM leave_requests lr
         JOIN students s ON s.id = lr.student_id
         WHERE s.family_id = $1 AND s.deleted_at IS NULL
         ORDER BY lr.created_at DESC`,
        [req.user!.familyId]
      );
      return res.json({ requests: rows });
    }

    if (req.user!.role === 'tutor') {
      const { rows } = await query(
        `SELECT lr.*, s.name AS student_name, s.class_level, b.name AS batch_name
         FROM leave_requests lr
         JOIN students s ON s.id = lr.student_id
         JOIN batches b ON b.id = s.batch_id
         WHERE s.deleted_at IS NULL AND b.deleted_at IS NULL AND b.tutor_id = $1
         ORDER BY lr.created_at DESC`,
        [req.user!.tutorId]
      );
      return res.json({ requests: rows });
    }

    const { rows } = await query(
      `SELECT lr.*, s.name AS student_name, s.class_level, b.name AS batch_name
       FROM leave_requests lr
       JOIN students s ON s.id = lr.student_id
       LEFT JOIN batches b ON b.id = s.batch_id
       WHERE s.deleted_at IS NULL
       ORDER BY lr.created_at DESC`
    );
    res.json({ requests: rows });
  } catch (err) {
    next(err);
  }
});

const createLeaveSchema = z
  .object({
    studentId: z.string().uuid(),
    fromDate: isoDateSchema,
    toDate: isoDateSchema,
    reason: z.string().trim().min(1, 'Enter a reason for leave'),
  })
  .refine((d) => d.toDate >= d.fromDate, {
    message: 'To date must be on or after From date',
    path: ['toDate'],
  });

router.post('/', requireAuth, requireRole('family'), async (req, res, next) => {
  try {
    const data = createLeaveSchema.parse(req.body);
    const { rows: own } = await query(
      'SELECT 1 FROM students WHERE id = $1 AND family_id = $2 AND deleted_at IS NULL',
      [data.studentId, req.user!.familyId]
    );
    if (!own[0]) return res.status(403).json({ error: 'Student does not belong to your family' });

    const { rows } = await query(
      `INSERT INTO leave_requests (student_id, from_date, to_date, reason)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [data.studentId, data.fromDate, data.toDate, data.reason]
    );

    res.status(201).json({ request: rows[0] });
  } catch (err) {
    next(err);
  }
});

const decideLeaveSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
});

router.post('/:id/decide', requireAuth, requireRole('admin', 'tutor'), async (req, res, next) => {
  try {
    const { decision } = decideLeaveSchema.parse(req.body);
    const { rows: lrRows } = await query<{ student_id: string }>(
      'SELECT student_id FROM leave_requests WHERE id = $1',
      [req.params.id]
    );
    if (!lrRows[0]) return res.status(404).json({ error: 'Leave request not found' });

    if (req.user!.role === 'tutor') {
      const ok = await tutorHasStudent(req.user!.tutorId!, lrRows[0].student_id);
      if (!ok) return res.status(403).json({ error: 'Student is not in your batch' });
    }

    const { rows } = await query('SELECT * FROM decide_leave($1, $2, $3)', [
      req.params.id,
      decision,
      req.user!.id,
    ]);

    await writeAuditLog({
      actorId: req.user!.id,
      action: `leave_${decision}`,
      tableName: 'leave_requests',
      recordId: req.params.id,
      afterData: rows[0],
    });

    res.json({ request: rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;
