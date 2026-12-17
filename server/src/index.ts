import fs from 'node:fs/promises';
import { env } from './config/env.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';
import { createApp } from './app.js';

const app = createApp();

async function start() {
  await fs.mkdir(env.uploadDir, { recursive: true });
  await runMigrations();
  await seedDatabase();

  app.listen(env.port, '0.0.0.0', () => {
    console.log(`[hmt-api] Listening on http://0.0.0.0:${env.port}`);
  });
}

if (!process.env.VERCEL) {
  start().catch((err) => {
    console.error('[hmt-api] Startup failed:', err);
    process.exit(1);
  });
}

export default app;
