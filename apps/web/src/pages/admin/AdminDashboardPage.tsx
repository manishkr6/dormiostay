import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CalendarDays, CircleCheck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { PageHead } from '../../components/seo/PageHead';
import { ErrorState } from '../../components/ui/error-state';
import { Skeleton } from '../../components/ui/skeleton';
import { useNow } from '../../hooks/use-now';
import { useEmailSummary, useSessionCheck } from '../../lib/admin-console';
import {
  getAdminOverview,
  getAuditSummary,
  listAuditLog,
  type AdminOverview,
  type AuditLogItem,
  type AuditRange,
} from '../../lib/admin-overview-api';
import { ApiError } from '../../lib/api-client';
import { useOptionalAuth } from '../../lib/auth-store';
import { AuditActivityChart } from './AuditActivityChart';
import { AuditDrawer } from './AuditDrawer';
import { AuditRow } from './AuditRow';
import { GradientDot, LoadingRows, Problem } from './console-parts';
import { DashboardInventory } from './DashboardInventory';
import { DashboardQueues } from './DashboardQueues';

const WEEK: AuditRange = { window: '7d' };
const RECENT = 8;
const CONTROL =
  'inline-flex min-h-10 items-center gap-2 rounded-xl border px-3.5 text-[13px] leading-5 font-semibold whitespace-nowrap pointer-coarse:min-h-11';
const AUDIT_LINK =
  'border-violet-200 bg-violet-50 text-violet-800 no-underline transition-colors hover:bg-violet-100';

/** The API sends calendar days, so format them without shifting the time zone. */
function formatDay(day: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));
}

/** The queues with work, in the order of the cards. */
function waiting({ pending_hosts, pending_listings, open_reports }: AdminOverview['counts']) {
  return {
    total: pending_hosts + pending_listings + open_reports,
    first:
      pending_hosts > 0
        ? '/admin/hosts?status=submitted'
        : pending_listings > 0
          ? '/admin/properties?status=pending_review'
          : '/admin/reports?status=open',
  };
}

function RecentActivity({ adminId }: { adminId: string | undefined }) {
  const now = useNow();
  const [selected, setSelected] = useState<AuditLogItem | null>(null);
  const [lastOpened, setLastOpened] = useState<string | null>(null);
  // The entries of the overview carry no email address, so this reads the audit log itself.
  const audit = useQuery({
    queryKey: ['admin', adminId, 'audit', 'recent'],
    queryFn: ({ signal }) => listAuditLog({}, 0, signal, RECENT),
    enabled: Boolean(adminId),
    refetchOnMount: 'always',
  });
  const { error } = audit;
  useSessionCheck(error);
  const refused = error instanceof ApiError && (error.status === 401 || error.status === 403);
  const entries = refused ? undefined : audit.data?.items;
  return (
    <section
      aria-labelledby="recent-activity"
      className="@container overflow-hidden rounded-2xl border border-console-line bg-surface shadow-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
        <h2
          id="recent-activity"
          className="font-sans text-base! leading-6! font-semibold text-console-ink"
        >
          Recent activity
        </h2>
        <Link
          to="/admin/audit"
          className={`${AUDIT_LINK} inline-flex min-h-8 items-center gap-1 rounded-full border px-3 text-xs leading-4 font-semibold pointer-coarse:min-h-11`}
        >
          View audit log
          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
        </Link>
      </div>
      <div className="border-t border-console-line">
        {audit.isError && (
          <div className="p-3">
            <Problem
              title="Could not load recent activity."
              message={audit.error.message}
              onRetry={() => void audit.refetch()}
            />
          </div>
        )}
        {!entries ? (
          !audit.isError && <LoadingRows />
        ) : entries.length === 0 ? (
          <p className="m-0 px-5 py-6 text-sm text-console-muted">
            No activity has been recorded yet.
          </p>
        ) : (
          <ul
            aria-label="Recent audit entries"
            className="m-0 list-none divide-y divide-border p-0"
          >
            {entries.map((entry) => (
              <AuditRow
                key={entry.id}
                entry={entry}
                now={now}
                selected={!refused && selected?.id === entry.id}
                onOpen={() => {
                  setSelected(entry);
                  setLastOpened(entry.id);
                }}
              />
            ))}
          </ul>
        )}
      </div>
      <AuditDrawer
        entry={refused ? null : selected}
        onClose={() => setSelected(null)}
        onClosed={() =>
          (
            document.getElementById(`audit-${lastOpened}`) ??
            document.getElementById('main-content')
          )?.focus()
        }
      />
    </section>
  );
}

function ActivityOverview({ adminId }: { adminId: string | undefined }) {
  // The same key as the audit page, so both show the same numbers for these seven days.
  const summary = useQuery({
    queryKey: ['admin', adminId, 'audit-summary', WEEK],
    queryFn: ({ signal }) => getAuditSummary(WEEK, signal),
    enabled: Boolean(adminId),
    refetchOnMount: 'always',
  });
  useSessionCheck(summary.error);
  if (summary.isError)
    return (
      <Problem
        title="Could not load the activity."
        message={summary.error.message}
        onRetry={() => void summary.refetch()}
      />
    );
  if (!summary.data)
    return (
      <div
        aria-hidden="true"
        className="host-shimmer h-[364px] rounded-2xl border border-console-line"
      />
    );
  return (
    <AuditActivityChart
      summary={summary.data}
      period="Last 7 days"
      title="Activity overview"
      emptyHint="The audit log shows older events."
      height={284}
    />
  );
}

export function AdminDashboardPage() {
  const adminId = useOptionalAuth()?.user?.id;
  return <Dashboard key={adminId} adminId={adminId} />;
}

function Dashboard({ adminId }: { adminId: string | undefined }) {
  const overview = useQuery({
    queryKey: ['admin', adminId, 'overview'],
    queryFn: ({ signal }) => getAdminOverview(signal),
    enabled: Boolean(adminId),
    // Counts must be current when an Admin comes back from a queue.
    refetchOnMount: 'always',
  });
  const email = useEmailSummary();
  useSessionCheck(overview.error);
  const data = overview.isError ? undefined : overview.data;
  const week = data && `${formatDay(data.week_start)} – ${formatDay(data.week_end)} (IST)`;
  const queue = data && waiting(data.counts);

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-3 py-5 sm:gap-4 lg:py-6">
      <PageHead title="Admin dashboard" description="Admin overview." noIndex />
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className="font-heading text-[28px]! leading-9! font-bold tracking-tight text-console-ink sm:text-[32px]! sm:leading-10!">
            Dashboard
            <GradientDot />
          </h1>
          {queue && (
            <p className="m-0 mt-1 max-w-none! text-[13px] leading-5 text-console-muted">
              {queue.total === 0
                ? 'All queues clear'
                : `${queue.total.toLocaleString('en-IN')} ${queue.total === 1 ? 'item needs' : 'items need'} review`}{' '}
              · {week}
            </p>
          )}
        </div>
        {queue && (
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <p
              className={`${CONTROL} m-0 border-console-line bg-surface font-medium text-console-ink shadow-sm`}
            >
              <CalendarDays aria-hidden="true" className="h-4 w-4 text-violet-600" />
              <span className="sr-only">This week: </span>
              {week}
            </p>
            <Link to="/admin/audit" className={`${CONTROL} ${AUDIT_LINK}`}>
              Audit log
            </Link>
            {queue.total > 0 ? (
              <Link
                to={queue.first}
                className={`${CONTROL} border-transparent bg-linear-to-r from-violet-600 to-indigo-600 text-white no-underline shadow-md shadow-violet-500/25 transition hover:from-violet-700 hover:to-indigo-700 active:translate-y-px`}
              >
                Review pending ({queue.total.toLocaleString('en-IN')})
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            ) : (
              <p className={`${CONTROL} m-0 border-console-line bg-surface text-console-muted`}>
                <CircleCheck aria-hidden="true" className="h-4 w-4 text-emerald-600" />
                Nothing to review
              </p>
            )}
          </div>
        )}
      </div>

      {overview.isError ? (
        <ErrorState
          title="Could not load the dashboard"
          description={overview.error.message}
          onRetry={() => void overview.refetch()}
        />
      ) : !data || !week ? (
        <Skeleton label="Loading dashboard" className="h-64 w-full rounded-xl" />
      ) : (
        <>
          <DashboardQueues counts={data.counts} email={email.isError ? null : email.data} />
          <div className="grid gap-3 sm:gap-4 min-[1200px]:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
            <ActivityOverview adminId={adminId} />
            <DashboardInventory counts={data.counts} week={week} />
          </div>
          <RecentActivity adminId={adminId} />
        </>
      )}
    </div>
  );
}
