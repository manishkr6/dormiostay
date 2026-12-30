import { BedDouble, Bell, Building2, CalendarDays, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useOptionalNotifications } from '../../../lib/notifications-context';
import type {
  OwnerAnalyticsResponse,
  OwnerDashboardPropertyItem,
  OwnerListingCounts,
} from '../../../lib/owner-dashboard-api';
import { cn } from '../../../lib/utils';
import { monthlyChange, seriesPoints } from './overview-data';
import { PILL, TONES, type Tone } from './overview-styles';
import { BedBars, Sparkline } from './Sparkline';

const TEAL = '#10B981';
const AMBER = '#D97706';
const BLUE = '#3B82F6';
const MAX_BARS = 6;
const count = (value: number) => value.toLocaleString('en-IN');

const KPI_STYLE = {
  blue: {
    bar: 'from-[#3B82F6] via-[#6366F1] to-[#4F46E5]',
    wash: 'border-[#DBEAFE] bg-gradient-to-b from-[#F5F9FF] via-white to-white hover:border-[#93C5FD]',
    icon: 'bg-gradient-to-br from-[#3B82F6] to-[#4F46E5] shadow-[0_6px_14px_-6px_rgba(59,130,246,0.65)]',
  },
  amber: {
    bar: 'from-[#F59E0B] via-[#FB923C] to-[#D97706]',
    wash: 'border-[#FDE68A] bg-gradient-to-b from-[#FFFBF0] via-white to-white hover:border-[#FBBF24]',
    icon: 'bg-gradient-to-br from-[#F59E0B] to-[#D97706] shadow-[0_6px_14px_-6px_rgba(217,119,6,0.6)]',
  },
  emerald: {
    bar: 'from-[#10B981] via-[#14B8A6] to-[#0D9488]',
    wash: 'border-[#A7F3D0] bg-gradient-to-b from-[#F0FDF9] via-white to-white hover:border-[#34D399]',
    icon: 'bg-gradient-to-br from-[#10B981] to-[#0D9488] shadow-[0_6px_14px_-6px_rgba(16,185,129,0.6)]',
  },
  rose: {
    bar: 'from-[#F43F5E] via-[#EC4899] to-[#8B5CF6]',
    wash: 'border-[#FBCFE8] bg-gradient-to-b from-[#FFF5F9] via-white to-white hover:border-[#F472B6]',
    icon: 'bg-gradient-to-br from-[#F43F5E] to-[#EC4899] shadow-[0_6px_14px_-6px_rgba(244,63,94,0.55)]',
  },
} as const;

/** Change of the last 30 days against the 30 days before, always with what it measures. */
function Change({ value, noun }: { value: number | null; noun: string }) {
  if (value === null) return null;
  return (
    <span
      title={`${noun}: last 30 days compared with the 30 days before`}
      className={cn(
        'whitespace-nowrap text-[11.5px] font-semibold tabular-nums',
        value > 0 ? 'text-[#047857]' : value < 0 ? 'text-[#B42318]' : 'text-[#64748B]',
      )}
    >
      {value > 0 ? '+' : value < 0 ? '−' : ''}
      {Math.abs(value)}% {noun}
    </span>
  );
}

function Kpi({
  to,
  icon: Icon,
  accent,
  pill,
  pillTone,
  label,
  change,
  value,
  visual,
  children,
}: {
  to: string;
  icon: LucideIcon;
  accent: keyof typeof KPI_STYLE;
  pill: string;
  pillTone: Tone;
  label: string;
  change?: ReactNode;
  value: string;
  visual?: ReactNode;
  children: ReactNode;
}) {
  const style = KPI_STYLE[accent];
  return (
    <Link
      to={to}
      className={cn(
        'group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border p-3.5 pt-4 shadow-[0_1px_3px_rgba(35,30,92,0.05),0_14px_34px_-18px_rgba(35,30,92,0.14)] transition-[border-color,box-shadow,translate] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] motion-safe:hover:-translate-y-0.5 sm:p-4 sm:pt-4.5',
        style.wash,
      )}
    >
      <span
        aria-hidden="true"
        className={cn('absolute inset-x-0 top-0 h-1 bg-gradient-to-r', style.bar)}
      />
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-[13px] font-semibold leading-5 text-[#1E1B4B]">{label}</span>
          {change ? <span className="mt-0.5 block">{change}</span> : null}
        </span>
        <span
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white transition-transform duration-200 motion-safe:group-hover:scale-105',
            style.icon,
          )}
        >
          <Icon className="h-4.5 w-4.5" aria-hidden="true" />
        </span>
      </span>
      <span className="mt-auto flex min-h-10 items-end justify-between gap-2 pt-2 sm:gap-3">
        <span className="font-heading text-[28px] font-bold leading-9 tabular-nums text-[#1E1B4B]">
          {value}
        </span>
        {visual}
      </span>
      <span className="mt-2 flex flex-col items-start gap-1 border-t border-[#F1EEF8]/80 pt-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2">
        <span className={cn(PILL, TONES[pillTone])}>{pill}</span>
        <span className="max-w-full wrap-anywhere text-[11.5px] leading-4 text-[#64748B]">
          {children}
        </span>
      </span>
    </Link>
  );
}

export function OverviewKpis({
  trend,
  listings,
  properties,
  pendingVisits,
  openBeds,
  totalBeds,
  rooms,
  stale,
}: {
  /** The 90-day analytics, whatever range the charts show. */
  trend: OwnerAnalyticsResponse | undefined;
  listings: OwnerListingCounts;
  properties: OwnerDashboardPropertyItem[];
  pendingVisits: number;
  openBeds: number;
  totalBeds: number;
  rooms: number;
  stale: boolean;
}) {
  const inbox = useOptionalNotifications();
  const unread = inbox?.unreadCount ?? 0;
  const latest = inbox?.items.find((item) => item.read_at === null);
  // A failed first load must not look like an empty inbox.
  const alertsUnknown = Boolean(inbox?.error) && unread === 0 && inbox?.items.length === 0;
  const points = trend ? seriesPoints(trend) : [];
  const bars = properties
    .filter((prop) => prop.total_beds > 0)
    .sort((a, b) => b.total_beds - a.total_beds)
    .slice(0, MAX_BARS)
    .map((prop) => ({
      id: prop.id,
      name: prop.name,
      total: prop.total_beds,
      open: Math.max(0, Math.min(prop.total_beds, prop.available_beds)),
    }));
  const rest =
    listings.pending_review > 0
      ? `${count(listings.pending_review)} in review`
      : listings.draft > 0
        ? `${count(listings.draft)} ${listings.draft === 1 ? 'draft' : 'drafts'}`
        : `${count(listings.total)} total`;

  return (
    <section
      aria-label="Dashboard statistics"
      className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
    >
      <Kpi
        to="/owner/properties"
        icon={Building2}
        accent="blue"
        pill="Live"
        pillTone="emerald"
        label="Active listings"
        change={<Change value={monthlyChange(trend, 'views')} noun="views" />}
        value={count(listings.approved)}
        visual={<Sparkline points={points} field="views" noun="views" color={BLUE} />}
      >
        {count(listings.approved)} live · {rest}
      </Kpi>
      <Kpi
        to="/owner/visits"
        icon={CalendarDays}
        accent="amber"
        pill={pendingVisits > 0 ? 'Action needed' : 'All clear'}
        pillTone={pendingVisits > 0 ? 'amber' : 'emerald'}
        label="Pending visits"
        change={<Change value={monthlyChange(trend, 'visits')} noun="requests" />}
        value={count(pendingVisits)}
        visual={<Sparkline points={points} field="visits" noun="visit requests" color={AMBER} />}
      >
        {pendingVisits > 0 ? 'Awaiting response' : 'No requests waiting'}
      </Kpi>
      <Kpi
        to="/owner/availability"
        icon={BedDouble}
        accent="emerald"
        pill={stale ? 'Needs check' : 'Current'}
        pillTone={stale ? 'amber' : 'emerald'}
        label="Open beds"
        change={
          totalBeds > 0 && (
            <span className="whitespace-nowrap text-[11.5px] font-semibold tabular-nums text-[#475569]">
              of {count(totalBeds)}
            </span>
          )
        }
        value={count(openBeds)}
        visual={<BedBars items={bars} color={TEAL} />}
      >
        Across {count(rooms)} {rooms === 1 ? 'room' : 'rooms'}
      </Kpi>
      <Kpi
        to="/owner/notifications"
        icon={Bell}
        accent="rose"
        pill="View"
        pillTone="violet"
        label="Unread alerts"
        value={alertsUnknown ? '—' : count(unread)}
      >
        {alertsUnknown
          ? 'Couldn’t load alerts'
          : unread === 0
            ? 'You’re all caught up'
            : (latest?.title ?? 'Waiting in your inbox')}
      </Kpi>
    </section>
  );
}
