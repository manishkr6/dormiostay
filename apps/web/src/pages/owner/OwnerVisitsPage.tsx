import { useInfiniteQuery, useIsFetching, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { VISIT_MAX_OFFSET, type Visit } from '../../../../visits';
import { VisitCard } from '../../components/visits/VisitCard';
import { VisitsPageFrame } from '../../components/visits/VisitsPageFrame';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { Skeleton } from '../../components/ui/skeleton';
import { useAuth } from '../../lib/auth-store';
import type { UserResponse } from '../../lib/auth-api';
import { getMyProfileApi, profileAccessDenied } from '../../lib/profile-api';
import { useMediaQuery } from '../../lib/use-media-query';
import { useNow } from '../../lib/visit-form';
import { pendingVisitsQueryKey, visitHistoryQueryKey } from '../../lib/visits-api';
import { isApprovedOwner, ownerProfileQueryKey, useVisitsSession } from '../../lib/visits-session';

const PAGE_SIZE = 50;

export function OwnerVisitsPage() {
  const { user, status } = useAuth();
  if (status !== 'authenticated' || user?.role !== 'owner') return null;
  return <OwnerVisitsGate key={`${user.id}:${user.status}`} user={user} />;
}

/** Visits follow the dashboard rule: only an approved host sees and answers requests. */
function OwnerVisitsGate({ user }: { user: UserResponse }) {
  const [session] = useVisitsSession(user);
  const profile = useQuery({
    queryKey: ownerProfileQueryKey(user.id),
    queryFn: ({ signal }) => getMyProfileApi(signal),
    retry: false,
    networkMode: 'always',
    // A cached approval may be out of date: every visit to this page asks again.
    refetchOnMount: 'always',
  });
  const account = profile.data?.account;
  // A failed check hides the visits until approval can be read again; input is kept.
  const checked = profile.isSuccess && profile.isFetchedAfterMount;
  const approved = checked && user.status === 'active' && isApprovedOwner(profile.data, user.id);
  const approvalLost = (checked && !approved) || profileAccessDenied(profile.error);
  useEffect(() => {
    if (approvalLost) session.end();
  }, [approvalLost, session]);

  if (approved && !approvalLost) return <OwnerVisits user={user} />;
  if (profile.isPending || (profile.isSuccess && !checked))
    return <Skeleton label="Checking host approval" className="h-40 w-full rounded-2xl" />;
  if (profile.isError || account?.id !== user.id)
    return (
      <ErrorState title="Could not check host approval" onRetry={() => void profile.refetch()} />
    );
  return (
    <Card className="mx-auto my-6 max-w-3xl space-y-3 p-5">
      <h1 className="font-heading text-2xl font-bold text-primary-950">
        Host verification required
      </h1>
      <p className="text-sm text-muted">
        Only approved hosts can see and answer visit requests. Complete or check your host
        application first.
      </p>
      <Link
        to="/owner/application"
        className="inline-flex min-h-11 items-center rounded-full bg-primary-600 px-5 text-sm font-semibold text-white hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2"
      >
        Go to host application
      </Link>
    </Card>
  );
}

const time = (visit: Visit) => Date.parse(visit.effective_scheduled_datetime);

function OwnerVisits({ user }: { user: UserResponse }) {
  const [session, snapshot] = useVisitsSession(user);
  const now = useNow();
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const options = {
    enabled: snapshot.refused === null,
    retry: false,
    networkMode: 'always',
    refetchOnMount: 'always',
  } as const;
  // Every pending request is listed, however old; everything else loads page by page.
  const pendingQuery = useQuery({
    queryKey: pendingVisitsQueryKey(user.id),
    queryFn: ({ signal }) => session.scan('pending', signal),
    ...options,
  });
  const history = useInfiniteQuery({
    queryKey: visitHistoryQueryKey(user.id),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => session.readHistoryPage(pageParam, PAGE_SIZE, signal),
    getNextPageParam: (last, _pages, offset) => {
      const next = offset + PAGE_SIZE;
      return next < last.total && next <= VISIT_MAX_OFFSET ? next : undefined;
    },
    ...options,
  });

  const loaded = new Set([
    ...(pendingQuery.data?.ids ?? []),
    ...(history.data?.pages.flatMap((page) => page.ids) ?? []),
  ]);
  const visits = [...loaded].flatMap((id) => snapshot.known[id]?.visit ?? []);
  const pending = visits
    .filter((visit) => visit.status === 'pending')
    .sort((a, b) => time(a) - time(b));
  const others = visits
    .filter((visit) => visit.status !== 'pending')
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  const approving = useIsFetching({ queryKey: ownerProfileQueryKey(user.id) }) > 0;
  /** Reads visits only after approval was confirmed; otherwise the gate above takes over. */
  const whenApproved = (read: () => unknown) =>
    void session.confirmApproval().then(read, () => undefined);
  const incomplete = pendingQuery.data?.complete === false;
  const query = {
    isPending: pendingQuery.isPending || history.isPending,
    isError: pendingQuery.isError || history.isError,
    isFetching: approving || pendingQuery.isFetching || history.isFetching,
    data: pendingQuery.data && history.data,
    error: pendingQuery.error ?? history.error,
    refetch: () => whenApproved(() => Promise.all([pendingQuery.refetch(), history.refetch()])),
  };
  const card = (visit: Visit) => (
    <li key={visit.id}>
      <VisitCard
        visit={visit}
        write={snapshot.writes[visit.id]}
        draft={session.draft(visit.id)}
        notice={snapshot.notices[visit.id]}
        checking={snapshot.checking}
        session={session}
        now={now}
        isDesktop={isDesktop}
        contactConfirmed={!query.isError}
      />
    </li>
  );

  return (
    <VisitsPageFrame
      title="Visits"
      intro="Answer visit requests and keep agreed visits up to date. All times are in India Standard Time."
      snapshot={snapshot}
      session={session}
      query={query}
      incomplete={incomplete}
      onRetryAccess={() => whenApproved(session.retryAccess)}
    >
      {visits.length === 0 && !incomplete ? (
        <EmptyState
          title="No visit requests yet"
          description="Requests from students for your published stays appear here."
          action={
            <Link
              to="/owner/properties"
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary-600 px-5 text-sm font-semibold text-white hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2"
            >
              Manage properties
            </Link>
          }
        />
      ) : (
        <>
          <section aria-labelledby="pending-visits" className="space-y-3">
            <h2 id="pending-visits" className="font-heading text-xl font-semibold text-primary-900">
              Pending requests{incomplete ? '' : ` (${pending.length})`}
            </h2>
            {pending.length === 0 && incomplete ? null : pending.length === 0 ? (
              <p className="text-sm text-muted">You’ve answered every request.</p>
            ) : (
              <ul className="space-y-3">{pending.map(card)}</ul>
            )}
          </section>
          {(others.length > 0 || history.hasNextPage) && (
            <section aria-labelledby="other-visits" className="space-y-3">
              <h2 id="other-visits" className="font-heading text-xl font-semibold text-primary-900">
                Other visits
              </h2>
              <ul className="space-y-3">{others.map(card)}</ul>
              {history.hasNextPage && (
                <Button
                  variant="secondary"
                  className="min-h-11"
                  loading={history.isFetchingNextPage}
                  disabled={approving || history.isFetching}
                  onClick={() => whenApproved(history.fetchNextPage)}
                >
                  Load more visits
                </Button>
              )}
            </section>
          )}
        </>
      )}
    </VisitsPageFrame>
  );
}
