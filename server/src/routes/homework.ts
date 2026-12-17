import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../config/env.js';
import { query, withTransaction } from '../config/db.js';
import { requireAuth, requireRole, tutorHasBatch, tutorHasStudent } from '../middleware/auth.js';
import { writeAuditLog } from '../middleware/audit.js';
import { isoDateSchema, todayIST } from '../utils/validation.js';

const router = Router();

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 10,
    fileSize: 10 * 1024 * 1024, // 10 MB per file (Section 3.12)
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPG, PNG, WebP images and PDF files are allowed'));
    }
  },
});

router.get('/', requireAuth, async (req, res, next) => {
  try {
    if (req.user!.role === 'family') {
      const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : null;
      const params: unknown[] = [req.user!.familyId];
      let studentFilter = '';
      if (studentId) {
        studentFilter = 'AND s.id = $2';
        params.push(studentId);
      }

      const { rows } = await query(
        `SELECT sub.id AS submission_id, sub.status, sub.remarks, sub.submitted_at,
                h.id AS homework_id, h.title, h.instructions, h.due_date, h.batch_id,
                s.id AS student_id, s.name AS student_name,
                b.name AS batch_name,
                COALESCE(
                  (SELECT json_agg(json_build_object(
                    'id', sf.id, 'original_name', sf.original_name, 'mime_type', sf.mime_type, 'size_bytes', sf.size_bytes
                  ) ORDER BY sf.created_at)
                   FROM submission_files sf WHERE sf.submission_id = sub.id),
                  '[]'::json
                ) AS files
         FROM submissions sub
         JOIN homework h ON h.id = sub.homework_id
         JOIN students s ON s.id = sub.student_id AND s.deleted_at IS NULL
         LEFT JOIN batches b ON b.id = h.batch_id
         WHERE s.family_id = $1 ${studentFilter}
         ORDER BY h.due_date DESC, h.created_at DESC`,
        params
      );
      return res.json({ items: rows });
    }

    const params: unknown[] = [];
    let filter = '';
    if (req.user!.role === 'tutor') {
      filter = 'WHERE b.tutor_id = $1';
      params.push(req.user!.tutorId);
    }

    const { rows } = await query(
      `SELECT h.*, b.name AS batch_name,
              COALESCE(
                (SELECT json_agg(json_build_object(
                  'submission_id', sub.id,
                  'student_id', s.id,
                  'student_name', s.name,
                  'status', sub.status,
                  'remarks', sub.remarks,
                  'submitted_at', sub.submitted_at,
                  'files', COALESCE(
                    (SELECT json_agg(json_build_object(
                      'id', sf.id, 'original_name', sf.original_name, 'mime_type', sf.mime_type, 'size_bytes', sf.size_bytes
                    ) ORDER BY sf.created_at)
                     FROM submission_files sf WHERE sf.submission_id = sub.id),
                    '[]'::json
                  )
                ) ORDER BY s.name)
                 FROM submissions sub
                 JOIN students s ON s.id = sub.student_id AND s.deleted_at IS NULL
                 WHERE sub.homework_id = h.id),
                '[]'::json
              ) AS submissions
       FROM homework h
       LEFT JOIN batches b ON b.id = h.batch_id AND b.deleted_at IS NULL
       ${filter}
       ORDER BY h.due_date DESC, h.created_at DESC`,
      params
    );

    res.json({ homework: rows });
  } catch (err) {
    next(err);
  }
});

const assignSchema = z.object({
  batchId: z.string().uuid('Select a batch'),
  title: z.string().trim().min(1, 'Enter a homework title'),
  instructions: z.string().trim().optional().default(''),
  dueDate: isoDateSchema,
  studentIds: z.array(z.string().uuid()).optional(),
});

router.post('/', requireAuth, requireRole('admin', 'tutor'), async (req, res, next) => {
  try {
    const data = assignSchema.parse(req.body);

    if (req.user!.role === 'tutor') {
      const ok = await tutorHasBatch(req.user!.tutorId!, data.batchId);
      if (!ok) return res.status(403).json({ error: 'You do not teach this batch' });
    }

    const hw = await withTransaction(async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO homework (batch_id, title, instructions, due_date, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [data.batchId, data.title, data.instructions, data.dueDate, req.user!.id]
      );
      const created = rows[0];

      // Create per-student submission rows (Section 3.12: submissions are per student)
      let targets: string[] = data.studentIds || [];
      if (targets.length === 0) {
        const { rows: roster } = await client.query<{ id: string }>(
          'SELECT id FROM students WHERE batch_id = $1 AND deleted_at IS NULL',
          [data.batchId]
        );
        targets = roster.map((r) => r.id);
      }

      for (const sid of targets) {
        await client.query(
          `INSERT INTO submissions (homework_id, student_id, status)
           VALUES ($1, $2, 'assigned')
           ON CONFLICT (homework_id, student_id) DO NOTHING`,
          [created.id, sid]
        );
      }

      return created;
    });

    res.status(201).json({ homework: hw });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:submissionId/submit',
  requireAuth,
  requireRole('family'),
  upload.array('files', 10),
  async (req, res, next) => {
    try {
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        return res.status(400).json({ error: 'Choose at least one photo or PDF first' });
      }

      const { rows: subRows } = await query<{
        id: string;
        homework_id: string;
        student_id: string;
        family_id: string;
        due_date: string;
      }>(
        `SELECT sub.id, sub.homework_id, sub.student_id, s.family_id, h.due_date::text
         FROM submissions sub
         JOIN students s ON s.id = sub.student_id
         JOIN homework h ON h.id = sub.homework_id
         WHERE sub.id = $1`,
        [req.params.submissionId]
      );

      const sub = subRows[0];
      if (!sub || sub.family_id !== req.user!.familyId) {
        return res.status(403).json({ error: 'Submission not found for your family' });
      }

      const isLate = todayIST() > sub.due_date.slice(0, 10);
      const nextStatus = isLate ? 'late' : 'submitted';

      // Store under family_id/homework_id/uuid (Section 6.5)
      const folder = path.join(env.uploadDir, sub.family_id, sub.homework_id);
      await fs.mkdir(folder, { recursive: true });

      const savedFiles: Array<{ relPath: string; originalName: string; mime: string; size: number }> = [];
      for (const f of files) {
        const ext = path.extname(f.originalname) || (f.mimetype === 'application/pdf' ? '.pdf' : '.jpg');
        const filename = `${crypto.randomUUID()}${ext}`;
        const absPath = path.join(folder, filename);
        await fs.writeFile(absPath, f.buffer);
        savedFiles.push({
          relPath: path.join(sub.family_id, sub.homework_id, filename),
          originalName: f.originalname,
          mime: f.mimetype,
          size: f.size,
        });
      }

      await withTransaction(async (client) => {
        for (const sf of savedFiles) {
          await client.query(
            `INSERT INTO submission_files (submission_id, storage_path, original_name, mime_type, size_bytes)
             VALUES ($1, $2, $3, $4, $5)`,
            [sub.id, sf.relPath, sf.originalName, sf.mime, sf.size]
          );
        }
        await client.query(
          `UPDATE submissions SET status = $1, submitted_at = now() WHERE id = $2`,
          [nextStatus, sub.id]
        );
      });

      res.json({ ok: true, status: nextStatus, fileCount: savedFiles.length });
    } catch (err) {
      next(err);
    }
  }
);

const reviewSchema = z.object({
  status: z.enum(['completed', 'redo']),
  remarks: z.string().trim().optional().default(''),
});

router.post('/submission/:submissionId/review', requireAuth, requireRole('admin', 'tutor'), async (req, res, next) => {
  try {
    const data = reviewSchema.parse(req.body);
    const { rows: subRows } = await query<{ student_id: string }>(
      'SELECT student_id FROM submissions WHERE id = $1',
      [req.params.submissionId]
    );
    if (!subRows[0]) return res.status(404).json({ error: 'Submission not found' });

    if (req.user!.role === 'tutor') {
      const ok = await tutorHasStudent(req.user!.tutorId!, subRows[0].student_id);
      if (!ok) return res.status(403).json({ error: 'Student is not in your batch' });
    }

    const { rows } = await query(
      `UPDATE submissions
       SET status = $1, remarks = $2, reviewed_by = $3, reviewed_at = now()
       WHERE id = $4
       RETURNING *`,
      [data.status, data.remarks || null, req.user!.id, req.params.submissionId]
    );

    await writeAuditLog({
      actorId: req.user!.id,
      action: `review_homework_${data.status}`,
      tableName: 'submissions',
      recordId: req.params.submissionId,
    });

    res.json({ submission: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/files/:fileId', requireAuth, async (req, res, next) => {
  try {
    const { rows } = await query<{
      storage_path: string;
      original_name: string;
      mime_type: string;
      family_id: string;
      student_id: string;
    }>(
      `SELECT sf.storage_path, sf.original_name, sf.mime_type, s.family_id, s.id AS student_id
       FROM submission_files sf
       JOIN submissions sub ON sub.id = sf.submission_id
       JOIN students s ON s.id = sub.student_id
       WHERE sf.id = $1`,
      [req.params.fileId]
    );

    const file = rows[0];
    if (!file) return res.status(404).json({ error: 'File not found' });

    if (req.user!.role === 'family' && file.family_id !== req.user!.familyId) {
      return res.status(403).json({ error: 'Access denied' });
    }
    if (req.user!.role === 'tutor') {
      const ok = await tutorHasStudent(req.user!.tutorId!, file.student_id);
      if (!ok) return res.status(403).json({ error: 'Access denied' });
    }

    const absPath = path.resolve(env.uploadDir, file.storage_path);
    if (!absPath.startsWith(path.resolve(env.uploadDir))) {
      return res.status(403).json({ error: 'Invalid file path' });
    }
    res.setHeader('Content-Type', file.mime_type);
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(file.original_name)}"`);
    res.sendFile(absPath);
  } catch (err) {
    next(err);
  }
});

export default router;
