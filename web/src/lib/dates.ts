const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DAYS_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Current YYYY-MM-DD in IST */
export function todayIST(): string {
  const now = new Date();
  const ist = new Date(now.getTime() + (5 * 60 + 30) * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

export function currentMonthIST(): string {
  return todayIST().slice(0, 7);
}

/** Formats YYYY-MM-DD to dd-Mon-yyyy (e.g. 14-Dec-2026) */
export function fmtDate(iso?: string | null): string {
  if (!iso) return '';
  const clean = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return iso;
  const [y, m, d] = clean.split('-');
  return `${d}-${MONTHS_SHORT[Number(m) - 1]}-${y}`;
}

export function fmtMonth(ym: string): string {
  const [y, m] = ym.split('-');
  return `${MONTHS_LONG[Number(m) - 1] || ''} ${y}`;
}

export function fmtTodayHeading(): string {
  const iso = todayIST();
  const dt = new Date(iso + 'T00:00:00Z');
  return `${DAYS_FULL[dt.getUTCDay()]}, ${fmtDate(iso)}`;
}

export function addDays(iso: string, delta: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function dayNameUTC(iso: string): string {
  return DAYS_FULL[new Date(iso + 'T00:00:00Z').getUTCDay()];
}
