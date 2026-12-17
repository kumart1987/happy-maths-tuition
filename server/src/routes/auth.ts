import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { requireAuth, requireRole, signAuthToken } from '../middleware/auth.js';
import { writeAuditLog } from '../middleware/audit.js';
import { phone10Schema } from '../utils/validation.js';

const router = Router();

const loginSchema = z.object({
  role: z.enum(['admin', 'tutor', 'family']),
  mobile: phone10Schema,
  password: z.string().min(1, 'Password is required'),
});

router.post('/login', async (req, res, next) => {
  try {
    const { role, mobile, password } = loginSchema.parse(req.body);

    const { rows } = await query<{
      id: string;
      role: 'admin' | 'tutor' | 'family';
      full_name: string;
      mobile: string;
      password_hash: string;
      must_change_password: boolean;
      failed_login_attempts: number;
      locked_until: string | null;
      active: boolean;
    }>('SELECT * FROM profiles WHERE role = $1 AND mobile = $2', [role, mobile]);

    const profile = rows[0];
    if (!profile || !profile.active) {
      return res.status(401).json({ error: 'Invalid mobile number or password' });
    }

    if (profile.locked_until && new Date(profile.locked_until) > new Date()) {
      return res.status(429).json({
        error: 'Too many failed attempts. Please try again in 15 minutes.',
      });
    }

    const ok = await bcrypt.compare(password, profile.password_hash);
    if (!ok) {
      const nextAttempts = profile.failed_login_attempts + 1;
      const lockUntil = nextAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      await query(
        'UPDATE profiles SET failed_login_attempts = $1, locked_until = $2 WHERE id = $3',
        [nextAttempts, lockUntil, profile.id]
      );
      return res.status(401).json({ error: 'Invalid mobile number or password' });
    }

    await query(
      'UPDATE profiles SET failed_login_attempts = 0, locked_until = NULL WHERE id = $1',
      [profile.id]
    );

    const token = signAuthToken({ id: profile.id, role: profile.role });
    res.json({
      token,
      user: {
        id: profile.id,
        role: profile.role,
        fullName: profile.full_name,
        mobile: profile.mobile,
        mustChangePassword: profile.must_change_password,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await query<{
      must_change_password: boolean;
    }>('SELECT must_change_password FROM profiles WHERE id = $1', [req.user!.id]);

    let children: unknown[] = [];
    if (req.user!.role === 'family' && req.user!.familyId) {
      const childRows = await query(
        `SELECT s.id, s.name, s.class_level, s.batch_id, b.name AS batch_name
         FROM students s
         LEFT JOIN batches b ON b.id = s.batch_id AND b.deleted_at IS NULL
         WHERE s.family_id = $1 AND s.deleted_at IS NULL
         ORDER BY s.name`,
        [req.user!.familyId]
      );
      children = childRows.rows;
    }

    res.json({
      user: {
        ...req.user,
        mustChangePassword: Boolean(rows[0]?.must_change_password),
      },
      children,
    });
  } catch (err) {
    next(err);
  }
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(6, 'New password must be at least 6 characters'),
});

router.post('/change-password', requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    const { rows } = await query<{ password_hash: string }>(
      'SELECT password_hash FROM profiles WHERE id = $1',
      [req.user!.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Profile not found' });

    const valid = await bcrypt.compare(currentPassword, rows[0].password_hash);
    if (!valid) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }

    const nextHash = await bcrypt.hash(newPassword, 10);
    await query(
      'UPDATE profiles SET password_hash = $1, must_change_password = false WHERE id = $2',
      [nextHash, req.user!.id]
    );

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'change_password',
      tableName: 'profiles',
      recordId: req.user!.id,
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

const createUserSchema = z.object({
  role: z.enum(['admin', 'tutor', 'family']),
  fullName: z.string().trim().min(1),
  mobile: phone10Schema,
  tempPassword: z.string().min(6).default('hmt12345'),
  linkId: z.string().uuid().optional(),
});

router.post('/create-user', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const data = createUserSchema.parse(req.body);
    const hash = await bcrypt.hash(data.tempPassword, 10);

    const profile = await withTransaction(async (client) => {
      const { rows } = await client.query<{ id: string; role: string; full_name: string; mobile: string }>(
        `INSERT INTO profiles (role, full_name, mobile, password_hash, must_change_password)
         VALUES ($1, $2, $3, $4, true)
         ON CONFLICT (role, mobile)
         DO UPDATE SET full_name = EXCLUDED.full_name, password_hash = EXCLUDED.password_hash, must_change_password = true, active = true
         RETURNING id, role, full_name, mobile`,
        [data.role, data.fullName, data.mobile, hash]
      );
      const p = rows[0];

      if (data.role === 'tutor' && data.linkId) {
        await client.query('UPDATE tutors SET profile_id = $1 WHERE id = $2', [p.id, data.linkId]);
      } else if (data.role === 'family' && data.linkId) {
        await client.query('UPDATE families SET profile_id = $1 WHERE id = $2', [p.id, data.linkId]);
      }
      return p;
    });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'create_user',
      tableName: 'profiles',
      recordId: profile.id,
      afterData: { role: data.role, mobile: data.mobile },
    });

    res.status(201).json({ profile });
  } catch (err) {
    next(err);
  }
});

const resetPasswordSchema = z.object({
  role: z.enum(['admin', 'tutor', 'family']),
  mobile: phone10Schema,
  tempPassword: z.string().min(6).default('hmt12345'),
});

router.post('/reset-password', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const data = resetPasswordSchema.parse(req.body);
    const hash = await bcrypt.hash(data.tempPassword, 10);
    const { rows } = await query<{ id: string }>(
      `UPDATE profiles
       SET password_hash = $1, must_change_password = true, failed_login_attempts = 0, locked_until = NULL
       WHERE role = $2 AND mobile = $3
       RETURNING id`,
      [hash, data.role, data.mobile]
    );
    if (!rows[0]) {
      return res.status(404).json({ error: 'User login not found' });
    }

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'reset_password',
      tableName: 'profiles',
      recordId: rows[0].id,
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
