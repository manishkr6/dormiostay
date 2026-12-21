import { useEffect, useState } from 'react';
import {
  istDateInput,
  istToInstant,
  VISIT_MAX_ADVANCE_DAYS,
  VISIT_TEXT_LIMIT,
  visitTextLength,
  visitTimeProblem,
} from '../../../visits';

export interface VisitTimeCheck {
  instant: number | null;
  dateError?: string;
  timeError?: string;
}

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface IstDateOption {
  /** `YYYY-MM-DD` in IST. */
  value: string;
  /** e.g. `Today, 21 Dec` or `Tue, 22 Dec`. */
  label: string;
}

/**
 * Returns the 31 allowed IST calendar dates (today through today + 30 days).
 * Computed strictly via UTC + 05:30 offset so the device time zone never shifts dates.
 */
export function allowedIstDates(now: number = Date.now()): IstDateOption[] {
  const todayStr = istDateInput(now);
  const [y, m, d] = todayStr.split('-').map(Number);
  const baseUtcMidnight = Date.UTC(y!, m! - 1, d!);
  const options: IstDateOption[] = [];
  for (let i = 0; i <= VISIT_MAX_ADVANCE_DAYS; i++) {
    const wall = new Date(baseUtcMidnight + i * DAY_MS);
    const value = wall.toISOString().slice(0, 10);
    const shortDate = `${wall.getUTCDate()} ${MONTHS[wall.getUTCMonth()]}`;
    const label =
      i === 0
        ? `Today, ${shortDate}`
        : i === 1
          ? `Tomorrow, ${shortDate}`
          : `${WEEKDAYS[wall.getUTCDay()]}, ${shortDate}`;
    options.push({ value, label });
  }
  return options;
}

/** Quick IST time presets (every hour from 08:00 to 21:00; any 00:00–23:59 time can also be entered). */
export const IST_QUICK_TIMES: readonly { value: string; label: string }[] = [
  { value: '09:00', label: '9:00 am' },
  { value: '10:00', label: '10:00 am' },
  { value: '11:00', label: '11:00 am' },
  { value: '12:00', label: '12:00 pm' },
  { value: '14:00', label: '2:00 pm' },
  { value: '16:00', label: '4:00 pm' },
  { value: '17:00', label: '5:00 pm' },
  { value: '18:00', label: '6:00 pm' },
  { value: '19:00', label: '7:00 pm' },
  { value: '20:00', label: '8:00 pm' },
];

/** Formats `HH:MM` (24h) as `h:mm am/pm IST` without using the device's local timezone. */
export function formatIstClockLabel(time: string): string {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!m) return 'Choose time';
  const h = Number(m[1]);
  const min = m[2];
  return `${h % 12 || 12}:${min} ${h < 12 ? 'am' : 'pm'} IST`;
}

/** Next rounded IST date + time (at least 60 minutes ahead) for convenient default selection. */
export function defaultIstDateAndTime(now: number = Date.now()): { date: string; time: string } {
  const target = now + 60 * 60_000;
  const ist = new Date(target + IST_OFFSET_MS);
  const mins = ist.getUTCMinutes();
  const roundedMs = target + ((30 - (mins % 30)) % 30) * 60_000;
  const roundedIst = new Date(roundedMs + IST_OFFSET_MS);
  return {
    date: roundedIst.toISOString().slice(0, 10),
    time: roundedIst.toISOString().slice(11, 16),
  };
}

/** Reads an IST date and time the way the API will judge it. The server still decides. */
export function checkVisitTime(
  date: string,
  time: string,
  now: number = Date.now(),
): VisitTimeCheck {
  if (!date || !time)
    return {
      instant: null,
      ...(date ? {} : { dateError: 'Choose a date.' }),
      ...(time ? {} : { timeError: 'Choose a time.' }),
    };
  const instant = istToInstant(date, time);
  if (instant === null) return { instant, dateError: 'Enter a valid date and time.' };
  const problem = visitTimeProblem(instant, now);
  if (problem === 'past')
    return { instant: null, timeError: 'Choose a time in the future (India Standard Time).' };
  if (problem === 'too_far')
    return {
      instant: null,
      dateError: `Choose a time within the next ${VISIT_MAX_ADVANCE_DAYS} days.`,
    };
  return { instant };
}

export function visitTextError(value: string): string | undefined {
  return visitTextLength(value) > VISIT_TEXT_LIMIT
    ? `Use at most ${VISIT_TEXT_LIMIT} characters.`
    : undefined;
}

export function visitTextCount(value: string): string {
  return `${visitTextLength(value)} / ${VISIT_TEXT_LIMIT} characters`;
}

/** The current time, refreshed often enough to notice when a visit becomes due. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}
