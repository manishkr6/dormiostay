import { useInfiniteQuery, useIsFetching, useQuery } from '@tanstack/react-query';
import { BarChart3, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  formatVisitTime,
  istDateInput,
  VISIT_MAX_OFFSET,
  VISIT_STATUSES,
  type Visit,
  type VisitStatus,
} from '../../../../visits';
import { VisitCard } from '../../components/visits/VisitCard';
import { VisitInsights } from '../../components/visits/VisitInsights';
import { VisitRail, VisitRailRow } from '../../components/visits/VisitRail';
import { type VisitCounts, type VisitFilterTab } from '../../components/visits/VisitSummary';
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
import {
  countVisits,
  pendingVisitsQueryKey,
  visitCountsQueryKey,
  visitHistoryQueryKey,
} from '../../lib/visits-api';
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
// Pending requests are always listed in full, so they are never counted separately.
const ANSWERED = VISIT_STATUSES.filter((status) => status !== 'pending');
const SCHEDULED: readonly VisitStatus[] = ['reschedule_requested', 'accepted', 'confirmed'];

/** "Today · Wed, 30 Dec", in India time. */
function dayLabel(visit: Visit, now: number): string {
  const date = formatVisitTime(visit.effective_scheduled_datetime, now)
    .split(', ')
    .slice(0, 2)
    .join(', ');
  const day = istDateInput(time(visit));
  if (day === istDateInput(now)) return `Today · ${date}`;
  return day === istDateInput(now + 86_400_000) ? `Tomorrow · ${date}` : date;
}

/** Visits sorted by time, as one group for each day in India. */
function byDay(visits: Visit[]): Visit[][] {
  const days = new Map<string, Visit[]>();
  for (const visit of visits) {
    const day = istDateInput(time(visit));
    days.set(day, [...(days.get(day) ?? []), visit]);
  }
  return [...days.values()];
}

function OwnerVisits({ user }: { user: UserResponse }) {
  const [session, snapshot] = useVisitsSession(user);
  const [activeTab, setActiveTab] = useState<VisitFilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);
  const [showInsights, setShowInsights] = useState(true);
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
  const allVisits = [...loaded].flatMap((id) => snapshot.known[id]?.visit ?? []);
  const q = searchQuery.trim().toLowerCase();
  const visits = allVisits.filter((visit) => {
    if (selectedPropertyId && visit.property_id !== selectedPropertyId) return false;
    if (!q) return true;
    return [visit.tenant_name ?? '', visit.property_name ?? '', visit.room_sharing_type ?? ''].some(
      (val) => val.toLowerCase().includes(q),
    );
  });
  const pending = visits
    .filter((visit) => visit.status === 'pending')
    .sort((a, b) => time(a) - time(b));
  const scheduled = visits
    .filter((visit) => SCHEDULED.includes(visit.status))
    .sort((a, b) => time(a) - time(b));
  const closed = visits
    .filter((visit) => visit.status !== 'pending' && !SCHEDULED.includes(visit.status))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  // The loaded visits are counted here. Only when some are not loaded is the server asked.
  const partial = history.hasNextPage;
  const totals = useQuery({
    queryKey: visitCountsQueryKey(user.id),
    queryFn: ({ signal }) => countVisits(session.viewer, ANSWERED, signal),
    ...options,
    enabled: options.enabled && partial,
  });
  const seen = Object.fromEntries(
    VISIT_STATUSES.map((status) => [status, allVisits.filter((v) => v.status === status).length]),
  ) as VisitCounts;
  const counted = partial && !totals.isError ? totals.data : undefined;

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
    refetch: () =>
      whenApproved(() =>
        Promise.all([
          pendingQuery.refetch(),
          history.refetch(),
          ...(partial ? [totals.refetch()] : []),
        ]),
      ),
  };
  const card = (visit: Visit) => (
    <VisitCard
      key={visit.id}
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
  );
  const item = (visit: Visit) => <li key={visit.id}>{card(visit)}</li>;

  const showPending = activeTab === 'all' || activeTab === 'pending';
  const showScheduled = activeTab === 'all' || activeTab === 'upcoming';
  const showClosed = activeTab === 'all' || activeTab === 'closed';
  const upcomingCount = scheduled.length;
  const closedCount = closed.length;

  const tabs: { key: VisitFilterTab; label: string }[] = [
    { key: 'all', label: 'All requests' },
    { key: 'pending', label: incomplete ? 'Pending' : `Pending (${pending.length})` },
    { key: 'upcoming', label: `Upcoming (${upcomingCount})` },
    { key: 'closed', label: `Closed (${closedCount})` },
  ];

  return (
    <VisitsPageFrame
      title="Visits"
      intro="Answer visit requests and keep agreed visits up to date. All times are in India Standard Time."
      wide
      breadcrumb={
        <nav aria-label="Breadcrumb" className="mb-1.5 flex items-center gap-1.5 text-xs text-muted">
          <Link to="/owner" className="font-medium hover:text-[#231E5C] hover:underline">
            Owner workspace
          </Link>
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-[#231E5C]">Visits</span>
        </nav>
      }
      snapshot={snapshot}
      session={session}
      query={query}
      incomplete={incomplete}
      onRetryAccess={() => whenApproved(session.retryAccess)}
    >
      {allVisits.length === 0 && !incomplete ? (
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
          {/* Filter tabs + search + chart toggle toolbar */}
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div
              role="tablist"
              aria-label="Filter visits"
              className="flex flex-nowrap items-center gap-0.5 overflow-x-auto rounded-xl border border-[#E6E3F0] bg-[#ECEAF4]/75 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-1"
            >
              {tabs.map((tab) => {
                const selected = activeTab === tab.key;
                const mobileLabel =
                  tab.key === 'all'
                    ? 'All'
                    : tab.label.replace(/\s*\((\d+)\)/, ' $1');
                return (
                  <button
                    key={tab.key}
                    role="tab"
                    type="button"
                    aria-label={tab.label}
                    aria-selected={selected}
                    onClick={() => setActiveTab(tab.key)}
                    className={
                      selected
                        ? 'min-h-[38px] shrink-0 whitespace-nowrap rounded-lg bg-white px-2.5 text-[11.5px] font-bold text-[#1E1B4B] shadow-xs transition-colors sm:px-3.5 sm:text-xs'
                        : 'min-h-[38px] shrink-0 whitespace-nowrap rounded-lg px-2.5 text-[11.5px] font-medium text-[#475569] transition-colors hover:text-[#1E1B4B] sm:px-3.5 sm:text-xs'
                    }
                  >
                    <span className="sm:hidden">{mobileLabel}</span>
                    <span className="hidden sm:inline">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-initial">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search visits..."
                  aria-label="Search visits by student or property"
                  className={`h-10 w-full rounded-xl border border-[#DCD8EB] bg-white pl-9 text-base text-[#231E5C] placeholder:text-[#76728A] transition-colors focus:border-[#5B3FF6] focus:outline-none focus:ring-2 focus:ring-[#5B3FF6]/20 [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden sm:text-sm ${searchQuery ? 'pr-9' : 'pr-3'}`}
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-1.5 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F3F1FE] hover:text-[#231E5C]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              <button
                type="button"
                aria-expanded={showInsights}
                onClick={() => setShowInsights((v) => !v)}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#DCD8EB] bg-white px-3 text-xs font-semibold text-[#231E5C] shadow-xs transition-colors hover:border-[#C4B5FD] hover:bg-[#F8F7FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
              >
                <BarChart3 className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
                <span>{showInsights ? 'Hide charts' : 'Charts'}</span>
              </button>
            </div>
          </div>

          {showInsights && allVisits.length > 0 ? (
            <VisitInsights
              visits={allVisits}
              counts={{ ...seen, ...counted }}
              pendingExact={!incomplete}
              restExact={!partial || counted !== undefined}
              activeTab={activeTab}
              onSelectTab={setActiveTab}
              selectedPropertyId={selectedPropertyId}
              onSelectProperty={setSelectedPropertyId}
            />
          ) : null}

          {showPending && (
            <section aria-labelledby="pending-visits" className="space-y-3">
              <h2
                id="pending-visits"
                className="font-heading text-xl font-semibold text-[#231E5C]"
              >
                Pending requests{incomplete ? '' : ` (${pending.length})`}
              </h2>
              {pending.length === 0 && incomplete ? null : pending.length === 0 ? (
                <p className="rounded-2xl border border-[#E6E3F0] bg-white px-4 py-4 text-sm text-muted">
                  You’ve answered every request.
                </p>
              ) : (
                <VisitRail tone="amber">
                  <ul className="space-y-3.5">
                    {pending.map((visit) => (
                      <VisitRailRow
                        key={visit.id}
                        at={visit.effective_scheduled_datetime}
                        status={visit.status}
                      >
                        {card(visit)}
                      </VisitRailRow>
                    ))}
                  </ul>
                </VisitRail>
              )}
            </section>
          )}

          {showScheduled && scheduled.length > 0 && (
            <section aria-labelledby="scheduled-visits" className="space-y-3">
              <h2
                id="scheduled-visits"
                className="font-heading text-xl font-semibold text-[#231E5C]"
              >
                Scheduled visits
              </h2>
              <VisitRail tone="emerald" className="space-y-4">
                {byDay(scheduled).map((day) => {
                  const label = dayLabel(day[0]!, now);
                  return (
                    <div key={label} className="space-y-2.5">
                      <h3 className="relative inline-flex w-fit items-center gap-1.5 rounded-full border border-[#CBE8E2] bg-[#EFF9F7] px-3 py-1 font-sans! text-xs! font-semibold! leading-4! text-[#2E3268] sm:ml-[136px]">
                        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#1E9E89]" />
                        {label}
                      </h3>
                      <ul aria-label={label} className="space-y-3.5">
                        {day.map((visit) => (
                          <VisitRailRow
                            key={visit.id}
                            at={visit.effective_scheduled_datetime}
                            status={visit.status}
                          >
                            {card(visit)}
                          </VisitRailRow>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </VisitRail>
              {partial && (
                <p className="text-sm text-muted">
                  Only loaded visits are shown here. Load more below to see the rest.
                </p>
              )}
            </section>
          )}

          {showScheduled && activeTab === 'upcoming' && scheduled.length === 0 && (
            <p className="rounded-2xl border border-[#E6E3F0] bg-white px-4 py-4 text-sm text-muted">
              No upcoming agreed visits right now.
            </p>
          )}

          {showClosed && (closed.length > 0 || history.hasNextPage) && (
            <section aria-labelledby="closed-visits" className="space-y-3">
              <h2
                id="closed-visits"
                className="font-heading text-xl font-semibold text-[#231E5C]"
              >
                Closed visits
              </h2>
              <ul className="space-y-3.5">{closed.map(item)}</ul>
              {history.hasNextPage && (
                <Button
                  variant="secondary"
                  className="min-h-11 rounded-xl border-[#DCD8EB] bg-white"
                  loading={history.isFetchingNextPage}
                  disabled={approving || history.isFetching}
                  onClick={() => whenApproved(history.fetchNextPage)}
                >
                  Load more visits
                </Button>
              )}
            </section>
          )}

          {showClosed && activeTab === 'closed' && closed.length === 0 && !history.hasNextPage && (
            <p className="rounded-2xl border border-[#E6E3F0] bg-white px-4 py-4 text-sm text-muted">
              No closed or past visits yet.
            </p>
          )}
        </>
      )}
    </VisitsPageFrame>
  );
}
