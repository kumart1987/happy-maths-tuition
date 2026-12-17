import { Pool, type PoolConfig } from 'pg';
import { env } from './env.js';

/**
 * Parses a PostgreSQL connection URL, safely handling unencoded special
 * characters (such as '@' or '#') in passwords by splitting on the last '@'.
 */
export function parsePostgresUrl(rawUrl: string, sslMode = 'auto', schema = 'hmt'): PoolConfig {
  const trimmed = rawUrl.trim();
  const match = trimmed.match(
    /^postgres(?:ql)?:\/\/([^:]+):(.+)@([^@/:]+)(?::(\d+))?\/([^?]+)(\?.*)?$/i
  );

  const searchPathOpt = `-c search_path=${schema},public,extensions`;

  if (!match) {
    return { connectionString: trimmed, options: searchPathOpt };
  }

  let [, user, password, host, portStr, database] = match;
  try {
    if (/%[0-9A-Fa-f]{2}/.test(user)) user = decodeURIComponent(user);
    if (/%[0-9A-Fa-f]{2}/.test(password)) password = decodeURIComponent(password);
    if (/%[0-9A-Fa-f]{2}/.test(database)) database = decodeURIComponent(database);
  } catch {
    // Keep raw values if percent-decoding fails
  }

  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === 'postgres';
  const useSsl = sslMode === 'true' || (sslMode === 'auto' && !isLocal);

  return {
    user,
    password,
    host,
    port: portStr ? Number(portStr) : 5432,
    database,
    ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    options: searchPathOpt,
    max: 15,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  };
}

let pool: Pool | null = null;

export function getPool(): Pool {
  if (!pool) {
    if (!env.databaseUrl) {
      throw new Error('DATABASE_URL environment variable is required');
    }
    pool = new Pool(parsePostgresUrl(env.databaseUrl, env.dbSsl, env.dbSchema));
  }
  return pool;
}

export async function query<T extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params?: unknown[]
) {
  return getPool().query<T>(text, params);
}

export async function withTransaction<T>(fn: (client: import('pg').PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
