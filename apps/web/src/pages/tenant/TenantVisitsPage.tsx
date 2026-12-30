import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  ArrowRight,
  CalendarCheck2,
  CalendarClock,
  CheckCircle2,
  Clock,
  Compass,
  FilterX,
  Heart,
  Phone,
  Search,
  User,
  X,
} from 'lucide-react';
import {
  formatVisitTime,
  isActiveVisitStatus,
  VISIT_STATUS_LABELS,
  type Visit,
} from '../../../../visits';
import { VisitCard } from '../../components/visits/VisitCard';
import { VisitsPageFrame } from '../../components/visits/VisitsPageFrame';
import { visitCardId } from '../../components/visits/visit-status';
import { EmptyState } from '../../components/ui/empty-state';
import { useAuth } from '../../lib/auth-store';
import type { UserResponse } from '../../lib/auth-api';
import { useMediaQuery } from '../../lib/use-media-query';
import { useNow } from '../../lib/visit-form';
import { allVisitsQueryKey } from '../../lib/visits-api';
import { useVisitsSession } from '../../lib/visits-session';
import { cn } from '../../lib/utils';

type TenantVisitFilter = 'all' | 'pending' | 'confirmed' | 'past';

const CARD_SHADOW = 'shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_28px_-16px_rgba(35,30,92,0.14)]';

export function TenantVisitsPage() {
  const { user, status } = useAuth();
  if (status !== 'authenticated' || user?.role !== 'tenant') return null;
  return <TenantVisits key={`${user.id}:${user.status}`} user={user} />;
}

const time = (visit: Visit) => Date.parse(visit.effective_scheduled_datetime);

function isPendingBucket(visit: Visit): boolean {
  return visit.status === 'pending' || visit.status === 'reschedule_requested';
}

function isConfirmedBucket(visit: Visit): boolean {
  return visit.status === 'accepted' || visit.status === 'confirmed';
}

function TenantVisits({ user }: { user: UserResponse }) {
  const [session, snapshot] = useVisitsSession(user);
  const now = useNow();
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const [activeFilter, setActiveFilter] = useState<TenantVisitFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const query = useQuery({
    queryKey: allVisitsQueryKey(user.id),
    queryFn: ({ signal }) => session.scan(undefined, signal),
    enabled: snapshot.refused === null,
    retry: false,
    networkMode: 'always',
    refetchOnMount: 'always',
  });

  const visits = useMemo(
    () => (query.data?.ids ?? []).flatMap((id) => snapshot.known[id]?.visit ?? []),
    [query.data?.ids, snapshot.known],
  );

  const counts = useMemo(() => {
    let pending = 0;
    let reschedule = 0;
    let confirmed = 0;
    let past = 0;
    for (const v of visits) {
      if (v.status === 'reschedule_requested') {
        pending += 1;
        reschedule += 1;
      } else if (v.status === 'pending') {
        pending += 1;
      } else if (isConfirmedBucket(v)) {
        confirmed += 1;
      } else {
        past += 1;
      }
    }
    return { all: visits.length, pending, reschedule, confirmed, past };
  }, [visits]);

  const trimmedQuery = searchTerm.trim().toLowerCase();

  const filteredVisits = useMemo(
    () =>
      visits.filter((visit) => {
        if (activeFilter === 'pending' && !isPendingBucket(visit)) return false;
        if (activeFilter === 'confirmed' && !isConfirmedBucket(visit)) return false;
        if (activeFilter === 'past' && isActiveVisitStatus(visit.status)) return false;
        if (trimmedQuery) {
          const hay = `${visit.property_name ?? ''} ${visit.message ?? ''}`.toLowerCase();
          if (!hay.includes(trimmedQuery)) return false;
        }
        return true;
      }),
    [visits, activeFilter, trimmedQuery],
  );

  const upcoming = useMemo(
    () =>
      filteredVisits
        .filter((visit) => isActiveVisitStatus(visit.status))
        .sort((a, b) => time(a) - time(b)),
    [filteredVisits],
  );

  const past = useMemo(
    () =>
      filteredVisits
        .filter((visit) => !isActiveVisitStatus(visit.status))
        .sort((a, b) => time(b) - time(a)),
    [filteredVisits],
  );

  const nextVisit = useMemo(() => {
    const activeAll = visits
      .filter((v) => isActiveVisitStatus(v.status))
      .sort((a, b) => time(a) - time(b));
    return activeAll.find((v) => isConfirmedBucket(v)) ?? activeAll[0] ?? null;
  }, [visits]);

  const complete = query.data?.complete === true;

  const jumpToVisit = (visitId: string) => {
    setActiveFilter('all');
    setSearchTerm('');
    window.setTimeout(() => {
      const el = document.getElementById(visitCardId(visitId));
      el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      el?.focus({ preventScroll: true });
    }, 30);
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
        canRequestAgain={
          complete &&
          !query.isError &&
          !isActiveVisitStatus(visit.status) &&
          visit.property_slug !== null &&
          session.activeVisitFor(visit.property_id) === null
        }
      />
    </li>
  );

  const breadcrumb = (
    <nav
      aria-label="Breadcrumb"
      className="flex flex-wrap items-center gap-1.5 text-xs text-[#64748B]"
    >
      <Link to="/search" className="font-medium hover:text-[#231E5C] hover:underline">
        Explore Stays
      </Link>
      <span aria-hidden="true">/</span>
      <Link to="/tenant/profile" className="font-medium hover:text-[#231E5C] hover:underline">
        Student account
      </Link>
      <span aria-hidden="true">/</span>
      <span className="font-semibold text-[#231E5C]">My visits</span>
    </nav>
  );

  const filterPills: ReadonlyArray<{
    id: TenantVisitFilter;
    label: string;
    count: number;
    dot: string;
  }> = [
    { id: 'all', label: 'All', count: counts.all, dot: 'bg-[#5B3FF6]' },
    { id: 'pending', label: 'Pending', count: counts.pending, dot: 'bg-[#F59E0B]' },
    { id: 'confirmed', label: 'Confirmed', count: counts.confirmed, dot: 'bg-[#10B981]' },
    { id: 'past', label: 'Past', count: counts.past, dot: 'bg-[#6366F1]' },
  ];

  return (
    <VisitsPageFrame
      title="My visits"
      intro="Follow your visit requests and reply to owners. All times are in India Standard Time."
      breadcrumb={breadcrumb}
      containerClassName="mx-auto w-full max-w-[1200px] space-y-5"
      snapshot={snapshot}
      session={session}
      query={query}
      incomplete={query.data !== undefined && !complete}
    >
      {visits.length === 0 ? (
        <EmptyState
          title="No visits yet"
          description="Open a stay you like and choose “Request a visit” to pick a time."
          action={
            <Link
              to="/search"
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#5B3FF6] px-5 text-sm font-semibold text-white transition hover:bg-[#4B31E0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] focus-visible:ring-offset-2"
            >
              Browse stays
            </Link>
          }
        />
      ) : (
        <div className="space-y-5">
          {/* Interactive 3-Card Summary Strip */}
          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            <button
              type="button"
              aria-pressed={activeFilter === 'pending'}
              onClick={() => setActiveFilter(activeFilter === 'pending' ? 'all' : 'pending')}
              className={cn(
                'group flex min-w-0 flex-col justify-between rounded-2xl border p-2.5 text-left transition-all hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] sm:p-4',
                activeFilter === 'pending'
                  ? 'border-[#F59E0B] bg-gradient-to-br from-[#FFFBEB] via-[#FFF7D6] to-[#FEF3C7] shadow-[0_10px_24px_-14px_rgba(217,119,6,0.35)] ring-2 ring-[#FDE68A]'
                  : 'border-[#FDE68A]/90 bg-gradient-to-br from-[#FFFBEB] via-[#FFFDF5] to-white hover:border-[#FCD34D]',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FEF3C7] text-[#D97706] sm:h-9 sm:w-9">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="hidden rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-semibold text-[#92400E] sm:inline-flex">
                  {counts.reschedule > 0 ? `${counts.reschedule} reply needed` : 'Awaiting reply'}
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-xl font-bold tabular-nums text-[#78350F] sm:text-2xl">
                  {counts.pending}
                </p>
                <p className="truncate text-[10.5px] font-semibold leading-tight text-[#92400E] sm:text-xs">
                  Pending requests
                </p>
              </div>
            </button>

            <button
              type="button"
              aria-pressed={activeFilter === 'confirmed'}
              onClick={() => setActiveFilter(activeFilter === 'confirmed' ? 'all' : 'confirmed')}
              className={cn(
                'group flex min-w-0 flex-col justify-between rounded-2xl border p-2.5 text-left transition-all hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] sm:p-4',
                activeFilter === 'confirmed'
                  ? 'border-[#10B981] bg-gradient-to-br from-[#ECFDF5] via-[#DCFCE7] to-[#D1FAE5] shadow-[0_10px_24px_-14px_rgba(5,150,105,0.35)] ring-2 ring-[#A7F3D0]'
                  : 'border-[#A7F3D0]/90 bg-gradient-to-br from-[#ECFDF5] via-[#F4FDF9] to-white hover:border-[#6EE7B7]',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#DCFCE7] text-[#059669] sm:h-9 sm:w-9">
                  <CalendarCheck2 className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="hidden rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-[11px] font-semibold text-[#047857] sm:inline-flex">
                  {counts.confirmed > 0 ? 'Phone unlocked' : 'Scheduled'}
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-xl font-bold tabular-nums text-[#065F46] sm:text-2xl">
                  {counts.confirmed}
                </p>
                <p className="truncate text-[10.5px] font-semibold leading-tight text-[#047857] sm:text-xs">
                  Confirmed visits
                </p>
              </div>
            </button>

            <button
              type="button"
              aria-pressed={activeFilter === 'past'}
              onClick={() => setActiveFilter(activeFilter === 'past' ? 'all' : 'past')}
              className={cn(
                'group flex min-w-0 flex-col justify-between rounded-2xl border p-2.5 text-left transition-all hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1] sm:p-4',
                activeFilter === 'past'
                  ? 'border-[#6366F1] bg-gradient-to-br from-[#EEF2FF] via-[#E0E7FF] to-[#DDD6FE]/70 shadow-[0_10px_24px_-14px_rgba(79,70,229,0.3)] ring-2 ring-[#C7D2FE]'
                  : 'border-[#DDD6FE]/90 bg-gradient-to-br from-[#F5F3FF] via-[#FAF9FF] to-white hover:border-[#C7D2FE]',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#4F46E5] sm:h-9 sm:w-9">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="hidden rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#3730A3] sm:inline-flex">
                  History
                </span>
              </div>
              <div className="mt-2 sm:mt-3">
                <p className="text-xl font-bold tabular-nums text-[#312E81] sm:text-2xl">
                  {counts.past}
                </p>
                <p className="truncate text-[10.5px] font-semibold leading-tight text-[#4338CA] sm:text-xs">
                  Past &amp; closed
                </p>
              </div>
            </button>
          </div>

          {/* Filter & Search Toolbar */}
          <div className="flex flex-col gap-3 rounded-2xl border border-[#EAE7F2] bg-white p-3 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_10px_24px_-16px_rgba(35,30,92,0.12)] sm:flex-row sm:items-center sm:justify-between sm:px-3.5 sm:py-2.5">
            <div className="relative min-w-0 sm:flex-1">
              <div
                role="group"
                aria-label="Filter visits"
                className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pr-7 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:pr-0"
              >
                {filterPills.map(({ id, label, count, dot }) => {
                  const active = activeFilter === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setActiveFilter(id)}
                      className={cn(
                        'inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                        active
                          ? 'border-[#5B3FF6] bg-[#5B3FF6] text-white shadow-xs'
                          : 'border-[#EAE7F2] bg-white text-[#334155] hover:border-[#D4CDEE] hover:bg-[#F7F6FB] hover:text-[#231E5C]',
                      )}
                    >
                      {id !== 'all' && (
                        <span
                          aria-hidden="true"
                          className={cn('h-1.5 w-1.5 rounded-full', active ? 'bg-white' : dot)}
                        />
                      )}
                      <span>
                        {label} ({count})
                      </span>
                    </button>
                  );
                })}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-white to-transparent sm:hidden"
              />
            </div>

            <div className="relative w-full sm:w-64">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
              />
              <label htmlFor="tenant-visits-search" className="sr-only">
                Search visits by property name
              </label>
              <input
                id="tenant-visits-search"
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search property…"
                className="min-h-[36px] w-full rounded-xl border border-[#EAE7F2] bg-[#F7F6FB] pl-8 pr-8 text-xs font-medium text-[#231E5C] placeholder:text-[#64748B] transition focus:border-[#5B3FF6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B3FF6]/20"
              />
              {searchTerm && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#64748B] hover:bg-[#EAE7F2] hover:text-[#231E5C]"
                >
                  <X aria-hidden="true" className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          {/* 2-Column Main Grid */}
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_312px]">
            {/* Left Feed */}
            <div className="min-w-0 space-y-6">
              {filteredVisits.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D6D1E6] bg-white px-6 py-12 text-center shadow-[0_1px_3px_rgba(35,30,92,0.03)]">
                  <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#EFEBFD] text-[#5B3FF6]">
                    <FilterX className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h2 className="font-sans text-base font-bold text-[#231E5C]">
                    No visits match your filters
                  </h2>
                  <p className="mt-1 max-w-sm text-sm text-[#64748B]">
                    Clear your filter or search to see all {visits.length} visits.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveFilter('all');
                      setSearchTerm('');
                    }}
                    className="mt-4 inline-flex min-h-10 items-center justify-center rounded-xl border border-[#DDD6FE] bg-[#EFEBFD] px-4 text-sm font-semibold text-[#5B3FF6] transition hover:bg-[#E5DDFD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
                  >
                    Reset filters
                  </button>
                </div>
              ) : (
                <>
                  {(activeFilter === 'all' ||
                    activeFilter === 'pending' ||
                    activeFilter === 'confirmed') && (
                    <section aria-labelledby="upcoming-visits" className="space-y-3.5">
                      <h2
                        id="upcoming-visits"
                        className="font-sans! text-lg! font-bold! leading-7! tracking-tight text-[#231E5C]"
                      >
                        Upcoming and open ({upcoming.length})
                      </h2>
                      {upcoming.length === 0 ? (
                        <p className="rounded-2xl border border-[#EAE7F2] bg-white px-4 py-5 text-sm text-[#64748B]">
                          No open visits right now.
                        </p>
                      ) : (
                        <ul className="space-y-3.5">{upcoming.map(card)}</ul>
                      )}
                    </section>
                  )}
                  {(activeFilter === 'all' || activeFilter === 'past') && past.length > 0 && (
                    <section aria-labelledby="past-visits" className="space-y-3.5">
                      <h2
                        id="past-visits"
                        className="font-sans! text-lg! font-bold! leading-7! tracking-tight text-[#231E5C]"
                      >
                        Past ({past.length})
                      </h2>
                      <ul className="space-y-3.5">{past.map(card)}</ul>
                    </section>
                  )}
                </>
              )}
            </div>

            {/* Sticky Right Rail */}
            <aside className="space-y-5 lg:sticky lg:top-[calc(var(--nav-offset)+16px)]">
              {nextVisit && (
                <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1A1648] via-[#34258F] to-[#5B3FF6] p-5 text-white shadow-[0_18px_36px_-18px_rgba(35,30,92,0.55)]">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/15 blur-xl"
                  />
                  <div className="relative flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#A7F3D0]">
                      Next visit
                    </span>
                    <span className="rounded-full border border-white/20 bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
                      {VISIT_STATUS_LABELS[nextVisit.status]}
                    </span>
                  </div>
                  <p className="relative mt-2.5 font-sans text-base font-bold leading-snug text-white">
                    {nextVisit.property_name ?? 'Upcoming visit'}
                  </p>
                  <p className="relative mt-1.5 flex items-center gap-1.5 text-xs font-medium text-white/85">
                    <CalendarClock className="h-3.5 w-3.5 shrink-0 text-[#C4B5FD]" />
                    <span>{formatVisitTime(nextVisit.effective_scheduled_datetime, now)}</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => jumpToVisit(nextVisit.id)}
                    className="group relative mt-4 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-white px-4 text-xs font-bold text-[#231E5C] shadow-xs transition hover:-translate-y-0.5 hover:bg-[#F5F3FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#34258F]"
                  >
                    <span>Jump to visit</span>
                    <ArrowRight
                      className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </button>
                </div>
              )}

              <section
                aria-labelledby="how-visits-work-heading"
                className={cn('rounded-2xl border border-[#EAE7F2] bg-white p-5', CARD_SHADOW)}
              >
                <h2
                  id="how-visits-work-heading"
                  className="font-sans! text-sm! font-bold! leading-5! text-[#231E5C]"
                >
                  How visits work
                </h2>
                <ol className="mt-3.5 space-y-3 text-xs text-[#475569]">
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#FFFBEB] text-[#D97706]">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <p className="max-w-none leading-relaxed">
                      <strong className="font-semibold text-[#231E5C]">Request sent:</strong> The
                      owner can accept, suggest another time, or decline.
                    </p>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#ECFDF5] text-[#059669]">
                      <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <p className="max-w-none leading-relaxed">
                      <strong className="font-semibold text-[#231E5C]">Confirmed:</strong> Only the
                      owner’s phone number is shared so you can coordinate.
                    </p>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#EEF2FF] text-[#4F46E5]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <p className="max-w-none leading-relaxed">
                      <strong className="font-semibold text-[#231E5C]">After visiting:</strong> Mark{' '}
                      <em>I visited</em> once the scheduled time has passed.
                    </p>
                  </li>
                </ol>
              </section>

              <section
                aria-labelledby="visits-quick-links-heading"
                className={cn('rounded-2xl border border-[#EAE7F2] bg-white p-4', CARD_SHADOW)}
              >
                <h2
                  id="visits-quick-links-heading"
                  className="px-1 pb-2 font-sans! text-xs! font-bold! uppercase leading-4! tracking-[0.08em] text-[#64748B]"
                >
                  Quick links
                </h2>
                <div className="space-y-1">
                  <Link
                    to="/search"
                    className="flex items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold text-[#231E5C] transition hover:bg-[#F7F6FB]"
                  >
                    <span className="flex items-center gap-2">
                      <Compass className="h-4 w-4 text-[#5B3FF6]" aria-hidden="true" />
                      Explore more stays
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
                  </Link>
                  <Link
                    to="/tenant/saved"
                    className="flex items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold text-[#231E5C] transition hover:bg-[#F7F6FB]"
                  >
                    <span className="flex items-center gap-2">
                      <Heart className="h-4 w-4 text-[#DB2777]" aria-hidden="true" />
                      Saved stays
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
                  </Link>
                  <Link
                    to="/tenant/profile"
                    className="flex items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold text-[#231E5C] transition hover:bg-[#F7F6FB]"
                  >
                    <span className="flex items-center gap-2">
                      <User className="h-4 w-4 text-[#0D9488]" aria-hidden="true" />
                      Student profile
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
                  </Link>
                </div>
              </section>
            </aside>
          </div>
        </div>
      )}
    </VisitsPageFrame>
  );
}
