import { locationLabels } from '../../../../catalog-filters';
import {
  mergeResultPages,
  normalizeSearchParams,
  distanceSortSupport,
  parseSearchRouteParams,
  reconcileDistanceSort,
  SORT_LABELS,
  toSearchRouteParams,
  type NormalizedSearchParams,
  type PropertySearchSort,
  type PublicPropertySearchItem,
  type PublicPropertySearchResponse,
} from '../../../../discovery-search';
import {
  INITIAL_MAP_SELECTION,
  mapSelectionReducer,
  parseBbox,
  projectPublicMapPoints,
  serializeBbox,
  wireBbox,
  type MapBounds,
} from '../../../../discovery-map';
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
  BackHandler,
  findNodeHandle,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  type TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { InfiniteData } from '@tanstack/react-query';
import {
  BadgeCheck,
  ChevronDown,
  LayoutGrid,
  List,
  Map as MapIcon,
  MapPin,
  Mars,
  Users,
  Venus,
  X,
} from 'lucide-react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFloatingTabBarTop } from '../floating-tab-bar';
import { TabBarBackdrop } from '../tab-bar-backdrop';
import { chipRow, HomeChip } from '../home-chip';
import { ExploreStayCard } from './explore-stay-card';
import { PlaceResults, resolvePlace, type CatalogSelection } from '../place-results';
import { SearchFilterSheet } from '../search-filter-sheet';
import { SearchSortSheet } from '../search-sort-sheet';
import { StaysEmptyState } from '../stays-empty-state';
import { Body, Button, Card, Heading } from '../ui';
import { usePublicMasterData } from '../../lib/master-data-api';
import {
  discoveryErrorKind,
  discoveryErrorMessage,
  searchResultsQueryKey,
  useDiscoveryQueryClient,
  useDiscoveryAvailability,
  usePropertySearchResults,
} from '../../lib/public-discovery-api';
import { useSaveAttempt } from '../../hooks/use-save-attempt';
import { resolveNativeMapConfiguration } from '../../lib/map-config';
import { useTintedMapStyle } from '../../lib/map-tint';
import { ResultsSheet, sheetHeights, type SheetState } from '../map/results-sheet';
import { tokens as t } from '../../theme';
import { ExploreHeader } from './explore-header';
import { StayRow } from './stay-row';

// T-26M: the map library is loaded only after "Show map", so the list never depends on it.
// Metro evaluates a module on its first `require`, so this deferred require is the lazy load (a
// dynamic `import()` behaves the same in Metro but cannot run under Jest without VM modules).
const PropertyMapView = lazy(
  async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../map/property-map-view') as typeof import('../map/property-map-view'),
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

const GAP = 12;
const MAP_PILL_HEIGHT = 48;
const stayCount = (count: number, more = false) =>
  `${count}${more ? ' more' : ''} ${count === 1 ? 'stay' : 'stays'}`;
const PAGE_COLOR = '#f8f7fc';
const MAP_COLOR = '#f1eff7';
const EVERYWHERE = { location_id: null, location_query: null, institution_id: null } as const;

/** Short enough for the pill; the sheets show the full names. */
const SORT_PILL: Record<PropertySearchSort, string> = {
  relevance: 'Relevance',
  price_asc: 'Lowest rent',
  price_desc: 'Highest rent',
  recent: 'Recent',
  distance: 'Distance',
};

const STAY_TYPES = [
  { label: 'Girls', policy: 'girls' },
  { label: 'Boys', policy: 'boys' },
  { label: 'Co-ed', policy: 'coed' },
] as const;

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

/** Placeholders in the shape of the results: cards in the list, rows in the map's sheet. */
function Skeletons({ width, label }: { width: number | null; label: string }) {
  return (
    <View
      accessible
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      style={styles.skeletons}
    >
      {[0, 1].map((key) => (
        <View
          key={key}
          style={[styles.skeleton, width === null ? styles.skeletonRow : { width, height: 320 }]}
        />
      ))}
    </View>
  );
}

/**
 * Explore: stays as a list or on a map. `/search` (guests, owners and links) and the student tab
 * `/tenant/explore` both show it, with the tab bar over its lower edge.
 */
export function ExploreScreen({ onGoHome }: { onGoHome: () => void }) {
  const router = useRouter();
  const queryClient = useDiscoveryQueryClient();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const barTop = useFloatingTabBarTop();
  const sheetInset = barTop + 8;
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
  const tintedStyle = useTintedMapStyle(mapConfig.ok ? mapConfig.mapStyle : null, view === 'map');
  // Set when the map could not use the recoloured style: the provider's original takes over.
  const [plainStyle, setPlainStyle] = useState(false);
  const mapStyle = plainStyle && mapConfig.ok ? mapConfig.mapStyle : tintedStyle;
  const [mapFailed, setMapFailed] = useState(false);
  const [mapAttempt, setMapAttempt] = useState(0);
  const [selection, dispatchSelection] = useReducer(mapSelectionReducer, INITIAL_MAP_SELECTION);
  const viewToggleRef = useRef<View>(null);
  // T-26M map mode: the results sheet over the full-screen map.
  const [sheetState, setSheetState] = useState<SheetState>('collapsed');
  const [mapAreaHeight, setMapAreaHeight] = useState(0);
  const [focusRequest, setFocusRequest] = useState<{ id: string; nonce: number } | null>(null);
  /** Markers in view, as the map last reported them for this search. Null until it has. */
  const [inView, setInView] = useState<{ key: string; ids: ReadonlySet<string> } | null>(null);
  const [fitRequest, setFitRequest] = useState(0);
  const sheetListRef = useRef<FlatList<PublicPropertySearchItem>>(null);
  const scrollRetries = useRef(0);
  const scrollRetryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  /** Text in the search field while it is being edited, else null. */
  const [query, setQuery] = useState<string | null>(null);
  const [queryTouched, setQueryTouched] = useState(false);
  const inputRef = useRef<TextInput>(null);
  const [refreshing, setRefreshing] = useState(false);
  const listRef = useRef<FlatList<PublicPropertySearchItem>>(null);
  // Sheet triggers stay mounted through Apply/Close, so focus can always return to them.
  const filtersTriggerRef = useRef<View>(null);
  const sortTriggerRef = useRef<View>(null);

  const { locations, institutions } = usePublicMasterData(['locations', 'institutions']);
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

  // Filter and sort changes keep the committed map area; "Remove map area", another place
  // and a new "Search this area" replace it. Any change starts again at page 1 (a new results key).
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
  const searchKey = JSON.stringify(searchResultsQueryKey(filters, areaWire));
  // The map's sheet lists the stays in view. Until the map reports, that is every stay with a
  // marker, because the map opens on all of them.
  const inViewIds = inView?.key === searchKey ? inView.ids : null;
  const sheetItems = useMemo(() => {
    const ids = inViewIds ?? new Set(mapPoints.points.map((point) => point.id));
    return items.filter((item) => ids.has(item.id));
  }, [items, mapPoints, inViewIds]);
  // A scroll retry runs later, when the list may have changed, so it reads the list from here.
  const latestSheetItems = useRef(sheetItems);
  useLayoutEffect(() => {
    latestSheetItems.current = sheetItems;
  }, [sheetItems]);
  useEffect(() => () => clearTimeout(scrollRetryTimer.current), []);
  const unmappedCount = mapPoints.unmappedIds.length;
  // A selection survives only while its marker is loaded and in view.
  useEffect(() => {
    dispatchSelection({
      type: 'reconcile',
      eligibleIds: new Set(sheetItems.map((item) => item.id)),
    });
  }, [sheetItems]);
  const canLoadMore = hasNextPage && cacheUsable;
  const catalogBlocked = distancePending && institutions.isError;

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

  const areaName = filters.location_id
    ? (areaLabels.get(filters.location_id) ?? 'Selected area')
    : null;
  const campusName = filters.institution_id ? (selectedCampus?.name ?? 'Selected campus') : null;
  // The sheet can combine an area with a campus, and a link can add a text search.
  const placeText = [areaName, filters.location_query, campusName].filter(Boolean).join(' · ');
  // The place has its own label and field, so the badge counts everything else.
  const filterCount =
    [
      filters.gender_policy,
      filters.sharing_type,
      filters.verified_only,
      filters.available_only,
      filters.min_rent !== null || filters.max_rent !== null,
    ].filter(Boolean).length + filters.amenities.length;

  const editing = query !== null;
  const stopEditing = useCallback(() => {
    inputRef.current?.blur();
    setQuery(null);
    setQueryTouched(false);
  }, [setQuery, setQueryTouched]);
  const choosePlace = (place: CatalogSelection | null) => {
    stopEditing();
    commit(
      {
        ...filters,
        ...EVERYWHERE,
        ...(place?.kind === 'location' ? { location_id: place.location_id } : {}),
        ...(place?.kind === 'query' ? { location_query: place.location_query } : {}),
        ...(place?.kind === 'institution' ? { institution_id: place.institution_id } : {}),
        ...(place?.kind === 'institution' && place.has_coordinates ? { sort: 'distance' } : {}),
      },
      null,
    );
  };
  const submitSearch = () => {
    if (query === null || !queryTouched) stopEditing();
    else choosePlace(resolvePlace(query, locations.data ?? [], institutions.data ?? []));
  };
  const clearSearch = () => {
    if (editing) {
      setQuery('');
      setQueryTouched(true);
      inputRef.current?.focus();
    } else choosePlace(null);
  };
  // Android Back leaves the search field before it leaves the page.
  useEffect(() => {
    if (!editing) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      stopEditing();
      return true;
    });
    return () => subscription.remove();
  }, [editing, stopEditing]);

  // `focus=1` comes from the search field on Home. It is used once, so coming back to the page
  // does not open the keyboard again; the short wait lets the page appear first.
  const focusRequested = firstParam(rawParams.focus) === '1';
  const focusTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (!focusRequested) return;
    router.setParams({ focus: undefined });
    clearTimeout(focusTimer.current);
    focusTimer.current = setTimeout(() => inputRef.current?.focus(), 100);
  }, [focusRequested, router]);
  useEffect(() => () => clearTimeout(focusTimer.current), []);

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
  const onMapFailure = () => {
    if (mapConfig.ok && mapStyle !== mapConfig.mapStyle) setPlainStyle(true);
    else setMapFailed(true);
  };
  const toggleView = () => {
    toggledView.current = true;
    setSheetState('collapsed');
    setInView(null);
    setView((current) => (current === 'list' ? 'map' : 'list'));
  };
  const content = Math.min(width, 720) - 32;
  // Single full-width card per row for clear comparison and scannability.
  const columns = 1;
  const cardWidth = content;

  // A marker selection highlights its card in the results and brings it into the sheet's list;
  // the sheet collapses so the preview and the map stay in view.
  const selectFromMap = (id: string | null) => {
    if (id === null) {
      dispatchSelection({ type: 'clear-selection' });
      return;
    }
    dispatchSelection({ type: 'select', id });
    setSheetState('collapsed');
    const index = sheetItems.findIndex((row) => row.id === id);
    scrollRetries.current = 0;
    clearTimeout(scrollRetryTimer.current);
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
    const index = sheetItems.findIndex((row) => row.id === id);
    if (index >= 0)
      sheetListRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0 });
  }, [sheetState, selection.selectedId, sheetItems]);
  // A card's "Show on map" selects its marker (or the group holding it) and centres the map on it.
  const showOnMap = (id: string) => {
    dispatchSelection({ type: 'select', id });
    setSheetState('collapsed');
    setFocusRequest((current) => ({ id, nonce: (current?.nonce ?? 0) + 1 }));
  };

  /** Nothing in view, though there may be stays elsewhere. */
  const emptyArea =
    total !== null && sheetItems.length === 0 && (items.length > 0 || committedArea !== null);
  // Out of an empty map area: every stay for the current filters.
  const viewAll = () => {
    dispatchSelection({ type: 'clear-selection' });
    if (committedArea) commit(filters, null);
    else if (view === 'map' && mapPoints.points.length > 0) {
      if (sheetState === 'full') setSheetState('half');
      setFitRequest((current) => current + 1);
    } else if (view === 'map') toggleView();
  };

  const mapLoading = (
    <View
      style={styles.mapLoading}
      accessible
      accessibilityLabel="Loading map"
      accessibilityLiveRegion="polite"
    />
  );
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
  const refreshFailedView = refreshFailed ? (
    <View style={styles.notice} accessibilityLiveRegion="polite">
      <Text style={styles.noticeText}>
        {errorText?.title ?? 'Could not refresh'}. Showing earlier results.
      </Text>
    </View>
  ) : null;

  const quickFilters = (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel="Quick filters"
      style={styles.quick}
      contentContainerStyle={[chipRow, styles.quickRow]}
    >
      {committedArea && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Remove map area"
          hitSlop={{ top: 5, bottom: 5 }}
          onPress={() => commit(filters, null)}
          style={styles.mapAreaChip}
          testID="map-area-chip"
        >
          <Text style={styles.mapAreaText}>Map area</Text>
          <X size={14} color={t.colors.navy} accessible={false} />
        </Pressable>
      )}
      <HomeChip
        label="All"
        accessibilityLabel="Filter: All"
        icon={LayoutGrid}
        accentColor={t.colors.violet}
        selected={filters.gender_policy === null && !filters.verified_only}
        onPress={() => commit({ ...filters, gender_policy: null, verified_only: false })}
      />
      {STAY_TYPES.map(({ label, policy }) => {
        const chipAccent =
          policy === 'girls' ? '#e11d48' : policy === 'boys' ? '#2563eb' : t.colors.purple;
        const chipIcon = policy === 'girls' ? Venus : policy === 'boys' ? Mars : Users;
        return (
          <HomeChip
            key={policy}
            label={label}
            accessibilityLabel={`Filter: ${label}`}
            icon={chipIcon}
            accentColor={chipAccent}
            selected={filters.gender_policy === policy}
            onPress={() =>
              commit({
                ...filters,
                gender_policy: filters.gender_policy === policy ? null : policy,
              })
            }
          />
        );
      })}
      <HomeChip
        label="Verified"
        accessibilityLabel="Filter: Verified"
        icon={BadgeCheck}
        accentColor={t.colors.verifiedGreen}
        selected={filters.verified_only}
        onPress={() => commit({ ...filters, verified_only: !filters.verified_only })}
      />
    </ScrollView>
  );

  const areaLabel = committedArea
    ? 'Map area'
    : !placeText
      ? 'All Sikkim'
      : campusName
        ? placeText
        : `${placeText} · Sikkim`;
  const header = (
    <View style={styles.header}>
      {invalidNoticeView}
      <View style={[styles.utility, fontScale >= 1.3 && styles.utilityStacked]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Area: ${areaLabel}`}
          accessibilityHint="Opens the filters"
          onPress={() => setFiltersOpen(true)}
          style={styles.area}
        >
          <MapPin size={16} color={t.colors.violet} accessible={false} />
          <Text style={styles.areaText} numberOfLines={fontScale >= 1.3 ? 2 : 1}>
            {areaLabel}
          </Text>
        </Pressable>
        <Pressable
          ref={sortTriggerRef}
          accessibilityRole="button"
          accessibilityLabel={`Sort, currently ${SORT_LABELS[filters.sort]}`}
          hitSlop={{ top: 5, bottom: 5 }}
          onPress={() => setSortOpen(true)}
          style={styles.sort}
        >
          <Text style={styles.sortText} maxFontSizeMultiplier={1.4}>
            Sort: {SORT_PILL[filters.sort]}
          </Text>
          <ChevronDown size={15} color={t.colors.navy} accessible={false} />
        </Pressable>
      </View>
      {total !== null && total > 0 && (
        <Text style={styles.count} accessibilityRole="summary">
          {total === 1 ? '1 stay' : `${total} stays`}
          {items.length < total ? ` · showing ${items.length}` : ''}
        </Text>
      )}
      {refreshFailedView}
    </View>
  );

  const mapHeader =
    invalidNoticeView || refreshFailedView ? (
      <View style={styles.mapHeader}>
        {invalidNoticeView}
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
      actions={<Button label="Back to Home" variant="secondary" onPress={onGoHome} />}
    />
  ) : distancePending || isPending || (!cacheUsable && !errorText) ? (
    <Skeletons label="Loading stays" width={view === 'list' ? cardWidth : null} />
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
    <StaysEmptyState
      title={
        committedArea
          ? 'No PGs in this area'
          : filterCount > 0
            ? 'No stays match these filters'
            : placeText
              ? `No stays ${campusName && !areaName ? 'near' : 'in'} ${placeText} yet`
              : 'No stays live yet'
      }
      area={areaName ?? filters.location_query ?? 'Sikkim'}
      actions={[
        ...(committedArea ? [{ label: 'View all PGs', onPress: viewAll }] : []),
        ...(placeText && !committedArea
          ? [
              {
                label: 'Browse all Sikkim',
                onPress: () => commit({ ...filters, ...EVERYWHERE }, null),
              },
            ]
          : []),
        ...(filterCount > 0
          ? [
              {
                label: 'Reset filters',
                onPress: () =>
                  commit(
                    normalizeSearchParams({
                      location_id: filters.location_id,
                      location_query: filters.location_query,
                      institution_id: filters.institution_id,
                      sort: filters.sort,
                    }),
                  ),
              },
            ]
          : []),
      ]}
    />
  );

  const footer = !cacheUsable ? null : isFetchingNextPage ? (
    <View style={styles.footer} accessibilityLiveRegion="polite">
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

  const noPinNote =
    unmappedCount > 0
      ? `${stayCount(unmappedCount, sheetItems.length > 0)} ${unmappedCount === 1 ? 'has' : 'have'} no map pin`
      : null;
  const nothingInView = (
    <View style={styles.nothing} accessibilityLiveRegion="polite" testID="nothing-in-view">
      <Text style={styles.coverageText}>
        {mapPoints.points.length > 0
          ? `Move the map, or go back to all the stays that match.${noPinNote ? ` ${noPinNote}.` : ''}`
          : `${noPinNote}. You can find ${unmappedCount === 1 ? 'it' : 'them'} in the list.`}
      </Text>
      <Button label="View all PGs" onPress={viewAll} />
    </View>
  );
  // Without the closing line of the full list: this one holds only what is in view.
  const sheetFooter = isFetchNextPageError ? (
    footer
  ) : sheetItems.length > 0 && noPinNote ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${noPinNote}. View all in List`}
      onPress={toggleView}
      style={styles.noPin}
    >
      <Text style={[styles.coverageText, { textAlign: 'center' }]}>
        {noPinNote} — <Text style={styles.noPinLink}>View all in List</Text>
      </Text>
    </Pressable>
  ) : null;

  return (
    <SafeAreaView edges={['left', 'right']} style={styles.screen}>
      <View style={[styles.top, { paddingTop: insets.top }]}>
        <ExploreHeader
          inputRef={inputRef}
          filterRef={filtersTriggerRef}
          value={query ?? placeText}
          editing={editing}
          filterCount={filterCount}
          onFocus={() => setQuery((current) => current ?? placeText)}
          onChangeText={(text) => {
            setQuery(text);
            setQueryTouched(true);
          }}
          onSubmit={submitSearch}
          onClear={clearSearch}
          onCancel={stopEditing}
          onOpenFilters={() => setFiltersOpen(true)}
        />
      </View>
      <View style={styles.fill}>
        <View
          style={styles.fill}
          accessibilityElementsHidden={editing}
          importantForAccessibility={editing ? 'no-hide-descendants' : 'auto'}
        >
          {quickFilters}
          {view === 'map' && (
            <View style={styles.mapPanel}>
              {mapHeader}
              {catalogBlocked || showDisabled || (errorText && items.length === 0) ? (
                <ScrollView
                  contentContainerStyle={[styles.mapState, { paddingBottom: barTop + 16 }]}
                >
                  {empty}
                  <Button label="Show list" variant="secondary" onPress={toggleView} />
                </ScrollView>
              ) : (
                <View
                  style={styles.mapArea}
                  testID="map-area"
                  onLayout={(e) => setMapAreaHeight(Math.round(e.nativeEvent.layout.height))}
                >
                  {!mapConfig.ok || mapFailed ? (
                    <ScrollView
                      contentContainerStyle={[styles.mapState, { paddingBottom: barTop + 16 }]}
                    >
                      <StateCard
                        title={
                          mapConfig.ok
                            ? 'The map could not be loaded'
                            : 'The map is not available here'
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
                    </ScrollView>
                  ) : (
                    <MapBoundary
                      key={`${mapAttempt}${plainStyle ? '-plain' : ''}`}
                      onError={onMapFailure}
                    >
                      <Suspense fallback={mapLoading}>
                        {mapStyle === null ? (
                          mapLoading
                        ) : (
                          <PropertyMapView
                            items={items}
                            mapStyle={mapStyle}
                            credit={mapConfig.credit}
                            searchKey={searchKey}
                            committedArea={committedArea}
                            selectedId={selection.selectedId}
                            searching={results.isFetching && !isFetchingNextPage}
                            obscuredBottom={
                              mapAreaHeight > 0
                                ? sheetHeights(mapAreaHeight, sheetInset)[
                                    sheetState === 'full' ? 'half' : sheetState
                                  ]
                                : 0
                            }
                            restingBottom={
                              mapAreaHeight > 0
                                ? sheetHeights(mapAreaHeight, sheetInset).collapsed
                                : 0
                            }
                            onInViewChange={(ids) => setInView({ key: searchKey, ids })}
                            onViewAll={emptyArea ? viewAll : undefined}
                            fitRequest={fitRequest}
                            focusRequest={focusRequest}
                            overlaysHidden={sheetState !== 'collapsed'}
                            onSelect={selectFromMap}
                            onSearchArea={(area) => {
                              dispatchSelection({ type: 'clear-selection' });
                              commit(filters, area);
                            }}
                            onOpenProperty={(item) => openProperty(item.slug)}
                            onFailure={onMapFailure}
                          />
                        )}
                      </Suspense>
                    </MapBoundary>
                  )}
                  {mapAreaHeight > 0 && mapConfig.ok && !mapFailed && (
                    <ResultsSheet
                      areaHeight={mapAreaHeight}
                      bottomInset={sheetInset}
                      state={sheetState}
                      onStateChange={setSheetState}
                      title={
                        total === null
                          ? 'Searching stays…'
                          : sheetItems.length === 0
                            ? emptyArea
                              ? 'No PGs in this area'
                              : '0 stays'
                            : `${stayCount(sheetItems.length)} in this area`
                      }
                      subtitle={
                        total && total > sheetItems.length ? `${total} in total` : undefined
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
                          <Text style={styles.sheetToggleText} maxFontSizeMultiplier={1.3}>
                            List
                          </Text>
                        </Pressable>
                      }
                    >
                      <FlatList
                        ref={sheetListRef}
                        testID="sheet-results-list"
                        data={sheetItems}
                        extraData={selection.selectedId}
                        keyExtractor={(item) => item.id}
                        renderItem={({ item }) => (
                          <StayRow
                            item={item}
                            selected={item.id === selection.selectedId}
                            onPress={() => openProperty(item.slug)}
                            onShowOnMap={() => showOnMap(item.id)}
                          />
                        )}
                        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
                        ListHeaderComponent={
                          canLoadMore ? (
                            <View style={styles.coverage}>
                              <Text style={styles.coverageText} accessibilityLiveRegion="polite">
                                {`The map has ${items.length} of ${total ?? 'the'} stays so far.`}
                              </Text>
                              {/* Never by scrolling: a short list of stays in view would load
                                  page after page as the map moves. */}
                              <Button
                                label={
                                  isFetchingNextPage ? 'Loading more stays…' : 'Load more stays'
                                }
                                variant="secondary"
                                disabled={isFetchingNextPage}
                                onPress={loadMore}
                              />
                            </View>
                          ) : null
                        }
                        ListEmptyComponent={items.length > 0 ? nothingInView : empty}
                        ListFooterComponent={sheetFooter}
                        onScrollToIndexFailed={({ averageItemLength, index }) => {
                          // Far-off rows are not measured yet: jump near them, then align exactly.
                          sheetListRef.current?.scrollToOffset({
                            offset: averageItemLength * index,
                            animated: false,
                          });
                          if (scrollRetries.current >= 3) return;
                          scrollRetries.current += 1;
                          const id = sheetItems[index]?.id;
                          clearTimeout(scrollRetryTimer.current);
                          scrollRetryTimer.current = setTimeout(() => {
                            // Moving the map can shrink or reorder the list in the meantime.
                            const row = latestSheetItems.current.findIndex(
                              (item) => item.id === id,
                            );
                            if (row >= 0)
                              sheetListRef.current?.scrollToIndex({
                                index: row,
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
                              sheetInset +
                              16 +
                              (sheetState === 'half'
                                ? sheetHeights(mapAreaHeight, sheetInset).full -
                                  sheetHeights(mapAreaHeight, sheetInset).half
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
              key={columns} // the column count of a list is fixed
              ref={listRef}
              testID="search-results-list"
              numColumns={columns}
              {...(columns > 1 ? { columnWrapperStyle: styles.columns } : {})}
              data={items}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <ExploreStayCard
                  item={item}
                  width={cardWidth}
                  onPress={(selected) => openProperty(selected.slug)}
                  onSaveAttempt={onSaveAttempt}
                  saved={isSaved(item.id)}
                  savePending={isSavePending(item.id)}
                  saveDisabled={!saveReady}
                  showSave={canSave}
                />
              )}
              ItemSeparatorComponent={() => <View style={{ height: 14 }} />}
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
              contentContainerStyle={[
                styles.list,
                { paddingBottom: barTop + 16 + MAP_PILL_HEIGHT + 20 },
              ]}
              initialNumToRender={6}
              maxToRenderPerBatch={6}
              windowSize={7}
              removeClippedSubviews
              keyboardShouldPersistTaps="handled"
            />
          </View>

          <TabBarBackdrop
            color={
              view === 'list'
                ? PAGE_COLOR
                : mapConfig.ok && !mapFailed
                  ? t.colors.surface
                  : MAP_COLOR
            }
          />

          {view === 'list' && (
            <View style={[styles.floating, { bottom: barTop + 16 }]} pointerEvents="box-none">
              <Pressable
                ref={viewToggleRef}
                accessibilityRole="button"
                accessibilityLabel="Show map"
                onPress={toggleView}
                style={styles.mapButton}
                testID="view-toggle"
              >
                <MapIcon size={16} color={t.colors.surface} accessible={false} />
                <Text style={styles.mapButtonText} maxFontSizeMultiplier={1.3}>
                  Map
                </Text>
              </Pressable>
            </View>
          )}
        </View>
        {/* Over the results, which stay in place underneath. */}
        {editing && (
          <View style={[StyleSheet.absoluteFill, styles.places]} testID="place-results">
            <PlaceResults
              query={queryTouched ? query : ''}
              enabled
              bottomSpace={barTop + 24}
              onChoose={choosePlace}
            />
            <TabBarBackdrop color="#f6f6fb" />
          </View>
        )}
      </View>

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
  screen: { flex: 1, backgroundColor: PAGE_COLOR },
  top: { backgroundColor: t.colors.surface },
  places: { backgroundColor: '#f6f6fb' },
  quick: {
    flexGrow: 0,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  quickRow: { paddingHorizontal: 16, paddingVertical: 9 },
  mapAreaChip: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.colors.violet,
    backgroundColor: t.colors.lavender,
  },
  mapAreaText: { fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.navy },
  hidden: { display: 'none' },
  fill: { flex: 1 },
  // Map mode: the map fills everything below the compact header; the sheet floats over it.
  mapPanel: { flex: 1 },
  mapHeader: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  mapArea: { flex: 1, overflow: 'hidden', backgroundColor: MAP_COLOR },
  mapState: { gap: 12, padding: 16 },
  mapLoading: { flex: 1, backgroundColor: MAP_COLOR },
  coverage: { gap: 8, paddingBottom: 12 },
  nothing: { gap: 14, paddingTop: 6 },
  noPin: { minHeight: t.target, justifyContent: 'center', marginTop: 6 },
  noPinLink: { fontFamily: t.fonts.bold, color: t.colors.violetPressed },
  sheetList: {
    paddingHorizontal: 16,
    paddingTop: 4,
    maxWidth: 720,
    width: '100%',
    alignSelf: 'center',
  },
  sheetToggle: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.navy,
  },
  sheetToggleText: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.surface },
  floating: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  mapButton: {
    minHeight: MAP_PILL_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 22,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.navy,
    shadowColor: t.colors.charcoal,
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
  columns: { gap: GAP },
  header: { gap: 4, marginBottom: 10 },
  utilityStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  utility: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  area: {
    flexShrink: 1,
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  areaText: { flexShrink: 1, fontFamily: t.fonts.medium, fontSize: 15, color: t.colors.navy },
  sort: {
    flexShrink: 0,
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 14,
    paddingRight: 11,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  sortText: { fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.navy },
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
  gap: { gap: 16 },
  skeletons: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  skeleton: { borderRadius: t.radius.card, backgroundColor: t.colors.cardOutline },
  skeletonRow: { width: '100%', height: 92 },
  footer: { gap: 10, paddingVertical: 16 },
  footerText: {
    textAlign: 'center',
    fontFamily: t.fonts.body,
    fontSize: 13,
    color: t.colors.slate,
  },
});
