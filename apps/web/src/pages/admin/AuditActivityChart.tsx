import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useElementWidth } from '../../hooks/use-element-width';
import type { AuditSeries, AuditSummary } from '../../lib/admin-overview-api';
import { bucketTick, bucketTitle, bucketTotal } from '../../lib/audit-range';
import { axisTicks, smoothPath } from '../../lib/chart';
import { cn } from '../../lib/utils';

const SERIES: { name: AuditSeries; label: string; color: string }[] = [
  { name: 'security', label: 'Security', color: 'var(--chart-security)' },
  { name: 'moderation', label: 'Moderation', color: 'var(--chart-moderation)' },
  { name: 'system', label: 'System', color: 'var(--chart-system)' },
];
const TOP = 10;
const BOTTOM = 28;
const RIGHT = 16;
const TOOLTIP = 200;
const count = (value: number) => value.toLocaleString('en-IN');

function Table({ summary }: { summary: AuditSummary }) {
  return (
    <div
      className="max-h-[232px] overflow-auto"
      tabIndex={0}
      role="region"
      aria-label="Event table"
    >
      <table className="w-full border-collapse text-left text-xs leading-5 text-console-ink tabular-nums">
        <thead className="sticky top-0 bg-surface text-console-muted">
          <tr>
            <th className="py-1.5 pr-3 font-medium">Time (IST)</th>
            {[...SERIES.map(({ label }) => label), 'Total'].map((label) => (
              <th key={label} className="py-1.5 pl-3 text-right font-medium">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {summary.buckets.map((bucket) => (
            <tr key={bucket.start} className="border-t border-console-line">
              <th scope="row" className="py-1.5 pr-3 font-normal">
                {bucketTitle(bucket.start, summary.bucket)}
              </th>
              {SERIES.map(({ name }) => (
                <td key={name} className="py-1.5 pl-3 text-right">
                  {count(bucket[name])}
                </td>
              ))}
              <td className="py-1.5 pl-3 text-right font-semibold">{count(bucketTotal(bucket))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Plot({ summary, height }: { summary: AuditSummary; height: number }) {
  const id = useId();
  const [ref, width] = useElementWidth<HTMLDivElement>(640);
  const [active, setActive] = useState<number | null>(null);
  const { buckets, bucket: unit } = summary;
  const ticks = axisTicks(Math.max(...buckets.flatMap((b) => SERIES.map(({ name }) => b[name]))));
  const top = ticks.at(-1)!;
  const left = 14 + count(top).length * 7;
  const bottom = height - BOTTOM;
  const plot = Math.max(1, width - left - RIGHT);
  const x = (i: number) =>
    buckets.length === 1 ? left + plot / 2 : left + (i * plot) / (buckets.length - 1);
  const y = (value: number) => bottom - (value / top) * (bottom - TOP);
  const many = unit === 'day' && buckets.length > 8;
  // As many dates as fit, counted from the newest one.
  const every = Math.max(1, Math.ceil((buckets.length * 66) / plot));
  const last = buckets.length - 1;
  const shown = active === null ? null : buckets[Math.min(active, last)];
  const at = Math.min(active ?? 0, last);

  const nearest = (event: PointerEvent<HTMLDivElement>) => {
    const position = event.clientX - event.currentTarget.getBoundingClientRect().left - left;
    setActive(Math.max(0, Math.min(last, Math.round((position / plot) * last))));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const next = {
      ArrowLeft: Math.max(0, (active ?? buckets.length) - 1),
      ArrowRight: Math.min(last, (active ?? -1) + 1),
      Home: 0,
      End: last,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      setActive(next);
    } else if (event.key === 'Escape') setActive(null);
  };

  return (
    <div
      ref={ref}
      role="group"
      tabIndex={0}
      aria-label="Event chart. Use the left and right arrow keys to read each point."
      onPointerMove={nearest}
      onPointerDown={nearest}
      onPointerLeave={(event) => event.pointerType === 'mouse' && setActive(null)}
      onBlur={() => setActive(null)}
      onKeyDown={onKeyDown}
      className="relative rounded-lg"
      style={{ height }}
    >
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${width} ${height}`}
        className="absolute inset-0 h-full! w-full!"
      >
        <defs>
          {SERIES.map(({ name, color }) => (
            <linearGradient key={name} id={`${id}-${name}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity={0.3} />
              <stop offset="1" stopColor={color} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={left}
              x2={width - RIGHT}
              y1={y(tick)}
              y2={y(tick)}
              stroke="var(--console-line)"
              strokeDasharray={tick === 0 ? undefined : '4 4'}
            />
            <text
              x={left - 8}
              y={y(tick) + 4}
              textAnchor="end"
              fontSize={11}
              fill="var(--console-muted)"
            >
              {count(tick)}
            </text>
          </g>
        ))}
        {buckets.map(
          (bucket, i) =>
            (last - i) % every === 0 && (
              <text
                key={bucket.start}
                x={x(i)}
                y={height - 8}
                textAnchor={
                  i === last && buckets.length > 1
                    ? 'end'
                    : i === 0 && last > 0
                      ? 'start'
                      : 'middle'
                }
                fontSize={11}
                fill="var(--console-muted)"
              >
                {bucketTick(bucket.start, unit, many)}
              </text>
            ),
        )}
        {shown && (
          <line x1={x(at)} x2={x(at)} y1={TOP} y2={bottom} stroke="#a9a4c4" strokeWidth={1} />
        )}
        {[...SERIES].reverse().map(({ name, color }) => {
          const points = buckets.map((bucket, i) => ({ x: x(i), y: y(bucket[name]) }));
          const line = smoothPath(points);
          return (
            <g key={name}>
              <path
                d={`${line}L${x(last)},${bottom}L${x(0)},${bottom}Z`}
                fill={`url(#${id}-${name})`}
              />
              <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" />
              {points.map(
                (point, i) =>
                  (buckets.length <= 14 || i === active) && (
                    <circle
                      key={i}
                      cx={point.x}
                      cy={point.y}
                      r={i === active ? 5 : 4}
                      fill={color}
                      stroke="#fff"
                      strokeWidth={2}
                    />
                  ),
              )}
            </g>
          );
        })}
      </svg>
      {/* The same reading for a screen reader, when the arrow keys move the point. */}
      <div aria-live="polite">
        {shown && (
          <div
            data-testid="chart-tooltip"
            className="pointer-events-none absolute top-2 z-10 rounded-xl border border-white bg-white/90 p-3 text-xs leading-5 text-console-ink shadow-pop ring-1 ring-console-line backdrop-blur-md"
            style={{
              width: TOOLTIP,
              // Beside the line, on the side that has room.
              left: Math.max(0, x(at) + 12 + TOOLTIP <= width ? x(at) + 12 : x(at) - 12 - TOOLTIP),
            }}
          >
            <p className="m-0 font-semibold">{bucketTitle(shown.start, unit)}</p>
            {SERIES.map(({ name, label, color }) => (
              <p key={name} className="m-0 flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full"
                  style={{ background: color }}
                />
                <span className="flex-1 text-console-muted">{label}</span>
                <span className="font-semibold tabular-nums">{count(shown[name])}</span>
              </p>
            ))}
            <p className="m-0 mt-1.5 flex justify-between border-t border-console-line pt-1.5">
              <span className="text-console-muted">Total</span>
              <span className="font-semibold tabular-nums">{count(bucketTotal(shown))}</span>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export function AuditActivityChart({
  summary,
  period,
  title = 'Event Activity Over Time',
  emptyHint = 'Choose a longer period above.',
  height = 232,
}: {
  summary: AuditSummary;
  period: string;
  title?: string;
  emptyHint?: string;
  height?: number;
}) {
  const [table, setTable] = useState(false);
  return (
    <section
      aria-labelledby="audit-activity"
      className="min-w-0 rounded-2xl border border-console-line bg-surface p-4 shadow-card sm:p-5"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <h2
            id="audit-activity"
            className="font-sans text-base! leading-6! font-semibold text-console-ink"
          >
            {title}
          </h2>
          <p className="m-0 text-xs leading-4 text-console-muted">
            {summary.bucket === 'hour' ? 'Hourly' : 'Daily'} events by type, all actors · {period}{' '}
            (IST)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <ul aria-label="Event types" className="m-0 flex list-none gap-4 p-0">
            {SERIES.map(({ name, label, color }) => (
              <li
                key={name}
                className="inline-flex items-center gap-1.5 text-xs leading-4 text-console-muted"
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full"
                  style={{ background: color }}
                />
                {label}
              </li>
            ))}
          </ul>
          <button
            type="button"
            aria-pressed={table}
            onClick={() => setTable(!table)}
            className={cn(
              'min-h-7 rounded-full border border-console-line px-2.5 text-xs leading-4 font-medium text-console-ink transition-colors hover:border-[#cdc8e3] pointer-coarse:min-h-11',
              table && 'bg-console-tint text-console-accent-strong',
            )}
          >
            Table
          </button>
        </div>
      </div>
      {table ? (
        <Table summary={summary} />
      ) : summary.total === 0 ? (
        <div className="flex h-[232px] flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-console-line text-center">
          <p className="m-0 text-sm leading-5 font-medium text-console-ink">
            No events in this period
          </p>
          <p className="m-0 text-xs leading-4 text-console-muted">{emptyHint}</p>
        </div>
      ) : (
        <Plot key={summary.range_start} summary={summary} height={height} />
      )}
    </section>
  );
}
