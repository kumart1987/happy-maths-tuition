import { Router } from 'express';
import { z } from 'zod';
import { query } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { writeAuditLog } from '../middleware/audit.js';
import { currentMonthIST, rupeesToPaise, todayIST } from '../utils/validation.js';

const router = Router();

router.get('/', requireAuth, requireRole('admin', 'family'), async (req, res, next) => {
  try {
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
      ? req.query.month
      : currentMonthIST();

    // Auto-generate draft invoices for active students if missing for requested month
    await query('SELECT generate_invoices($1)', [month]);

    const params: unknown[] = [month];
    let familyFilter = '';
    if (req.user!.role === 'family') {
      familyFilter = 'AND s.family_id = $2';
      params.push(req.user!.familyId);
    }

    const { rows: invoices } = await query(
      `SELECT vis.*,
              s.name AS student_name,
              s.class_level,
              s.discount_type,
              s.discount_value,
              s.discount_reason,
              b.name AS batch_name,
              b.fee_type,
              f.parent_name,
              f.whatsapp_mobile AS parent_mobile,
              COALESCE(
                (SELECT json_agg(p ORDER BY p.paid_on DESC, p.created_at DESC)
                 FROM payments p
                 WHERE p.invoice_id = vis.id),
                '[]'::json
              ) AS payments
       FROM v_invoice_summary vis
       JOIN students s ON s.id = vis.student_id AND s.deleted_at IS NULL
       JOIN families f ON f.id = s.family_id
       LEFT JOIN batches b ON b.id = vis.batch_id
       WHERE vis.month = $1 ${familyFilter}
       ORDER BY s.name`,
      params
    );

    const summary = invoices.reduce<{
      total_due_paise: number;
      discounts_paise: number;
      paid_paise: number;
      pending_paise: number;
    }>(
      (acc, inv) => {
        acc.total_due_paise += Number(inv.arrears_paise) + Number(inv.net_paise);
        acc.discounts_paise += Number(inv.discount_paise);
        acc.paid_paise += Number(inv.paid_paise);
        acc.pending_paise += Number(inv.pending_paise);
        return acc;
      },
      { total_due_paise: 0, discounts_paise: 0, paid_paise: 0, pending_paise: 0 }
    );

    let deletedInvoices: unknown[] = [];
    if (req.user!.role === 'admin') {
      const delRes = await query(
        `SELECT fi.*, s.name AS student_name, s.class_level, b.name AS batch_name
         FROM fee_invoices fi
         JOIN students s ON s.id = fi.student_id
         LEFT JOIN batches b ON b.id = fi.batch_id
         WHERE fi.month = $1 AND fi.deleted_at IS NOT NULL
         ORDER BY s.name`,
        [month]
      );
      deletedInvoices = delRes.rows;
    }

    res.json({ month, summary, invoices, deletedInvoices });
  } catch (err) {
    next(err);
  }
});

router.post('/generate', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const month = z.string().regex(/^\d{4}-\d{2}$/).parse(req.body.month || currentMonthIST());
    const { rows } = await query<{ generate_invoices: number }>('SELECT generate_invoices($1)', [month]);
    res.json({ month, generated: rows[0]?.generate_invoices ?? 0 });
  } catch (err) {
    next(err);
  }
});

router.post('/override-hours', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const schema = z.object({
      invoiceId: z.string().uuid(),
      hours: z.coerce.number().min(0),
    });
    const data = schema.parse(req.body);
    const { rows: inv } = await query<{ month: string }>(
      'UPDATE fee_invoices SET hours_override = $1 WHERE id = $2 AND locked = false RETURNING month',
      [data.hours, data.invoiceId]
    );
    if (!inv[0]) return res.status(404).json({ error: 'Unlocked invoice not found' });

    await query('SELECT generate_invoices($1)', [inv[0].month]);
    await writeAuditLog({
      actorId: req.user!.id,
      action: 'override_invoice_hours',
      tableName: 'fee_invoices',
      recordId: data.invoiceId,
      afterData: { hours_override: data.hours },
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

const paySchema = z.object({
  invoiceId: z.string().uuid(),
  amountRupees: z.coerce.number().positive('Payment amount must be greater than zero'),
  mode: z.enum(['UPI', 'Cash', 'Bank transfer']),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().trim().optional(),
});

router.post('/pay', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const data = paySchema.parse(req.body);
    const amountPaise = rupeesToPaise(data.amountRupees);

    const { rows } = await query('SELECT * FROM record_payment($1, $2, $3, $4, $5, $6)', [
      data.invoiceId,
      amountPaise,
      data.mode,
      data.paidOn || todayIST(),
      req.user!.id,
      data.note || null,
    ]);

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'record_payment',
      tableName: 'payments',
      recordId: rows[0]?.id as string,
      afterData: rows[0],
    });

    res.status(201).json({ payment: rows[0] });
  } catch (err) {
    next(err);
  }
});

const editInvoiceSchema = z.object({
  grossRupees: z.coerce.number().min(0),
  discountRupees: z.coerce.number().min(0),
  arrearsRupees: z.coerce.number().min(0),
  hours: z.coerce.number().min(0).optional(),
  locked: z.boolean().optional(),
});

router.put('/invoice/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const data = editInvoiceSchema.parse(req.body);
    const grossPaise = rupeesToPaise(data.grossRupees);
    const discountPaise = Math.min(grossPaise, rupeesToPaise(data.discountRupees));
    const arrearsPaise = rupeesToPaise(data.arrearsRupees);
    const netPaise = Math.max(0, grossPaise - discountPaise);

    const { rows: beforeRows } = await query('SELECT * FROM fee_invoices WHERE id = $1', [req.params.id]);
    if (!beforeRows[0]) return res.status(404).json({ error: 'Invoice not found' });

    const { rows } = await query(
      `UPDATE fee_invoices
       SET gross_paise = $1,
           discount_paise = $2,
           arrears_paise = $3,
           net_paise = $4,
           hours = COALESCE($5, hours),
           hours_override = COALESCE($5, hours_override),
           locked = COALESCE($6, locked)
       WHERE id = $7
       RETURNING *`,
      [grossPaise, discountPaise, arrearsPaise, netPaise, data.hours ?? null, data.locked ?? null, req.params.id]
    );

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'update_invoice',
      tableName: 'fee_invoices',
      recordId: req.params.id,
      beforeData: beforeRows[0],
      afterData: rows[0],
    });

    res.json({ invoice: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/invoice/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const { rows } = await query(
      'UPDATE fee_invoices SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING *',
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Invoice not found' });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'soft_delete_invoice',
      tableName: 'fee_invoices',
      recordId: req.params.id,
      beforeData: rows[0],
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/invoice/:id/restore', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const { rows } = await query(
      'UPDATE fee_invoices SET deleted_at = NULL WHERE id = $1 RETURNING *',
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Invoice not found' });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'restore_invoice',
      tableName: 'fee_invoices',
      recordId: req.params.id,
    });
    res.json({ invoice: rows[0] });
  } catch (err) {
    next(err);
  }
});

const editPaymentSchema = z.object({
  amountRupees: z.coerce.number().positive('Payment amount must be greater than zero'),
  mode: z.enum(['UPI', 'Cash', 'Bank transfer']),
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().trim().optional().nullable(),
});

router.put('/payment/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const data = editPaymentSchema.parse(req.body);
    const newAmountPaise = rupeesToPaise(data.amountRupees);

    const { rows: oldRows } = await query<{
      id: string;
      invoice_id: string;
      amount_paise: number;
    }>('SELECT * FROM payments WHERE id = $1', [req.params.id]);
    const oldPayment = oldRows[0];
    if (!oldPayment) return res.status(404).json({ error: 'Payment not found' });

    const { rows: invRows } = await query<{ pending_paise: number }>(
      'SELECT pending_paise FROM v_invoice_summary WHERE id = $1',
      [oldPayment.invoice_id]
    );
    const maxAllowed = Number(invRows[0]?.pending_paise ?? 0) + Number(oldPayment.amount_paise);
    if (newAmountPaise > maxAllowed) {
      return res.status(400).json({ error: 'Payment amount exceeds pending balance' });
    }

    const { rows } = await query(
      `UPDATE payments
       SET amount_paise = $1, mode = $2, paid_on = $3, note = $4
       WHERE id = $5
       RETURNING *`,
      [newAmountPaise, data.mode, data.paidOn, data.note || null, req.params.id]
    );

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'update_payment',
      tableName: 'payments',
      recordId: req.params.id,
      beforeData: oldPayment,
      afterData: rows[0],
    });

    res.json({ payment: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete('/payment/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const { rows } = await query('DELETE FROM payments WHERE id = $1 RETURNING *', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Payment not found' });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'delete_payment',
      tableName: 'payments',
      recordId: req.params.id,
      beforeData: rows[0],
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
