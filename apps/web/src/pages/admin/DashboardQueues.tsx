import { ArrowRight, Flag, House, MailCheck, UserCheck, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { TONE_PILLS } from '../../layouts/admin/nav';
import { outboxHealth, outboxHue, type ConsoleTone } from '../../lib/admin-console';
import type { AdminOverview } from '../../lib/admin-overview-api';
import { share } from '../../lib/chart';
import type { Hue } from '../../lib/console-colors';
import type { EmailDeliverySummary } from '../../lib/email-status-api';
import { cn } from '../../lib/utils';
import { BentoCard, IconTile } from './console-parts';
import { Sparkline } from './Sparkline';

const count = (value: number) => value.toLocaleString('en-IN');

/** How much of all the waiting work is in this queue. An empty queue is an empty ring. */
function ShareRing({ value, total }: { value: number; total: number }) {
  const length = 2 * Math.PI * 15;
  const part = total === 0 ? 0 : (value / total) * length;
  return (
    <span aria-hidden="true" className="relative inline-flex h-10 w-10 shrink-0">
      <svg viewBox="0 0 36 36" className="h-full! w-full! -rotate-90">
        <circle cx={18} cy={18} r={15} fill="none" stroke="#dbeafe" strokeWidth={3.5} />
        {value > 0 && (
          <circle
            cx={18}
            cy={18}
            r={15}
            fill="none"
            stroke="#2563eb"
            strokeWidth={3.5}
            strokeDasharray={`${part} ${length}`}
          />
        )}
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold text-blue-900 tabular-nums">
        {share(value, total)}
      </span>
    </span>
  );
}

const MAX_BLOCKS = 8;
/** One block for each waiting item, up to eight. Nothing waiting is a flat line. */
function Blocks({ value, color }: { value: number; color: string }) {
  return (
    <span aria-hidden="true" className="flex h-9 items-end gap-1">
      {value === 0 ? (
        <span className={cn('h-0.5 w-20 rounded-full opacity-40', color)} />
      ) : (
        Array.from({ length: Math.min(value, MAX_BLOCKS) }, (_, i) => (
          <span key={i} className={cn('h-7 w-2 rounded-sm', color)} />
        ))
      )}
    </span>
  );
}

function QueueCard({
  hue,
  icon,
  label,
  value,
  note,
  pill,
  tone,
  pulse = false,
  action,
  to,
  strong = false,
  children,
}: {
  hue: Hue;
  icon: LucideIcon;
  label: string;
  value: number;
  note: string;
  pill: string;
  tone: ConsoleTone;
  pulse?: boolean;
  action: string;
  to: string;
  /** Work waits here: the card is raised and its button is filled. */
  strong?: boolean;
  children: ReactNode;
}) {
  return (
    <BentoCard hue={hue} lifted={strong}>
      <div className="flex items-start justify-between gap-2">
        <h2 className="font-sans text-sm! leading-6! font-semibold text-console-ink">{label}</h2>
        <IconTile hue={hue} icon={icon} />
      </div>
      <div className="mt-1 flex items-end justify-between gap-3">
        <p className="m-0 text-[32px] leading-10 font-bold tracking-tight text-console-ink tabular-nums">
          {count(value)}
        </p>
        {children}
      </div>
      <p className="m-0 mt-1 mb-3 text-xs leading-4 text-console-muted">{note}</p>
      <div className="mt-auto flex items-center justify-between gap-2">
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-2.5 text-xs leading-6 font-semibold whitespace-nowrap',
            TONE_PILLS[tone],
          )}
        >
          {pulse && (
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-current motion-safe:animate-pulse"
            />
          )}
          {pill}
        </span>
        <Link
          to={to}
          aria-label={`${action}: ${label.toLowerCase()}`}
          className={cn(
            'inline-flex min-h-8 items-center gap-1 rounded-full border px-3 text-xs leading-4 font-semibold whitespace-nowrap no-underline shadow-sm transition active:translate-y-px pointer-coarse:min-h-11',
            strong && hue === 'amber'
              ? 'border-transparent bg-linear-to-r from-amber-700 to-orange-700 text-white hover:from-amber-800 hover:to-orange-800'
              : 'border-console-line bg-white text-console-ink hover:border-violet-300 hover:bg-violet-50',
          )}
        >
          {action}
          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
        </Link>
      </div>
    </BentoCard>
  );
}

const review = (value: number) => (value > 0 ? `${count(value)} to review` : 'Clear');

export function DashboardQueues({
  counts,
  email,
}: {
  counts: AdminOverview['counts'];
  email: EmailDeliverySummary | null | undefined;
}) {
  const { pending_hosts: hosts, pending_listings: listings, open_reports: reports } = counts;
  const total = hosts + listings + reports;
  const health = outboxHealth(email);
  const failed = email ? email.counts.failed : counts.failed_emails;
  return (
    <ul
      aria-label="Counts"
      className="m-0 grid list-none grid-cols-1 gap-3 p-0 min-[480px]:grid-cols-2 sm:gap-4 min-[1200px]:grid-cols-4"
    >
      <QueueCard
        hue="blue"
        icon={UserCheck}
        label="Pending hosts"
        value={hosts}
        note={`${share(hosts, total)} of all items to review`}
        pill={review(hosts)}
        tone={hosts > 0 ? 'info' : 'ok'}
        action="Open"
        to="/admin/hosts?status=submitted"
      >
        <ShareRing value={hosts} total={total} />
      </QueueCard>
      <QueueCard
        hue="amber"
        icon={House}
        label="Pending listings"
        value={listings}
        note="Submitted, waiting for a decision"
        pill={review(listings)}
        tone={listings > 0 ? 'warn' : 'ok'}
        pulse={listings > 0}
        strong={listings > 0}
        action={listings > 0 ? 'Review now' : 'Open'}
        to="/admin/properties?status=pending_review"
      >
        <Blocks value={listings} color="bg-linear-to-t from-amber-400 to-orange-500" />
      </QueueCard>
      <QueueCard
        hue="rose"
        icon={Flag}
        label="Open reports"
        value={reports}
        note="Pending, investigating or action required"
        pill={review(reports)}
        tone={reports > 0 ? 'error' : 'ok'}
        action="Open"
        to="/admin/reports?status=open"
      >
        <Blocks value={reports} color="bg-rose-500" />
      </QueueCard>
      <QueueCard
        hue={email ? outboxHue(email) : failed > 0 ? 'rose' : 'slate'}
        icon={MailCheck}
        label="Failed emails"
        value={failed}
        note={email ? 'Line: emails sent, last 24h' : 'Send history is not available'}
        pill={failed > 0 ? `${count(failed)} failed` : health.label}
        tone={failed > 0 ? 'error' : health.tone}
        strong={failed > 0}
        action="Status"
        to={failed > 0 ? '/admin/email-status?status=failed' : '/admin/email-status'}
      >
        {email && <Sparkline values={email.hourly_sends} color="var(--chart-system)" />}
      </QueueCard>
    </ul>
  );
}
