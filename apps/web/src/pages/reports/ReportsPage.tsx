import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHead } from '../../components/seo/PageHead';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { Skeleton } from '../../components/ui/skeleton';
import { useOptionalAuth } from '../../lib/auth-store';
import {
  formatReportTime,
  listOwnReports,
  REPORT_REASON_LABELS,
  REPORT_STATUS_LABELS,
  REPORT_STATUS_TONES,
} from '../../lib/reports-api';

const PAGE_SIZE = 20;

/** The caller's own reports and their status (T-32), shared by Tenants and Owners. */
export function ReportsPage() {
  const userId = useOptionalAuth()?.user?.id;
  return <OwnReports key={userId} userId={userId} />;
}

function OwnReports({ userId }: { userId: string | undefined }) {
  const [page, setPage] = useState(0);
  const query = useQuery({
    queryKey: ['reports', userId, page],
    queryFn: ({ signal }) => listOwnReports({ limit: PAGE_SIZE, offset: page * PAGE_SIZE }, signal),
    enabled: Boolean(userId),
    refetchOnMount: 'always',
  });
  const pages = Math.max(1, Math.ceil((query.data?.total ?? 0) / PAGE_SIZE));

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
      <PageHead
        title="My reports | DormioStay"
        description="The status of reports you have sent."
      />
      <div>
        <h1 className="font-heading text-2xl font-bold text-primary-900">My reports</h1>
        <p className="mt-1 text-sm text-muted">
          We review every report. For privacy, we don’t share what action was taken.
        </p>
      </div>

      {query.isError && !query.data ? (
        <ErrorState
          title="Couldn’t load your reports"
          description="Check your connection and try again."
          onRetry={() => void query.refetch()}
        />
      ) : !query.data ? (
        <div className="space-y-3">
          <Skeleton label="Loading your reports" className="h-24 w-full rounded-xl" />
          <Skeleton label="Loading more of your reports" className="h-24 w-full rounded-xl" />
        </div>
      ) : query.data.items.length === 0 && page === 0 ? (
        <EmptyState
          title="No reports yet"
          description="You can report a listing from its page, or a person from one of your visits."
          action={null}
        />
      ) : (
        <>
          <ul className="space-y-3">
            {query.data.items.map((report) => (
              <li key={report.id}>
                <Card className="space-y-1.5 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h2 className="min-w-0 font-heading text-base font-semibold break-words text-primary-900">
                      {report.target_label}
                    </h2>
                    <Badge tone={REPORT_STATUS_TONES[report.status]}>
                      {REPORT_STATUS_LABELS[report.status]}
                    </Badge>
                  </div>
                  <p className="text-sm text-ink">{REPORT_REASON_LABELS[report.reason]}</p>
                  <p className="text-xs text-muted">
                    Sent {formatReportTime(report.created_at)} · Updated{' '}
                    {formatReportTime(report.updated_at)}
                  </p>
                </Card>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <div className="flex items-center justify-between">
              <Button
                variant="secondary"
                disabled={page === 0}
                onClick={() => setPage((value) => value - 1)}
              >
                Previous
              </Button>
              <span className="text-xs text-muted">
                Page {page + 1} of {pages}
              </span>
              <Button
                variant="secondary"
                disabled={page + 1 >= pages}
                onClick={() => setPage((value) => value + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
