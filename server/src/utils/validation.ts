import { z } from 'zod';

export const phone10Schema = z
  .string()
  .trim()
  .regex(/^[0-9]{10}$/, 'Mobile number must be exactly 10 digits');

export const optionalPhone10Schema = z
  .string()
  .trim()
  .refine((v) => v === '' || /^[0-9]{10}$/.test(v), 'Mobile number must be 10 digits')
  .optional()
  .default('');

export const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');

/** Returns current date YYYY-MM-DD in IST (Asia/Kolkata) */
export function todayIST(): string {
  const now = new Date();
  const ist = new Date(now.getTime() + (5 * 60 + 30) * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

/** Returns current month YYYY-MM in IST */
export function currentMonthIST(): string {
  return todayIST().slice(0, 7);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Formats YYYY-MM-DD as dd-Mon-yyyy (e.g. 14-Dec-2026) */
export function formatDateDDMonYYYY(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}-${MONTHS[Number(m) - 1]}-${y}`;
}

export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

export function formatINR(paise: number): string {
  const rupees = Math.round(paise / 100);
  return '₹' + rupees.toLocaleString('en-IN');
}
