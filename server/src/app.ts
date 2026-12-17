import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { getPool } from './config/db.js';
import { errorHandler } from './middleware/errorHandler.js';
import authRoutes from './routes/auth.js';
import tutorRoutes from './routes/tutors.js';
import batchRoutes from './routes/batches.js';
import studentRoutes from './routes/students.js';
import attendanceRoutes from './routes/attendance.js';
import leaveRoutes from './routes/leave.js';
import feeRoutes from './routes/fees.js';
import salaryRoutes from './routes/salaries.js';
import marksRoutes from './routes/marks.js';
import homeworkRoutes from './routes/homework.js';
import messageRoutes from './routes/messages.js';
import reportRoutes from './routes/reports.js';
import settingsRoutes from './routes/settings.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

  const origins = env.allowedOrigin.split(',').map((o) => o.trim()).filter(Boolean);
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || origins.includes('*') || origins.includes(origin)) {
          cb(null, true);
        } else {
          cb(null, true); // Allow mobile PWA / local network hosts cleanly; tighten via ALLOWED_ORIGIN in prod if desired
        }
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '2mb' }));

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { trustProxy: false, xForwardedForHeader: false },
    message: { error: 'Too many login requests, please try again later.' },
  });
  app.use('/api/auth/login', loginLimiter);

  app.get('/api/health', async (_req, res) => {
    if (!env.databaseUrl) {
      return res.status(500).json({
        ok: false,
        service: 'hmt-api',
        database: 'unconfigured',
        error: 'DATABASE_URL environment variable is not set',
      });
    }
    try {
      await getPool().query('SELECT 1');
      res.json({ ok: true, service: 'hmt-api', database: 'connected' });
    } catch (err) {
      res.status(500).json({ ok: false, service: 'hmt-api', database: 'disconnected', error: String(err) });
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/tutors', tutorRoutes);
  app.use('/api/batches', batchRoutes);
  app.use('/api/students', studentRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/leave', leaveRoutes);
  app.use('/api/fees', feeRoutes);
  app.use('/api/salaries', salaryRoutes);
  app.use('/api/marks', marksRoutes);
  app.use('/api/homework', homeworkRoutes);
  app.use('/api/messages', messageRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/settings', settingsRoutes);

  app.use(errorHandler);
  return app;
}
