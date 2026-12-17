import dotenv from 'dotenv';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (!process.env.VERCEL && typeof import.meta !== 'undefined' && import.meta.url) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
  dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
}

const defaultUploadDir = process.env.VERCEL
  ? path.join(os.tmpdir(), 'hmt-uploads')
  : path.resolve(process.cwd(), './uploads');

export const env = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl: process.env.DATABASE_URL || '',
  jwtSecret: process.env.JWT_SECRET || 'hmt-dev-secret-change-in-production',
  allowedOrigin: process.env.ALLOWED_ORIGIN || 'http://localhost:5173',
  uploadDir: process.env.UPLOAD_DIR ? path.resolve(process.cwd(), process.env.UPLOAD_DIR) : defaultUploadDir,
  dbSsl: process.env.DB_SSL || 'auto',
  dbSchema: (process.env.DB_SCHEMA || 'hmt').replace(/[^a-zA-Z0-9_]/g, '') || 'hmt',
};
