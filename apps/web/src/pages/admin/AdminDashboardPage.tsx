import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { PageHead } from '../../components/seo/PageHead';
import { Card } from '../../components/ui/card';
import { ErrorState } from '../../components/ui/error-state';
import { Skeleton } from '../../components/ui/skeleton';
import { auditLabel, getAdminOverview, type AdminOverview } from '../../lib/admin-overview-api';
import { ApiError } from '../../lib/api-client';
import { useOptionalAuth } from '../../lib/auth-store';
import { formatReportTime } from '../../lib/reports-api';

type CountName = keyof AdminOverview['counts'];
const QUEUES: { name: CountName; label: string; to: string; helper?: string }[] = [
  { name: 'pending_hosts', label: 'Pending hosts', to: '/admin/hosts?status=submitted' },
  {
    name: 'pending_listings',
    label: 'Pending listings',
    to: '/admin/properties?status=pending_review',
  },
  {
    name: 'open_reports',
    label: 'Open reports',
    to: '/admin/reports?status=open',
    helper: 'Pending, under investigation or action required.',
  },
  { name: 'failed_emails', label: 'Failed emails', to: '/admin/email-status?status=failed' },
  {
    name: 'live_listings',
    label: 'Live listings',
    to: '/admin/properties?status=approved',
    helper:
      'Visible to students now. The Approved queue can be longer: it also includes listings whose owner is suspended or not approved.',
  },
];

/** The API sends calendar days, so format them without shifting the time zone. */
function formatDay(day: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00Z`));
}

export function AdminDashboardPage() {
  const auth = useOptionalAuth();
  const adminId = auth?.user?.id;
  const refreshSession = auth?.refreshSession;
  const overview = useQuery({
    queryKey: ['admin', adminId, 'overview'],
    queryFn: ({ signal }) => getAdminOverview(signal),
    enabled: Boolean(adminId),
    // Counts must be current when an Admin comes back from a queue.
    refetchOnMount: 'always',
  });
  const { error } = overview;
  useEffect(() => {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403))
      void refreshSession?.();
  }, [error, refreshSession]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
      <PageHead title="Admin dashboard" description="Admin overview." noIndex />
      <div>
        <h1 className="font-heading text-2xl font-bold text-primary-900 sm:text-3xl">Dashboard</h1>
        <p className="mt-1 text-sm text-muted">What needs attention now.</p>
      </div>

      {overview.isError ? (
        <ErrorState
          title="Could not load the dashboard"
          description={overview.error.message}
          onRetry={() => void overview.refetch()}
        />
      ) : !overview.data ? (
        <Skeleton label="Loading dashboard" className="h-64 w-full rounded-xl" />
      ) : (
        <>
          <ul aria-label="Counts" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {QUEUES.map((queue) => (
              <li key={queue.name}>
                <Card className="h-full space-y-2 p-5">
                  <h2 className="text-sm font-semibold text-muted">{queue.label}</h2>
                  <p className="font-heading text-3xl font-bold text-primary-900">
                    {overview.data.counts[queue.name].toLocaleString('en-IN')}
                  </p>
                  {queue.helper && <p className="text-xs text-muted">{queue.helper}</p>}
                  <Link
                    to={queue.to}
                    className="text-link inline-flex min-h-11 items-center"
                    aria-label={`Open the ${queue.label.toLowerCase()} queue`}
                  >
                    Open queue
                  </Link>
                </Card>
              </li>
            ))}
            <li>
              <Card className="h-full space-y-2 p-5">
                <h2 className="text-sm font-semibold text-muted">Visits this week</h2>
                <p className="font-heading text-3xl font-bold text-primary-900">
                  {overview.data.counts.visits_this_week.toLocaleString('en-IN')}
                </p>
                <p className="text-xs text-muted">
                  Accepted, confirmed or completed, scheduled {formatDay(overview.data.week_start)}{' '}
                  – {formatDay(overview.data.week_end)} (IST).
                </p>
              </Card>
            </li>
          </ul>

          <section aria-labelledby="recent-activity" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                id="recent-activity"
                className="font-heading text-xl font-semibold text-primary-900"
              >
                Recent activity
              </h2>
              <Link to="/admin/audit" className="text-link inline-flex min-h-11 items-center">
                View audit log
              </Link>
            </div>
            {overview.data.recent_activity.length === 0 ? (
              <p className="text-sm text-muted">No activity has been recorded yet.</p>
            ) : (
              <Card className="p-0">
                <ul className="divide-y divide-border">
                  {overview.data.recent_activity.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-wrap justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm"
                    >
                      <span className="min-w-0 break-words text-ink">
                        <strong>{auditLabel(entry.action)}</strong> by{' '}
                        {entry.actor
                          ? `${entry.actor.display_name} (${entry.actor.role})`
                          : 'System'}
                      </span>
                      <time dateTime={entry.created_at} className="text-xs text-muted">
                        {formatReportTime(entry.created_at)}
                      </time>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </section>
        </>
      )}
    </div>
  );
}
