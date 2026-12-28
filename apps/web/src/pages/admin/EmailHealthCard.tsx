import { useState } from 'react';
import { EMAIL_STATUSES, type EmailDeliverySummary } from '../../lib/email-status-api';
import { age, STATUS_LABELS } from '../../lib/email-status-format';
import { cn } from '../../lib/utils';
import { Dot } from './email-status-parts';
import { CARD, STATUS_COLORS } from './email-status-styles';

function Pipeline({ counts }: { counts: EmailDeliverySummary['counts'] }) {
  const present = EMAIL_STATUSES.filter((status) => counts[status] > 0);
  return (
    <div className="space-y-2 sm:space-y-3">
      {/* The legend below holds the same numbers as text. */}
      <div
        aria-hidden="true"
        className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-[#F3F0F8]"
      >
        {present.map((status) => (
          <span
            key={status}
            title={`${STATUS_LABELS[status]}: ${counts[status]}`}
            style={{ flexGrow: counts[status] }}
            className={cn('min-w-1.5 basis-0 rounded-sm', STATUS_COLORS[status])}
          />
        ))}
      </div>
      <ul aria-label="Emails by status" className="flex flex-wrap gap-x-3 gap-y-1 sm:gap-x-4">
        {EMAIL_STATUSES.map((status) => (
          <li
            key={status}
            className="inline-flex items-center gap-1.5 text-xs leading-4 text-muted"
          >
            <Dot className={STATUS_COLORS[status]} />
            {STATUS_LABELS[status]}{' '}
            <span className="font-medium text-[#1B1638] tabular-nums">{counts[status]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Metric({ label, value, dot }: { label: string; value: number; dot: string }) {
  return (
    <div className="flex items-baseline gap-2 sm:block">
      <dt className="inline-flex items-center gap-1.5 text-xs leading-4 text-muted">
        <Dot className={dot} />
        {label}
      </dt>
      <dd className="text-sm leading-5 sm:mt-1 sm:text-2xl sm:leading-8 font-semibold text-[#1B1638] tabular-nums">
        {value}
      </dd>
    </div>
  );
}

function HourlySends({ sends }: { sends: number[] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const peak = Math.max(...sends);
  const total = sends.reduce((sum, count) => sum + count, 0);
  const hoursAgo = hovered === null ? 0 : sends.length - 1 - hovered;
  return (
    <figure className="m-0">
      <figcaption className="flex justify-between gap-2 text-xs leading-4 text-muted">
        <span>Sends / hr</span>
        <span className="text-right tabular-nums">
          {hovered === null
            ? `Peak ${peak}`
            : `${sends[hovered]} · ${hoursAgo === 0 ? 'last hour' : `${hoursAgo}h earlier`}`}
        </span>
      </figcaption>
      <div
        role="img"
        aria-label={`${total} sends in the last 24 hours, at most ${peak} in one hour`}
        onPointerLeave={() => setHovered(null)}
        className="mt-2 flex h-8 items-stretch border-b border-[#EAE6F2]"
      >
        {sends.map((count, hour) => (
          <span
            key={hour}
            onPointerEnter={() => setHovered(hour)}
            className="flex flex-1 items-end px-px"
          >
            <span
              style={{ height: peak ? `${(count / peak) * 100}%` : 0 }}
              className={cn(
                'w-full rounded-t-[2px]',
                count > 0 && 'min-h-0.5',
                hovered === hour ? 'bg-[#43309F]' : 'bg-[#6D4AFF]',
              )}
            />
          </span>
        ))}
      </div>
    </figure>
  );
}

export function EmailHealthCard({ summary, now }: { summary: EmailDeliverySummary; now: number }) {
  const { counts, oldest_queued_at: oldest, stale_queued: stale } = summary;
  return (
    <section
      aria-label="Delivery health"
      className={cn(CARD, 'grid lg:grid-cols-[minmax(0,1fr)_280px]')}
    >
      <div className="space-y-2.5 px-4 py-3 sm:space-y-3 sm:p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="flex items-baseline gap-2">
            <span className="text-3xl leading-8 font-semibold sm:text-4xl sm:leading-10 tracking-tight text-[#1B1638] tabular-nums">
              {counts.queued}
            </span>
            <span className="text-sm leading-5 text-muted">
              {counts.queued === 1 ? 'Email queued' : 'Emails queued'}
            </span>
          </p>
          {counts.queued > 0 && oldest && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#EAE6F2] px-2 py-0.5 text-xs leading-4 text-[#1B1638] tabular-nums">
              <Dot className={STATUS_COLORS.queued} />
              Oldest waiting · {age(oldest, now)}
            </span>
          )}
        </div>
        <Pipeline counts={counts} />
        {stale > 0 && (
          <p className="max-w-none! text-xs leading-4 text-[#92400E]">
            {stale} {stale === 1 ? 'email has' : 'emails have'} waited more than 30 minutes. Check
            the staging email worker.
          </p>
        )}
      </div>
      <div className="space-y-3 border-t border-[#EAE6F2] px-4 py-2 sm:p-5 lg:border-t-0 lg:border-l">
        <dl className="flex justify-between gap-4 sm:grid sm:grid-cols-2">
          <Metric
            label="Delivered (24h)"
            value={summary.delivered_24h}
            dot={STATUS_COLORS.delivered}
          />
          <Metric label="Failed (24h)" value={summary.failed_24h} dot={STATUS_COLORS.failed} />
        </dl>
        {/* On a phone this would push the first emails off the screen. */}
        <div className="hidden sm:block">
          <HourlySends sends={summary.hourly_sends} />
        </div>
      </div>
    </section>
  );
}
