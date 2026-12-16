import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowLeft, ArrowRight, Compass, List, Map as MapIcon, MapPin, X } from 'lucide-react';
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
  type PropertySearchSort,
  type PublicPropertySearchItem,
  type PublicPropertySearchParams,
} from '../../lib/public-discovery-api';
import {
  buildSearchPath,
  NO_SEARCH_AREA,
  parseSearchAreaParam,
  parseSearchUrlParams,
  searchAreaFromBounds,
  serializeSearchUrlParams,
  type SearchAreaState,
} from '../../lib/search-params';
import { SearchMapPanel, type SearchMapPanelProps } from '../../components/map/SearchMapPanel';
import {
  VIEWPORT_SEARCH_API_SUPPORTED,
  serializeBbox,
  type MapBounds,
} from '../../lib/map/map-bounds';
import { deriveSearchRequest, useGuardedPropertySearch } from '../../lib/map/guarded-search';
import { describeMapCoverage, projectPublicMapPoints } from '../../lib/map/map-features';
import {
  highlightedId as computeHighlightedId,
  INITIAL_MAP_SELECTION,
  mapSelectionReducer,
} from '../../lib/map/map-selection';
import { prefersReducedMotion } from '../../lib/map/map-config';
import { useMediaQuery } from '../../lib/use-media-query';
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

export interface SearchResultsPageProps {
  /** Defaults to the API capability; injectable so area-search behaviour can be tested. */
  viewportSearchSupported?: boolean;
  /** Test-only map dependency injection (configuration, WebGL, MapLibre loader). */
  mapTestOverrides?: Pick<SearchMapPanelProps, 'configuration' | 'webglAvailable' | 'loadMapLibre'>;
}

export function SearchResultsPage({
  viewportSearchSupported = VIEWPORT_SEARCH_API_SUPPORTED,
  mapTestOverrides,
}: SearchResultsPageProps = {}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const auth = useOptionalAuth();
  const toast = useToast();
  const [authGateProperty, setAuthGateProperty] = useState<string | null>(null);

  const { params: committedFilters, invalidParamsRemoved: invalidFilterParams } = useMemo(
    () => parseSearchUrlParams(searchParams),
    [searchParams],
  );
  // Explicit area state: absent, valid, rejected (malformed URL area, preserved verbatim and
  // blocking every request) or ignored (kill switch off; reported like other invalid params).
  const committedArea = useMemo(
    () => parseSearchAreaParam(searchParams, viewportSearchSupported),
    [searchParams, viewportSearchSupported],
  );
  const committedBounds = committedArea.kind === 'valid' ? committedArea.bounds : null;
  const areaRejected = committedArea.kind === 'rejected';
  const invalidParamsRemoved = invalidFilterParams || committedArea.kind === 'ignored';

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

  // One authoritative boundary decides whether any request may be issued (T-26 section 10).
  const decision = useMemo(
    () =>
      deriveSearchRequest({
        params: committedFilters,
        bounds: committedBounds,
        boundsRejected: areaRejected,
        campuses: institutions.isError ? undefined : institutions.data,
        campusCatalogFailed: institutions.isError,
        viewportSearchSupported,
      }),
    [
      committedFilters,
      committedBounds,
      areaRejected,
      institutions.data,
      institutions.isError,
      viewportSearchSupported,
    ],
  );
  const view = useGuardedPropertySearch(decision);

  const data = view.kind === 'ready' ? view.data : undefined;
  const isFetching = view.kind === 'ready' && view.isFetching;
  const campusCatalogBlocked = view.kind === 'pending-campus' && view.catalogFailed;
  const isLoading =
    view.kind === 'loading' || (view.kind === 'pending-campus' && !view.catalogFailed);
  const discoveryDisabled = view.kind === 'disabled';
  const isError =
    view.kind === 'error' ||
    view.kind === 'invalid-bounds' ||
    view.kind === 'area-unconfirmed' ||
    campusCatalogBlocked;

  const commitFilters = useCallback(
    (next: PublicPropertySearchParams, area: SearchAreaState = committedArea) => {
      // Every URL writer keeps the committed map area, valid or rejected; only its own chip,
      // "Remove map area", "Clear all" or a new valid "Search this area" replaces it.
      setSearchParams(serializeSearchUrlParams(next, area), { replace: false });
    },
    [setSearchParams, committedArea],
  );
  const removeMapArea = useCallback(
    () => commitFilters({ ...committedFilters, page: 1 }, NO_SEARCH_AREA),
    [commitFilters, committedFilters],
  );

  // A known-unsupported campus cannot be distance-sorted (the API would refuse it): reflect the
  // reconciled sort in the URL instead of sending a request that must fail.
  useEffect(() => {
    if (decision.status === 'eligible' && decision.params.sort !== committedFilters.sort) {
      setSearchParams(serializeSearchUrlParams(decision.params, committedArea), {
        replace: true,
      });
    }
  }, [decision, committedFilters.sort, committedArea, setSearchParams]);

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
    if (committedArea.kind === 'valid' || committedArea.kind === 'rejected') {
      chips.push({
        key: 'bbox',
        label: committedArea.kind === 'valid' ? 'Map area' : 'Map area (invalid)',
        onRemove: removeMapArea,
      });
    }
    return chips;
  }, [
    committedFilters,
    committedArea,
    removeMapArea,
    locationById,
    institutionById,
    amenityById,
    commitFilters,
  ]);

  const totalResults = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalResults / FIXED_PUBLIC_SEARCH_PAGE_SIZE));
  const currentPage = committedFilters.page;
  const items = useMemo(() => data?.items ?? [], [data]);

  // ---- T-26 map/list state ----
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [desktopView, setDesktopView] = useState<'split' | 'list'>('split');
  const [mobileView, setMobileView] = useState<'list' | 'map'>('list');
  const splitLayout = isDesktop && desktopView === 'split' && !discoveryDisabled;
  const mobileMapMode =
    !isDesktop && mobileView === 'map' && (view.kind === 'ready' || view.kind === 'loading');
  const mapShown = splitLayout || mobileMapMode;
  // A failed or unconfigured map hides the list's map controls; the list itself is unaffected.
  const [mapAvailable, setMapAvailable] = useState(true);
  const mapToggleRef = useRef<HTMLButtonElement | null>(null);
  const listToggleRef = useRef<HTMLButtonElement | null>(null);
  const mobileMapRef = useRef<HTMLDivElement | null>(null);
  const pendingFocus = useRef<'map' | 'list' | null>(null);

  const projection = useMemo(() => projectPublicMapPoints(items), [items]);
  const mappedIds = useMemo(() => new Set(projection.points.map((p) => p.id)), [projection]);
  const [selection, dispatchSelection] = useReducer(mapSelectionReducer, INITIAL_MAP_SELECTION);
  // Reconcile the selection whenever an authoritative result set (or its absence) arrives;
  // loading keeps it until the new results decide.
  const resultIdentity =
    view.kind === 'ready'
      ? `ready:${[...mappedIds].join('|')}`
      : view.kind === 'loading'
        ? null
        : view.kind;
  const [reconciledIdentity, setReconciledIdentity] = useState<string | null>(resultIdentity);
  if (resultIdentity !== null && resultIdentity !== reconciledIdentity) {
    setReconciledIdentity(resultIdentity);
    dispatchSelection({ type: 'reconcile', eligibleIds: mappedIds });
  }
  const selectedItem =
    selection.selectedId !== null && mappedIds.has(selection.selectedId)
      ? (items.find((i) => i.id === selection.selectedId) ?? null)
      : null;
  const highlighted = computeHighlightedId(selection);
  const fitKey =
    view.kind === 'ready'
      ? `${JSON.stringify(committedFilters)}|${committedBounds ? serializeBbox(committedBounds) : ''}`
      : null;

  const selectFromMap = useCallback(
    (id: string) => {
      dispatchSelection({ type: 'select', id });
      if (splitLayout) {
        document.getElementById(`property-card-${id}`)?.scrollIntoView({
          block: 'nearest',
          behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        });
      }
    },
    [splitLayout],
  );
  const hoverFromMap = useCallback(
    (id: string) => dispatchSelection({ type: 'hover', id, source: 'map' }),
    [],
  );
  const unhoverFromMap = useCallback(
    (id: string) => dispatchSelection({ type: 'unhover', id, source: 'map' }),
    [],
  );
  const clearSelection = useCallback(() => dispatchSelection({ type: 'clear-selection' }), []);
  const searchArea = useCallback(
    (bounds: MapBounds) =>
      commitFilters({ ...committedFilters, page: 1 }, searchAreaFromBounds(bounds)),
    [commitFilters, committedFilters],
  );

  const openMobileMap = () => {
    pendingFocus.current = 'list';
    setMobileView('map');
  };
  const closeMobileMap = () => {
    pendingFocus.current = 'map';
    setMobileView('list');
  };
  useEffect(() => {
    if (pendingFocus.current === 'list' && mobileMapMode) {
      pendingFocus.current = null;
      const mapEl = mobileMapRef.current;
      if (mapEl) {
        // Fill exactly the viewport below the sticky site header, so the map, its attribution and
        // the "Show list" control are all visible without scrolling.
        const headerBottom = Math.max(
          0,
          document.querySelector('header')?.getBoundingClientRect().bottom ?? 0,
        );
        mapEl.style.height = `calc(100svh - ${Math.round(headerBottom)}px)`;
        window.scrollTo({
          top: mapEl.getBoundingClientRect().top + window.scrollY - headerBottom,
          behavior: 'instant',
        });
      }
      listToggleRef.current?.focus({ preventScroll: true });
    } else if (pendingFocus.current === 'map' && !mobileMapMode) {
      pendingFocus.current = null;
      mapToggleRef.current?.focus();
    }
  }, [mobileMapMode]);
  useEffect(() => {
    // A map failure can remove the focused element (for example a marker); keep keyboard focus
    // on the always-available way back to the list.
    if (mobileMapMode && !mapAvailable) {
      const active = document.activeElement;
      if (!active || active === document.body)
        listToggleRef.current?.focus({ preventScroll: true });
    }
  }, [mobileMapMode, mapAvailable]);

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

  const coverageText =
    view.kind === 'ready'
      ? describeMapCoverage({
          mapped: projection.points.length,
          unmapped: projection.unmappedIds.length,
          total: totalResults,
          page: currentPage,
          totalPages,
        })
      : view.kind === 'loading'
        ? 'Searching…'
        : null;

  const renderMap = (className: string) => (
    <SearchMapPanel
      className={className}
      institutionId={committedFilters.institution_id}
      points={view.kind === 'ready' ? projection.points : []}
      coverageText={coverageText}
      fitKey={fitKey}
      committedBounds={committedBounds}
      viewportSearchSupported={viewportSearchSupported}
      isSearching={isFetching || view.kind === 'loading'}
      selectedId={selectedItem ? selection.selectedId : null}
      highlightedId={highlighted}
      selectedItem={selectedItem}
      hasActiveRoomFilters={hasActiveRoomFilters}
      onSelect={selectFromMap}
      onHover={hoverFromMap}
      onUnhover={unhoverFromMap}
      onClearSelection={clearSelection}
      onSearchArea={searchArea}
      onAvailabilityChange={setMapAvailable}
      {...mapTestOverrides}
    />
  );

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

        <div className="mx-auto max-w-[1280px] px-4 pt-8 pb-28 sm:px-6 lg:px-8 lg:pb-8">
          <div className="mb-6 flex flex-col gap-4 border-b border-[#E5DEFF] pb-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-semibold text-[#18133A]" aria-live="polite">
                {isLoading
                  ? 'Searching approved properties…'
                  : discoveryDisabled
                    ? 'Public property discovery is currently unavailable.'
                    : view.kind === 'area-unconfirmed'
                      ? 'Map area search could not be confirmed.'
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
              <div
                role="group"
                aria-label="Results view"
                className="hidden items-center rounded-full border border-[#E5DEFF] bg-white p-1 shadow-sm lg:inline-flex"
              >
                {(
                  [
                    ['list', 'List', List],
                    ['split', 'List and map', MapIcon],
                  ] as const
                ).map(([value, label, Icon]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={desktopView === value}
                    onClick={() => setDesktopView(value)}
                    className={cn(
                      'inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]',
                      desktopView === value
                        ? 'bg-[#312E81] text-white'
                        : 'text-[#312E81] hover:bg-[#F3EEFF]',
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {label}
                  </button>
                ))}
              </div>

              <div className={splitLayout ? undefined : 'lg:hidden'}>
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
              className={cn(
                splitLayout && 'lg:!hidden',
                'hidden w-[280px] shrink-0 rounded-2xl border border-[#E5DEFF] bg-white p-5 shadow-[0_8px_24px_rgba(24,19,58,0.05)] lg:sticky lg:top-24 lg:block lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto',
              )}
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

            <div className={cn('min-w-0 flex-1', splitLayout && 'lg:w-[60%] lg:flex-none')}>
              {mobileMapMode ? (
                <div ref={mobileMapRef} className="relative h-[calc(100svh-5rem)] min-h-[360px]">
                  {renderMap('h-full')}
                  {/* Outside the map's failure boundary: every map failure keeps the way back. */}
                  <div className="absolute inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 flex justify-center">
                    <button
                      ref={listToggleRef}
                      type="button"
                      onClick={closeMobileMap}
                      className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#312E81] px-5 text-sm font-semibold text-white shadow-pop hover:bg-[#0F1026] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2"
                    >
                      <List className="h-4 w-4" aria-hidden="true" />
                      Show list
                    </button>
                  </div>
                </div>
              ) : isLoading ? (
                <div
                  className={cn(
                    'grid grid-cols-1 gap-6',
                    splitLayout ? 'sm:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-3',
                  )}
                  aria-label={
                    view.kind === 'pending-campus'
                      ? 'Loading campus details for distance sorting'
                      : 'Loading search results'
                  }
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
              ) : campusCatalogBlocked ? (
                <ErrorState
                  title="Could not load campus details"
                  description="Distance sorting needs the campus list. Retry, or choose another sort order."
                  onRetry={() => void institutions.refetch()}
                />
              ) : view.kind === 'invalid-bounds' ? (
                <EmptyState
                  title="This map area cannot be searched"
                  description="The selected map area is not valid. Remove it to search again."
                  action={
                    <Button type="button" onClick={removeMapArea}>
                      Remove map area
                    </Button>
                  }
                />
              ) : view.kind === 'area-unconfirmed' ? (
                <EmptyState
                  title="Map area search is not available"
                  description="The server did not confirm that it applied the selected map area, so no results are shown for it. Retry, or remove the map area to search without it."
                  action={
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      <Button type="button" onClick={view.retry}>
                        Retry
                      </Button>
                      <Button type="button" variant="secondary" onClick={removeMapArea}>
                        Remove map area
                      </Button>
                    </div>
                  }
                />
              ) : isError ? (
                <ErrorState
                  title="Could not load properties"
                  description={
                    view.kind === 'error' && view.error instanceof Error
                      ? view.error.message
                      : 'Please check your connection and try again.'
                  }
                  onRetry={() => {
                    if (view.kind === 'error') view.retry();
                  }}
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
                            to={buildSearchPath(
                              {
                                ...committedFilters,
                                location_id: loc.id,
                                location_query: null,
                                page: 1,
                              },
                              committedArea,
                            )}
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
                  <div
                    className={cn(
                      'grid grid-cols-1 gap-6',
                      splitLayout ? 'sm:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-3',
                    )}
                  >
                    {items.map((item, idx) => (
                      <MapSyncCard
                        key={item.id}
                        id={item.id}
                        name={item.name}
                        mapShown={mapShown && mapAvailable}
                        hasPublicLocation={mappedIds.has(item.id)}
                        selected={selection.selectedId === item.id}
                        highlighted={highlighted === item.id}
                        onHover={(id) => dispatchSelection({ type: 'hover', id, source: 'list' })}
                        onUnhover={(id) =>
                          dispatchSelection({ type: 'unhover', id, source: 'list' })
                        }
                        onSelect={(id) => dispatchSelection({ type: 'select', id })}
                      >
                        <PublicPropertyCard
                          item={item}
                          hasActiveRoomFilters={hasActiveRoomFilters}
                          isLcpPriority={idx === 0}
                          headingLevel="h2"
                          onSaveAttempt={handleSaveAttempt}
                          institutionId={committedFilters.institution_id}
                        />
                      </MapSyncCard>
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

            {splitLayout && (
              <div className="hidden min-w-0 lg:sticky lg:top-24 lg:block lg:h-[calc(100vh-7rem)] lg:w-[40%] lg:flex-none">
                {renderMap('h-full')}
              </div>
            )}
          </div>
        </div>
      </div>

      {!isDesktop && !mobileMapMode && view.kind === 'ready' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-40 flex justify-center">
          <button
            ref={mapToggleRef}
            type="button"
            onClick={openMobileMap}
            className="pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-full bg-[#312E81] px-5 text-sm font-semibold text-white shadow-pop hover:bg-[#0F1026] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2"
          >
            <MapIcon className="h-4 w-4" aria-hidden="true" />
            Show map
          </button>
        </div>
      )}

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

interface MapSyncCardProps {
  id: string;
  name: string;
  mapShown: boolean;
  hasPublicLocation: boolean;
  selected: boolean;
  highlighted: boolean;
  onHover: (id: string) => void;
  onUnhover: (id: string) => void;
  onSelect: (id: string) => void;
  children: ReactNode;
}

/**
 * Wraps the accepted PublicPropertyCard (unchanged) with list-to-map synchronisation: hover or
 * focus highlights the marker transiently; "Show on map" commits the selection. The button is
 * the keyboard and screen-reader alternative to choosing a marker on the map.
 */
function MapSyncCard({
  id,
  name,
  mapShown,
  hasPublicLocation,
  selected,
  highlighted,
  onHover,
  onUnhover,
  onSelect,
  children,
}: MapSyncCardProps) {
  return (
    <div
      id={`property-card-${id}`}
      data-selected={selected || undefined}
      className={cn(
        'flex flex-col gap-2 rounded-2xl transition-shadow',
        mapShown && selected && 'ring-2 ring-[#6D4AFF] ring-offset-2 ring-offset-canvas',
        mapShown &&
          !selected &&
          highlighted &&
          'ring-2 ring-[#C4B5FD] ring-offset-2 ring-offset-canvas',
      )}
      onMouseEnter={mapShown ? () => onHover(id) : undefined}
      onMouseLeave={mapShown ? () => onUnhover(id) : undefined}
      onFocus={mapShown ? () => onHover(id) : undefined}
      onBlur={
        mapShown
          ? (e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onUnhover(id);
            }
          : undefined
      }
    >
      {children}
      {mapShown &&
        (hasPublicLocation ? (
          <button
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(id)}
            className={cn(
              'inline-flex min-h-11 items-center justify-center gap-1.5 self-start rounded-full border px-4 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]',
              selected
                ? 'border-[#312E81] bg-[#312E81] text-white'
                : 'border-[#D9CEFF] bg-white text-[#312E81] hover:bg-[#F3EEFF]',
            )}
          >
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            {selected ? 'Shown on map' : 'Show on map'}
            <span className="sr-only">: {name}</span>
          </button>
        ) : (
          <p className="px-1 text-xs font-medium text-muted">No public map location</p>
        ))}
    </div>
  );
}
