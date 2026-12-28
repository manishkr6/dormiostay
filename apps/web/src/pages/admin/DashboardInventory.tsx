import { House, Mail, MapPin, Users } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { AdminOverview } from '../../lib/admin-overview-api';
import { HUES } from '../../lib/console-colors';
import { cn } from '../../lib/utils';

const RADIUS = 52;
const LENGTH = 2 * Math.PI * RADIUS;
const GAP = 3;
const count = (value: number) => value.toLocaleString('en-IN');
const PILL =
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 text-xs leading-6 font-semibold whitespace-nowrap';
const QUICK_LINKS = [
  { to: '/admin/hosts', label: 'Hosts', icon: Users, color: HUES.blue.soft },
  { to: '/admin/properties', label: 'Listings', icon: House, color: HUES.amber.soft },
  { to: '/admin/locations', label: 'Locations', icon: MapPin, color: HUES.emerald.soft },
  {
    to: '/admin/email-status',
    label: 'Email status',
    icon: Mail,
    color: 'border-teal-200 bg-teal-100 text-teal-800',
  },
];

/** The figures stand beside it, so it is hidden from screen readers. */
function Gauge({ live, pending }: { live: number; pending: number }) {
  const id = useId();
  const total = live + pending;
  const arcs = [
    { value: live, before: 0, color: `url(#${id}-live)` },
    { value: pending, before: live, color: `url(#${id}-pending)` },
  ].filter(({ value }) => value > 0);
  return (
    <div aria-hidden="true" className="shrink-0">
      <div className="relative mx-auto h-36 w-36">
        <svg viewBox="0 0 144 144" className="h-full! w-full! -rotate-90">
          <defs>
            <linearGradient id={`${id}-live`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#4f6bf6" />
              <stop offset="1" stopColor="#8b3df5" />
            </linearGradient>
            <linearGradient id={`${id}-pending`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#f59e0b" />
              <stop offset="1" stopColor="#ea580c" />
            </linearGradient>
          </defs>
          <circle cx={72} cy={72} r={RADIUS} fill="none" stroke="#eceaf6" strokeWidth={20} />
          {arcs.map(({ value, before, color }) => {
            const arc = (value / total) * LENGTH;
            const drawn = arcs.length === 1 ? LENGTH : Math.max(1.5, arc - GAP);
            return (
              <circle
                key={color}
                cx={72}
                cy={72}
                r={RADIUS}
                fill="none"
                stroke={color}
                strokeWidth={20}
                strokeDasharray={`${drawn} ${LENGTH - drawn}`}
                strokeDashoffset={-(before / total) * LENGTH}
              />
            );
          })}
        </svg>
        <span className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[28px] leading-8 font-bold text-console-ink tabular-nums">
            {count(live)}
          </span>
          <span className="text-xs leading-4 text-console-muted">live stays</span>
        </span>
      </div>
      <p className="m-0 mt-2 flex justify-center gap-3 text-xs leading-4 text-console-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-violet-600" /> Live
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-amber-500" /> Pending
        </span>
      </p>
    </div>
  );
}

const LINK = 'text-inherit no-underline hover:underline';

function Figure({
  color,
  label,
  value,
  note,
  pill,
}: {
  color: string;
  label: ReactNode;
  value: number;
  note?: string;
  pill?: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex min-h-12 items-center gap-2 rounded-xl border bg-linear-to-r px-3 py-1.5',
        color,
      )}
    >
      <dt className="min-w-0 flex-1 text-[13px] leading-5 font-semibold">
        {label}
        {note && <span className="block text-xs leading-4 font-normal">{note}</span>}
      </dt>
      <dd className="m-0 flex items-center gap-2 text-xl leading-7 font-bold text-console-ink tabular-nums">
        {count(value)}
        {pill}
      </dd>
    </div>
  );
}

export function DashboardInventory({
  counts,
  week,
}: {
  counts: AdminOverview['counts'];
  week: string;
}) {
  const { live_listings: live, pending_listings: pending, visits_this_week: visits } = counts;
  return (
    <section
      aria-labelledby="stay-inventory"
      className="@container flex min-w-0 flex-col rounded-2xl border border-console-line bg-surface p-4 shadow-card sm:p-5"
    >
      <h2
        id="stay-inventory"
        className="font-sans text-base! leading-6! font-semibold text-console-ink"
      >
        Stay inventory & visits
      </h2>
      <p className="m-0 text-xs leading-4 text-console-muted">
        Current listings and scheduled visits
      </p>
      <div className="mt-4 flex flex-1 flex-col items-center gap-4 @sm:flex-row">
        <Gauge live={live} pending={pending} />
        <dl className="m-0 flex w-full min-w-0 flex-1 flex-col gap-2">
          <Figure
            color="border-violet-200 from-violet-50 to-white text-violet-900"
            label={
              <Link to="/admin/properties?status=approved" className={LINK}>
                Live listings
              </Link>
            }
            value={live}
            pill={live > 0 && <span className={cn(PILL, HUES.emerald.soft)}>Live</span>}
          />
          <Figure
            color="border-amber-200 from-amber-50 to-white text-amber-900"
            label={
              <Link to="/admin/properties?status=pending_review" className={LINK}>
                Pending listings
              </Link>
            }
            value={pending}
            pill={
              <span className={cn(PILL, pending > 0 ? HUES.amber.soft : HUES.emerald.soft)}>
                {pending > 0 ? 'Review' : 'Clear'}
              </span>
            }
          />
          {/* No link: there is no Admin page that lists visits. */}
          <Figure
            color="border-teal-200 from-teal-50 to-white text-teal-900"
            label="Visits this week"
            note="Accepted, confirmed or completed"
            value={visits}
          />
        </dl>
      </div>
      <p className="m-0 mt-3 max-w-none! text-xs leading-4 text-console-muted">
        Live means visible to students now. The Approved queue can be longer: it also includes
        listings whose owner is suspended or not approved. Visits are those scheduled {week}.
      </p>
      <ul aria-label="Quick links" className="m-0 mt-3 flex list-none flex-wrap gap-2 p-0">
        {QUICK_LINKS.map(({ to, label, icon: Icon, color }) => (
          <li key={to}>
            <Link
              to={to}
              className={cn(
                PILL,
                'no-underline transition-shadow hover:shadow-md pointer-coarse:min-h-11',
                color,
              )}
            >
              <Icon aria-hidden="true" className="h-3.5 w-3.5" />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
