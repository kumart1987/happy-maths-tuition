import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'node:url';
import { getPool } from '../config/db.js';
import { runMigrations } from './migrate.js';

/**
 * Seeds default Admin login (mobile: 9000000001) and optional sample data
 * only if no admin exists yet. Safe and idempotent.
 */
export async function seedDatabase() {
  await runMigrations();
  const pool = getPool();

  const { rows: existingAdmins } = await pool.query(
    "SELECT id FROM profiles WHERE role = 'admin' LIMIT 1"
  );

  if (existingAdmins.length === 0) {
    const adminMobile = process.env.SEED_ADMIN_MOBILE || '9000000001';
    const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'admin1234';
    const hash = await bcrypt.hash(adminPassword, 10);

    await pool.query(
      `INSERT INTO profiles (role, full_name, mobile, password_hash, must_change_password)
       VALUES ('admin', 'Centre Admin', $1, $2, true)
       ON CONFLICT (role, mobile) DO NOTHING`,
      [adminMobile, hash]
    );
    console.log(`[seed] Created initial admin login (mobile: ${adminMobile})`);
  } else {
    console.log('[seed] Admin account already exists, skipping default admin creation');
  }
}

if (
  typeof import.meta !== 'undefined' &&
  import.meta.url &&
  process.argv[1] === fileURLToPath(import.meta.url)
) {
  seedDatabase()
    .then(() => {
      console.log('[seed] Complete');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[seed] Failed:', err);
      process.exit(1);
    });
}
