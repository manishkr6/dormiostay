import { useCallback, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowLeft, ArrowRight, Compass, MapPin, X } from 'lucide-react';
import { PageHead } from '../../components/seo/PageHead';
import { PublicPropertyCard } from '../../components/property/PublicPropertyCard';
import { PropertyCardSkeleton } from '../../components/property/PropertyCardSkeleton';
import { AuthGateModal } from '../../components/property/AuthGateModal';
import { ExploreSearchPanel } from '../../components/search/ExploreSearchPanel';
import { SearchFiltersPanel } from '../../components/search/SearchFiltersPanel';
import { SearchFilterBottomSheet } from '../../components/search/SearchFilterBottomSheet';
import { cn } from '../../lib/utils';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { useOptionalAuth } from '../../lib/auth-store';
import { usePublicMasterData, type PublicLocation } from '../../lib/master-data-api';
import {
  FIXED_PUBLIC_SEARCH_PAGE_SIZE,
  isDiscoveryUnavailableError,
  usePublicPropertySearch,
  type PropertySearchSort,
  type PublicPropertySearchItem,
  type PublicPropertySearchParams,
} from '../../lib/public-discovery-api';
import {
  buildSearchPath,
  parseSearchUrlParams,
  serializeSearchUrlParams,
} from '../../lib/search-params';
import { formatRupees, sharingLabel } from '../../lib/properties-api';
import { useToast } from '../../lib/toast-context';

function getNearbyLocationSuggestions(
  currentLocationId: string | null,
  allLocations: PublicLocation[],
): PublicLocation[] {
  const selectable = allLocations.filter(
    (loc) => loc.type === 'city' || loc.type === 'neighbourhood',
  );
  if (!currentLocationId) {
    return selectable.slice(0, 4);
  }
  const current = allLocations.find((loc) => loc.id === currentLocationId);
  if (!current) {
    return selectable.slice(0, 4);
  }
  const siblings = selectable.filter(
    (loc) => loc.id !== currentLocationId && loc.parent_id === current.parent_id,
  );
  if (siblings.length > 0) {
    return siblings.slice(0, 4);
  }
  return selectable.filter((loc) => loc.id !== currentLocationId).slice(0, 4);
}

export function SearchResultsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const auth = useOptionalAuth();
  const toast = useToast();
  const [authGateProperty, setAuthGateProperty] = useState<string | null>(null);

  const { params: committedFilters, invalidParamsRemoved } = useMemo(
    () => parseSearchUrlParams(searchParams),
    [searchParams],
  );

  const { locations, institutions, amenities } = usePublicMasterData([
    'locations',
    'institutions',
    'amenities',
  ]);

  const locationList = useMemo(
    () => (locations.isError ? [] : (locations.data ?? [])),
    [locations.data, locations.isError],
  );
  const institutionList = useMemo(
    () => (institutions.isError ? [] : (institutions.data ?? [])),
    [institutions.data, institutions.isError],
  );
  const amenityList = useMemo(
    () => (amenities.isError ? [] : (amenities.data ?? [])),
    [amenities.data, amenities.isError],
  );

  const { data, isLoading, isFetching, isError, error, refetch } =
    usePublicPropertySearch(committedFilters);

  const discoveryDisabled = isError && isDiscoveryUnavailableError(error);

  const commitFilters = useCallback(
    (next: PublicPropertySearchParams) => {
      const serialized = serializeSearchUrlParams(next);
      setSearchParams(serialized, { replace: false });
    },
    [setSearchParams],
  );

  const clearAllFilters = () => {
    setSearchParams(new URLSearchParams(), { replace: false });
  };

  const hasActiveRoomFilters = Boolean(
    committedFilters.min_rent !== null ||
    committedFilters.max_rent !== null ||
    committedFilters.sharing_type ||
    committedFilters.available_only,
  );

  const locationById = useMemo(
    () => new Map(locationList.map((loc) => [loc.id, loc.name])),
    [locationList],
  );
  const institutionById = useMemo(
    () => new Map(institutionList.map((inst) => [inst.id, inst.name])),
    [institutionList],
  );
  const amenityById = useMemo(
    () => new Map(amenityList.map((am) => [am.id, am.name])),
    [amenityList],
  );

  const activeChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; onRemove: () => void }> = [];
    if (committedFilters.location_id) {
      chips.push({
        key: 'location_id',
        label: `Area: ${locationById.get(committedFilters.location_id) ?? 'Selected area'}`,
        onRemove: () => commitFilters({ ...committedFilters, location_id: null, page: 1 }),
      });
    }
    if (committedFilters.location_query) {
      chips.push({
        key: 'location_query',
        label: `Search: "${committedFilters.location_query}"`,
        onRemove: () => commitFilters({ ...committedFilters, location_query: null, page: 1 }),
      });
    }
    if (committedFilters.institution_id) {
      chips.push({
        key: 'institution_id',
        label: `Near: ${institutionById.get(committedFilters.institution_id) ?? 'Selected campus'}`,
        onRemove: () =>
          commitFilters({
            ...committedFilters,
            institution_id: null,
            sort: committedFilters.sort === 'distance' ? 'relevance' : committedFilters.sort,
            page: 1,
          }),
      });
    }
    if (committedFilters.min_rent !== null) {
      chips.push({
        key: 'min_rent',
        label: `Min: ${formatRupees(committedFilters.min_rent)}`,
        onRemove: () => commitFilters({ ...committedFilters, min_rent: null, page: 1 }),
      });
    }
    if (committedFilters.max_rent !== null) {
      chips.push({
        key: 'max_rent',
        label: `Max: ${formatRupees(committedFilters.max_rent)}`,
        onRemove: () => commitFilters({ ...committedFilters, max_rent: null, page: 1 }),
      });
    }
    if (committedFilters.sharing_type) {
      chips.push({
        key: 'sharing_type',
        label: `${sharingLabel(committedFilters.sharing_type)} room`,
        onRemove: () => commitFilters({ ...committedFilters, sharing_type: null, page: 1 }),
      });
    }
    if (committedFilters.gender_policy) {
      const label =
        committedFilters.gender_policy === 'boys'
          ? 'Boys'
          : committedFilters.gender_policy === 'girls'
            ? 'Girls'
            : 'Co-ed';
      chips.push({
        key: 'gender_policy',
        label: `${label} PG`,
        onRemove: () => commitFilters({ ...committedFilters, gender_policy: null, page: 1 }),
      });
    }
    if (committedFilters.verified_only) {
      chips.push({
        key: 'verified_only',
        label: 'Verified only',
        onRemove: () => commitFilters({ ...committedFilters, verified_only: false, page: 1 }),
      });
    }
    if (committedFilters.available_only) {
      chips.push({
        key: 'available_only',
        label: 'Available beds only',
        onRemove: () => commitFilters({ ...committedFilters, available_only: false, page: 1 }),
      });
    }
    for (const amenityId of committedFilters.amenities) {
      chips.push({
        key: `amenity:${amenityId}`,
        label: amenityById.get(amenityId) ?? 'Amenity',
        onRemove: () =>
          commitFilters({
            ...committedFilters,
            amenities: committedFilters.amenities.filter((id) => id !== amenityId),
            page: 1,
          }),
      });
    }
    return chips;
  }, [committedFilters, locationById, institutionById, amenityById, commitFilters]);

  const totalResults = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalResults / FIXED_PUBLIC_SEARCH_PAGE_SIZE));
  const currentPage = committedFilters.page;
  const items = data?.items ?? [];

  const nearbySuggestions = useMemo(
    () => getNearbyLocationSuggestions(committedFilters.location_id, locationList),
    [committedFilters.location_id, locationList],
  );

  const handleSaveAttempt = (item: PublicPropertySearchItem) => {
    if (auth?.status === 'authenticated') {
      toast({ message: 'Saved properties are coming soon in T-28.', tone: 'info' });
      return;
    }
    setAuthGateProperty(item.name);
  };

  const handlePageChange = (nextPage: number) => {
    commitFilters({ ...committedFilters, page: nextPage });
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <>
      <PageHead
        title="Search student stays"
        description="Filter verified PGs, hostels, and co-living spaces by area, campus distance, monthly rent, sharing type, and amenities."
        {...(typeof window !== 'undefined' ? { url: `${window.location.origin}/search` } : {})}
      />

      <section
        aria-label="Explore student stays"
        className="relative overflow-hidden bg-[#18133A] py-10 pb-16 sm:py-12 sm:pb-20"
      >
        <picture aria-hidden="true" className="pointer-events-none absolute inset-0">
          <source media="(max-width: 639px)" srcSet="/assets/hero-sikkim-mobile.webp" />
          <img
            src="/assets/hero-sikkim-desktop.webp"
            alt=""
            width={1024}
            height={576}
            className="h-full w-full object-cover object-center opacity-70"
            loading="eager"
            fetchPriority="high"
            decoding="sync"
          />
        </picture>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#18133A]/80 via-[#18133A]/65 to-[#18133A]/90"
        />

        <div className="relative z-10 mx-auto max-w-[1280px] px-4 text-center sm:px-6 lg:px-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3.5 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-[#C4B5FD] backdrop-blur-sm">
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>EXPLORE STAYS</span>
          </div>
          <h1 className="mt-3 font-heading text-3xl font-semibold tracking-tight text-white sm:text-4xl lg:text-[42px]">
            Explore student <span className="italic text-[#C4B5FD]">stays</span>
          </h1>
          <p className="mx-auto mt-2 text-sm text-[#E5DEFF] sm:text-base">
            Find your next home in Sikkim.
          </p>
        </div>
      </section>

      <div className="bg-canvas">
        <div className="relative z-30 mx-auto -mt-8 max-w-[1280px] px-4 sm:-mt-9 sm:px-6 lg:px-8">
          <ExploreSearchPanel
            params={committedFilters}
            locations={locationList}
            institutions={institutionList}
            onApply={commitFilters}
          />
        </div>

        <div className="mx-auto max-w-[1280px] px-4 py-8 sm:px-6 lg:px-8">
          <div className="mb-6 flex flex-col gap-4 border-b border-[#E5DEFF] pb-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-semibold text-[#18133A]" aria-live="polite">
                {isLoading
                  ? 'Searching approved properties…'
                  : discoveryDisabled
                    ? 'Public property discovery is currently unavailable.'
                    : isError
                      ? 'Unable to load properties right now.'
                      : `${totalResults} ${totalResults === 1 ? 'property' : 'properties'} found${
                          isFetching ? ' (updating…)' : ''
                        }`}
              </p>
              {invalidParamsRemoved && (
                <p className="mt-1 text-xs text-warning-text">
                  Some invalid URL filter parameters were ignored.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="lg:hidden">
                <SearchFilterBottomSheet
                  filters={committedFilters}
                  onApply={commitFilters}
                  onClearAll={clearAllFilters}
                  locations={locationList}
                  institutions={institutionList}
                  amenities={amenityList}
                  amenitiesError={amenities.isError}
                  activeFilterCount={activeChips.length}
                />
              </div>

              <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
                <label
                  htmlFor="search-sort-select"
                  className="text-xs font-semibold uppercase tracking-wider text-[#5B5578]"
                >
                  Sort by
                </label>
                <select
                  id="search-sort-select"
                  value={committedFilters.sort}
                  onChange={(e) =>
                    commitFilters({
                      ...committedFilters,
                      sort: e.target.value as PropertySearchSort,
                      page: 1,
                    })
                  }
                  className="h-10 min-w-0 max-w-full rounded-full border border-[#E5DEFF] bg-white px-4 text-sm font-medium text-[#18133A] shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
                >
                  <option value="relevance">Most Relevant</option>
                  <option value="price_asc">Price: Low to High</option>
                  <option value="price_desc">Price: High to Low</option>
                  <option value="recent">Recently Updated</option>
                  <option value="distance" disabled={!committedFilters.institution_id}>
                    {committedFilters.institution_id
                      ? 'Distance (Nearest to Campus)'
                      : 'Distance (Select Campus First)'}
                  </option>
                </select>
              </div>
            </div>
          </div>

          {activeChips.length > 0 && (
            <div
              className="mb-6 flex flex-wrap items-center gap-2"
              aria-label="Active search filters"
            >
              {activeChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={chip.onRemove}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#D9CEFF] bg-[#F3EEFF] px-3 py-1.5 text-xs font-semibold text-[#312E81] transition-colors hover:border-[#C4B5FD] hover:bg-[#EAE2FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
                >
                  <span>{chip.label}</span>
                  <span className="sr-only"> (remove filter)</span>
                  <X className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
                </button>
              ))}
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-2.5 py-1.5 text-xs font-semibold text-[#5B35EB] underline underline-offset-2 hover:text-[#312E81]"
              >
                Clear all
              </button>
            </div>
          )}

          <div className="flex flex-col gap-8 lg:flex-row lg:items-start">
            <aside
              aria-label="Search filters"
              className="hidden w-[280px] shrink-0 rounded-2xl border border-[#E5DEFF] bg-white p-5 shadow-[0_8px_24px_rgba(24,19,58,0.05)] lg:sticky lg:top-24 lg:block lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto"
            >
              <SearchFiltersPanel
                value={committedFilters}
                onChange={commitFilters}
                onClearAll={clearAllFilters}
                locations={locationList}
                institutions={institutionList}
                amenities={amenityList}
                amenitiesError={amenities.isError}
                mode="live"
              />
            </aside>

            <div className="min-w-0 flex-1">
              {isLoading ? (
                <div
                  className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3"
                  aria-label="Loading search results"
                >
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <PropertyCardSkeleton key={idx} />
                  ))}
                </div>
              ) : discoveryDisabled ? (
                <EmptyState
                  title="Public search is not enabled yet"
                  description="Property discovery endpoints are currently disabled on this environment. Check back once public discovery is activated."
                  action={
                    <Link
                      to="/"
                      className="inline-flex items-center justify-center rounded-full bg-primary-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-700"
                    >
                      Return home
                    </Link>
                  }
                />
              ) : isError ? (
                <ErrorState
                  title="Could not load properties"
                  description={
                    error instanceof Error
                      ? error.message
                      : 'Please check your connection and try again.'
                  }
                  onRetry={() => void refetch()}
                />
              ) : items.length === 0 ? (
                <div className="rounded-2xl border border-border bg-surface p-6 sm:p-8">
                  <EmptyState
                    title={
                      currentPage > totalPages && totalResults > 0
                        ? 'No results on this page'
                        : 'No matching stays found'
                    }
                    description={
                      currentPage > totalPages && totalResults > 0
                        ? `There are ${totalResults} matching properties on earlier pages.`
                        : 'Try removing a filter, increasing your monthly budget, or exploring a nearby location.'
                    }
                    action={
                      <div className="flex flex-wrap items-center justify-center gap-2.5">
                        {currentPage > totalPages && totalResults > 0 && (
                          <Button type="button" onClick={() => handlePageChange(1)}>
                            Go to page 1
                          </Button>
                        )}
                        {committedFilters.max_rent !== null && (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() =>
                              commitFilters({ ...committedFilters, max_rent: null, page: 1 })
                            }
                          >
                            Remove budget limit
                          </Button>
                        )}
                        {activeChips.length > 0 && (
                          <Button type="button" onClick={clearAllFilters}>
                            Clear all filters
                          </Button>
                        )}
                      </div>
                    }
                  />

                  {nearbySuggestions.length > 0 && (
                    <div className="mt-6 border-t border-border pt-5">
                      <p className="text-xs font-bold uppercase tracking-wider text-muted">
                        Browse nearby or popular areas
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {nearbySuggestions.map((loc) => (
                          <Link
                            key={loc.id}
                            to={buildSearchPath({
                              ...committedFilters,
                              location_id: loc.id,
                              location_query: null,
                              page: 1,
                            })}
                            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3.5 py-2 text-xs font-semibold text-ink hover:border-primary-600/50 hover:bg-primary-100/40"
                          >
                            <MapPin className="h-3.5 w-3.5 text-primary-600" aria-hidden="true" />
                            <span>{loc.name}</span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
                    {items.map((item, idx) => (
                      <PublicPropertyCard
                        key={item.id}
                        item={item}
                        hasActiveRoomFilters={hasActiveRoomFilters}
                        isLcpPriority={idx === 0}
                        headingLevel="h2"
                        onSaveAttempt={handleSaveAttempt}
                      />
                    ))}
                  </div>

                  {totalPages > 1 && (
                    <nav
                      aria-label="Search results pagination"
                      className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-[#E5DEFF] pt-6"
                    >
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={currentPage <= 1}
                        onClick={() => handlePageChange(currentPage - 1)}
                        className="rounded-full border-[#E5DEFF] bg-white px-4 text-sm font-semibold text-[#18133A] hover:bg-[#FAF7FF]"
                      >
                        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                        Previous
                      </Button>

                      <div className="hidden items-center gap-1.5 sm:flex">
                        {Array.from({ length: totalPages }, (_, i) => i + 1)
                          .filter(
                            (pageNum) =>
                              pageNum === 1 ||
                              pageNum === totalPages ||
                              Math.abs(pageNum - currentPage) <= 1,
                          )
                          .reduce<Array<number | 'ellipsis'>>((acc, pageNum, idx, arr) => {
                            const prev = arr[idx - 1];
                            if (prev !== undefined && pageNum - prev > 1) {
                              acc.push('ellipsis');
                            }
                            acc.push(pageNum);
                            return acc;
                          }, [])
                          .map((entry, idx) =>
                            entry === 'ellipsis' ? (
                              <span
                                key={`ellipsis-${idx}`}
                                className="px-2 text-sm text-[#6E6A88]"
                                aria-hidden="true"
                              >
                                …
                              </span>
                            ) : (
                              <button
                                key={entry}
                                type="button"
                                onClick={() => handlePageChange(entry)}
                                aria-current={entry === currentPage ? 'page' : undefined}
                                aria-label={`Page ${entry}`}
                                className={cn(
                                  'inline-flex h-9 min-w-[36px] items-center justify-center rounded-full px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]',
                                  entry === currentPage
                                    ? 'bg-[#6D4AFF] text-white shadow-sm'
                                    : 'border border-[#E5DEFF] bg-white text-[#18133A] hover:bg-[#FAF7FF]',
                                )}
                              >
                                {entry}
                              </button>
                            ),
                          )}
                      </div>

                      <span className="text-sm font-medium text-[#6E6A88] sm:hidden">
                        Page <strong className="text-[#18133A]">{currentPage}</strong> of{' '}
                        <strong className="text-[#18133A]">{totalPages}</strong>
                      </span>

                      <Button
                        type="button"
                        variant="secondary"
                        disabled={currentPage >= totalPages}
                        onClick={() => handlePageChange(currentPage + 1)}
                        className="rounded-full border-[#E5DEFF] bg-white px-4 text-sm font-semibold text-[#18133A] hover:bg-[#FAF7FF]"
                      >
                        Next
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </nav>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <AuthGateModal
        open={authGateProperty !== null}
        onOpenChange={(open) => {
          if (!open) setAuthGateProperty(null);
        }}
        propertyName={authGateProperty}
      />
    </>
  );
}
