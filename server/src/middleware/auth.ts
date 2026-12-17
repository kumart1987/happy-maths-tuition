import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { query } from '../config/db.js';

export type UserRole = 'admin' | 'tutor' | 'family';

export interface AuthUser {
  id: string;
  role: UserRole;
  fullName: string;
  mobile: string;
  tutorId?: string | null;
  familyId?: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signAuthToken(payload: { id: string; role: UserRole }): string {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: '7d' });
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    const tokenFromHeader = header?.startsWith('Bearer ') ? header.slice(7) : null;
    const tokenFromQuery = typeof req.query.token === 'string' ? req.query.token : null;
    const token = tokenFromHeader || tokenFromQuery;

    if (!token) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const decoded = jwt.verify(token, env.jwtSecret) as { id: string; role: UserRole };
    const { rows } = await query<{
      id: string;
      role: UserRole;
      full_name: string;
      mobile: string;
      active: boolean;
      tutor_id: string | null;
      family_id: string | null;
    }>(
      `SELECT p.id, p.role, p.full_name, p.mobile, p.active,
              t.id AS tutor_id, f.id AS family_id
       FROM profiles p
       LEFT JOIN tutors t ON t.profile_id = p.id AND t.deleted_at IS NULL
       LEFT JOIN families f ON f.profile_id = p.id
       WHERE p.id = $1`,
      [decoded.id]
    );

    const profile = rows[0];
    if (!profile || !profile.active) {
      return res.status(401).json({ error: 'Invalid or inactive account' });
    }

    req.user = {
      id: profile.id,
      role: profile.role,
      fullName: profile.full_name,
      mobile: profile.mobile,
      tutorId: profile.tutor_id,
      familyId: profile.family_id,
    };
    next();
  } catch {
    return res.status(401).json({ error: 'Session expired or invalid token' });
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Permission denied for your role' });
    }
    next();
  };
}

/** Verifies tutor owns the student's batch */
export async function tutorHasStudent(tutorId: string, studentId: string): Promise<boolean> {
  const { rows } = await query<{ ok: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM students s
       JOIN batches b ON b.id = s.batch_id
       WHERE s.id = $1 AND s.deleted_at IS NULL AND b.deleted_at IS NULL AND b.tutor_id = $2
     ) AS ok`,
    [studentId, tutorId]
  );
  return Boolean(rows[0]?.ok);
}

/** Verifies tutor owns the batch */
export async function tutorHasBatch(tutorId: string, batchId: string): Promise<boolean> {
  const { rows } = await query<{ ok: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM batches b
       WHERE b.id = $1 AND b.deleted_at IS NULL AND b.tutor_id = $2
     ) AS ok`,
    [batchId, tutorId]
  );
  return Boolean(rows[0]?.ok);
}
