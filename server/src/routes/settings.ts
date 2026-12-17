import { Router } from 'express';
import { z } from 'zod';
import { query } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

router.get('/', requireAuth, requireRole('admin'), async (_req, res, next) => {
  try {
    const [settingsRows, auditRows] = await Promise.all([
      query('SELECT key, value FROM settings ORDER BY key'),
      query(
        `SELECT al.*, p.full_name AS actor_name, p.role AS actor_role
         FROM audit_log al
         LEFT JOIN profiles p ON p.id = al.actor_id
         ORDER BY al.at DESC
         LIMIT 50`
      ),
    ]);

    const settings = Object.fromEntries(settingsRows.rows.map((r) => [r.key, r.value]));
    res.json({ settings, auditLog: auditRows.rows });
  } catch (err) {
    next(err);
  }
});

router.put('/', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const schema = z.record(z.unknown());
    const entries = Object.entries(schema.parse(req.body));
    for (const [key, value] of entries) {
      await query(
        `INSERT INTO settings (key, value) VALUES ($1, $2::jsonb)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [key, JSON.stringify(value)]
      );
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
