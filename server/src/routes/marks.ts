import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { requireAuth, requireRole, tutorHasBatch, tutorHasStudent } from '../middleware/auth.js';
import { writeAuditLog } from '../middleware/audit.js';
import { todayIST } from '../utils/validation.js';

const router = Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    if (req.user!.role === 'family') {
      const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : null;
      const params: unknown[] = [req.user!.familyId];
      let studentFilter = '';
      if (studentId) {
        studentFilter = 'AND m.student_id = $2';
        params.push(studentId);
      }

      // Families see ONLY their own child's results — no ranks or other students' marks (Section 3.11)
      const { rows } = await query(
        `SELECT m.id, m.test_id, m.student_id, m.marks, m.absent,
                t.name AS test_name, t.test_date, t.max_marks,
                s.name AS student_name
         FROM marks m
         JOIN tests t ON t.id = m.test_id
         JOIN students s ON s.id = m.student_id
         WHERE s.family_id = $1 AND s.deleted_at IS NULL ${studentFilter}
         ORDER BY t.test_date DESC, t.created_at DESC`,
        params
      );
      return res.json({ marks: rows });
    }

    if (req.user!.role === 'tutor') {
      const { rows } = await query(
        `SELECT m.id, m.test_id, m.student_id, m.marks, m.absent,
                t.name AS test_name, t.test_date, t.max_marks, t.batch_id,
                s.name AS student_name, b.name AS batch_name
         FROM marks m
         JOIN tests t ON t.id = m.test_id
         JOIN students s ON s.id = m.student_id AND s.deleted_at IS NULL
         JOIN batches b ON b.id = s.batch_id AND b.deleted_at IS NULL
         WHERE b.tutor_id = $1
         ORDER BY t.test_date DESC, t.created_at DESC, s.name`,
        [req.user!.tutorId]
      );
      return res.json({ marks: rows });
    }

    const { rows } = await query(
      `SELECT m.id, m.test_id, m.student_id, m.marks, m.absent,
              t.name AS test_name, t.test_date, t.max_marks, t.batch_id,
              s.name AS student_name, b.name AS batch_name
       FROM marks m
       JOIN tests t ON t.id = m.test_id
       JOIN students s ON s.id = m.student_id AND s.deleted_at IS NULL
       LEFT JOIN batches b ON b.id = s.batch_id
       ORDER BY t.test_date DESC, t.created_at DESC, s.name`
    );
    res.json({ marks: rows });
  } catch (err) {
    next(err);
  }
});

const createMarksSchema = z.object({
  testName: z.string().trim().min(1, 'Test name is required'),
  testDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  batchId: z.string().uuid().nullable().optional(),
  maxMarks: z.coerce.number().positive('Maximum marks must be greater than zero'),
  entries: z
    .array(
      z.object({
        studentId: z.string().uuid(),
        marks: z.coerce.number().min(0).nullable(),
        absent: z.boolean().optional().default(false),
      })
    )
    .min(1, 'Enter marks for at least one student'),
});

router.post('/', requireAuth, requireRole('admin', 'tutor'), async (req, res, next) => {
  try {
    const data = createMarksSchema.parse(req.body);

    for (const entry of data.entries) {
      if (!entry.absent && entry.marks !== null && (entry.marks < 0 || entry.marks > data.maxMarks)) {
        return res.status(400).json({
          error: `Marks must be between 0 and ${data.maxMarks}`,
        });
      }
    }

    if (req.user!.role === 'tutor') {
      if (data.batchId) {
        const ok = await tutorHasBatch(req.user!.tutorId!, data.batchId);
        if (!ok) return res.status(403).json({ error: 'You do not teach this batch' });
      }
      for (const entry of data.entries) {
        const ok = await tutorHasStudent(req.user!.tutorId!, entry.studentId);
        if (!ok) return res.status(403).json({ error: 'Student is not in your batch' });
      }
    }

    const test = await withTransaction(async (client) => {
      const { rows: testRows } = await client.query<{ id: string }>(
        `INSERT INTO tests (batch_id, name, test_date, max_marks, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [data.batchId || null, data.testName, data.testDate || todayIST(), data.maxMarks, req.user!.id]
      );
      const createdTest = testRows[0];

      for (const entry of data.entries) {
        await client.query(
          `INSERT INTO marks (test_id, student_id, marks, absent)
           VALUES ($1, $2, $3, $4)`,
          [createdTest.id, entry.studentId, entry.absent ? null : entry.marks, entry.absent]
        );
      }

      return createdTest;
    });

    await writeAuditLog({
      actorId: req.user!.id,
      action: 'create_marks',
      tableName: 'tests',
      recordId: test.id,
      afterData: { testName: data.testName, count: data.entries.length },
    });

    res.status(201).json({ test });
  } catch (err) {
    next(err);
  }
});

export default router;
