import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { writeAuditLog } from '../middleware/audit.js';
import { rupeesToPaise } from '../utils/validation.js';

const router = Router();

const batchSchema = z.object({
  name: z.string().trim().min(1, 'Batch name is required'),
  days: z.string().trim().optional().default(''),
  timeLabel: z.string().trim().optional().default(''),
  tutorId: z.string().uuid('Please assign a tutor'),
  feeType: z.enum(['Monthly', 'Hourly']),
  feeAmountRupees: z.coerce.number().positive('Fee amount must be greater than zero'),
  studentIds: z.array(z.string().uuid()).optional().default([]),
});

router.get('/', requireAuth, async (req, res, next) => {
  try {
    let whereClause = '';
    const params: unknown[] = [];

    if (req.user!.role === 'tutor') {
      whereClause = 'WHERE b.tutor_id = $1 AND b.deleted_at IS NULL';
      params.push(req.user!.tutorId);
    } else if (req.user!.role === 'family') {
      whereClause = `WHERE b.deleted_at IS NULL AND b.id IN (
        SELECT batch_id FROM students WHERE family_id = $1 AND deleted_at IS NULL AND batch_id IS NOT NULL
      )`;
      params.push(req.user!.familyId);
    }

    const { rows } = await query(
      `SELECT b.*,
              t.name AS tutor_name,
              COALESCE(
                (SELECT json_agg(json_build_object('id', s.id, 'name', s.name, 'class_level', s.class_level) ORDER BY s.name)
                 FROM students s
                 WHERE s.batch_id = b.id AND s.deleted_at IS NULL),
                '[]'::json
              ) AS students
       FROM batches b
       LEFT JOIN tutors t ON t.id = b.tutor_id
       ${whereClause}
       ORDER BY b.name`,
      params
    );

    res.json({
      batches: rows.filter((r) => !r.deleted_at),
      deleted: req.user!.role === 'admin' ? rows.filter((r) => Boolean(r.deleted_at)) : [],
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const data = batchSchema.parse(req.body);
    const feePaise = rupeesToPaise(data.feeAmountRupees);

    const batch = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO batches (name, days, time_label, tutor_id, fee_type, fee_amount_paise)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [data.name, data.days, data.timeLabel, data.tutorId, data.feeType, feePaise]
      );
      const b = rows[0];

      if (data.studentIds.length > 0) {
        await client.query(
          'UPDATE students SET batch_id = $1 WHERE id = ANY($2::uuid[]) AND deleted_at IS NULL',
          [b.id, data.studentIds]
        );
      }

      return b;
    });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'create',
      tableName: 'batches',
      recordId: batch.id as string,
      afterData: batch,
    });

    res.status(201).json({ batch });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const data = batchSchema.parse(req.body);
    const feePaise = rupeesToPaise(data.feeAmountRupees);

    const updated = await withTransaction(async (client) => {
      const { rows: beforeRows } = await client.query('SELECT * FROM batches WHERE id = $1', [req.params.id]);
      if (!beforeRows[0]) return null;

      const { rows } = await client.query(
        `UPDATE batches SET name = $1, days = $2, time_label = $3, tutor_id = $4, fee_type = $5, fee_amount_paise = $6
         WHERE id = $7
         RETURNING *`,
        [data.name, data.days, data.timeLabel, data.tutorId, data.feeType, feePaise, req.params.id]
      );

      // Update student memberships: unassign removed ones, assign selected ones
      await client.query(
        'UPDATE students SET batch_id = NULL WHERE batch_id = $1 AND NOT (id = ANY($2::uuid[]))',
        [req.params.id, data.studentIds]
      );
      if (data.studentIds.length > 0) {
        await client.query(
          'UPDATE students SET batch_id = $1 WHERE id = ANY($2::uuid[]) AND deleted_at IS NULL',
          [req.params.id, data.studentIds]
        );
      }

      return { before: beforeRows[0], after: rows[0] };
    });

    if (!updated) return res.status(404).json({ error: 'Batch not found' });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'update',
      tableName: 'batches',
      recordId: req.params.id,
      beforeData: updated.before,
      afterData: updated.after,
    });

    res.json({ batch: updated.after });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    await query('SELECT delete_batch($1)', [req.params.id]);
    await writeAuditLog({
      actorId: req.user!.id,
      action: 'soft_delete',
      tableName: 'batches',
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
      'UPDATE batches SET deleted_at = NULL WHERE id = $1 RETURNING *',
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Batch not found' });
    await writeAuditLog({
      actorId: req.user!.id,
      action: 'restore',
      tableName: 'batches',
      recordId: req.params.id,
    });
    res.json({ batch: rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;
