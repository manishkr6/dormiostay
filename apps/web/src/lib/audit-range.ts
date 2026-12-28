import type { AuditBucket, AuditRange, AuditWindow } from './admin-overview-api';

export const AUDIT_WINDOWS: AuditWindow[] = ['24h', '7d', '30d'];
/** The longest period that the summary accepts. */
export const AUDIT_MAX_DAYS = 366;
const DAY_MS = 86_400_000;

const ist = (options: Intl.DateTimeFormatOptions, locale = 'en-IN') =>
  new Intl.DateTimeFormat(locale, { timeZone: 'Asia/Kolkata', ...options });
const ISO_DAY = ist({ year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA');
const WEEKDAY = ist({ weekday: 'short' });
const DAY = ist({ day: 'numeric' });
const DAY_MONTH = ist({ day: 'numeric', month: 'short' });
const FULL = ist({ day: 'numeric', month: 'short', year: 'numeric' });
const HOUR = ist({ hour: 'numeric', hour12: true });

/** The calendar day in IST as `2026-12-28`. */
export const istDay = (time: number): string => ISO_DAY.format(time);

const LABELS: Record<AuditWindow, string> = {
  '24h': 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
};
const readDay = (day: string) => FULL.format(new Date(`${day}T00:00:00+05:30`));

export function rangeLabel(range: AuditRange): string {
  if ('window' in range) return LABELS[range.window];
  return range.date_from === range.date_to
    ? readDay(range.date_from)
    : `${readDay(range.date_from)} – ${readDay(range.date_to)}`;
}

/** The longest period that can be counted, ending today. */
export function lastYear(now: number): AuditRange {
  return { date_from: istDay(now - (AUDIT_MAX_DAYS - 1) * DAY_MS), date_to: istDay(now) };
}

/** Why a chosen period cannot be used, or null. */
export function rangeProblem(from: string, to: string): string | null {
  if (!from || !to) return 'Choose the first and the last day.';
  if (to < from) return 'The last day cannot be before the first day.';
  if ((Date.parse(to) - Date.parse(from)) / DAY_MS + 1 > AUDIT_MAX_DAYS)
    return `Choose at most ${AUDIT_MAX_DAYS} days.`;
  return null;
}

/** `Mon 22`, `22 Dec` when there are many days, or `2 pm`. */
export function bucketTick(start: string, bucket: 'hour' | 'day', many: boolean): string {
  const date = new Date(start);
  if (bucket === 'hour') return HOUR.format(date);
  return many ? DAY_MONTH.format(date) : `${WEEKDAY.format(date)} ${DAY.format(date)}`;
}

/** `Sun, 27 Dec 2026`, or with the hour `Sun, 27 Dec 2026, 2 pm – 3 pm`. */
export function bucketTitle(start: string, bucket: 'hour' | 'day'): string {
  const date = new Date(start);
  const day = `${WEEKDAY.format(date)}, ${FULL.format(date)}`;
  if (bucket === 'day') return day;
  return `${day}, ${HOUR.format(date)} – ${HOUR.format(date.getTime() + 3_600_000)}`;
}

export const bucketTotal = (bucket: AuditBucket): number =>
  bucket.security + bucket.moderation + bucket.system;
