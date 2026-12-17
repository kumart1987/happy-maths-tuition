import { Router } from 'express';
import { z } from 'zod';
import { query } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { writeAuditLog } from '../middleware/audit.js';
import { currentMonthIST, rupeesToPaise } from '../utils/validation.js';

const router = Router();

router.get('/', requireAuth, requireRole('admin', 'tutor'), async (req, res, next) => {
  try {
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : currentMonthIST();

    await query('SELECT run_salaries($1)', [month]);

    const params: unknown[] = [month];
    let filter = '';
    if (req.user!.role === 'tutor') {
      filter = 'AND sr.tutor_id = $2';
      params.push(req.user!.tutorId);
    }

    const { rows } = await query(
      `SELECT sr.*, t.name AS tutor_name, t.mobile AS tutor_mobile, t.payment_details, t.qualification
       FROM salary_runs sr
       JOIN tutors t ON t.id = sr.tutor_id AND t.deleted_at IS NULL
       WHERE sr.month = $1 ${filter}
       ORDER BY t.name`,
      params
    );

    res.json({
      month,
      salaries: rows.filter((r) => !r.deleted_at),
      deletedSalaries: req.user!.role === 'admin' ? rows.filter((r) => Boolean(r.deleted_at)) : [],
    });
  } catch (err) {
    next(err);
  }
});

router.post('/run', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const month = z.string().regex(/^\d{4}-\d{2}$/).parse(req.body.month || currentMonthIST());
    const { rows } = await query<{ run_salaries: number }>('SELECT run_salaries($1)', [month]);
    res.json({ month, count: rows[0]?.run_salaries ?? 0 });
  } catch (err) {
    next(err);
  }
});

const approveSchema = z.object({
  bonusRupees: z.coerce.number().min(0).default(0),
  deductionRupees: z.coerce.number().min(0).default(0),
  mode: z.enum(['UPI', 'Cash', 'Bank transfer']).default('UPI'),
  note: z.string().trim().optional(),
});

router.post('/:id/approve', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const data = approveSchema.parse(req.body || {});
    const { rows } = await query('SELECT * FROM approve_salary($1, $2, $3, $4, $5)', [
      req.params.id,
      rupeesToPaise(data.bonusRupees),
      rupeesToPaise(data.deductionRupees),
      data.mode,
      data.note || null,
    ]);

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'approve_salary',
      tableName: 'salary_runs',
      recordId: req.params.id,
      afterData: rows[0],
    });

    res.json({ salary: rows[0] });
  } catch (err) {
    next(err);
  }
});

const editSalarySchema = z.object({
  hours: z.coerce.number().min(0),
  rateRupees: z.coerce.number().min(0),
  bonusRupees: z.coerce.number().min(0).default(0),
  deductionRupees: z.coerce.number().min(0).default(0),
  status: z.enum(['draft', 'approved', 'paid']),
  mode: z.enum(['UPI', 'Cash', 'Bank transfer']).nullable().optional(),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  note: z.string().trim().nullable().optional(),
});

router.put('/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const data = editSalarySchema.parse(req.body);
    const { rows: beforeRows } = await query<{
      id: string;
      pay_type: 'Monthly' | 'Hourly';
    }>('SELECT * FROM salary_runs WHERE id = $1', [req.params.id]);
    const before = beforeRows[0];
    if (!before) return res.status(404).json({ error: 'Salary run not found' });

    const ratePaise = rupeesToPaise(data.rateRupees);
    const basePaise =
      before.pay_type === 'Hourly' ? Math.round(ratePaise * data.hours) : ratePaise;
    const bonusPaise = rupeesToPaise(data.bonusRupees);
    const deductionPaise = rupeesToPaise(data.deductionRupees);
    const netPaise = Math.max(0, basePaise + bonusPaise - deductionPaise);

    const { rows } = await query(
      `UPDATE salary_runs
       SET hours = $1,
           rate_paise = $2,
           base_paise = $3,
           bonus_paise = $4,
           deduction_paise = $5,
           net_paise = $6,
           status = $7,
           mode = $8,
           paid_on = $9,
           note = $10
       WHERE id = $11
       RETURNING *`,
      [
        data.hours,
        ratePaise,
        basePaise,
        bonusPaise,
        deductionPaise,
        netPaise,
        data.status,
        data.mode || null,
        data.status === 'paid' ? data.paidOn || new Date().toISOString().slice(0, 10) : data.paidOn || null,
        data.note || null,
        req.params.id,
      ]
    );

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'update_salary',
      tableName: 'salary_runs',
      recordId: req.params.id,
      beforeData: before,
      afterData: rows[0],
    });

    res.json({ salary: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const { rows } = await query(
      'UPDATE salary_runs SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING *',
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Salary run not found' });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'soft_delete_salary',
      tableName: 'salary_runs',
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
      'UPDATE salary_runs SET deleted_at = NULL WHERE id = $1 RETURNING *',
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Salary run not found' });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'restore_salary',
      tableName: 'salary_runs',
      recordId: req.params.id,
    });
    res.json({ salary: rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;
