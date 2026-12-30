import { ArrowRight, CalendarCheck2, CircleSlash2, Hourglass, type LucideIcon } from 'lucide-react';
import type { VisitStatus } from '../../../../visits';
import { cn } from '../../lib/utils';

export type VisitCounts = Record<VisitStatus, number>;
export type VisitFilterTab = 'all' | 'pending' | 'upcoming' | 'closed';

/** `exact` is false while some visits are not counted yet; the number is then a lower limit. */
interface Tally {
  value: number;
  exact: boolean;
}

function Tile({
  icon: Icon,
  topBarClass,
  iconBadgeClass,
  trackClass,
  fillClass,
  sharePct,
  cardClass,
  valueClass,
  labelClass,
  hintClass,
  pillClass,
  pillLabel,
  ctaClass,
  ctaLabel,
  arrowClass,
  label,
  hint,
  tally,
  active,
  onSelect,
}: {
  icon: LucideIcon;
  topBarClass: string;
  iconBadgeClass: string;
  trackClass: string;
  fillClass: string;
  sharePct: number;
  cardClass: string;
  valueClass: string;
  labelClass: string;
  hintClass: string;
  pillClass: string;
  pillLabel: string;
  ctaClass: string;
  ctaLabel: string;
  arrowClass: string;
  label: string;
  hint: string;
  tally: Tally;
  active?: boolean;
  onSelect?: () => void;
}) {
  return (
    <div
      className={cn(
        'relative flex min-w-0 flex-col overflow-hidden rounded-2xl border p-4 pt-4.5 transition-all',
        cardClass,
        active && 'ring-2 ring-[#5B3FF6]/35',
      )}
    >
      <span
        aria-hidden="true"
        className={cn('absolute inset-x-0 top-0 h-1 bg-gradient-to-r', topBarClass)}
      />
      {/* Keep DOM order: label -> value -> hint so existing summary text checks stay exact. */}
      <dt className={cn('order-2 mt-2 text-sm font-bold leading-5', labelClass)}>{label}</dt>
      <dd className="order-1 flex min-h-9 items-center gap-2.5">
        <span
          aria-hidden="true"
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white shadow-sm',
            iconBadgeClass,
          )}
        >
          <Icon className="h-4 w-4" />
        </span>
        <span
          className={cn(
            'font-sans! text-[28px]! font-bold leading-8 tabular-nums tracking-tight',
            valueClass,
          )}
        >
          {tally.value.toLocaleString('en-IN')}
          {tally.exact ? '' : '+'}
        </span>
      </dd>
      <dd className={cn('order-3 mt-0.5 text-xs leading-4', hintClass)}>{hint}</dd>
      <dd
        aria-hidden="true"
        className={cn('order-3 mt-2.5 h-1.5 w-full overflow-hidden rounded-full', trackClass)}
      >
        <div
          className={cn('h-full rounded-full transition-[width] duration-500', fillClass)}
          style={{ width: `${Math.max(0, Math.min(100, sharePct))}%` }}
        />
      </dd>
      <div className="absolute right-4 top-5 flex shrink-0 items-center gap-1.5">
        <span
          aria-hidden="true"
          className={cn(
            'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
            pillClass,
          )}
        >
          {pillLabel}
        </span>
        {onSelect && (
          <button
            type="button"
            onClick={onSelect}
            aria-label={ctaLabel}
            className={cn(
              'hidden h-7 w-7 shrink-0 items-center justify-center rounded-full border bg-white/80 transition-colors hover:bg-white sm:inline-flex',
              arrowClass,
            )}
          >
            <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {onSelect && (
        <dd className="order-4 mt-3.5">
          <button
            type="button"
            onClick={onSelect}
            className={cn(
              'group inline-flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl border bg-white/90 px-3 text-xs font-semibold transition-all hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] lg:px-3.5',
              ctaClass,
            )}
          >
            <span className="truncate">{ctaLabel}</span>
            <ArrowRight
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5"
            />
          </button>
        </dd>
      )}
    </div>
  );
}

export function VisitSummary({
  counts,
  pendingExact,
  restExact,
  activeTab,
  onSelectTab,
}: {
  counts: VisitCounts;
  pendingExact: boolean;
  restExact: boolean;
  activeTab?: VisitFilterTab;
  onSelectTab?: (tab: VisitFilterTab) => void;
}) {
  const waiting = counts.reschedule_requested;
  const accepted = counts.accepted + counts.confirmed;
  const closed = counts.completed + counts.rejected + counts.cancelled + counts.no_show;
  const total = Math.max(1, counts.pending + accepted + closed);
  return (
    <div role="group" aria-label="Visit summary">
      <dl className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
        <Tile
          icon={Hourglass}
          topBarClass="from-[#F59E0B] via-[#FB923C] to-[#D97706]"
          iconBadgeClass="bg-gradient-to-br from-[#F59E0B] to-[#D97706]"
          trackClass="bg-[#FDE68A]/70"
          fillClass="bg-gradient-to-r from-[#F59E0B] to-[#D97706]"
          sharePct={(counts.pending / total) * 100}
          cardClass="border-[#FDE68A] bg-gradient-to-br from-[#FFFBEB] via-[#FFF8E6] to-[#FFF1D0] shadow-[0_4px_16px_-8px_rgba(217,119,6,0.18)]"
          valueClass="text-[#B45309]"
          labelClass="text-[#78350F]"
          hintClass="text-[#92400E]"
          pillClass="bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]"
          pillLabel={counts.pending > 0 ? 'Attention' : 'All clear'}
          ctaClass="border-[#FCD34D] text-[#92400E]"
          ctaLabel="View actionable requests"
          arrowClass="border-[#FCD34D] text-[#92400E]"
          label="Pending"
          hint={counts.pending > 0 ? 'Awaiting your reply' : 'All answered'}
          tally={{ value: counts.pending, exact: pendingExact }}
          active={activeTab === 'pending'}
          {...(onSelectTab ? { onSelect: () => onSelectTab('pending') } : {})}
        />
        <Tile
          icon={CalendarCheck2}
          topBarClass="from-[#10B981] via-[#14B8A6] to-[#0D9488]"
          iconBadgeClass="bg-gradient-to-br from-[#10B981] to-[#0D9488]"
          trackClass="bg-[#BBF7D0]/80"
          fillClass="bg-gradient-to-r from-[#10B981] to-[#0D9488]"
          sharePct={(accepted / total) * 100}
          cardClass="border-[#BBF7D0] bg-gradient-to-br from-[#F0FDF4] via-[#E6FBEB] to-[#DCFCE7] shadow-[0_4px_16px_-8px_rgba(22,163,74,0.14)]"
          valueClass="text-[#15803D]"
          labelClass="text-[#166534]"
          hintClass="text-[#15803D]"
          pillClass="bg-[#DCFCE7] text-[#166534] border border-[#BBF7D0]"
          pillLabel="Upcoming"
          ctaClass="border-[#86EFAC] text-[#15803D]"
          ctaLabel="View upcoming visits"
          arrowClass="border-[#86EFAC] text-[#15803D]"
          label="Accepted"
          hint={waiting > 0 ? `+${waiting} awaiting student` : 'Agreed visits'}
          tally={{ value: accepted, exact: restExact }}
          active={activeTab === 'upcoming'}
          {...(onSelectTab ? { onSelect: () => onSelectTab('upcoming') } : {})}
        />
        <Tile
          icon={CircleSlash2}
          topBarClass="from-[#6366F1] via-[#7C3AED] to-[#4F46E5]"
          iconBadgeClass="bg-gradient-to-br from-[#6366F1] to-[#7C3AED]"
          trackClass="bg-[#DDD6FE]/80"
          fillClass="bg-gradient-to-r from-[#6366F1] to-[#7C3AED]"
          sharePct={(closed / total) * 100}
          cardClass="border-[#DDD6FE] bg-gradient-to-br from-[#F5F3FF] via-[#EDE9FE] to-[#E0E7FF] shadow-[0_4px_16px_-8px_rgba(109,40,217,0.14)]"
          valueClass="text-[#4338CA]"
          labelClass="text-[#3730A3]"
          hintClass="text-[#4338CA]"
          pillClass="bg-[#EDE9FE] text-[#4338CA] border border-[#DDD6FE]"
          pillLabel="History"
          ctaClass="border-[#C7D2FE] text-[#4338CA]"
          ctaLabel="View history"
          arrowClass="border-[#C7D2FE] text-[#4338CA]"
          label="Closed / No-show"
          hint={`${counts.no_show} ${counts.no_show === 1 ? 'no-show' : 'no-shows'}`}
          tally={{ value: closed, exact: restExact }}
          active={activeTab === 'closed'}
          {...(onSelectTab ? { onSelect: () => onSelectTab('closed') } : {})}
        />
      </dl>
    </div>
  );
}
