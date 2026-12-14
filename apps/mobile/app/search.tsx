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
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AccessibilityInfo,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import type { InfiniteData } from '@tanstack/react-query';
import { ArrowUpDown, SlidersHorizontal, X } from 'lucide-react-native';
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
import { tokens as t } from '../src/theme';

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
] as const;

/** Full replacement params: keys absent from the new filters are cleared. */
function replacementParams(next: NormalizedSearchParams): Record<string, string | undefined> {
  const values = toSearchRouteParams(next);
  return Object.fromEntries(ROUTE_KEYS.map((key) => [key, values[key]]));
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
  const [invalidNotice, setInvalidNotice] = useState(parsed.invalidParamsRemoved);
  // A newly opened link with invalid values shows the notice again (state adjusted in render).
  const [noticeRoute, setNoticeRoute] = useState(routeKey);
  if (noticeRoute !== routeKey) {
    setNoticeRoute(routeKey);
    if (parsed.invalidParamsRemoved) setInvalidNotice(true);
  }
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const listRef = useRef<FlatList<PublicPropertySearchItem>>(null);
  // Sheet triggers stay mounted through Apply/Close, so focus can always return to them.
  const filtersTriggerRef = useRef<View>(null);
  const sortTriggerRef = useRef<View>(null);
  const { onSaveAttempt, gate } = useSaveAttempt();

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

  const commit = useCallback(
    (next: NormalizedSearchParams) => {
      // A campus change or removal can leave Distance unsupported; the API would refuse it (422).
      router.setParams(replacementParams(reconcileDistanceSort(next, campusRows)));
      listRef.current?.scrollToOffset({ offset: 0, animated: false });
    },
    [router, campusRows],
  );

  // Invalid or unsupported route values are dropped from the route as well as from the request.
  // After one replacement the route equals the effective state, so this cannot loop.
  useEffect(() => {
    if (parsed.invalidParamsRemoved || filters !== parsed.params)
      router.setParams(replacementParams(filters));
  }, [parsed, filters, router]);

  const results = usePropertySearchResults(filters, { enabled: !distancePending });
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
  const canLoadMore = hasNextPage && cacheUsable;
  const catalogBlocked = distancePending && institutions.isError;
  const roomFilters = hasActiveRoomFilters(filters);

  const selectedCampus = institutions.data?.find((row) => row.id === filters.institution_id);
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

  // One announcement per settled filter set, never for a failed request.
  const announced = useRef<string | null>(null);
  useEffect(() => {
    if (total === null || isError) return;
    const key = JSON.stringify(searchResultsQueryKey(filters));
    if (announced.current === key) return;
    announced.current = key;
    AccessibilityInfo.announceForAccessibility(
      total === 1 ? '1 stay found' : `${total} stays found`,
    );
  }, [total, isError, filters]);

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
      searchResultsQueryKey(filters),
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
  const cardWidth = Math.min(width, 720) - 32;

  const header = (
    <View style={styles.header}>
      {invalidNotice && (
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
      )}
      {chips.length > 0 && (
        <View style={styles.chips} accessibilityLabel="Active filters">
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
            onPress={() => commit(parseSearchRouteParams({}).params)}
            style={[styles.clearAll]}
          >
            <Text style={styles.clearAllText}>Clear all</Text>
          </Pressable>
        </View>
      )}
      {total !== null && !(isError && items.length === 0) && (
        <Text style={styles.count} accessibilityRole="summary">
          {total === 1 ? '1 stay' : `${total} stays`}
          {items.length < total ? ` · showing ${items.length}` : ''}
        </Text>
      )}
      {refreshFailed && (
        <View style={styles.notice} accessibilityLiveRegion="polite">
          <Text style={styles.noticeText}>
            {errorText?.title ?? 'Could not refresh'}. Showing earlier results.
          </Text>
        </View>
      )}
    </View>
  );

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
      title="No stays match these filters"
      message={
        chips.length > 0
          ? 'Remove a filter above or clear them all to widen your search.'
          : 'No public listings are available right now. Check back soon.'
      }
      actions={
        chips.length > 0 ? (
          <Button
            label="Clear all filters"
            variant="secondary"
            onPress={() => commit(parseSearchRouteParams({}).params)}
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
          accessibilityLabel={`Filters${chips.length ? `, ${chips.length} active` : ''}`}
          onPress={() => setFiltersOpen(true)}
          style={[styles.toolButton]}
        >
          <SlidersHorizontal size={16} color={t.colors.indigo} accessible={false} />
          <Text style={styles.toolText}>Filters{chips.length ? ` (${chips.length})` : ''}</Text>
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
            onPress={(selected) =>
              router.push({ pathname: '/properties/[slug]', params: { slug: selected.slug } })
            }
            onSaveAttempt={onSaveAttempt}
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
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 24 }]}
        initialNumToRender={4}
        maxToRenderPerBatch={6}
        windowSize={7}
        removeClippedSubviews
        keyboardShouldPersistTaps="handled"
      />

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
