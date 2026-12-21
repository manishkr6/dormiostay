import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  MessageSquareOff,
  Plus,
  ShieldAlert,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { ownerPropertyCardId } from '../../components/owner/owner-property-card-id';
import { OwnerPropertyCard } from '../../components/owner/OwnerPropertyCard';
import { PageHead } from '../../components/seo/PageHead';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { Skeleton } from '../../components/ui/skeleton';
import { useAuth } from '../../lib/auth-store';
import { isAccessRefusal, useOwnerAvailabilitySession } from '../../lib/owner-availability-session';
import {
  getOwnerDashboard,
  ownerDashboardPropertyQueryKey,
  ownerDashboardQueryKey,
} from '../../lib/owner-dashboard-api';
import { getMyProfileApi } from '../../lib/profile-api';

const PAGE_LIMIT = 20;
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
    queryKey: ownerDashboardQueryKey(ownerId, PAGE_LIMIT, offset),
    queryFn: ({ signal }) =>
      session.read(() => getOwnerDashboard({ limit: PAGE_LIMIT, offset }, signal), signal),
    retry: false,
    // Offline reads fail visibly instead of pausing, and returning to the page always re-reads:
    // a write whose response was discarded may have changed the server state.
    networkMode: 'always',
    refetchOnMount: 'always',
  });
  const data = canRead ? dashboardQuery.data : undefined;

  // Attention items cover every listing, but only one page of listings is shown. A selected
  // listing that is not on this page is loaded on its own.
  const selectedOnPage = data?.properties.some((prop) => prop.id === selectedPropertyId) ?? false;
  const loadSelected = data !== undefined && selectedPropertyId !== null && !selectedOnPage;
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
  const selectedProperty = loadSelected ? selectedQuery.data?.properties[0] : undefined;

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

  const notApproved = !isApprovedOwner || refused?.code === 'OWNER_NOT_APPROVED';

  const hasAttentionItems =
    data &&
    (data.needs_attention.changes_requested.length > 0 ||
      data.needs_attention.stale_availability.length > 0 ||
      data.needs_attention.pending_visits.length > 0);

  const cardProps = {
    staleThresholdDays: data?.stale_threshold_days ?? 14,
    session,
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
      <p className="sr-only" role="status" aria-live="polite" aria-label="Availability updates">
        {announcement}
      </p>
      <PageHead
        title={initialFocus === 'availability' ? 'Owner Availability' : 'Owner Dashboard'}
        description="Monitor your listings, pending visit requests, and update room bed availability."
      />

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#6D4AFF]">
            Owner Studio
          </p>
          <h1 className="font-heading text-2xl font-bold text-[#312E81] sm:text-3xl">
            {initialFocus === 'availability' ? 'Availability & overview' : 'Owner overview'}
          </h1>
          <p className="text-sm text-[#64748B]">
            Track listing status, visit requests, and keep bed availability current.
          </p>
        </div>

        {isApprovedOwner && !notApproved ? (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/owner/properties"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#CFCABD] bg-white px-4 py-2 text-sm font-semibold text-[#312E81] transition-colors hover:border-[#6D4AFF] hover:bg-[#F3F0FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
            >
              Manage properties
            </Link>
            <Link
              to="/owner/properties/new"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#6D4AFF] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#5538D6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add new property
            </Link>
          </div>
        ) : null}
      </div>

      {profileQuery.isPending ? (
        <div className="space-y-3">
          <Skeleton label="Checking owner eligibility" className="h-24 w-full rounded-2xl" />
          <Skeleton label="Loading owner dashboard" className="h-36 w-full rounded-2xl" />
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
          <div className="grid gap-4 sm:grid-cols-3">
            <Skeleton label="Loading listing stats" className="h-28 w-full rounded-2xl" />
            <Skeleton label="Loading visit stats" className="h-28 w-full rounded-2xl" />
            <Skeleton label="Loading enquiry status" className="h-28 w-full rounded-2xl" />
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

          {/* Stat Cards */}
          <section aria-label="Dashboard statistics" className="grid gap-4 sm:grid-cols-3">
            <Card className="border border-[#E5E2DA] bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-[#64748B]">
                    Listings
                  </p>
                  <p className="mt-1 font-heading text-3xl font-bold text-[#312E81]">
                    {data.listing_counts.total}
                  </p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#EDE9FE] text-[#6D4AFF]">
                  <Building2 className="h-5 w-5" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-3 text-xs text-[#64748B]">
                {data.listing_counts.approved} live · {data.listing_counts.pending_review} in review
                · {data.listing_counts.changes_requested} changes requested ·{' '}
                {data.listing_counts.draft} drafts · {data.listing_counts.rejected} rejected ·{' '}
                {data.listing_counts.suspended} suspended · {data.listing_counts.archived} archived
              </p>
            </Card>

            <Card className="border border-[#E5E2DA] bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-[#64748B]">
                    Pending visit requests
                  </p>
                  <p className="mt-1 font-heading text-3xl font-bold text-[#312E81]">
                    {data.pending_visit_requests_count}
                  </p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#EDE9FE] text-[#6D4AFF]">
                  <CalendarClock className="h-5 w-5" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-3 text-xs text-[#64748B]">
                {data.pending_visit_requests_count > 0
                  ? 'Students are waiting for your reply.'
                  : 'No pending visit requests right now.'}
              </p>
              <Link
                to="/owner/visits"
                className="mt-1 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl text-xs font-semibold text-[#312E81] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
              >
                Open visits
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Card>

            <Card className="border border-[#E5E2DA] bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-[#64748B]">
                    Enquiries
                  </p>
                  <p className="mt-1 font-heading text-lg font-semibold text-[#312E81]">
                    Not yet enabled
                  </p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F3F1EC] text-[#64748B]">
                  <MessageSquareOff className="h-5 w-5" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-3 text-xs text-[#64748B]">
                {data.enquiries.label} — in-platform messaging is not active yet.
              </p>
            </Card>
          </section>

          {/* Needs Attention */}
          <section aria-labelledby="needs-attention-heading" className="space-y-3">
            <h2
              id="needs-attention-heading"
              className="font-heading text-xl font-semibold text-[#312E81]"
            >
              Needs attention
            </h2>
            {!hasAttentionItems ? (
              <Card className="flex items-center gap-3 border border-[#E5E2DA] bg-white p-4">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[#16865B]" aria-hidden="true" />
                <p className="text-sm text-[#171923]">
                  Everything looks up to date — no pending changes, stale availability, or waiting
                  visits.
                </p>
              </Card>
            ) : (
              <div className="space-y-2.5">
                {data.needs_attention.changes_requested.map((item) => (
                  <Card
                    key={`changes-${item.property_id}`}
                    className="flex flex-wrap items-center justify-between gap-3 border border-amber-300 bg-[#FEF3C7]/50 p-4"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#92400E]"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-sm font-semibold text-[#312E81]">
                          Changes requested: {item.property_name}
                        </p>
                        {item.review_notes ? (
                          <p className="text-xs text-[#92400E]">{item.review_notes}</p>
                        ) : null}
                      </div>
                    </div>
                    <Link
                      to={`/owner/properties/${item.property_id}/edit`}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#312E81] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#43309F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
                    >
                      Edit listing
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </Card>
                ))}

                {data.needs_attention.stale_availability.map((item) => (
                  <Card
                    key={`stale-${item.property_id}`}
                    className="flex flex-wrap items-center justify-between gap-3 border border-amber-300 bg-[#FEF3C7]/40 p-4"
                  >
                    <div className="flex items-start gap-2.5">
                      <Clock
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#92400E]"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-sm font-semibold text-[#312E81]">
                          {item.last_availability_update_at === null
                            ? `Confirm availability: ${item.property_name}`
                            : `Availability older than ${data.stale_threshold_days} days: ${item.property_name}`}
                        </p>
                        <p className="text-xs text-[#92400E]">
                          {item.last_availability_update_at === null
                            ? 'Availability has never been confirmed on this live listing.'
                            : 'Students trust recent bed counts. Confirm or update below.'}
                        </p>
                      </div>
                    </div>
                    <Link
                      to={{ search: `?property=${encodeURIComponent(item.property_id)}` }}
                      aria-label={`Update beds for ${item.property_name}`}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#CFCABD] bg-white px-3.5 py-2 text-xs font-semibold text-[#312E81] hover:border-[#6D4AFF] hover:bg-[#F3F0FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
                    >
                      Update beds
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </Card>
                ))}

                {data.needs_attention.pending_visits.map((item) => (
                  <Card
                    key={`visits-${item.property_id}`}
                    className="flex flex-wrap items-center justify-between gap-3 border border-[#E5E2DA] bg-white p-4"
                  >
                    <div className="flex items-start gap-2.5">
                      <CalendarClock
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#6D4AFF]"
                        aria-hidden="true"
                      />
                      <div>
                        <p className="text-sm font-semibold text-[#312E81]">
                          {item.pending_count}{' '}
                          {item.pending_count === 1
                            ? 'pending visit request'
                            : 'pending visit requests'}{' '}
                          for {item.property_name}
                        </p>
                        <p className="text-xs text-[#64748B]">
                          Accept, reject or suggest another time.
                        </p>
                      </div>
                    </div>
                    <Link
                      to="/owner/visits"
                      aria-label={`Review visit requests for ${item.property_name}`}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#312E81] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#43309F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
                    >
                      Review requests
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </Card>
                ))}
              </div>
            )}
          </section>

          {/* Properties & Availability */}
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
                className="font-heading text-xl font-semibold text-[#312E81]"
              >
                Your listings &amp; bed availability
              </h2>
              <span className="text-xs text-[#64748B]">
                Showing {data.properties.length} of {data.total_properties}
              </span>
            </div>

            {loadSelected ? (
              <div className="space-y-2">
                {selectedQuery.isPending ? (
                  <Skeleton label="Loading selected listing" className="h-36 w-full rounded-2xl" />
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

            {data.total_properties === 0 ? (
              <EmptyState
                title="No listings yet"
                description="Create your first property listing to track status, receive visit requests, and update room bed availability."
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
            ) : (
              <div className="space-y-4">
                {data.properties.map((prop) => (
                  <OwnerPropertyCard key={prop.id} property={prop} {...cardProps} />
                ))}
              </div>
            )}

            {data.total_properties > data.limit ? (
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
                  {Math.ceil(data.total_properties / PAGE_LIMIT)}
                </span>
                <Button
                  variant="secondary"
                  size="small"
                  disabled={offset + data.limit >= data.total_properties}
                  onClick={() => setOffset((prev) => prev + PAGE_LIMIT)}
                  className="min-h-[44px]"
                >
                  Next
                </Button>
              </div>
            ) : null}
          </section>
        </>
      ) : null}
    </div>
  );
}
