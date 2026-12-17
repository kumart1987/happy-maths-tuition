import { describe, expect, it } from 'vitest';
import { parsePostgresUrl } from './db.js';

describe('parsePostgresUrl', () => {
  it('parses password containing @ and # characters cleanly', () => {
    const cfg = parsePostgresUrl(
      'postgresql://postgres:Coffee@Night#2026@db.vosknkhyhscsbmqozfly.supabase.co:5432/postgres'
    );
    expect(cfg.user).toBe('postgres');
    expect(cfg.password).toBe('Coffee@Night#2026');
    expect(cfg.host).toBe('db.vosknkhyhscsbmqozfly.supabase.co');
    expect(cfg.port).toBe(5432);
    expect(cfg.database).toBe('postgres');
    expect(cfg.ssl).toEqual({ rejectUnauthorized: false });
  });

  it('disables auto SSL for localhost', () => {
    const cfg = parsePostgresUrl('postgresql://postgres:secret@localhost:5432/hmt');
    expect(cfg.host).toBe('localhost');
    expect(cfg.ssl).toBeUndefined();
  });
});
