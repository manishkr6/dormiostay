import { locationLabels } from '../../catalog-filters';
import {
  formatGenderLabel,
  formatSharingLabel,
  hasActiveRoomFilters,
  mergeResultPages,
  distanceSortSupport,
  parseSearchRouteParams,
  reconcileDistanceSort,
  SORT_LABELS,
  toSearchRouteParams,
  type NormalizedSearchParams,
  type PublicPropertySearchItem,
  type PublicPropertySearchResponse,
} from '../../discovery-search';
import {
  INITIAL_MAP_SELECTION,
  mapSelectionReducer,
  parseBbox,
  projectPublicMapPoints,
  serializeBbox,
  wireBbox,
  type MapBounds,
} from '../../discovery-map';
import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import type { InfiniteData } from '@tanstack/react-query';
import {
  ArrowUpDown,
  List,
  Map as MapIcon,
  MapPin,
  SlidersHorizontal,
  X,
} from 'lucide-react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { PublicPropertyCard } from '../src/components/public-property-card';
import { SearchFilterSheet } from '../src/components/search-filter-sheet';
import { SearchSortSheet } from '../src/components/search-sort-sheet';
import { Body, Button, Card, Heading } from '../src/components/ui';
import { usePublicMasterData } from '../src/lib/master-data-api';
import {
  discoveryErrorKind,
  discoveryErrorMessage,
  searchResultsQueryKey,
  useDiscoveryQueryClient,
  useDiscoveryAvailability,
  usePropertySearchResults,
} from '../src/lib/public-discovery-api';
import { useSaveAttempt } from '../src/hooks/use-save-attempt';
import { resolveNativeMapConfiguration } from '../src/lib/map-config';
import { ResultsSheet, sheetHeights, type SheetState } from '../src/components/map/results-sheet';
import { tokens as t } from '../src/theme';

// T-26M: the map library is loaded only after "Show map", so the list never depends on it.
// Metro evaluates a module on its first `require`, so this deferred require is the lazy load (a
// dynamic `import()` behaves the same in Metro but cannot run under Jest without VM modules).
const PropertyMapView = lazy(
  async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../src/components/map/property-map-view') as typeof import('../src/components/map/property-map-view'),
);

/** A failed lazy load or map render is reported once; the list stays usable. */
class MapBoundary extends Component<{ onError: () => void; children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

type Chip = {
  key: string;
  label: string;
  remove: (p: NormalizedSearchParams) => NormalizedSearchParams;
};

const ROUTE_KEYS = [
  'location_id',
  'location_query',
  'institution_id',
  'min_rent',
  'max_rent',
  'sharing_type',
  'gender_policy',
  'amenities',
  'available_only',
  'verified_only',
  'sort',
  'page',
  'bbox',
] as const;

/**
 * Full replacement params: keys absent from the new filters are cleared. The committed map area
 * (T-26M) is kept in the route as the canonical `bbox`, like Web T-26 keeps it in the URL.
 */
function replacementParams(
  next: NormalizedSearchParams,
  area: MapBounds | null,
): Record<string, string | undefined> {
  const values: Record<string, string | undefined> = toSearchRouteParams(next);
  if (area) values.bbox = serializeBbox(area);
  return Object.fromEntries(ROUTE_KEYS.map((key) => [key, values[key]]));
}

function firstParam(raw: string | string[] | undefined): string | null {
  return raw === undefined ? null : Array.isArray(raw) ? (raw[0] ?? null) : raw;
}

function StateCard({
  title,
  message,
  actions,
}: {
  title: string;
  message: string;
  actions?: ReactNode;
}) {
  return (
    <Card>
      <View accessibilityLiveRegion="polite" style={{ gap: 8 }}>
        <Heading>{title}</Heading>
        <Body muted>{message}</Body>
      </View>
      {actions}
    </Card>
  );
}

function SkeletonCard() {
  return <View style={styles.skeleton} accessible={false} />;
}

export default function SearchResultsScreen() {
  const router = useRouter();
  const queryClient = useDiscoveryQueryClient();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const rawParams = useLocalSearchParams();
  const routeKey = JSON.stringify(rawParams);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the serialised params
  const parsed = useMemo(() => parseSearchRouteParams(rawParams), [routeKey]);
  // The committed map area. A malformed or uncanonical route area is removed and reported, never
  // sent: the API would refuse it, and an unconfirmed area must not become an unrestricted search.
  const rawBbox = firstParam(rawParams.bbox);
  const committedArea = useMemo(() => {
    const area = parseBbox(rawBbox);
    return area && wireBbox(area) !== null ? area : null;
  }, [rawBbox]);
  const areaWire = committedArea ? wireBbox(committedArea) : null;
  const areaInvalid = rawBbox !== null && committedArea === null;
  const invalidRoute = parsed.invalidParamsRemoved || areaInvalid;
  const [invalidNotice, setInvalidNotice] = useState(invalidRoute);
  // A newly opened link with invalid values shows the notice again (state adjusted in render).
  const [noticeRoute, setNoticeRoute] = useState(routeKey);
  if (noticeRoute !== routeKey) {
    setNoticeRoute(routeKey);
    if (invalidRoute) setInvalidNotice(true);
  }
  // Development builds only: a deterministic local map style for checks without provider calls.
  const mapFixture = __DEV__ && firstParam(rawParams.map_fixture) === '1';
  const mapConfig = useMemo(
    () => resolveNativeMapConfiguration({ fixture: mapFixture }),
    [mapFixture],
  );
  const [view, setView] = useState<'list' | 'map'>('list');
  const [mapFailed, setMapFailed] = useState(false);
  const [mapAttempt, setMapAttempt] = useState(0);
  const [selection, dispatchSelection] = useReducer(mapSelectionReducer, INITIAL_MAP_SELECTION);
  const viewToggleRef = useRef<View>(null);
  // T-26M map mode: the results sheet over the full-screen map.
  const [sheetState, setSheetState] = useState<SheetState>('collapsed');
  const [mapAreaHeight, setMapAreaHeight] = useState(0);
  const [focusRequest, setFocusRequest] = useState<{ id: string; nonce: number } | null>(null);
  const sheetListRef = useRef<FlatList<PublicPropertySearchItem>>(null);
  const scrollRetries = useRef(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const listRef = useRef<FlatList<PublicPropertySearchItem>>(null);
  // Sheet triggers stay mounted through Apply/Close, so focus can always return to them.
  const filtersTriggerRef = useRef<View>(null);
  const sortTriggerRef = useRef<View>(null);

  const { locations, institutions, amenities } = usePublicMasterData([
    'locations',
    'institutions',
    'amenities',
  ]);
  const campusRows = institutions.data;

  // The one effective search state: every entry path (first render, deep link, restored route,
  // sheet Apply, chip removal, catalog load or refresh) passes through this reconciliation before
  // a request, the query key, the visible sort or the route can use it.
  const filters = useMemo(
    () => reconcileDistanceSort(parsed.params, campusRows),
    [parsed.params, campusRows],
  );
  const searchReturnTo = useMemo(() => {
    const raw = replacementParams(filters, committedArea);
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(raw)) {
      if (v !== undefined) qs.set(k, v);
    }
    const s = qs.toString();
    return s ? `/search?${s}` : '/search';
  }, [filters, committedArea]);
  const {
    canSave,
    ready: saveReady,
    isSaved,
    isPending: isSavePending,
    onSaveAttempt,
    gate,
  } = useSaveAttempt({
    returnTo: searchReturnTo,
  });
  // Distance for a campus whose coordinates are not known yet waits for the catalog.
  const distancePending =
    filters.sort === 'distance' &&
    distanceSortSupport(filters.institution_id, campusRows) === 'unknown';

  // A queued native event can still hold a handler from a previous route or catalog state.
  const eligibleFilters = useRef<NormalizedSearchParams | null>(null);
  useLayoutEffect(() => {
    eligibleFilters.current = distancePending ? null : filters;
    return () => {
      eligibleFilters.current = null;
    };
  }, [distancePending, filters]);
  const canRequestResults = () => eligibleFilters.current === filters;

  // Filter and sort changes keep the committed map area; "Remove map area", "Clear all" and a new
  // "Search this area" replace it. Any change starts again at page 1 (a new results key).
  const commit = useCallback(
    (next: NormalizedSearchParams, area: MapBounds | null = committedArea) => {
      // A campus change or removal can leave Distance unsupported; the API would refuse it (422).
      router.setParams(replacementParams(reconcileDistanceSort(next, campusRows), area));
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
      sheetListRef.current?.scrollToOffset({ offset: 0, animated: false });
    },
    [router, campusRows, committedArea],
  );

  // Invalid or unsupported route values are dropped from the route as well as from the request.
  // After one replacement the route equals the effective state, so this cannot loop.
  useEffect(() => {
    if (parsed.invalidParamsRemoved || areaInvalid || filters !== parsed.params)
      router.setParams(replacementParams(filters, committedArea));
  }, [parsed, filters, router, areaInvalid, committedArea]);

  const results = usePropertySearchResults(filters, {
    enabled: !distancePending,
    bbox: areaWire,
  });
  const availability = useDiscoveryAvailability();
  const {
    data,
    error,
    isPending,
    isError,
    isFetchingNextPage,
    isFetchNextPageError,
    hasNextPage,
    fetchNextPage,
  } = results;
  const errorKind = isError ? discoveryErrorKind(error) : null;
  const errorText = errorKind ? discoveryErrorMessage(errorKind) : null;
  // A confirmed 404 latches "disabled" until a newer request succeeds. While latched, and for any
  // cached page fetched before the 404, no row, count or page state is shown. Ordinary failures
  // (offline, 5xx) with no preceding 404 still show earlier results with a notice.
  const showDisabled = errorKind === 'disabled' || (availability.disabled && errorKind === null);
  const cacheUsable =
    !distancePending &&
    errorKind !== 'disabled' &&
    !availability.disabled &&
    data !== undefined &&
    availability.pagesAreCurrent(data.pages);
  const items = useMemo(
    () => (data && cacheUsable ? mergeResultPages(data.pages) : []),
    [data, cacheUsable],
  );
  const total = cacheUsable ? (data?.pages[0]?.total ?? null) : null;
  const mapPoints = useMemo(() => projectPublicMapPoints(items), [items]);
  // A selection survives only while its property is still a marker in the loaded results.
  useEffect(() => {
    dispatchSelection({
      type: 'reconcile',
      eligibleIds: new Set(mapPoints.points.map((point) => point.id)),
    });
  }, [mapPoints]);
  const canLoadMore = hasNextPage && cacheUsable;
  const catalogBlocked = distancePending && institutions.isError;
  const roomFilters = hasActiveRoomFilters(filters);

  const selectedCampus = institutions.data?.find((row) => row.id === filters.institution_id);
  // T-27M: the chosen campus travels with the listing so its distance shows on the details page.
  const openProperty = (slug: string) =>
    router.push({
      pathname: '/properties/[slug]',
      params: filters.institution_id ? { slug, institution_id: filters.institution_id } : { slug },
    });
  // Unknown until the catalog loads; the API remains the authority and a 422 is shown if refused.
  const campusHasCoordinates =
    !selectedCampus || (selectedCampus.latitude !== null && selectedCampus.longitude !== null);
  const areaLabels = useMemo(() => locationLabels(locations.data ?? []), [locations.data]);

  const chips: Chip[] = useMemo(() => {
    const list: Chip[] = [];
    if (filters.location_id)
      list.push({
        key: 'location',
        label: areaLabels.get(filters.location_id) ?? 'Selected area',
        remove: (p) => ({ ...p, location_id: null }),
      });
    if (filters.location_query)
      list.push({
        key: 'query',
        label: `“${filters.location_query}”`,
        remove: (p) => ({ ...p, location_query: null }),
      });
    if (filters.institution_id)
      list.push({
        key: 'campus',
        label:
          institutions.data?.find((row) => row.id === filters.institution_id)?.name ??
          'Selected campus',
        remove: (p) => ({
          ...p,
          institution_id: null,
          sort: p.sort === 'distance' ? 'relevance' : p.sort,
        }),
      });
    if (filters.min_rent !== null)
      list.push({
        key: 'min',
        label: `From ₹${filters.min_rent.toLocaleString('en-IN')}`,
        remove: (p) => ({ ...p, min_rent: null }),
      });
    if (filters.max_rent !== null)
      list.push({
        key: 'max',
        label: `Up to ₹${filters.max_rent.toLocaleString('en-IN')}`,
        remove: (p) => ({ ...p, max_rent: null }),
      });
    if (filters.sharing_type)
      list.push({
        key: 'sharing',
        label: formatSharingLabel(filters.sharing_type),
        remove: (p) => ({ ...p, sharing_type: null }),
      });
    if (filters.gender_policy)
      list.push({
        key: 'gender',
        label: formatGenderLabel(filters.gender_policy) ?? filters.gender_policy,
        remove: (p) => ({ ...p, gender_policy: null }),
      });
    if (filters.verified_only)
      list.push({
        key: 'verified',
        label: 'Verified only',
        remove: (p) => ({ ...p, verified_only: false }),
      });
    if (filters.available_only)
      list.push({
        key: 'available',
        label: 'Beds available',
        remove: (p) => ({ ...p, available_only: false }),
      });
    for (const id of filters.amenities)
      list.push({
        key: `amenity-${id}`,
        label: amenities.data?.find((row) => row.id === id)?.name ?? 'Selected amenity',
        remove: (p) => ({ ...p, amenities: p.amenities.filter((a) => a !== id) }),
      });
    return list;
  }, [filters, areaLabels, institutions.data, amenities.data]);
  const activeCount = chips.length + (committedArea ? 1 : 0);

  // One announcement per settled filter set, never for a failed request.
  const announced = useRef<string | null>(null);
  useEffect(() => {
    if (total === null || isError) return;
    const key = JSON.stringify(searchResultsQueryKey(filters, areaWire));
    if (announced.current === key) return;
    announced.current = key;
    AccessibilityInfo.announceForAccessibility(
      total === 1 ? '1 stay found' : `${total} stays found`,
    );
  }, [total, isError, filters, areaWire]);

  const loadMore = () => {
    if (
      canRequestResults() &&
      canLoadMore &&
      !isFetchingNextPage &&
      !isFetchNextPageError &&
      !refreshing
    )
      void fetchNextPage({ cancelRefetch: false });
  };

  const refresh = async () => {
    if (!distancePending && !canRequestResults()) return;
    setRefreshing(true);
    // refetch() ignores `enabled`; while Distance support is unknown, refresh the catalog instead.
    if (distancePending) {
      try {
        await institutions.refetch();
      } finally {
        setRefreshing(false);
      }
      return;
    }
    // Keep page 1 only, then refetch it: stale later pages are discarded, not re-requested.
    queryClient.setQueryData<InfiniteData<PublicPropertySearchResponse, number>>(
      searchResultsQueryKey(filters, areaWire),
      (current) =>
        current
          ? { pages: current.pages.slice(0, 1), pageParams: current.pageParams.slice(0, 1) }
          : current,
    );
    try {
      await results.refetch();
    } finally {
      setRefreshing(false);
    }
  };

  const refreshFailed = isError && !isFetchNextPageError && items.length > 0;

  // Show map / Show list swap in place; focus stays on the toggle so it is never lost.
  // In map mode the toggle lives in the results sheet, which mounts after the map area's first
  // layout, so the request waits until the toggle exists.
  const toggledView = useRef(false);
  useEffect(() => {
    if (!toggledView.current) return;
    const node = findNodeHandle(viewToggleRef.current);
    if (node === null) return;
    toggledView.current = false;
    AccessibilityInfo.setAccessibilityFocus(node);
  }, [view, mapAreaHeight]);
  const toggleView = () => {
    toggledView.current = true;
    setSheetState('collapsed');
    setView((current) => (current === 'list' ? 'map' : 'list'));
  };
  const cardWidth = Math.min(width, 720) - 32;
  const mappedIds = useMemo(() => new Set(mapPoints.points.map((p) => p.id)), [mapPoints]);

  // A marker selection highlights its card in the results and brings it into the sheet's list;
  // the sheet collapses so the preview and the map stay in view.
  const selectFromMap = (id: string | null) => {
    if (id === null) {
      dispatchSelection({ type: 'clear-selection' });
      return;
    }
    dispatchSelection({ type: 'select', id });
    setSheetState('collapsed');
    const index = items.findIndex((row) => row.id === id);
    scrollRetries.current = 0;
    alignOnOpen.current = id;
    if (index >= 0)
      sheetListRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0 });
  };
  // The first scroll can only estimate far rows; when the sheet next opens, align the selected
  // card exactly, once per marker selection.
  const alignOnOpen = useRef<string | null>(null);
  useEffect(() => {
    const id = alignOnOpen.current;
    if (sheetState === 'collapsed' || id === null || id !== selection.selectedId) return;
    alignOnOpen.current = null;
    const index = items.findIndex((row) => row.id === id);
    if (index >= 0)
      sheetListRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0 });
  }, [sheetState, selection.selectedId, items]);
  // A card's "Show on map" selects its marker (or the group holding it) and centres the map on it.
  const showOnMap = (id: string) => {
    dispatchSelection({ type: 'select', id });
    setSheetState('collapsed');
    setFocusRequest((current) => ({ id, nonce: (current?.nonce ?? 0) + 1 }));
  };

  const invalidNoticeView = invalidNotice ? (
    <View style={styles.notice} accessibilityLiveRegion="polite">
      <Text style={styles.noticeText}>
        Some filters in this link were not valid and were removed.
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Dismiss notice"
        onPress={() => setInvalidNotice(false)}
        style={styles.iconButton}
      >
        <X size={16} color={t.colors.warningText} accessible={false} />
      </Pressable>
    </View>
  ) : null;
  const chipButtons =
    activeCount > 0 ? (
      <>
        {committedArea && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove map area"
            onPress={() => commit(filters, null)}
            style={[styles.chip]}
            testID="map-area-chip"
          >
            <Text style={styles.chipText}>Map area</Text>
            <X size={14} color={t.colors.indigo} accessible={false} />
          </Pressable>
        )}
        {chips.map((chip) => (
          <Pressable
            key={chip.key}
            accessibilityRole="button"
            accessibilityLabel={`Remove filter ${chip.label}`}
            onPress={() => commit(chip.remove(filters))}
            style={[styles.chip]}
          >
            <Text style={styles.chipText}>{chip.label}</Text>
            <X size={14} color={t.colors.indigo} accessible={false} />
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear all filters"
          onPress={() => commit(parseSearchRouteParams({}).params, null)}
          style={[styles.clearAll]}
        >
          <Text style={styles.clearAllText}>Clear all</Text>
        </Pressable>
      </>
    ) : null;
  const refreshFailedView = refreshFailed ? (
    <View style={styles.notice} accessibilityLiveRegion="polite">
      <Text style={styles.noticeText}>
        {errorText?.title ?? 'Could not refresh'}. Showing earlier results.
      </Text>
    </View>
  ) : null;

  const header = (
    <View style={styles.header}>
      {invalidNoticeView}
      {chipButtons && (
        <View style={styles.chips} accessibilityLabel="Active filters">
          {chipButtons}
        </View>
      )}
      {total !== null && !(isError && items.length === 0) && (
        <Text style={styles.count} accessibilityRole="summary">
          {total === 1 ? '1 stay' : `${total} stays`}
          {items.length < total ? ` · showing ${items.length}` : ''}
        </Text>
      )}
      {refreshFailedView}
    </View>
  );

  // Map mode keeps the header compact: one scrolling row of chips; the count lives in the sheet.
  const mapHeader =
    invalidNoticeView || chipButtons || refreshFailedView ? (
      <View style={styles.mapHeader}>
        {invalidNoticeView}
        {chipButtons && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            accessibilityLabel="Active filters"
            contentContainerStyle={styles.chipRow}
          >
            {chipButtons}
          </ScrollView>
        )}
        {refreshFailedView}
      </View>
    ) : null;

  const empty = catalogBlocked ? (
    <StateCard
      title="Campus details could not load"
      message="Sorting by distance needs the campus location. Retry, or sort by relevance instead."
      actions={
        <View style={styles.gap}>
          <Button label="Retry loading campus" onPress={() => void institutions.refetch()} />
          <Button
            label="Sort by relevance instead"
            variant="secondary"
            onPress={() => commit({ ...filters, sort: 'relevance' })}
          />
        </View>
      }
    />
  ) : showDisabled && !distancePending ? (
    <StateCard
      title={discoveryErrorMessage('disabled').title}
      message={discoveryErrorMessage('disabled').message}
      actions={
        <Button label="Return to Explore" variant="secondary" onPress={() => router.back()} />
      }
    />
  ) : distancePending || isPending || (!cacheUsable && !errorText) ? (
    <View
      accessible
      accessibilityLabel="Loading stays"
      accessibilityLiveRegion="polite"
      style={styles.gap}
    >
      <SkeletonCard />
      <SkeletonCard />
    </View>
  ) : errorText ? (
    <StateCard
      title={errorText.title}
      message={errorText.message}
      actions={
        <Button
          label="Try again"
          onPress={() => {
            if (canRequestResults()) void results.refetch();
          }}
        />
      }
    />
  ) : (
    <StateCard
      title={committedArea ? 'No stays in this map area' : 'No stays match these filters'}
      message={
        activeCount > 0
          ? 'Remove a filter above or clear them all to widen your search.'
          : 'No public listings are available right now. Check back soon.'
      }
      actions={
        activeCount > 0 ? (
          <Button
            label="Clear all filters"
            variant="secondary"
            onPress={() => commit(parseSearchRouteParams({}).params, null)}
          />
        ) : undefined
      }
    />
  );

  const footer = !cacheUsable ? null : isFetchingNextPage ? (
    <View style={styles.footer} accessibilityLiveRegion="polite">
      <SkeletonCard />
      <Text style={styles.footerText}>Loading more stays…</Text>
    </View>
  ) : isFetchNextPageError ? (
    <View style={styles.footer} accessibilityLiveRegion="polite">
      <Text accessibilityRole="alert" style={styles.footerText}>
        More stays could not load.
      </Text>
      <Button
        label="Retry loading more stays"
        variant="secondary"
        onPress={() => {
          if (canRequestResults()) void fetchNextPage();
        }}
      />
    </View>
  ) : items.length > 0 && !canLoadMore ? (
    <Text style={[styles.footerText, styles.footer]}>You have seen all matching stays.</Text>
  ) : null;

  return (
    <SafeAreaView edges={['left', 'right']} style={styles.screen}>
      <Stack.Screen options={{ title: 'Explore stays' }} />
      <View style={styles.toolbar}>
        <Pressable
          ref={filtersTriggerRef}
          accessibilityRole="button"
          accessibilityLabel={`Filters${activeCount ? `, ${activeCount} active` : ''}`}
          onPress={() => setFiltersOpen(true)}
          style={[styles.toolButton]}
        >
          <SlidersHorizontal size={16} color={t.colors.indigo} accessible={false} />
          <Text style={styles.toolText}>Filters{activeCount ? ` (${activeCount})` : ''}</Text>
        </Pressable>
        <Pressable
          ref={sortTriggerRef}
          accessibilityRole="button"
          accessibilityLabel={`Sort, currently ${SORT_LABELS[filters.sort]}`}
          onPress={() => setSortOpen(true)}
          style={[styles.toolButton, styles.toolGrow]}
        >
          <ArrowUpDown size={16} color={t.colors.indigo} accessible={false} />
          <Text style={styles.toolText} numberOfLines={1}>
            {SORT_LABELS[filters.sort]}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh results"
          disabled={refreshing || isPending}
          onPress={() => void refresh()}
          style={[styles.toolButton]}
        >
          <Text style={styles.toolText}>Refresh</Text>
        </Pressable>
      </View>

      {view === 'map' && (
        <View style={styles.mapPanel}>
          {mapHeader}
          {catalogBlocked || showDisabled || (errorText && items.length === 0) ? (
            <View style={styles.mapState}>
              {empty}
              <Button label="Show list" variant="secondary" onPress={toggleView} />
            </View>
          ) : (
            <View
              style={styles.mapArea}
              testID="map-area"
              onLayout={(e) => setMapAreaHeight(Math.round(e.nativeEvent.layout.height))}
            >
              {!mapConfig.ok || mapFailed ? (
                <View style={styles.mapState}>
                  <StateCard
                    title={
                      mapConfig.ok ? 'The map could not be loaded' : 'The map is not available here'
                    }
                    message="The property list, filters and more stays still work."
                    actions={
                      <View style={styles.gap}>
                        {mapConfig.ok && (
                          <Button
                            label="Retry map"
                            onPress={() => {
                              setMapFailed(false);
                              setMapAttempt((n) => n + 1);
                            }}
                          />
                        )}
                        <Button label="Show list" variant="secondary" onPress={toggleView} />
                      </View>
                    }
                  />
                </View>
              ) : (
                <MapBoundary key={mapAttempt} onError={() => setMapFailed(true)}>
                  <Suspense
                    fallback={
                      <View
                        style={styles.mapLoading}
                        accessible
                        accessibilityLabel="Loading map"
                        accessibilityLiveRegion="polite"
                      />
                    }
                  >
                    <PropertyMapView
                      items={items}
                      mapStyle={mapConfig.mapStyle}
                      credit={mapConfig.credit}
                      searchKey={JSON.stringify(searchResultsQueryKey(filters, areaWire))}
                      committedArea={committedArea}
                      selectedId={selection.selectedId}
                      searching={results.isFetching && !isFetchingNextPage}
                      obscuredBottom={
                        mapAreaHeight > 0
                          ? sheetHeights(mapAreaHeight, insets.bottom)[
                              sheetState === 'full' ? 'half' : sheetState
                            ]
                          : 0
                      }
                      focusRequest={focusRequest}
                      overlaysHidden={sheetState !== 'collapsed'}
                      onSelect={selectFromMap}
                      onSearchArea={(area) => {
                        dispatchSelection({ type: 'clear-selection' });
                        commit(filters, area);
                      }}
                      onOpenProperty={(item) => openProperty(item.slug)}
                      onFailure={() => setMapFailed(true)}
                    />
                  </Suspense>
                </MapBoundary>
              )}
              {mapAreaHeight > 0 && (
                <ResultsSheet
                  areaHeight={mapAreaHeight}
                  bottomInset={insets.bottom}
                  state={sheetState}
                  onStateChange={setSheetState}
                  title={
                    total === null
                      ? 'Searching stays…'
                      : `${total === 1 ? '1 stay' : `${total} stays`}${
                          total > 0 && mapPoints.points.length < total
                            ? ` · ${mapPoints.points.length} on map`
                            : ''
                        }`
                  }
                  actions={
                    <Pressable
                      ref={viewToggleRef}
                      accessibilityRole="button"
                      accessibilityLabel="Show list"
                      onPress={toggleView}
                      style={styles.sheetToggle}
                      testID="view-toggle"
                      hitSlop={4}
                    >
                      <List size={16} color={t.colors.surface} accessible={false} />
                      <Text style={styles.sheetToggleText}>List</Text>
                    </Pressable>
                  }
                >
                  <FlatList
                    ref={sheetListRef}
                    testID="sheet-results-list"
                    data={items}
                    extraData={selection.selectedId}
                    keyExtractor={(item) => item.id}
                    renderItem={({ item }) => {
                      const selected = item.id === selection.selectedId;
                      return (
                        <View style={[styles.sheetCard, selected && styles.sheetCardSelected]}>
                          <PublicPropertyCard
                            item={item}
                            hasActiveRoomFilters={roomFilters}
                            imageWidth={cardWidth}
                            onPress={(chosen) => openProperty(chosen.slug)}
                            onSaveAttempt={onSaveAttempt}
                            saved={isSaved(item.id)}
                            savePending={isSavePending(item.id)}
                            saveDisabled={!saveReady}
                            showSave={canSave}
                          />
                          {mappedIds.has(item.id) ? (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Show ${item.name} on the map`}
                              accessibilityState={{ selected }}
                              onPress={() => showOnMap(item.id)}
                              style={styles.showOnMap}
                            >
                              <MapPin size={15} color={t.colors.violet} accessible={false} />
                              <Text style={styles.showOnMapText}>
                                {selected ? 'Selected on map' : 'Show on map'}
                              </Text>
                            </Pressable>
                          ) : (
                            <Text style={styles.notOnMap}>
                              No public map location · listed only
                            </Text>
                          )}
                        </View>
                      );
                    }}
                    ItemSeparatorComponent={() => <View style={{ height: 16 }} />}
                    ListHeaderComponent={
                      cacheUsable ? (
                        <View style={styles.coverage}>
                          <Text style={styles.coverageText} accessibilityLiveRegion="polite">
                            {total === 0
                              ? 'No matching stays to show on the map.'
                              : `Map shows ${mapPoints.points.length} of ${items.length} loaded ${
                                  items.length === 1 ? 'stay' : 'stays'
                                }${total !== null && items.length < total ? ` (${total} match)` : ''}.${
                                  mapPoints.unmappedIds.length > 0
                                    ? ` ${mapPoints.unmappedIds.length} without a public map location ${
                                        mapPoints.unmappedIds.length === 1 ? 'is' : 'are'
                                      } listed only.`
                                    : ''
                                }`}
                          </Text>
                          {canLoadMore && (
                            <Button
                              label={isFetchingNextPage ? 'Loading more stays…' : 'Load more stays'}
                              variant="secondary"
                              disabled={isFetchingNextPage}
                              onPress={loadMore}
                            />
                          )}
                        </View>
                      ) : null
                    }
                    ListEmptyComponent={empty}
                    ListFooterComponent={footer}
                    onEndReached={loadMore}
                    onEndReachedThreshold={0.6}
                    onScrollToIndexFailed={({ averageItemLength, index }) => {
                      // Far-off rows are not measured yet: jump near them, then align exactly.
                      sheetListRef.current?.scrollToOffset({
                        offset: averageItemLength * index,
                        animated: false,
                      });
                      if (scrollRetries.current >= 3) return;
                      scrollRetries.current += 1;
                      setTimeout(() => {
                        if (index < items.length)
                          sheetListRef.current?.scrollToIndex({
                            index,
                            animated: false,
                            viewPosition: 0,
                          });
                      }, 120);
                    }}
                    contentContainerStyle={[
                      styles.sheetList,
                      {
                        // In the half state the list runs below the screen; this keeps its end
                        // reachable.
                        paddingBottom:
                          insets.bottom +
                          24 +
                          (sheetState === 'half'
                            ? sheetHeights(mapAreaHeight, insets.bottom).full -
                              sheetHeights(mapAreaHeight, insets.bottom).half
                            : 0),
                      },
                    ]}
                    initialNumToRender={4}
                    maxToRenderPerBatch={6}
                    windowSize={7}
                    keyboardShouldPersistTaps="handled"
                  />
                </ResultsSheet>
              )}
            </View>
          )}
        </View>
      )}

      {/* Android wraps a list with a RefreshControl in a native swipe-refresh layout that ignores
          the list's own `display: 'none'` and keeps taking half the screen in map mode. Hiding a
          wrapper removes the whole layout; the list stays mounted, so its position is kept. */}
      <View style={view === 'map' ? styles.hidden : styles.fill} testID="list-mode">
        <FlatList
          ref={listRef}
          testID="search-results-list"
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <PublicPropertyCard
              item={item}
              hasActiveRoomFilters={roomFilters}
              imageWidth={cardWidth}
              onPress={(selected) => openProperty(selected.slug)}
              onSaveAttempt={onSaveAttempt}
              saved={isSaved(item.id)}
              savePending={isSavePending(item.id)}
              saveDisabled={!saveReady}
              showSave={canSave}
            />
          )}
          ItemSeparatorComponent={() => <View style={{ height: 16 }} />}
          ListHeaderComponent={header}
          ListEmptyComponent={empty}
          ListFooterComponent={footer}
          onEndReached={loadMore}
          onEndReachedThreshold={0.6}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              tintColor={t.colors.violet}
            />
          }
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 96 }]}
          initialNumToRender={4}
          maxToRenderPerBatch={6}
          windowSize={7}
          removeClippedSubviews
          keyboardShouldPersistTaps="handled"
        />
      </View>

      {view === 'list' && (
        <View style={[styles.floating, { bottom: insets.bottom + 20 }]} pointerEvents="box-none">
          <Pressable
            ref={viewToggleRef}
            accessibilityRole="button"
            accessibilityLabel="Show map"
            onPress={toggleView}
            style={styles.mapButton}
            testID="view-toggle"
          >
            <MapIcon size={16} color={t.colors.surface} accessible={false} />
            <Text style={styles.mapButtonText}>Map</Text>
          </Pressable>
        </View>
      )}

      <SearchFilterSheet
        visible={filtersOpen}
        filters={filters}
        returnFocus={filtersTriggerRef}
        onClose={() => setFiltersOpen(false)}
        onApply={(next) => {
          setFiltersOpen(false);
          commit(next);
        }}
      />
      <SearchSortSheet
        visible={sortOpen}
        value={filters.sort}
        hasInstitution={filters.institution_id !== null}
        campusHasCoordinates={campusHasCoordinates}
        returnFocus={sortTriggerRef}
        onClose={() => setSortOpen(false)}
        onSelect={(sort) => {
          setSortOpen(false);
          commit({ ...filters, sort });
        }}
      />
      {gate}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: t.colors.ivory },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border,
    backgroundColor: t.colors.ivory,
  },
  toolButton: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.colors.border,
    backgroundColor: t.colors.surface,
  },
  toolGrow: { flexShrink: 1 },
  toolText: { flexShrink: 1, fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.indigo },
  hidden: { display: 'none' },
  fill: { flex: 1 },
  // Map mode: the map fills everything below the compact header; the sheet floats over it.
  mapPanel: { flex: 1 },
  mapHeader: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  chipRow: { gap: 8, paddingRight: 16 },
  mapArea: { flex: 1, overflow: 'hidden', backgroundColor: t.colors.surfaceMuted },
  mapState: { gap: 12, padding: 16 },
  mapLoading: { flex: 1, backgroundColor: t.colors.surfaceMuted },
  coverage: { gap: 8, paddingBottom: 12 },
  sheetList: {
    paddingHorizontal: 16,
    paddingTop: 4,
    maxWidth: 720,
    width: '100%',
    alignSelf: 'center',
  },
  sheetToggle: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.indigo,
  },
  sheetToggleText: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.surface },
  sheetCard: { gap: 8, borderRadius: 20, borderWidth: 2, borderColor: 'transparent', padding: 2 },
  sheetCardSelected: { borderColor: t.colors.violet },
  showOnMap: {
    alignSelf: 'flex-start',
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  showOnMapText: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.violet },
  notOnMap: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontFamily: t.fonts.body,
    fontSize: 13,
    color: t.colors.slate,
  },
  floating: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  mapButton: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 22,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.indigo,
    shadowColor: '#171923',
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  mapButtonText: { fontFamily: t.fonts.bold, fontSize: 15, color: t.colors.surface },
  coverageText: { fontFamily: t.fonts.body, fontSize: 13, color: t.colors.slate },
  list: {
    paddingHorizontal: 16,
    paddingTop: 12,
    maxWidth: 720,
    width: '100%',
    alignSelf: 'center',
  },
  header: { gap: 10, marginBottom: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: t.colors.lavender,
  },
  chipText: { fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.indigo },
  clearAll: { minHeight: t.target, justifyContent: 'center', paddingHorizontal: 8 },
  clearAllText: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.purple },
  count: { fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.slate },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: t.colors.warningBg,
  },
  noticeText: { flex: 1, fontFamily: t.fonts.medium, fontSize: 13, color: t.colors.warningText },
  iconButton: { width: t.target, height: t.target, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.75 },
  gap: { gap: 16 },
  skeleton: { height: 320, borderRadius: 18, backgroundColor: t.colors.surfaceMuted },
  footer: { gap: 10, paddingVertical: 16 },
  footerText: {
    textAlign: 'center',
    fontFamily: t.fonts.body,
    fontSize: 13,
    color: t.colors.slate,
  },
});
