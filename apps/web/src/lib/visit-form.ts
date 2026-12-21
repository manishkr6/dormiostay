import { useEffect, useState } from 'react';
import {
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
