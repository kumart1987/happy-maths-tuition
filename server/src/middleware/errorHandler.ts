import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }
  if (err instanceof ZodError) {
    const first = err.errors[0];
    return res.status(400).json({ error: first?.message || 'Validation error', details: err.errors });
  }
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = String((err as { message: unknown }).message);
    // Surface PostgreSQL RAISE EXCEPTION business rule messages cleanly
    if (
      msg.includes('Cannot delete') ||
      msg.includes('exceeds pending balance') ||
      msg.includes('already paid') ||
      msg.includes('must be')
    ) {
      return res.status(400).json({ error: msg });
    }
    console.error('[error]', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
  console.error('[error]', err);
  return res.status(500).json({ error: 'Internal server error' });
}
