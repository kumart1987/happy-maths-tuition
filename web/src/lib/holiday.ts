import { dayNameUTC } from './dates';

/** Returns next non-Sunday ISO date strictly after `isoDate` */
export function nextNonSunday(isoDate: string): string {
  const d = new Date(isoDate + 'T00:00:00Z');
  do {
    d.setUTCDate(d.getUTCDate() + 1);
  } while (d.getUTCDay() === 0);
  return d.toISOString().slice(0, 10);
}

/** Returns dd-mm-yyyy (e.g. 23-05-2026) */
export function dmy(isoDate: string): string {
  return isoDate.slice(0, 10).split('-').reverse().join('-');
}

/** Returns non-Sunday weekday names within [fromDate, toDate] */
export function closedWeekdays(fromDate: string, toDate: string): string[] {
  const out: string[] = [];
  const start = new Date(fromDate + 'T00:00:00Z');
  const end = new Date(toDate + 'T00:00:00Z');
  for (let d = new Date(start); d <= end && out.length < 60; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() !== 0) {
      out.push(dayNameUTC(d.toISOString().slice(0, 10)));
    }
  }
  return out;
}

/** Formats closed days as Saturday,Monday &Tuesday (Section 8.3) */
export function formatClosedDays(fromDate: string, toDate: string): string {
  const list = closedWeekdays(fromDate, toDate);
  if (list.length > 1) return `${list.slice(0, -1).join(',')} &${list[list.length - 1]}`;
  return list[0] || '';
}

/** Formats resume date as dd/mm/yy(Weekday), e.g. 27/05/26(Wednesday) */
export function formatResumeDate(resumeIso: string): string {
  const clean = resumeIso.slice(0, 10);
  return `${clean.slice(8, 10)}/${clean.slice(5, 7)}/${clean.slice(2, 4)}(${dayNameUTC(clean)})`;
}

export interface TemplateContext {
  title?: string;
  from?: string;
  to?: string;
  resume?: string;
  name?: string;
  student_name?: string;
  date?: string;
  homework?: string;
  amount?: string;
}

export function fillTemplate(templateBody: string, ctx: TemplateContext): string {
  const fromIso = ctx.from || '2026-05-23';
  const toIso = ctx.to || '2026-05-26';
  const resumeIso = ctx.resume || nextNonSunday(toIso);
  const closed = closedWeekdays(fromIso, toIso);

  const map: Record<string, string> = {
    title: ctx.title ?? '',
    from: dmy(fromIso),
    to: dmy(toIso),
    days: formatClosedDays(fromIso, toIso),
    n: String(closed.length),
    resume: formatResumeDate(resumeIso),
    name: ctx.name ?? '',
    student_name: ctx.student_name ?? '',
    date: ctx.date ?? '',
    homework: ctx.homework ?? '',
    amount: ctx.amount ?? '',
  };

  return templateBody.replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m));
}
