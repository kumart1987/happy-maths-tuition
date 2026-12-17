import fs from 'node:fs/promises';
import express from 'express';
import { env } from './config/env.js';
import { createApp } from './app.js';

const app: express.Express = createApp();

async function start() {
  const { runMigrations } = await import('./db/migrate.js');
  const { seedDatabase } = await import('./db/seed.js');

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
