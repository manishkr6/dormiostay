import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BadgeCheck,
  Ban,
  BedDouble,
  Clock,
  DoorOpen,
  Layers,
  Plus,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { VISIT_SHARING_LABELS } from '../../../../visits';
import { ownerPropertyCardId } from '../../components/owner/owner-property-card-id';
import { OwnerPropertyCard } from '../../components/owner/OwnerPropertyCard';
import { IncomingVisitsCard } from '../../components/owner/overview/IncomingVisitsCard';
import { OverviewCharts } from '../../components/owner/overview/OverviewCharts';
import { OverviewKpis } from '../../components/owner/overview/OverviewKpis';
import { OverviewPropertiesCard } from '../../components/owner/overview/OverviewPropertiesCard';
import { WelcomeCard } from '../../components/owner/overview/WelcomeCard';
import { PageHead } from '../../components/seo/PageHead';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { Skeleton } from '../../components/ui/skeleton';
import { useAuth } from '../../lib/auth-store';
import { isAccessRefusal, useOwnerAvailabilitySession } from '../../lib/owner-availability-session';
import {
  getOwnerAnalytics,
  getOwnerDashboard,
  ownerAnalyticsQueryKey,
  ownerDashboardPropertyQueryKey,
  ownerDashboardQueryKey,
  type OwnerAnalyticsRange,
} from '../../lib/owner-dashboard-api';
import { getMyProfileApi } from '../../lib/profile-api';
import { cn } from '../../lib/utils';

const PAGE_LIMIT = 20;
// The overview adds up beds over every listing, so it reads the largest page of the API.
const OVERVIEW_LIMIT = 100;
const CARD_SHADOW = 'shadow-[0_1px_3px_rgba(35,30,92,0.05),0_14px_34px_-18px_rgba(35,30,92,0.16)]';

const EMPTY_COUNTS = {
  total: 0,
  draft: 0,
  pending_review: 0,
  changes_requested: 0,
  approved: 0,
  rejected: 0,
  suspended: 0,
  archived: 0,
};

export function OwnerDashboardPage({
  initialFocus,
}: {
  initialFocus?: 'overview' | 'availability' | undefined;
}) {
  const { user, status } = useAuth();
  if (status !== 'authenticated' || user?.role !== 'owner') return null;
  return (
    <OwnerDashboardContent
      key={`${user.id}:${user.status}`}
      ownerId={user.id}
      userStatus={user.status}
      initialFocus={initialFocus}
    />
  );
}

function OwnerDashboardContent({
  ownerId,
  userStatus,
  initialFocus,
}: {
  ownerId: string;
  userStatus: string;
  initialFocus?: 'overview' | 'availability' | undefined;
}) {
  const { refreshSession } = useAuth();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const selectedPropertyId = searchParams.get('property');
  const [offset, setOffset] = useState(0);
  const [range, setRange] = useState<OwnerAnalyticsRange>('6m');
  const [availFilter, setAvailFilter] = useState<'all' | 'open' | 'full' | 'stale'>('all');
  const [availSearch, setAvailSearch] = useState('');
  const isOverview = initialFocus !== 'availability';
  const pageLimit = isOverview ? OVERVIEW_LIMIT : PAGE_LIMIT;

  // Outstanding writes, saved feedback and refusals live in the session, not in this page, so a
  // refetch or a remount cannot discard them. The live region below is always mounted because
  // screen readers announce text inserted into an existing region.
  const [session, { announcement, refused }] = useOwnerAvailabilitySession(ownerId, userStatus);
  const availabilitySectionRef = useRef<HTMLElement | null>(null);

  const profileQuery = useQuery({
    queryKey: ['owner', ownerId, 'profile'],
    queryFn: ({ signal }) => getMyProfileApi(signal),
    retry: false,
    networkMode: 'always',
  });

  const applicationStatus = profileQuery.data?.account?.owner_application_status ?? null;
  const isApprovedOwner =
    userStatus === 'active' && profileQuery.isSuccess && applicationStatus === 'approved';

  // Withdrawn approval, or a refused profile read, ends the authorization. A transient profile
  // error does not: it only hides the dashboard until the profile can be read again.
  const approvalLost =
    (profileQuery.isSuccess && !isApprovedOwner) || isAccessRefusal(profileQuery.error);
  useEffect(() => {
    if (approvalLost) session.end();
  }, [approvalLost, session]);

  // Re-check what a refusal was about, once. Only an explicit retry or a new page visit asks for
  // the dashboard again, so a persistent refusal cannot loop.
  const { refetch: refetchProfile } = profileQuery;
  useEffect(() => {
    if (!refused) return;
    if (refused.code === 'OWNER_NOT_APPROVED') void refetchProfile();
    else void refreshSession();
  }, [refused, refetchProfile, refreshSession]);

  const canRead = isApprovedOwner && refused === null;
  const dashboardQuery = useQuery({
    enabled: canRead,
    queryKey: ownerDashboardQueryKey(ownerId, pageLimit, offset),
    queryFn: ({ signal }) =>
      session.read(() => getOwnerDashboard({ limit: pageLimit, offset }, signal), signal),
    retry: false,
    // Offline reads fail visibly instead of pausing, and returning to the page always re-reads:
    // a write whose response was discarded may have changed the server state.
    networkMode: 'always',
    refetchOnMount: 'always',
  });
  const data = canRead ? dashboardQuery.data : undefined;

  // Guard every optional array/object so partial/malformed API payloads never crash with flatMap.
  const properties = useMemo(
    () => (Array.isArray(data?.properties) ? data.properties : []),
    [data],
  );
  const listingCounts = data?.listing_counts ?? EMPTY_COUNTS;
  const staleAvailability = Array.isArray(data?.needs_attention?.stale_availability)
    ? data.needs_attention.stale_availability
    : [];
  const pendingVisitCount =
    typeof data?.pending_visit_requests_count === 'number' ? data.pending_visit_requests_count : 0;

  const analyticsQuery = useQuery({
    enabled: canRead && isOverview,
    queryKey: ownerAnalyticsQueryKey(ownerId, range),
    queryFn: ({ signal }) => getOwnerAnalytics(range, signal),
    retry: false,
    networkMode: 'always',
    placeholderData: keepPreviousData,
  });
  const analytics = canRead ? analyticsQuery.data : undefined;
  // The statistics always compare the last 30 days with the 30 before, so they read 90 days. The
  // chart's 90-day view shares this cache entry.
  const trendQuery = useQuery({
    enabled: canRead,
    queryKey: ownerAnalyticsQueryKey(ownerId, '90d'),
    queryFn: ({ signal }) => getOwnerAnalytics('90d', signal),
    retry: false,
    networkMode: 'always',
  });

  const loadAllProperties = async () => {
    const all = [...properties];
    while (all.length < (data?.total_properties ?? 0)) {
      const page = await getOwnerDashboard({ limit: OVERVIEW_LIMIT, offset: all.length });
      if (page.properties.length === 0) break;
      all.push(...page.properties);
    }
    return all;
  };

  // Attention items cover every listing, but only one page of listings is shown. A selected
  // listing that is not on this page is loaded on its own.
  const selectedOnPage = properties.some((prop) => prop.id === selectedPropertyId);
  const loadSelected =
    !isOverview && data !== undefined && selectedPropertyId !== null && !selectedOnPage;
  const selectedQuery = useQuery({
    enabled: canRead && loadSelected,
    queryKey: ownerDashboardPropertyQueryKey(ownerId, selectedPropertyId ?? ''),
    queryFn: ({ signal }) =>
      session.read(
        () => getOwnerDashboard({ limit: 1, propertyId: selectedPropertyId ?? '' }, signal),
        signal,
      ),
    retry: false,
    networkMode: 'always',
    refetchOnMount: 'always',
  });
  const selectedProperty = loadSelected ? (selectedQuery.data?.properties ?? [])[0] : undefined;

  // Move focus once per navigation, when the destination first exists (a cold load has none).
  const focusedNavigation = useRef<string | null>(null);
  const destinationReady =
    selectedPropertyId !== null
      ? selectedOnPage || selectedProperty !== undefined
      : initialFocus === 'availability' && data !== undefined;
  useEffect(() => {
    if (!destinationReady || focusedNavigation.current === location.key) return;
    const destination =
      selectedPropertyId !== null
        ? document.getElementById(ownerPropertyCardId(selectedPropertyId))
        : availabilitySectionRef.current;
    if (!destination) return;
    focusedNavigation.current = location.key;
    destination.focus();
  }, [destinationReady, location.key, selectedPropertyId]);

  // Derived real bed & room totals
  const { totalBeds, openBeds, roomCount, fullRoomsCount, roomTypeBreakdown, anyStale } =
    useMemo(() => {
      let total = 0;
      let open = 0;
      let rooms = 0;
      let fullRooms = 0;
      let stale = false;
      const byType = new Map<string, { label: string; open: number; total: number }>();

      for (const prop of properties) {
        total += Math.max(0, prop.total_beds ?? 0);
        open += Math.max(0, prop.available_beds ?? 0);
        if (prop.is_availability_stale) stale = true;
        for (const room of prop.rooms ?? []) {
          if (!room.is_active) continue;
          rooms += 1;
          if ((room.available_beds ?? 0) === 0) fullRooms += 1;
          const label = VISIT_SHARING_LABELS[room.sharing_type] ?? room.sharing_type;
          const existing = byType.get(room.sharing_type) ?? { label, open: 0, total: 0 };
          existing.open += Math.max(0, room.available_beds ?? 0);
          existing.total += Math.max(0, room.total_beds ?? 0);
          byType.set(room.sharing_type, existing);
        }
      }

      return {
        totalBeds: total,
        openBeds: Math.min(total, open),
        roomCount: rooms,
        fullRoomsCount: fullRooms,
        roomTypeBreakdown: [...byType.values()].slice(0, 4),
        anyStale: stale,
      };
    }, [properties]);

  const notApproved = !isApprovedOwner || refused?.code === 'OWNER_NOT_APPROVED';
  const firstName = profileQuery.data?.profile?.full_name?.trim().split(/\s+/)[0] || '';
  const openRatioPct = totalBeds > 0 ? Math.round((openBeds / totalBeds) * 100) : 0;

  const filteredAvailabilityProperties = useMemo(() => {
    const q = availSearch.trim().toLowerCase();
    return properties.filter((prop) => {
      if (availFilter === 'open' && prop.available_beds <= 0) return false;
      if (availFilter === 'full' && !prop.rooms.some((r) => r.is_active && r.available_beds === 0))
        return false;
      if (availFilter === 'stale' && !prop.is_availability_stale) return false;
      if (q) {
        const haystack = `${prop.name} ${prop.public_address_text ?? ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [properties, availFilter, availSearch]);

  const openPropertiesCount = properties.filter((p) => p.available_beds > 0).length;
  const fullRoomsPropertiesCount = properties.filter((p) =>
    p.rooms.some((r) => r.is_active && r.available_beds === 0),
  ).length;
  const stalePropertiesCount = properties.filter((p) => p.is_availability_stale).length;

  const cardProps = {
    staleThresholdDays: data?.stale_threshold_days ?? 14,
    session,
  };

  return (
    <div className="px-3.5 py-4 sm:px-6 sm:py-6 lg:px-0 lg:py-0">
      <div className="space-y-5">
        <p className="sr-only" role="status" aria-live="polite" aria-label="Availability updates">
          {announcement}
        </p>
        <PageHead
          title={initialFocus === 'availability' ? 'Owner Availability' : 'Owner Dashboard'}
          description="Monitor your listings, pending visit requests, and update room bed availability."
        />

        {/* Page Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <nav
              aria-label="Breadcrumb"
              className="mb-2 flex items-center gap-1.5 text-xs text-muted"
            >
              <span className="font-medium">Owner workspace</span>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-[#231E5C]">
                {isOverview ? 'Overview' : 'Availability'}
              </span>
            </nav>

            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-heading text-[28px]! font-semibold! leading-9! text-[#231E5C] lg:text-[34px]! lg:leading-[40px]!">
                {isOverview ? 'Owner overview' : 'Bed availability'}
              </h1>
              {isOverview && isApprovedOwner && !notApproved && (
                <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#DCFCE7] px-3 py-1 text-xs font-semibold text-[#047857]">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                  Verified Host
                </span>
              )}
            </div>
            <p className="mt-1.5 max-w-none text-sm text-[#475569]">
              {isOverview
                ? 'Track listing status, visit requests, and keep bed availability current.'
                : 'Update open bed counts and keep rooms current across your properties.'}
            </p>
          </div>
          {!isOverview && isApprovedOwner && !notApproved && (
            <Link
              to="/owner/properties"
              className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 self-start rounded-xl border border-[#DDD6FE] bg-white px-4 text-xs font-semibold text-[#312E81] shadow-xs transition hover:border-[#5B3FF6] hover:bg-[#F5F3FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] sm:self-auto"
            >
              Manage properties
              <ArrowRight className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
            </Link>
          )}
        </div>

        {profileQuery.isPending ? (
          <div className="space-y-3">
            <Skeleton label="Checking owner eligibility" className="h-28 w-full rounded-2xl" />
            <Skeleton label="Loading owner dashboard" className="h-44 w-full rounded-2xl" />
          </div>
        ) : profileQuery.isError ? (
          <ErrorState
            title="Could not check host approval"
            onRetry={() => void profileQuery.refetch()}
          />
        ) : notApproved ? (
          <Card className="space-y-3 border border-[#E5E2DA] bg-[#FEF3C7]/60 p-5">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#92400E]" aria-hidden="true" />
              <div className="space-y-1">
                <h2 className="font-heading text-lg font-semibold text-[#312E81]">
                  {userStatus !== 'active'
                    ? 'Account restricted'
                    : 'Host verification required before managing listings'}
                </h2>
                <p className="text-sm text-[#64748B]">
                  {userStatus !== 'active'
                    ? 'Your owner account is currently suspended or inactive and cannot manage properties or availability.'
                    : 'Only approved hosts can view property metrics and update availability. Complete or check your host application first.'}
                </p>
              </div>
            </div>
            <div>
              <Link
                to="/owner/application"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#312E81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#43309F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
              >
                Go to host application
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </Card>
        ) : refused ? (
          <ErrorState
            title="Could not load owner dashboard"
            description={refused.message}
            onRetry={session.retryAccess}
          />
        ) : dashboardQuery.isPending ? (
          <div className="space-y-4">
            {isOverview && (
              <Skeleton label="Loading welcome summary" className="h-28 w-full rounded-2xl" />
            )}
            <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
              <Skeleton label="Loading listing stats" className="h-28 w-full rounded-2xl" />
              <Skeleton label="Loading visit stats" className="h-28 w-full rounded-2xl" />
              <Skeleton label="Loading bed stats" className="h-28 w-full rounded-2xl" />
              <Skeleton label="Loading alerts" className="h-28 w-full rounded-2xl" />
            </div>
            <Skeleton label="Loading properties" className="h-44 w-full rounded-2xl" />
          </div>
        ) : dashboardQuery.error && !data ? (
          <ErrorState
            title="Could not load owner dashboard"
            description={
              dashboardQuery.error instanceof Error
                ? dashboardQuery.error.message
                : 'Please try again in a moment.'
            }
            onRetry={() => void dashboardQuery.refetch()}
          />
        ) : data ? (
          <>
            {dashboardQuery.isRefetchError || selectedQuery.isRefetchError ? (
              <p
                role="alert"
                className="rounded-xl border border-amber-300 bg-[#FEF3C7] px-3.5 py-2.5 text-sm text-[#92400E]"
              >
                Couldn’t refresh your dashboard. Showing the last loaded information.
              </p>
            ) : null}

            {isOverview ? (
              <>
                <WelcomeCard
                  firstName={firstName}
                  properties={listingCounts.total}
                  pendingVisits={pendingVisitCount}
                  openBeds={openBeds}
                />

                {/* Performance & Analytics Charts (real data only) */}
                <OverviewCharts
                  properties={properties}
                  loadAllProperties={loadAllProperties}
                  range={range}
                  onRangeChange={setRange}
                  analytics={analytics}
                  analyticsFailed={analyticsQuery.isError}
                  onRetry={() => void analyticsQuery.refetch()}
                  totalBeds={totalBeds}
                  openBeds={openBeds}
                />

                <OverviewKpis
                  trend={canRead ? trendQuery.data : undefined}
                  listings={listingCounts}
                  properties={properties}
                  pendingVisits={pendingVisitCount}
                  openBeds={openBeds}
                  totalBeds={totalBeds}
                  rooms={roomCount}
                  stale={anyStale}
                />

                {/* Balanced Two-Column Main Grid */}
                <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_336px]">
                  <div className="min-w-0 space-y-5">
                    <IncomingVisitsCard ownerId={ownerId} pendingCount={pendingVisitCount} />
                    <OverviewPropertiesCard properties={properties} />
                  </div>

                  {/* Right Column (sticky on desktop) */}
                  <div className="grid grid-cols-1 items-start gap-5 sm:max-lg:grid-cols-2 sm:max-lg:[&>:first-child]:row-span-2 lg:sticky lg:top-[calc(var(--nav-offset)+12px)]">
                    {/* 1. Bed availability summary card */}
                    <section
                      aria-labelledby="overview-beds-heading"
                      className={cn(
                        'relative overflow-hidden rounded-2xl border border-[#A7F3D0] bg-gradient-to-b from-[#F0FDF9] via-white to-white p-4 pt-5 sm:p-5',
                        CARD_SHADOW,
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#10B981] via-[#14B8A6] to-[#0D9488]"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#10B981] to-[#0D9488] text-white shadow-sm">
                            <BedDouble aria-hidden="true" className="h-4 w-4" />
                          </span>
                          <h2
                            id="overview-beds-heading"
                            className="font-heading text-base! font-semibold! leading-6! text-[#231E5C] xl:text-lg!"
                          >
                            Bed availability
                          </h2>
                        </div>
                        <span
                          className={cn(
                            'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                            anyStale
                              ? 'bg-[#FEF3C7] text-[#92400E]'
                              : 'bg-[#DCFCE7] text-[#047857]',
                          )}
                        >
                          {anyStale ? 'Check counts' : 'Current'}
                        </span>
                      </div>

                      <p className="mt-4 font-heading text-xl font-bold text-[#1E1B4B]">
                        {openBeds} of {totalBeds} beds open
                      </p>
                      <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                        <div
                          style={{ width: `${openRatioPct}%` }}
                          className="h-full rounded-full bg-gradient-to-r from-[#1E9E89] to-[#10B981] transition-[width] duration-500"
                        />
                      </div>
                      <p className="mt-1.5 text-[11.5px] text-[#64748B]">
                        {totalBeds > 0
                          ? `${openRatioPct}% currently available`
                          : 'No rooms configured'}
                      </p>

                      {roomTypeBreakdown.length > 0 && (
                        <ul className="mt-3 space-y-2 text-xs">
                          {roomTypeBreakdown.map((row) => (
                            <li
                              key={row.label}
                              className="rounded-xl border border-[#ECE9F6] bg-[#F8F9FC] px-3 py-2.5"
                            >
                              <span className="flex items-center justify-between gap-2 leading-4">
                                <span className="font-medium text-[#334155]">{row.label}</span>
                                <span className="shrink-0 font-semibold tabular-nums text-[#047857]">
                                  {row.open} / {row.total} open
                                </span>
                              </span>
                              <span
                                aria-hidden="true"
                                className="mt-2 block h-1 overflow-hidden rounded-full bg-[#E2E8F0]"
                              >
                                <span
                                  className="block h-full rounded-full bg-[#1E9E89] transition-[width] duration-500"
                                  style={{
                                    width: `${row.total > 0 ? Math.min(100, (row.open / row.total) * 100) : 0}%`,
                                  }}
                                />
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}

                      <Link
                        to="/owner/availability"
                        className="group mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#5B3FF6] px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-[#4B31E0] hover:shadow-md motion-safe:hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
                      >
                        <span>Update availability</span>
                        <ArrowRight
                          aria-hidden="true"
                          className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                        />
                      </Link>
                    </section>

                    {/* 2. Verified Host · Sikkim card with breathing emerald halo */}
                    <section
                      aria-labelledby="overview-verified-host-heading"
                      className={cn(
                        'group relative overflow-hidden rounded-2xl border border-[#6EE7B7]/85 bg-[radial-gradient(circle_at_50%_18%,rgba(16,185,129,0.20)_0%,rgba(236,253,245,0.55)_42%,#FFFFFF_76%)] p-4 sm:p-5',
                        CARD_SHADOW,
                      )}
                    >
                      <div className="flex flex-col items-center text-center">
                        <div className="relative flex h-20 w-20 items-center justify-center">
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute -inset-4 rounded-full bg-[radial-gradient(circle,rgba(16,185,129,0.28)_0%,rgba(52,211,153,0.14)_45%,rgba(16,185,129,0)_74%)] motion-safe:host-halo-breathe"
                          />
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 rounded-full border border-[#34D399]/70 bg-[#10B981]/10 opacity-0 motion-safe:host-halo-ripple"
                          />
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 rounded-full border border-[#34D399]/70 bg-[#10B981]/10 opacity-0 motion-safe:host-halo-ripple-delayed"
                          />
                          <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-[#10B981]/22">
                            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-[#10B981] to-[#059669] shadow-md transition-transform duration-300 motion-safe:group-hover:scale-105">
                              <BadgeCheck
                                aria-hidden="true"
                                className="h-7 w-7 fill-white text-[#059669]"
                              />
                            </div>
                          </div>
                        </div>

                        <h2
                          id="overview-verified-host-heading"
                          className="mt-3 font-heading text-[15px]! font-bold leading-snug text-[#1E1B4B] xl:text-base!"
                        >
                          Verified Host · Sikkim
                        </h2>
                        <p className="mt-1 text-xs text-[#475569]">
                          Approved for listings and student discovery.
                        </p>
                      </div>

                      <Link
                        to="/owner/application"
                        className="group/btn mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#6EE7B7] bg-white px-4 text-xs font-semibold text-[#047857] transition-colors hover:bg-[#ECFDF5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]"
                      >
                        <span>View application</span>
                        <ArrowRight
                          aria-hidden="true"
                          className="h-3.5 w-3.5 transition-transform group-hover/btn:translate-x-0.5"
                        />
                      </Link>
                    </section>

                    {/* 3. Keep listings fresh */}
                    <section
                      aria-labelledby="overview-fresh-heading"
                      className="relative isolate overflow-hidden rounded-2xl bg-gradient-to-br from-[#5B3FF6] to-[#312E81] p-4 text-white shadow-[0_14px_34px_-18px_rgba(35,30,92,0.45)] sm:p-5"
                    >
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -right-14 -top-16 -z-10 h-44 w-44 rounded-full bg-[radial-gradient(circle,rgba(196,181,253,0.38)_0%,rgba(196,181,253,0)_70%)]"
                      />
                      <h2
                        id="overview-fresh-heading"
                        className="font-heading text-base! font-semibold! leading-6! text-white!"
                      >
                        Keep listings fresh
                      </h2>
                      <p className="mt-1 max-w-none! text-xs leading-5 text-white/90">
                        {staleAvailability.length > 0
                          ? `${staleAvailability.length} live ${
                              staleAvailability.length === 1 ? 'listing needs' : 'listings need'
                            } a bed count check. Students trust recent numbers.`
                          : 'Bed counts on your live listings are up to date.'}
                      </p>
                      <div className="mt-3 flex flex-col gap-2">
                        <Link
                          to="/owner/properties/new"
                          className="group/add inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-white px-4 text-xs font-semibold text-[#1E1B4B] transition-colors hover:bg-[#F5F3FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                        >
                          <Plus aria-hidden="true" className="h-3.5 w-3.5 text-[#5B3FF6]" />
                          Add new property
                          <ArrowRight
                            aria-hidden="true"
                            className="h-3.5 w-3.5 transition-transform motion-safe:group-hover/add:translate-x-1"
                          />
                        </Link>
                        <Link
                          to="/owner/reports"
                          className="group/reports inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/30 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                        >
                          Check my reports
                          <ArrowRight
                            aria-hidden="true"
                            className="h-3.5 w-3.5 transition-transform motion-safe:group-hover/reports:translate-x-1"
                          />
                        </Link>
                      </div>
                    </section>
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* Focused 4-Color Availability KPI Strip */}
                <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
                  <div
                    className={cn(
                      'relative overflow-hidden rounded-2xl border border-[#DDD6FE] bg-gradient-to-b from-[#F5F3FF] via-white to-white p-4 pt-5',
                      CARD_SHADOW,
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#5B3FF6] to-[#7C3AED]"
                    />
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[#475569]">Total beds</p>
                        <p className="mt-1 font-heading text-2xl font-bold tabular-nums text-[#1E1B4B]">
                          {totalBeds}
                        </p>
                      </div>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#5B3FF6] to-[#7C3AED] text-white shadow-xs">
                        <Layers className="h-4.5 w-4.5" aria-hidden="true" />
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-[#64748B]">
                      Across {roomCount} {roomCount === 1 ? 'room' : 'rooms'}
                    </p>
                  </div>

                  <div
                    className={cn(
                      'relative overflow-hidden rounded-2xl border border-[#99F6E4] bg-gradient-to-b from-[#F0FDFA] via-white to-white p-4 pt-5',
                      CARD_SHADOW,
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#0D9488] to-[#14B8A6]"
                    />
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[#475569]">Open beds</p>
                        <p className="mt-1 font-heading text-2xl font-bold tabular-nums text-[#0F766E]">
                          {openBeds}
                        </p>
                      </div>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0D9488] to-[#14B8A6] text-white shadow-xs">
                        <DoorOpen className="h-4.5 w-4.5" aria-hidden="true" />
                      </span>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E2E8F0]">
                        <span
                          className="block h-full rounded-full bg-[#0D9488] transition-[width] duration-500"
                          style={{ width: `${openRatioPct}%` }}
                        />
                      </span>
                      <span className="text-[11px] font-semibold tabular-nums text-[#0F766E]">
                        {openRatioPct}%
                      </span>
                    </div>
                  </div>

                  <div
                    className={cn(
                      'relative overflow-hidden rounded-2xl border border-[#FECDD3] bg-gradient-to-b from-[#FFF1F2] via-white to-white p-4 pt-5',
                      CARD_SHADOW,
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#E11D48] to-[#F43F5E]"
                    />
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[#475569]">Full rooms</p>
                        <p className="mt-1 font-heading text-2xl font-bold tabular-nums text-[#BE123C]">
                          {fullRoomsCount}
                        </p>
                      </div>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#E11D48] to-[#F43F5E] text-white shadow-xs">
                        <Ban className="h-4.5 w-4.5" aria-hidden="true" />
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-[#64748B]">
                      {fullRoomsCount === 0 ? 'All rooms have open beds' : '0 open beds right now'}
                    </p>
                  </div>

                  <div
                    className={cn(
                      'relative overflow-hidden rounded-2xl border border-[#FDE68A] bg-gradient-to-b from-[#FFFBEB] via-white to-white p-4 pt-5',
                      CARD_SHADOW,
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#F59E0B] to-[#EA580C]"
                    />
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-[#475569]">Needs check</p>
                        <p className="mt-1 font-heading text-2xl font-bold tabular-nums text-[#B45309]">
                          {staleAvailability.length}
                        </p>
                      </div>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F59E0B] to-[#EA580C] text-white shadow-xs">
                        <Clock className="h-4.5 w-4.5" aria-hidden="true" />
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-[#64748B]">
                      {staleAvailability.length === 0
                        ? 'All counts are fresh'
                        : `Older than ${data.stale_threshold_days} days`}
                    </p>
                  </div>
                </div>

                {/* Compact stale jump bar (only when listings need confirmation) */}
                {staleAvailability.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-2.5 text-xs text-[#92400E]">
                    <Clock className="h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
                    <span className="font-semibold">
                      {staleAvailability.length}{' '}
                      {staleAvailability.length === 1 ? 'listing needs' : 'listings need'} a quick
                      bed count check:
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {staleAvailability.map((item) => (
                        <Link
                          key={`stale-jump-${item.property_id}`}
                          to={{ search: `?property=${encodeURIComponent(item.property_id)}` }}
                          aria-label={`Update beds for ${item.property_name}`}
                          className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-[#FCD34D] bg-white px-2.5 font-semibold text-[#92400E] transition hover:bg-[#FEF3C7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D97706]"
                        >
                          Check {item.property_name}
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Filter + Search Toolbar */}
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div
                    role="group"
                    aria-label="Filter properties by availability"
                    className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5"
                  >
                    {(
                      [
                        { id: 'all', label: 'All', short: 'All', count: properties.length },
                        {
                          id: 'open',
                          label: 'Open beds',
                          short: 'Open',
                          count: openPropertiesCount,
                        },
                        {
                          id: 'full',
                          label: 'Has full room',
                          short: 'Full',
                          count: fullRoomsPropertiesCount,
                        },
                        {
                          id: 'stale',
                          label: 'Needs check',
                          short: 'Check',
                          count: stalePropertiesCount,
                        },
                      ] as const
                    ).map((tab) => {
                      const active = availFilter === tab.id;
                      const activeClass =
                        tab.id === 'stale'
                          ? 'bg-[#D97706] text-white'
                          : tab.id === 'full'
                            ? 'bg-[#E11D48] text-white'
                            : tab.id === 'open'
                              ? 'bg-[#0D9488] text-white'
                              : 'bg-[#1E1B4B] text-white';
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setAvailFilter(tab.id)}
                          aria-label={`${tab.label} (${tab.count})`}
                          aria-pressed={active}
                          className={cn(
                            'inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] sm:px-3.5',
                            active
                              ? cn('border-transparent shadow-xs', activeClass)
                              : 'border-[#E3DFEF] bg-white text-[#475569] hover:border-[#C7D2FE] hover:text-[#1E1B4B]',
                          )}
                        >
                          <span className="sm:hidden">{tab.short}</span>
                          <span className="hidden sm:inline">{tab.label}</span>
                          <span
                            className={cn(
                              'rounded-full px-1.5 py-0.5 text-[10.5px] font-bold tabular-nums',
                              active ? 'bg-white/20 text-white' : 'bg-[#F1F5F9] text-[#475569]',
                            )}
                          >
                            {tab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={availSearch}
                      onChange={(e) => setAvailSearch(e.target.value)}
                      placeholder="Search property or area..."
                      aria-label="Search properties by name or area"
                      className="min-h-[40px] w-full rounded-xl border border-[#DDD8EB] bg-white pl-9 pr-9 text-sm text-[#1E1B4B] placeholder:text-[#94A3B8] focus:border-[#6D4AFF] focus:outline-none focus:ring-2 focus:ring-[#6D4AFF]/20 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:hidden"
                    />
                    {availSearch ? (
                      <button
                        type="button"
                        onClick={() => setAvailSearch('')}
                        aria-label="Clear search"
                        className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#1E1B4B]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Full-Width Properties & Room Availability Editors */}
                <section
                  id="availability"
                  ref={availabilitySectionRef}
                  tabIndex={-1}
                  aria-labelledby="availability-heading"
                  className="space-y-4 focus:outline-none"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2
                      id="availability-heading"
                      className="font-heading text-xl font-semibold text-[#1E1B4B]"
                    >
                      Your listings &amp; bed availability
                    </h2>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-[#64748B]">
                      <span className="inline-flex items-center gap-1.5">
                        <span aria-hidden="true" className="h-2 w-3.5 rounded-[3px] bg-[#0D9488]" />
                        Open
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span aria-hidden="true" className="h-2 w-3.5 rounded-[3px] bg-[#CBD5E1]" />
                        Occupied
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span aria-hidden="true" className="h-2 w-3.5 rounded-[3px] bg-[#E11D48]" />
                        Full
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span aria-hidden="true" className="h-2 w-3.5 rounded-[3px] bg-[#6D4AFF]" />
                        Unsaved
                      </span>
                      <span className="text-[#94A3B8]">
                        Showing {filteredAvailabilityProperties.length} of{' '}
                        {data.total_properties ?? properties.length}
                      </span>
                    </div>
                  </div>

                  {loadSelected ? (
                    <div className="space-y-2">
                      {selectedQuery.isPending ? (
                        <Skeleton
                          label="Loading selected listing"
                          className="h-36 w-full rounded-2xl"
                        />
                      ) : selectedProperty ? (
                        <OwnerPropertyCard property={selectedProperty} {...cardProps} />
                      ) : (
                        <div
                          role="alert"
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-[#FEF3C7] px-3.5 py-2.5 text-sm text-[#92400E]"
                        >
                          <span>
                            {selectedQuery.isError
                              ? 'Couldn’t load the selected listing.'
                              : 'The selected listing was not found among your listings.'}
                          </span>
                          {selectedQuery.isError ? (
                            <Button
                              variant="secondary"
                              size="small"
                              onClick={() => void selectedQuery.refetch()}
                              className="min-h-[44px]"
                            >
                              Try again
                            </Button>
                          ) : null}
                        </div>
                      )}
                      <Link
                        to={{ search: '' }}
                        className="inline-flex min-h-[44px] items-center rounded-xl px-3 py-2 text-xs font-semibold text-[#312E81] hover:bg-[#F3F0FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
                      >
                        Close selected listing
                      </Link>
                    </div>
                  ) : null}

                  {(data.total_properties ?? properties.length) === 0 ? (
                    <EmptyState
                      title="No listings yet"
                      description="Create your first property listing to manage room bed availability."
                      action={
                        <Link
                          to="/owner/properties/new"
                          className="mt-2 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#6D4AFF] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#5538D6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                          Create your first property
                        </Link>
                      }
                    />
                  ) : filteredAvailabilityProperties.length === 0 ? (
                    <Card className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-[#D8D3E8] bg-white px-4 py-10 text-center">
                      <p className="text-sm font-semibold text-[#1E1B4B]">
                        No properties match your filter
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setAvailFilter('all');
                          setAvailSearch('');
                        }}
                        className="mt-1 inline-flex min-h-[38px] items-center rounded-xl bg-[#F3F1FE] px-4 text-xs font-semibold text-[#4338CA] hover:bg-[#E7E3FC]"
                      >
                        Clear filters
                      </button>
                    </Card>
                  ) : (
                    <div className="space-y-4">
                      {filteredAvailabilityProperties.map((prop) => (
                        <OwnerPropertyCard key={prop.id} property={prop} {...cardProps} />
                      ))}
                    </div>
                  )}

                  {(data.total_properties ?? 0) > (data.limit ?? PAGE_LIMIT) ? (
                    <div className="flex items-center justify-between pt-2">
                      <Button
                        variant="secondary"
                        size="small"
                        disabled={offset === 0}
                        onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_LIMIT))}
                        className="min-h-[44px]"
                      >
                        Previous
                      </Button>
                      <span className="text-xs text-[#64748B]">
                        Page {Math.floor(offset / PAGE_LIMIT) + 1} of{' '}
                        {Math.ceil((data.total_properties ?? 0) / PAGE_LIMIT)}
                      </span>
                      <Button
                        variant="secondary"
                        size="small"
                        disabled={
                          offset + (data.limit ?? PAGE_LIMIT) >= (data.total_properties ?? 0)
                        }
                        onClick={() => setOffset((prev) => prev + PAGE_LIMIT)}
                        className="min-h-[44px]"
                      >
                        Next
                      </Button>
                    </div>
                  ) : null}
                </section>
              </>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
