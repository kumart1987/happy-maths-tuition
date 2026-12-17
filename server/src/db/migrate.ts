import fs from 'node:fs/promises';
import path from 'node:path';
import { getPool } from '../config/db.js';
import { env } from '../config/env.js';

const migrationsDir = path.join(__dirname, 'migrations');
const fallbackMigrationsDir = path.resolve(__dirname, '../src/db/migrations');

async function resolveMigrationsDir(): Promise<string> {
  try {
    await fs.access(migrationsDir);
    return migrationsDir;
  } catch {
    return fallbackMigrationsDir;
  }
}

export async function runMigrations() {
  const pool = getPool();
  const schema = env.dbSchema;

  await pool.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
  await pool.query(`SET search_path TO "${schema}", public, extensions`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "${schema}"._migrations (
      filename text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const resolvedDir = await resolveMigrationsDir();
  const files = (await fs.readdir(resolvedDir))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const { rows: applied } = await pool.query<{ filename: string }>(
    `SELECT filename FROM "${schema}"._migrations`
  );
  const appliedSet = new Set(applied.map((r) => r.filename));

  for (const file of files) {
    if (appliedSet.has(file)) {
      console.log(`[migrate] Skipping already applied: ${file}`);
      continue;
    }
    const sql = await fs.readFile(path.join(resolvedDir, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SET LOCAL search_path TO "${schema}", public, extensions`);
      await client.query(sql);
      await client.query(`INSERT INTO "${schema}"._migrations (filename) VALUES ($1)`, [file]);
      await client.query('COMMIT');
      console.log(`[migrate] Applied: ${file}`);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}

if (require.main === module) {
  runMigrations()
    .then(() => {
      console.log('[migrate] Complete');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[migrate] Failed:', err);
      process.exit(1);
    });
}
