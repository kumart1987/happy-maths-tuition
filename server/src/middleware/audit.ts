import { query } from '../config/db.js';

export async function writeAuditLog(params: {
  actorId?: string | null;
  action: string;
  tableName: string;
  recordId?: string | string[] | null;
  beforeData?: unknown;
  afterData?: unknown;
}) {
  try {
    const rid = Array.isArray(params.recordId) ? params.recordId[0] : (params.recordId ?? null);
    await query(
      `INSERT INTO audit_log (actor_id, action, table_name, record_id, before_data, after_data)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        params.actorId ?? null,
        params.action,
        params.tableName,
        rid,
        params.beforeData ? JSON.stringify(params.beforeData) : null,
        params.afterData ? JSON.stringify(params.afterData) : null,
      ]
    );
  } catch (err) {
    console.error('[audit] Failed to write audit log:', err);
  }
}
