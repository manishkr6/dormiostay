import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowLeft, ArrowRight, List, Map as MapIcon, MapPin, X } from 'lucide-react';
import { PageHead } from '../../components/seo/PageHead';
import { ExploreEmptyState } from '../../components/explore/ExploreEmptyState';
import { ExploreHero } from '../../components/explore/ExploreHero';
import { ExploreStayCard } from '../../components/explore/ExploreStayCard';
import { ExploreToolbar, type ExploreView } from '../../components/explore/ExploreToolbar';
import { PropertyCardSkeleton } from '../../components/property/PropertyCardSkeleton';
import { ExploreSearchPanel } from '../../components/search/ExploreSearchPanel';
import { SearchFilterBottomSheet } from '../../components/search/SearchFilterBottomSheet';
import { cn } from '../../lib/utils';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { useOptionalAuth } from '../../lib/auth-store';
import { usePublicMasterData, type PublicLocation } from '../../lib/master-data-api';
import {
  FIXED_PUBLIC_SEARCH_PAGE_SIZE,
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
import {
  deriveSearchRequest,
  useGuardedMorePages,
  useGuardedPropertySearch,
} from '../../lib/map/guarded-search';
import { projectPublicMapPoints } from '../../lib/map/map-features';
import {
  highlightedId as computeHighlightedId,
  INITIAL_MAP_SELECTION,
  mapSelectionReducer,
} from '../../lib/map/map-selection';
import { prefersReducedMotion } from '../../lib/map/map-config';
import { useMediaQuery } from '../../lib/use-media-query';
import { formatRupees, sharingLabel } from '../../lib/properties-api';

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

const stayCount = (n: number) => `${n} ${n === 1 ? 'stay' : 'stays'}`;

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
  // The auth provider clears the query cache whenever the visitor's identity settles or changes
  // (including the first guest check). Subscribing re-renders this page so its public queries
  // re-attach and refetch instead of staying on an orphaned request.
  useOptionalAuth();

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
  // "Load more stays" adds pages after the one in the URL. Another search starts again without them.
  const searchKey = `${JSON.stringify(committedFilters)}|${committedBounds ? serializeBbox(committedBounds) : ''}`;
  const [extra, setExtra] = useState({ key: searchKey, pages: 0 });
  const extraPages = extra.key === searchKey ? extra.pages : 0;
  const more = useGuardedMorePages(decision, view.kind === 'ready' ? extraPages : 0);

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

  // Stay type, Verified and the map area are shown, and removed, in the toolbar.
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
    for (const area of committedFilters.areas ?? []) {
      chips.push({
        key: `area:${area}`,
        label: `Area: ${area}`,
        onRemove: () =>
          commitFilters({
            ...committedFilters,
            areas: (committedFilters.areas ?? []).filter((name) => name !== area),
            page: 1,
          }),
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

  const activeFilterCount =
    activeChips.length +
    (committedFilters.gender_policy ? 1 : 0) +
    (committedFilters.verified_only ? 1 : 0);

  const totalResults = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalResults / FIXED_PUBLIC_SEARCH_PAGE_SIZE));
  const currentPage = committedFilters.page;
  const lastLoadedPage = currentPage + more.loadedPages;
  // A listing can move to a later page while someone is browsing; it is still shown once.
  const loaded = [...(data?.items ?? []), ...more.items];
  const loadedIds = loaded.map((item) => item.id).join('|');
  const items = useMemo(
    () => [...new Map(loaded.map((item) => [item.id, item])).values()],
    // `loaded` is rebuilt on every render; these say when its contents changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, loadedIds],
  );

  const priceSamples = useMemo(() => {
    const samples: number[] = [];
    for (const item of items) {
      if (item.sharing_prices && item.sharing_prices.length > 0) {
        for (const sp of item.sharing_prices) {
          if (typeof sp.monthly_rent === 'number' && Number.isFinite(sp.monthly_rent)) {
            samples.push(sp.monthly_rent);
          }
        }
      } else if (
        typeof item.starting_monthly_rent === 'number' &&
        Number.isFinite(item.starting_monthly_rent)
      ) {
        samples.push(item.starting_monthly_rent);
      }
    }
    return samples;
  }, [items]);

  // ---- T-26 map/list state ----
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [desktopView, setDesktopView] = useState<ExploreView>('split');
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
  // The part of the map in view, as it last came to rest for this search. Until then every stay
  // with a pin counts, because the map opens on all of them.
  const [settledView, setSettledView] = useState<{ key: string; bounds: MapBounds } | null>(null);
  const [fitRequest, setFitRequest] = useState(0);
  const inView = useMemo(() => {
    const area = settledView?.key === searchKey ? settledView.bounds : null;
    return new Set(
      projection.points
        .filter(
          (p) =>
            !area ||
            (p.longitude >= area.west &&
              p.longitude <= area.east &&
              p.latitude >= area.south &&
              p.latitude <= area.north),
        )
        .map((p) => p.id),
    );
  }, [projection, settledView, searchKey]);
  const mapInUse = mapShown && mapAvailable;
  // Beside a working map the list holds the stays in view; without one, every loaded stay.
  const listed = splitLayout && mapAvailable ? items.filter((item) => inView.has(item.id)) : items;
  const unmappedCount = projection.unmappedIds.length;

  const [selection, dispatchSelection] = useReducer(mapSelectionReducer, INITIAL_MAP_SELECTION);
  // Reconcile the selection whenever the results or the part of the map in view change (or there
  // are no results); loading keeps it until the new results decide.
  const resultIdentity =
    view.kind === 'ready'
      ? `ready:${[...inView].join('|')}`
      : view.kind === 'loading'
        ? null
        : view.kind;
  const [reconciledIdentity, setReconciledIdentity] = useState<string | null>(resultIdentity);
  if (resultIdentity !== null && resultIdentity !== reconciledIdentity) {
    setReconciledIdentity(resultIdentity);
    dispatchSelection({ type: 'reconcile', eligibleIds: inView });
  }
  const pinned = (id: string | undefined) =>
    id !== undefined && inView.has(id) ? (items.find((i) => i.id === id) ?? null) : null;
  const selectedItem = pinned(selection.selectedId ?? undefined);
  const hoveredItem = pinned(selection.hover?.source === 'list' ? selection.hover.id : undefined);
  const highlighted = computeHighlightedId(selection);
  const fitKey = view.kind === 'ready' ? searchKey : null;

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
  const hoverFromList = useCallback(
    (id: string) => dispatchSelection({ type: 'hover', id, source: 'list' }),
    [],
  );
  const unhoverFromList = useCallback(
    (id: string) => dispatchSelection({ type: 'unhover', id, source: 'list' }),
    [],
  );
  const selectFromList = useCallback((id: string) => dispatchSelection({ type: 'select', id }), []);
  const clearSelection = useCallback(() => dispatchSelection({ type: 'clear-selection' }), []);
  const searchArea = useCallback(
    (bounds: MapBounds) =>
      commitFilters({ ...committedFilters, page: 1 }, searchAreaFromBounds(bounds)),
    [commitFilters, committedFilters],
  );

  const viewSettled = useCallback(
    (bounds: MapBounds) => setSettledView({ key: searchKey, bounds }),
    [searchKey],
  );
  const changeView = (next: ExploreView) => {
    setSettledView(null);
    setDesktopView(next);
  };

  const openMobileMap = () => {
    setSettledView(null);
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

  const showWholeList = () => (isDesktop ? changeView('list') : closeMobileMap());
  // Out of an empty part of the map: every stay for the current filters.
  const viewAll = () => {
    clearSelection();
    if (committedArea.kind === 'valid') removeMapArea();
    else if (mapInUse && projection.points.length > 0) setFitRequest((n) => n + 1);
    else showWholeList();
  };

  const nearbySuggestions = useMemo(
    () => getNearbyLocationSuggestions(committedFilters.location_id, locationList),
    [committedFilters.location_id, locationList],
  );

  const handlePageChange = (nextPage: number) => {
    commitFilters({ ...committedFilters, page: nextPage });
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const nothingAtAll = view.kind === 'ready' && totalResults === 0;
  /** Nothing in the visible or searched area, though there may be stays elsewhere. */
  const emptyArea =
    view.kind === 'ready' &&
    (nothingAtAll ? committedBounds !== null : mapInUse && items.length > 0 && inView.size === 0);
  const noPinNote =
    unmappedCount > 0
      ? `${stayCount(unmappedCount)} ${unmappedCount === 1 ? 'has' : 'have'} no map pin.`
      : null;
  const areaSummary = emptyArea ? 'No PGs in this area' : `${stayCount(inView.size)} in this area`;
  const resultSummary =
    mapInUse && !nothingAtAll
      ? `${areaSummary} · ${totalResults} in total`
      : emptyArea
        ? areaSummary
        : stayCount(totalResults);

  const canLoadMore = view.kind === 'ready' && items.length > 0 && lastLoadedPage < totalPages;
  const loadMore = () => {
    if (more.retry) more.retry();
    else if (!more.isFetching) setExtra({ key: searchKey, pages: extraPages + 1 });
  };
  const loadMoreButton = canLoadMore && (
    <Button
      type="button"
      variant="secondary"
      disabled={more.isFetching}
      onClick={loadMore}
      className="rounded-full border-[#D9CEFF] bg-white px-5 text-sm font-semibold text-[#1E1B4B] hover:bg-[#F4F1FD]"
    >
      {more.isFetching ? 'Loading more stays…' : 'Load more stays'}
    </Button>
  );
  const noPinStrip = mapInUse && inView.size > 0 && unmappedCount > 0 && (
    <button
      type="button"
      onClick={showWholeList}
      className="inline-flex min-h-9 items-center gap-1 rounded-lg text-left text-xs text-[#5B5578] pointer-coarse:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
    >
      {unmappedCount} no-pin {unmappedCount === 1 ? 'stay' : 'stays'} ·{' '}
      <span className="font-semibold text-[#4C28D4] underline underline-offset-2">
        View in List
      </span>
    </button>
  );
  const viewAllButton = (
    <Button type="button" onClick={viewAll} className="rounded-full px-5">
      View all PGs
    </Button>
  );

  const renderMap = (className: string) => (
    <SearchMapPanel
      className={className}
      institutionId={committedFilters.institution_id}
      points={view.kind === 'ready' ? projection.points : []}
      summary={
        mobileMapMode ? (
          <div className="flex flex-col items-start gap-1">
            <p className="font-semibold" aria-live="polite">
              {view.kind === 'loading' ? 'Searching…' : resultSummary}
            </p>
            {emptyArea && noPinNote && <p className="text-[#5B5578]">{noPinNote}</p>}
            {emptyArea && viewAllButton}
            {noPinStrip}
            {loadMoreButton}
          </div>
        ) : null
      }
      fitKey={fitKey}
      fitRequest={fitRequest}
      committedBounds={committedBounds}
      viewportSearchSupported={viewportSearchSupported}
      isSearching={isFetching || view.kind === 'loading'}
      selectedId={selectedItem ? selection.selectedId : null}
      highlightedId={highlighted}
      selectedItem={selectedItem}
      hoveredItem={hoveredItem}
      hasActiveRoomFilters={hasActiveRoomFilters}
      onSelect={selectFromMap}
      onHover={hoverFromMap}
      onUnhover={unhoverFromMap}
      onClearSelection={clearSelection}
      onSearchArea={searchArea}
      onViewSettled={viewSettled}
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

      <div className="overflow-x-clip bg-[#F7F6FB]">
        <ExploreHero>
          <ExploreSearchPanel
            params={committedFilters}
            locations={locationList}
            institutions={institutionList}
            onApply={commitFilters}
          />
        </ExploreHero>

        <div className="mx-auto max-w-[1440px] px-4 pt-6 pb-28 sm:px-6 lg:px-8 lg:pb-10">
          <div className="mb-4">
            <ExploreToolbar
              filters={committedFilters}
              onChange={commitFilters}
              mapAreaLabel={
                committedArea.kind === 'valid'
                  ? 'Map area'
                  : committedArea.kind === 'rejected'
                    ? 'Map area (invalid)'
                    : null
              }
              onRemoveMapArea={removeMapArea}
              view={desktopView}
              onViewChange={changeView}
              filterControl={
                <SearchFilterBottomSheet
                  filters={committedFilters}
                  onApply={commitFilters}
                  onClearAll={clearAllFilters}
                  locations={locationList}
                  institutions={institutionList}
                  amenities={amenityList}
                  amenitiesError={amenities.isError}
                  activeFilterCount={activeFilterCount}
                  priceSamples={priceSamples}
                />
              }
            />
          </div>

          {activeChips.length > 0 && (
            <div
              role="group"
              className="mb-4 flex flex-wrap items-center gap-2"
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

          <div
            className={cn(
              splitLayout &&
                'lg:grid lg:grid-cols-[minmax(0,56fr)_minmax(0,44fr)] lg:items-start lg:gap-6',
            )}
          >
            <div className="min-w-0">
              <div className="mb-3 flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <div>
                  <p className="text-sm font-semibold text-[#1E1B4B]" aria-live="polite">
                    {isLoading
                      ? 'Searching approved properties…'
                      : discoveryDisabled
                        ? 'Public property discovery is currently unavailable.'
                        : view.kind === 'area-unconfirmed'
                          ? 'Map area search could not be confirmed.'
                          : isError
                            ? 'Unable to load properties right now.'
                            : `${resultSummary}${isFetching ? ' (updating…)' : ''}`}
                  </p>
                  {invalidParamsRemoved && (
                    <p className="mt-1 text-xs text-warning-text">
                      Some invalid URL filter parameters were ignored.
                    </p>
                  )}
                </div>
                {!mobileMapMode && noPinStrip}
              </div>
              {mobileMapMode ? (
                <div ref={mobileMapRef} className="relative h-[calc(100svh-5rem)] min-h-[360px]">
                  {renderMap('h-full')}
                  {/* Outside the map's failure boundary: every map failure keeps the way back. */}
                  <div className="absolute inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-30 flex justify-center">
                    <button
                      ref={listToggleRef}
                      type="button"
                      onClick={closeMobileMap}
                      className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#1E1B4B] px-5 text-sm font-semibold text-white shadow-pop hover:bg-[#0F1026] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2"
                    >
                      <List className="h-4 w-4" aria-hidden="true" />
                      Show list
                    </button>
                  </div>
                </div>
              ) : isLoading ? (
                <div
                  className={cn(
                    'grid grid-cols-1 gap-5',
                    splitLayout ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3',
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
              ) : emptyArea ? (
                <ExploreEmptyState
                  kind="area"
                  title="No PGs in this area"
                  description={['Move the map, or go back to all the stays that match.', noPinNote]
                    .filter(Boolean)
                    .join(' ')}
                  action={viewAllButton}
                />
              ) : items.length === 0 && totalResults > 0 ? (
                <ExploreEmptyState
                  kind="filters"
                  title="No results on this page"
                  description={`There ${totalResults === 1 ? 'is' : 'are'} ${stayCount(totalResults)} on earlier pages.`}
                  action={
                    <Button type="button" onClick={() => handlePageChange(1)}>
                      Go to page 1
                    </Button>
                  }
                />
              ) : items.length === 0 && activeFilterCount === 0 ? (
                <ExploreEmptyState
                  kind="none"
                  title="No stays live yet"
                  description="Stays appear here once an owner lists them and our team approves them. Please check back soon."
                />
              ) : items.length === 0 ? (
                <ExploreEmptyState
                  kind="filters"
                  title="No stays match these filters"
                  description="Try removing a filter, raising your monthly budget, or looking in a nearby area."
                  action={
                    <>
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
                      <Button type="button" onClick={clearAllFilters}>
                        Clear all filters
                      </Button>
                    </>
                  }
                >
                  {nearbySuggestions.length > 0 && (
                    <div className="mt-6 border-t border-border pt-5">
                      <p className="text-xs font-bold uppercase tracking-wider text-muted">
                        Browse nearby or popular areas
                      </p>
                      <div className="mt-3 flex flex-wrap justify-center gap-2">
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
                </ExploreEmptyState>
              ) : (
                <>
                  <div
                    className={cn(
                      'grid grid-cols-1 gap-5',
                      splitLayout ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3',
                    )}
                  >
                    {listed.map((item, idx) => (
                      <ExploreStayCard
                        key={item.id}
                        item={item}
                        hasActiveRoomFilters={hasActiveRoomFilters}
                        isLcpPriority={idx === 0}
                        institutionId={committedFilters.institution_id}
                        map={
                          mapInUse && inView.has(item.id)
                            ? {
                                selected: selection.selectedId === item.id,
                                highlighted: highlighted === item.id,
                                onHover: hoverFromList,
                                onUnhover: unhoverFromList,
                                onSelect: selectFromList,
                              }
                            : undefined
                        }
                      />
                    ))}
                  </div>

                  {totalPages > 1 && !splitLayout && (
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
                        disabled={lastLoadedPage >= totalPages}
                        onClick={() => handlePageChange(lastLoadedPage + 1)}
                        className="rounded-full border-[#E5DEFF] bg-white px-4 text-sm font-semibold text-[#18133A] hover:bg-[#FAF7FF]"
                      >
                        Next
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </nav>
                  )}
                </>
              )}

              {splitLayout && canLoadMore && (
                <div className="mt-6 flex flex-col items-center gap-2 text-center">
                  <p className="text-xs text-[#5B5578]" aria-live="polite">
                    {more.retry
                      ? 'More stays could not load. Please try again.'
                      : `The map has ${items.length} of ${stayCount(totalResults)} so far.`}
                  </p>
                  {loadMoreButton}
                </div>
              )}
              {splitLayout && currentPage > 1 && items.length > 0 && (
                <p className="mt-4 text-center text-xs text-[#5B5578]">
                  This list starts at page {currentPage}.{' '}
                  <button
                    type="button"
                    onClick={() => handlePageChange(1)}
                    className="rounded font-semibold text-[#4C28D4] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
                  >
                    Start from the first stays
                  </button>
                </p>
              )}
            </div>

            {splitLayout && (
              <div className="hidden min-w-0 lg:sticky lg:top-[96px] lg:block lg:h-[min(calc(100vh-112px),700px)] overflow-hidden rounded-[20px] border border-[#EAE7F2] bg-white shadow-[0_1px_3px_rgb(30_27_75/0.04),0_12px_28px_-14px_rgb(30_27_75/0.14)]">
                {renderMap('h-full')}
              </div>
            )}
          </div>
        </div>
      </div>

      {!isDesktop && !mobileMapMode && view.kind === 'ready' && (items.length > 0 || emptyArea) && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-40 flex justify-center">
          <button
            ref={mapToggleRef}
            type="button"
            onClick={openMobileMap}
            className="pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-full bg-[#1E1B4B] px-5 text-sm font-semibold text-white shadow-pop hover:bg-[#0F1026] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2"
          >
            <MapIcon className="h-4 w-4" aria-hidden="true" />
            Show map
          </button>
        </div>
      )}
    </>
  );
}
