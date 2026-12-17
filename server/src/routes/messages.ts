import { Router } from 'express';
import { z } from 'zod';
import { query } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { writeAuditLog } from '../middleware/audit.js';
import { isoDateSchema } from '../utils/validation.js';

const router = Router();

router.get('/templates', requireAuth, requireRole('admin', 'tutor'), async (req, res, next) => {
  try {
    const [templates, logs, holidays] = await Promise.all([
      query('SELECT * FROM message_templates WHERE active = true ORDER BY key'),
      query(
        req.user!.role === 'tutor'
          ? 'SELECT * FROM message_log WHERE sender_id = $1 ORDER BY sent_at DESC LIMIT 30'
          : 'SELECT * FROM message_log ORDER BY sent_at DESC LIMIT 50',
        req.user!.role === 'tutor' ? [req.user!.id] : undefined
      ),
      query('SELECT * FROM holidays ORDER BY from_date DESC LIMIT 20'),
    ]);

    res.json({
      templates: templates.rows,
      logs: logs.rows,
      holidays: holidays.rows,
    });
  } catch (err) {
    next(err);
  }
});

router.put('/templates/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const { body } = z.object({ body: z.string().min(1) }).parse(req.body);
    const { rows } = await query(
      'UPDATE message_templates SET body = $1 WHERE id = $2 RETURNING *',
      [body, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Template not found' });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'update_template',
      tableName: 'message_templates',
      recordId: req.params.id,
      afterData: { body },
    });

    res.json({ template: rows[0] });
  } catch (err) {
    next(err);
  }
});

const logMessageSchema = z.object({
  audience: z.string().min(1),
  recipientType: z.string().min(1),
  recipientId: z.string().uuid().nullable().optional(),
  recipientName: z.string().optional().default(''),
  recipientMobile: z.string().optional().default(''),
  templateId: z.string().uuid().nullable().optional(),
  body: z.string().min(1),
  mode: z.enum(['click_to_send', 'cloud_api']).default('click_to_send'),
});

router.post('/log', requireAuth, requireRole('admin', 'tutor'), async (req, res, next) => {
  try {
    const data = logMessageSchema.parse(req.body);

    // Check duplicate sent today for the same recipient + body (Section 8.2)
    let duplicateWarning = false;
    if (data.recipientId) {
      const { rows: dup } = await query(
        `SELECT 1 FROM message_log
         WHERE recipient_id = $1 AND body = $2 AND sent_at::date = CURRENT_DATE
         LIMIT 1`,
        [data.recipientId, data.body]
      );
      duplicateWarning = dup.length > 0;
    }

    const { rows } = await query(
      `INSERT INTO message_log (
        sender_id, audience, recipient_type, recipient_id, recipient_name,
        recipient_mobile, template_id, body, mode, status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'opened_whatsapp')
      RETURNING *`,
      [
        req.user!.id,
        data.audience,
        data.recipientType,
        data.recipientId || null,
        data.recipientName,
        data.recipientMobile,
        data.templateId || null,
        data.body,
        data.mode,
      ]
    );

    res.status(201).json({ log: rows[0], duplicateWarning });
  } catch (err) {
    next(err);
  }
});

router.post('/holidays', requireAuth, requireRole('admin', 'tutor'), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().trim().min(1),
      fromDate: isoDateSchema,
      toDate: isoDateSchema,
      resumeDate: isoDateSchema,
    });
    const data = schema.parse(req.body);
    const { rows } = await query(
      `INSERT INTO holidays (name, from_date, to_date, resume_date, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [data.name, data.fromDate, data.toDate, data.resumeDate, req.user!.id]
    );
    res.status(201).json({ holiday: rows[0] });
  } catch (err) {
    next(err);
  }
});

export default router;
