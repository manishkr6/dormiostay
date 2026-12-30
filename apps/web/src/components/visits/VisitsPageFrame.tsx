import { RefreshCw } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { useAuth } from '../../lib/auth-store';
import type { VisitsSession } from '../../lib/visits-session';
import { cn } from '../../lib/utils';
import { PageHead } from '../seo/PageHead';
import { Button } from '../ui/button';
import { ErrorState } from '../ui/error-state';
import { Skeleton } from '../ui/skeleton';
import { visitCardId } from './visit-status';

interface VisitsRead {
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  data: unknown;
  error: unknown;
  refetch: () => unknown;
}

/** Heading, live region and the loading, refused, failed and stale states of both pages. */
export function VisitsPageFrame({
  title,
  intro,
  breadcrumb,
  wide = false,
  containerClassName,
  session,
  snapshot,
  query,
  incomplete,
  onRetryAccess = session.retryAccess,
  children,
}: {
  title: string;
  intro: string;
  breadcrumb?: ReactNode;
  wide?: boolean;
  containerClassName?: string;
  session: VisitsSession;
  snapshot: ReturnType<VisitsSession['getSnapshot']>;
  query: VisitsRead;
  incomplete: boolean;
  onRetryAccess?: () => void;
  children: ReactNode;
}) {
  const { refreshSession } = useAuth();
  const { refused, announcement, notices } = snapshot;

  // Re-check the session once after a refusal; only an explicit retry reads visits again.
  useEffect(() => {
    if (refused) void refreshSession();
  }, [refused, refreshSession]);

  // A settled card can move to another section, which drops keyboard focus to the page.
  const settledId = Object.keys(notices).at(-1);
  useEffect(() => {
    if (!announcement || !settledId || document.activeElement !== document.body) return;
    document.getElementById(visitCardId(settledId))?.focus({ preventScroll: true });
  }, [announcement, settledId]);

  return (
    <div
      className={cn(
        'space-y-5',
        containerClassName
          ? containerClassName
          : wide
            ? 'px-3.5 py-4 sm:px-6 sm:py-6 lg:px-0 lg:py-0'
            : 'mx-auto w-full max-w-3xl space-y-6 px-4 py-6 sm:px-0',
      )}
    >
      <p className="sr-only" role="status" aria-live="polite" aria-label="Visit updates">
        {announcement}
      </p>
      <PageHead title={title} description={intro} noIndex />
      <div className="space-y-1.5">
        {breadcrumb}
        <div className="flex items-center justify-between gap-2.5">
          <h1
            className={cn(
              'min-w-0 font-heading font-semibold text-[#231E5C]',
              wide
                ? 'text-[28px]! leading-9! lg:text-[34px]! lg:leading-[40px]!'
                : 'text-3xl font-bold text-primary-950',
            )}
          >
            {title}
          </h1>
          {!refused && query.data !== undefined && (
            <Button
              variant="secondary"
              className="min-h-[38px] shrink-0 rounded-xl border-[#DCD8EB] bg-white px-3 text-xs font-semibold text-[#231E5C] hover:border-[#C4B5FD] hover:bg-[#FAF9FF] sm:min-h-[42px] sm:px-4"
              loading={query.isFetching}
              onClick={() => void query.refetch()}
            >
              {!query.isFetching && (
                <RefreshCw aria-hidden="true" className="h-3.5 w-3.5 text-[#5B3FF6]" />
              )}
              <span>Refresh</span>
            </Button>
          )}
        </div>
        <p className="max-w-none text-sm text-[#475569]">{intro}</p>
      </div>
      {refused ? (
        <ErrorState
          title="Visits aren’t available for this account"
          description={refused.message}
          onRetry={onRetryAccess}
        />
      ) : query.data === undefined && query.isError ? (
        <ErrorState
          title="Your visits couldn’t load"
          description="Check your connection and try again. Nothing has changed."
          onRetry={() => void query.refetch()}
        />
      ) : query.data === undefined ? (
        <div className="space-y-3">
          <Skeleton label="Loading your visits" className="h-40 w-full rounded-2xl" />
          <Skeleton label="Loading more visits" className="h-40 w-full rounded-2xl" />
        </div>
      ) : (
        <>
          {(query.isError || incomplete) && (
            <p
              role="alert"
              className="rounded-xl border border-amber-300 bg-warning-bg px-3.5 py-2.5 text-sm text-warning-text"
            >
              {query.isError
                ? 'Couldn’t refresh your visits. Showing the last loaded information; phone numbers are hidden until a refresh succeeds.'
                : 'Some visits couldn’t be listed. Refresh to load them again.'}
            </p>
          )}
          {children}
        </>
      )}
    </div>
  );
}
