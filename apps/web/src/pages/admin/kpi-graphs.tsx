import type { ReactNode } from 'react';
import type { DailySubmissions } from '../../lib/admin-overview-api';
import { share } from '../../lib/chart';
import { cn } from '../../lib/utils';
import { Sparkline } from './Sparkline';

// The small graphs of the figures above an Admin queue. Each part carries `data-mark`, so that the
// card can name the part under the pointer.

/** One thing that can be pointed at in a graph. */
export interface Mark {
  label: string;
  count: number;
  /** What the share is a share of. */
  whole: number;
  dot: string;
}
export interface Graph {
  marks: Mark[];
  /** The mark that the keyboard starts from. */
  first?: number;
  draw: (active: number | null) => ReactNode;
}
const RING = 2 * Math.PI * 17;

/** One column for each status. A status without applications keeps a thin line. */
export function columns(marks: Mark[]): Graph {
  const peak = Math.max(1, ...marks.map((mark) => mark.count));
  return {
    marks,
    draw: (active) => (
      <span className="flex h-11 items-end gap-1.5">
        {marks.map((mark, i) => (
          <span key={i} data-mark={i} className="flex h-full w-3.5 items-end">
            <span
              className={cn(
                'w-full rounded-t-[4px]',
                mark.count === 0 ? 'bg-[#dcd9ea]' : mark.dot,
                active === i && 'brightness-90',
              )}
              style={{ height: `${Math.max(6, (mark.count / peak) * 100)}%` }}
            />
          </span>
        ))}
      </span>
    ),
  };
}

const DAY = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Kolkata',
});

/** A line through the counts of the marks, from left to right. */
export function line(marks: Mark[], first = 0): Graph {
  const values = marks.map((mark) => mark.count);
  const peak = Math.max(1, ...values);
  // The points lie from 4 to 92 on the 96 by 36 line. Each strip is centred on its point.
  const step = values.length > 1 ? 88 / (values.length - 1) : 88;
  const inset = `${((values.length > 1 ? 4 - step / 2 : 4) / 96) * 100}%`;
  return {
    marks,
    first,
    draw: (active) => (
      <span className="relative block">
        <Sparkline values={values} color="var(--chart-owner)" />
        <span className="absolute -inset-y-1.5 flex" style={{ left: inset, right: inset }}>
          {marks.map((_, i) => (
            <span key={i} data-mark={i} className="h-full flex-1" />
          ))}
        </span>
        {active !== null && values[active] !== undefined && (
          <span
            className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[var(--chart-owner)] shadow-sm"
            style={{
              left: `${((values.length === 1 ? 48 : 4 + active * step) / 96) * 100}%`,
              top: `${((32 - (values[active] / peak) * 28) / 36) * 100}%`,
            }}
          />
        )}
      </span>
    ),
  };
}

/** Many narrow bars, such as one for each hour. */
export function bars(marks: Mark[], first = 0): Graph {
  const peak = Math.max(1, ...marks.map((mark) => mark.count));
  return {
    marks,
    first,
    draw: (active) => (
      <span className="flex h-11 w-20 items-end min-[480px]:w-28">
        {marks.map((mark, i) => (
          <span key={i} data-mark={i} className="flex h-full min-w-0 flex-1 items-end px-[0.5px]">
            <span
              className={cn(
                'w-full rounded-t-[2px]',
                mark.count === 0 ? 'bg-[#dcd9ea]' : mark.dot,
                active === i && 'brightness-75',
              )}
              style={{ height: `${Math.max(6, (mark.count / peak) * 100)}%` }}
            />
          </span>
        ))}
      </span>
    ),
  };
}

/** Nothing happened: a calm flat line that still says what it is about. */
export function flat(mark: Mark): Graph {
  return {
    marks: [mark],
    draw: () => (
      <span data-mark={0} className="flex h-11 w-16 items-center min-[480px]:w-24">
        <span className={cn('h-0.5 w-full rounded-full', mark.dot)} />
      </span>
    ),
  };
}

/** A line of how many were submitted on each day. */
export function submissionLine(days: DailySubmissions[]): Graph {
  const whole = days.reduce((sum, day) => sum + day.count, 0);
  return line(
    days.map((day) => ({
      label: `Submitted ${DAY.format(new Date(day.start))}`,
      count: day.count,
      whole,
      dot: 'bg-[var(--chart-owner)]',
    })),
    days.length - 1,
  );
}

const RINGS = {
  emerald: {
    part: 'var(--console-ok)',
    rest: '#d6efe5',
    restActive: '#a7d8c5',
    text: 'text-emerald-900',
  },
  violet: { part: '#7c3aed', rest: '#e6defb', restActive: '#cbbcf5', text: 'text-violet-900' },
};
/** How much of the whole the first mark is; the second is the rest. */
export function ring(marks: [Mark, Mark], tone: keyof typeof RINGS = 'emerald'): Graph {
  const [{ count, whole }] = marks;
  const part = whole === 0 ? 0 : count / whole;
  const arc = { cx: 22, cy: 22, r: 17, fill: 'none', pointerEvents: 'stroke' } as const;
  return {
    marks,
    draw: (active) => (
      <span className="relative block h-12 w-12">
        <svg viewBox="0 0 44 44" className="h-12! w-12! -rotate-90">
          <circle
            {...arc}
            data-mark={whole === 0 ? 0 : 1}
            stroke={active === 1 ? RINGS[tone].restActive : RINGS[tone].rest}
            strokeWidth="6"
          />
          {part > 0 && (
            <circle
              {...arc}
              data-mark={0}
              stroke={RINGS[tone].part}
              strokeWidth={active === 0 ? 8 : 6}
              strokeLinecap={part < 1 ? 'round' : 'butt'}
              strokeDasharray={`${part * RING} ${RING}`}
            />
          )}
        </svg>
        <span
          data-mark={0}
          className={cn(
            'absolute inset-2.5 flex items-center justify-center rounded-full text-[10px] font-semibold tabular-nums',
            RINGS[tone].text,
          )}
        >
          {share(count, whole)}
        </span>
      </span>
    ),
  };
}

/** The parts of a whole, side by side. Parts without anything are left out. */
export function stackedBar(all: Mark[], nothing: string): Graph {
  const marks = all.filter((mark) => mark.count > 0);
  const empty = { label: nothing, count: 0, whole: 0, dot: 'bg-slate-400' };
  return {
    marks: marks.length > 0 ? marks : [empty],
    draw: (active) => (
      <span className="block w-16 min-[480px]:w-28">
        <span
          data-mark={marks.length > 0 ? undefined : 0}
          className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-[#e9e7f3]"
        >
          {marks.map((mark, i) => (
            <span
              key={i}
              data-mark={i}
              className={cn('h-full min-w-1.5', mark.dot, active === i && 'brightness-90')}
              style={{ width: `${(mark.count / mark.whole) * 100}%` }}
            />
          ))}
        </span>
      </span>
    ),
  };
}
