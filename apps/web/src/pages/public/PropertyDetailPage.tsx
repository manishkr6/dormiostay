// T-27 public property details page (/property/:slug). Public-safe data only: the API returns the
// same projection to everyone, and an authorised Owner/Admin preview (?preview=true) is marked,
// noindex, never shared, never counted and never cached beyond the open page.
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { ChevronLeft, EyeOff } from 'lucide-react';
import { PageHead } from '../../components/seo/PageHead';
import { ReportDialog, type ReportTarget } from '../../components/reports/ReportDialog';
import {
  RequestVisitDialog,
  type VisitRequestTarget,
} from '../../components/visits/RequestVisitDialog';
import { PropertyGallery } from '../../components/property/detail/PropertyGallery';
import { ReviewsSection } from '../../components/property/detail/ReviewsSection';
import {
  AmenitiesSection,
  HouseRulesSection,
  LocationSection,
  MobileActionBar,
  MobilePropertySummary,
  OverviewSection,
  PropertyInfoCard,
  ReportLink,
  RoomsSection,
  SectionNav,
  SimilarPropertiesSection,
} from '../../components/property/detail/PropertyDetailSections';
import {
  localityText,
  rentText,
  summarizeProperty,
  type PropertySummary,
} from '../../lib/property-detail-format';
import { Modal } from '../../components/ui/modal';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { Skeleton } from '../../components/ui/skeleton';
import { ApiError } from '../../lib/api-client';
import { useOptionalAuth } from '../../lib/auth-store';
import { usePublicMasterData } from '../../lib/master-data-api';
import {
  cloudinaryDisplayUrl,
  isPropertyNotFound,
  normalizeInstitutionId,
  propertyCanonicalUrl,
  propertyViewerKey,
  recordPropertyView,
  usePublicPropertyDetail,
  type PublicPropertyDetail,
} from '../../lib/property-detail-api';
import { usePublicPropertySearch } from '../../lib/public-discovery-api';
import { ToastContext } from '../../lib/toast-context';
import { useMediaQuery } from '../../lib/use-media-query';

const CONTAINER = 'mx-auto w-full max-w-[1280px] px-4 sm:px-6 lg:px-8';

/** Legacy /properties/:slug links (T-25/T-26) land on the canonical route, keeping the query. */
export function LegacyPropertyRedirect() {
  const { slug = '' } = useParams();
  const { search } = useLocation();
  return <Navigate replace to={`/property/${encodeURIComponent(slug)}${search}`} />;
}

function buildJsonLd(detail: PublicPropertyDetail, url: string, summary: PropertySummary) {
  const location = detail.location;
  const ld: Record<string, string | number | Record<string, string | number> | string[]> = {
    '@context': 'https://schema.org',
    '@type': 'LodgingBusiness',
    name: detail.name,
    url,
  };
  if (detail.description?.trim()) ld.description = detail.description.trim().slice(0, 500);
  const images = detail.images.slice(0, 5).map((image) => image.url);
  if (images.length) ld.image = images;
  if (location) {
    const address: Record<string, string> = {
      '@type': 'PostalAddress',
      streetAddress: location.public_address_text,
      addressCountry: 'IN',
    };
    if (location.location_name) address.addressLocality = location.location_name;
    ld.address = address;
    // Coordinates only when the owner published the exact location.
    if (location.is_exact_location === true) {
      ld.geo = {
        '@type': 'GeoCoordinates',
        latitude: location.public_latitude,
        longitude: location.public_longitude,
      };
    }
  }
  const rent = rentText(summary);
  if (rent) ld.priceRange = `${rent} per month`;
  return ld;
}

function DetailSkeleton({ isDesktop }: { isDesktop: boolean }) {
  return (
    <div className={isDesktop ? `${CONTAINER} pt-6` : ''} aria-busy="true">
      <Skeleton
        label="Loading property details"
        className={isDesktop ? 'aspect-[16/7] w-full rounded-[28px]' : 'aspect-[4/3] w-full'}
      />
      <div
        className={
          isDesktop ? 'mt-8 grid grid-cols-[minmax(0,1fr)_380px] gap-10' : `${CONTAINER} mt-5`
        }
      >
        <div className="space-y-3">
          <Skeleton label="Loading property name" className="h-8 w-2/3 rounded-lg" />
          <Skeleton label="Loading property location" className="h-4 w-1/2 rounded-lg" />
          <Skeleton label="Loading property description" className="h-24 w-full rounded-2xl" />
        </div>
        {isDesktop && <Skeleton label="Loading rent summary" className="h-72 rounded-[24px]" />}
      </div>
    </div>
  );
}

type ListingReport = ReportTarget & { opener: HTMLElement | null };

export function PropertyDetailPage() {
  const { slug = '' } = useParams();
  // T-30: the request dialog sits beside the page content, which is replaced by its loading
  // state whenever the session is re-checked, so the dialog and its input stay.
  const [request, setRequest] = useState<(VisitRequestTarget & { slug: string }) | null>(null);
  // T-32: the report dialog follows the same rule.
  const [report, setReport] = useState<(ListingReport & { slug: string }) | null>(null);
  const restoreFocus = (opener: HTMLElement | null | undefined) => {
    // After the dialog has released focus.
    setTimeout(() => {
      const main = document.getElementById('main-content');
      (opener?.isConnected ? opener : main)?.focus({ preventScroll: true });
    }, 0);
  };
  const closeRequest = useCallback(() => {
    setRequest(null);
    restoreFocus(request?.opener);
  }, [request]);
  const closeReport = useCallback(() => {
    setReport(null);
    restoreFocus(report?.opener);
  }, [report]);
  return (
    <>
      <PropertyDetailView
        onRequestVisit={(target) => setRequest({ ...target, slug })}
        onReport={(target) => setReport({ ...target, slug })}
      />
      {request?.slug === slug && <RequestVisitDialog target={request} onClose={closeRequest} />}
      {report?.slug === slug && <ReportDialog target={report} onClose={closeReport} />}
    </>
  );
}

function PropertyDetailView({
  onRequestVisit,
  onReport,
}: {
  onRequestVisit: (target: VisitRequestTarget) => void;
  onReport: (target: ListingReport) => void;
}) {
  const { slug = '' } = useParams();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const auth = useOptionalAuth();
  const toast = useContext(ToastContext);
  const isDesktop = useMediaQuery('(min-width: 1024px)');

  const preview = searchParams.get('preview') === 'true';
  const institutionId = normalizeInstitutionId(searchParams.get('institution_id'));
  // Session status, account, role and Admin MFA state: a preview is never reused across them.
  const viewerKey = propertyViewerKey(auth);
  // A preview waits for the session check so it is requested once, under the right identity.
  const detailQuery = usePublicPropertyDetail(slug, { institutionId, preview }, viewerKey, {
    enabled: slug !== '' && (!preview || auth?.status !== 'loading'),
  });
  // A definitive PROPERTY_NOT_FOUND overrides previously loaded details (withdrawn listing or
  // revoked preview) until a fresh success; a transient error with no denial keeps them on screen.
  const detail = detailQuery.visibleData;
  const isPreview = detail?.is_preview === true;

  const [shareFallbackUrl, setShareFallbackUrl] = useState<string | null>(null);

  // An institution that is no longer in the catalog is dropped instead of failing the page.
  const invalidInstitution =
    detailQuery.error instanceof ApiError && detailQuery.error.code === 'INVALID_INSTITUTION';
  useEffect(() => {
    if (!invalidInstitution) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('institution_id');
        return next;
      },
      { replace: true, state: { droppedInstitution: true } },
    );
  }, [invalidInstitution, setSearchParams]);
  const institutionNotice =
    (location.state as { droppedInstitution?: boolean } | null)?.droppedInstitution === true
      ? 'That campus is no longer listed, so no distance is shown.'
      : null;

  // Best-effort view count, once per page visit; never for previews.
  const countedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!detail || detail.is_preview || preview || countedFor.current === detail.slug) return;
    countedFor.current = detail.slug;
    void recordPropertyView(detail.slug);
  }, [detail, preview]);

  const { institutions } = usePublicMasterData(['institutions']);
  const locationId = detail?.location?.location_id ?? null;
  const similarQuery = usePublicPropertySearch(
    { location_id: locationId, institution_id: institutionId },
    { enabled: locationId !== null },
  );
  const similarItems = useMemo(
    () => (similarQuery.data?.items ?? []).filter((item) => item.id !== detail?.id).slice(0, 4),
    [similarQuery.data, detail?.id],
  );

  const summary = useMemo(() => (detail ? summarizeProperty(detail) : null), [detail]);
  const canonicalUrl = propertyCanonicalUrl(detail?.slug ?? slug);
  const returnTo = `${location.pathname}${institutionId ? `?institution_id=${institutionId}` : ''}`;

  const requestVisit = () => {
    if (!detail) return;
    onRequestVisit({
      propertyId: detail.id,
      propertyName: detail.name,
      rooms: detail.rooms,
      returnTo,
      isPreview,
      openedBy: auth?.user?.id ?? null,
      opener: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    });
  };
  const report = () => {
    if (!detail) return;
    onReport({
      kind: 'listing',
      propertyId: detail.id,
      label: detail.name,
      returnTo,
      openedBy: auth?.user?.id ?? null,
      opener: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    });
  };
  const share =
    detail && !isPreview
      ? async () => {
          const url = propertyCanonicalUrl(detail.slug);
          if (typeof navigator.share === 'function') {
            try {
              await navigator.share({ title: `${detail.name} | DormioStay`, url });
              return;
            } catch (error) {
              if (error instanceof DOMException && error.name === 'AbortError') return;
            }
          }
          try {
            await navigator.clipboard.writeText(url);
            toast?.({ message: 'Link copied to clipboard.', tone: 'success' });
          } catch {
            setShareFallbackUrl(url);
          }
        }
      : null;

  const selectInstitution = (id: string | null) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set('institution_id', id);
        else next.delete('institution_id');
        return next;
      },
      { replace: true },
    );
  };

  // ----------------------------------------------------------------------------- states
  if (!detail) {
    // A definitive denial stays in force through later network or server errors and retries.
    if (detailQuery.denied || (detailQuery.isError && !invalidInstitution)) {
      if (detailQuery.denied || isPropertyNotFound(detailQuery.error)) {
        return (
          <>
            <PageHead
              title="Stay not found"
              description="This stay isn’t available on DormioStay."
              noIndex
            />
            <div className={`${CONTAINER} py-16`}>
              <EmptyState
                title="We couldn’t find this stay"
                description="It may have been removed, or it isn’t available to view right now. Other verified stays are waiting for you."
                action={
                  <Link
                    to="/search"
                    className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary-600 px-5 text-sm font-semibold text-white hover:bg-primary-700"
                  >
                    Browse all stays
                  </Link>
                }
              />
            </div>
          </>
        );
      }
      const offline =
        detailQuery.error instanceof ApiError &&
        (detailQuery.error.code === 'NETWORK_ERROR' || detailQuery.error.code === 'TIMEOUT');
      return (
        <>
          <PageHead
            title="Stay details unavailable"
            description="Property details could not be loaded."
            noIndex
          />
          <div className={`${CONTAINER} py-16`}>
            <ErrorState
              title="We couldn’t load this stay"
              description={
                offline
                  ? 'We couldn’t reach DormioStay. Check your connection — the service may also be waking up — and try again.'
                  : 'Property details are unavailable right now. Please try again in a moment.'
              }
              onRetry={() => void detailQuery.refetch()}
            />
          </div>
        </>
      );
    }
    return (
      <>
        <PageHead title="Loading stay" description="Loading property details." noIndex />
        <DetailSkeleton isDesktop={isDesktop} />
      </>
    );
  }

  const s = summary as PropertySummary;
  const locality = localityText(detail);
  const rent = rentText(s);
  const coverUrl = detail.images.find((image) => image.is_cover)?.url ?? detail.images[0]?.url;
  const metaDescription = [
    detail.category_name ? `${detail.category_name} in ${locality ?? 'Sikkim'}` : locality,
    rent ? `Rent ${rent} per month` : null,
    s.availability?.label,
  ]
    .filter(Boolean)
    .join(' · ');
  const institutionChoice = {
    institutions: institutions.data ?? [],
    status: institutions.isError
      ? ('error' as const)
      : institutions.data
        ? ('ready' as const)
        : ('loading' as const),
    selectedId: institutionId,
    onSelect: selectInstitution,
    onRetry: () => void institutions.refetch(),
    notice: institutionNotice,
    pending: detailQuery.isPlaceholderData,
  };
  // Visits and Save are for students. Save hides itself; see SaveHeartButton.
  const visitAction = auth?.user?.role === 'owner' ? null : requestVisit;
  const actions = {
    onRequestVisit: visitAction,
    onShare: share,
    onReport: report,
    canSave: !isPreview,
  };
  const searchHref = locationId
    ? `/search?location_id=${encodeURIComponent(locationId)}`
    : '/search';

  return (
    <>
      <PageHead
        title={isPreview ? `Preview: ${detail.name}` : detail.name}
        description={metaDescription || `${detail.name} on DormioStay`}
        type="place"
        noIndex={isPreview}
        {...(isPreview ? {} : { url: canonicalUrl })}
        {...(coverUrl && !isPreview ? { image: cloudinaryDisplayUrl(coverUrl, 1200) } : {})}
        {...(isPreview ? {} : { jsonLd: buildJsonLd(detail, canonicalUrl, s) })}
      />
      <CanonicalLink href={isPreview ? null : canonicalUrl} />

      {isPreview && (
        <div role="status" className="border-b border-warning-text/20 bg-warning-bg">
          <p
            className={`${CONTAINER} flex items-center gap-2 py-3 text-sm font-semibold text-warning-text`}
          >
            <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            Preview — not public. Students can’t see this listing yet; this view is never shared or
            counted.
          </p>
        </div>
      )}

      <div className="min-h-screen bg-[#F7F6FB]">
        <div className={`${CONTAINER} pt-4 lg:pt-6`}>
          <Link
            to="/search"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[#EAE7F2] bg-white px-4 text-sm font-semibold text-[#231E5C] shadow-xs transition hover:border-[#C4B5FD] hover:text-[#5B3FF6]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            All stays
          </Link>
          {isDesktop && (
            <div className="mt-4">
              <PropertyGallery images={detail.images} propertyName={detail.name} layout="desktop" />
            </div>
          )}
        </div>
        {!isDesktop && (
          <div className="mt-3">
            <PropertyGallery images={detail.images} propertyName={detail.name} layout="mobile" />
          </div>
        )}

        <div className={CONTAINER}>
          <div className="mt-6 lg:mt-8 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-8 xl:grid-cols-[minmax(0,1fr)_380px] xl:gap-10">
            <div className="min-w-0 space-y-6">
              {!isDesktop && (
                <MobilePropertySummary
                  detail={detail}
                  summary={s}
                  onShare={share}
                  canSave={!isPreview}
                />
              )}
              {/* A direct child of the tall column, so the nav can stay sticky on desktop. */}
              <SectionNav showReviews={!isPreview} />
              <OverviewSection detail={detail} summary={s} />
              <RoomsSection rooms={detail.rooms} canRequestVisit={visitAction !== null} />
              <AmenitiesSection detail={detail} />
              <HouseRulesSection detail={detail} />
              <LocationSection detail={detail} summary={s} institution={institutionChoice} />
              <ReviewsSection
                key={JSON.stringify([detail.slug, viewerKey])}
                propertySlug={detail.slug}
                propertyName={detail.name}
                viewerKey={viewerKey}
                returnTo={returnTo}
                onReport={(target) =>
                  onReport({
                    ...target,
                    opener:
                      document.activeElement instanceof HTMLElement ? document.activeElement : null,
                  })
                }
                isPreview={isPreview}
              />
              {!isPreview && <ReportLink onReport={report} />}
            </div>
            {isDesktop && (
              <aside aria-label="Rent and actions" className="lg:sticky lg:top-[96px]">
                <PropertyInfoCard detail={detail} summary={s} actions={actions} />
              </aside>
            )}
          </div>

          {!isPreview && locationId && (
            <SimilarPropertiesSection
              locationName={detail.location?.location_name ?? null}
              status={similarQuery.isError ? 'error' : similarQuery.data ? 'ready' : 'loading'}
              items={similarItems}
              institutionId={institutionId}
              onRetry={() => void similarQuery.refetch()}
              searchHref={searchHref}
            />
          )}

          {!isDesktop ? (
            <MobileActionBar summary={s} onRequestVisit={visitAction} />
          ) : (
            <div className="h-16" />
          )}
        </div>
      </div>

      <Modal
        open={shareFallbackUrl !== null}
        onOpenChange={(open) => {
          if (!open) setShareFallbackUrl(null);
        }}
        trigger={<span className="hidden" aria-hidden="true" />}
        title="Copy this link"
        description="Your browser didn’t allow automatic copying. Select the link below and copy it."
      >
        <input
          readOnly
          aria-label="Link to this stay"
          value={shareFallbackUrl ?? ''}
          onFocus={(event) => event.currentTarget.select()}
          className="control w-full"
        />
      </Modal>
    </>
  );
}

/** Canonical <link> for public pages only; previews and error states get none. */
function CanonicalLink({ href }: { href: string | null }) {
  useEffect(() => {
    if (!href) return;
    const existing = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const element = existing ?? document.createElement('link');
    const previous = element.getAttribute('href');
    element.rel = 'canonical';
    element.href = href;
    if (!existing) document.head.append(element);
    return () => {
      if (!existing) element.remove();
      else if (previous === null) element.removeAttribute('href');
      else element.setAttribute('href', previous);
    };
  }, [href]);
  return null;
}
