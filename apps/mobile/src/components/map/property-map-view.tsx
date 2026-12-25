// T-26M native search map. Loaded lazily (Show map), so the list never depends on map code.
// Markers come only from the public search projection, via the shared `apps/discovery-map.ts`
// helpers also used by Web T-26; map gestures never search on their own.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type NativeSyntheticEvent,
} from 'react-native';
import {
  Camera,
  Map as MapLibreMap,
  Marker,
  type CameraRef,
  type InitialViewState,
  type LngLatBounds,
  type MapRef,
  type StyleSpecification,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';
import { List, Minus, Plus, Search, X } from 'lucide-react-native';
import { formatDistance, type PublicPropertySearchItem } from '../../../../discovery-search';
import {
  boundsEqual,
  groupMarkers,
  markerAccessibleLabel,
  markerPriceLabel,
  normalizeViewportBounds,
  projectPublicMapPoints,
  type BoundsValidation,
  type MapBounds,
  type MapMarkerGroup,
  type MapPropertyPoint,
} from '../../../../discovery-map';
import {
  CLUSTER_RADIUS_DP,
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  FIT_MAX_ZOOM,
  MAP_MAX_ZOOM,
  STYLE_LOAD_TIMEOUT_MS,
} from '../../lib/map-config';
import { tokens as t } from '../../theme';

type Point = MapPropertyPoint<PublicPropertySearchItem>;

export interface PropertyMapViewProps {
  items: readonly PublicPropertySearchItem[];
  mapStyle: string | StyleSpecification;
  credit: string;
  /** Identity of the committed search; the camera refits only when it changes. */
  searchKey: string;
  committedArea: MapBounds | null;
  selectedId: string | null;
  searching: boolean;
  onSelect: (id: string | null) => void;
  onSearchArea: (bounds: MapBounds) => void;
  onOpenProperty: (item: PublicPropertySearchItem) => void;
  onFailure: () => void;
  /**
   * Height covered by the results sheet at the bottom of the map. Overlays sit above it, fitting
   * keeps results clear of it, and Search this area uses only the visible part of the map.
   */
  obscuredBottom?: number;
  /** Height covered while the results sheet is folded: what counts as in view, however far it is open. */
  restingBottom?: number;
  /** The stays with a marker in view, once the map has been still for a moment. Never mid-move. */
  onInViewChange?: (ids: ReadonlySet<string>) => void;
  /** Offers a way out when no stay is in view, or in the searched area. */
  onViewAll?: (() => void) | undefined;
  /** Counts requests to show every marker again. */
  fitRequest?: number;
  /** Centre the map on a stay chosen from the results; `nonce` repeats a request for the same stay. */
  focusRequest?: { id: string; nonce: number } | null;
  /**
   * While the results sheet is open, the preview and choosers stay closed so they never cover the
   * map; the selection itself (the violet marker and the highlighted card) remains.
   */
  overlaysHidden?: boolean;
}

const toLngLatBounds = (b: MapBounds): LngLatBounds => [b.west, b.south, b.east, b.north];

function boundsOfPoints(points: readonly { latitude: number; longitude: number }[]) {
  const lons = points.map((p) => p.longitude);
  const lats = points.map((p) => p.latitude);
  return {
    west: Math.min(...lons),
    south: Math.min(...lats),
    east: Math.max(...lons),
    north: Math.max(...lats),
  };
}

/** How long the map rests before the stays in view are worked out. */
export const VIEW_SETTLE_MS = 300;

/** Roughly the preview card with the map credit under it. */
const PREVIEW_HEIGHT = 180;

const FIT_PADDING = { top: 72, right: 48, bottom: 72, left: 48 };
const fitPadding = (obscured: number) => ({
  ...FIT_PADDING,
  bottom: FIT_PADDING.bottom + obscured,
});

function cameraTarget(
  area: MapBounds | null,
  points: readonly Point[],
  obscured = 0,
): InitialViewState {
  const padding = fitPadding(obscured);
  if (area) return { bounds: toLngLatBounds(area), padding };
  if (points.length === 0) return { center: DEFAULT_MAP_CENTER, zoom: DEFAULT_MAP_ZOOM };
  const b = boundsOfPoints(points);
  if (b.west === b.east && b.south === b.north)
    return { center: [b.west, b.south], zoom: FIT_MAX_ZOOM };
  return { bounds: toLngLatBounds(b), padding };
}

/** Everything inside an area that was searched is already loaded or offered as more stays. */
const contains = (outer: MapBounds, inner: MapBounds) =>
  inner.west >= outer.west &&
  inner.south >= outer.south &&
  inner.east <= outer.east &&
  inner.north <= outer.north;

function groupCenter(members: readonly Point[]): [number, number] {
  const lon = members.reduce((sum, p) => sum + p.longitude, 0) / members.length;
  const lat = members.reduce((sum, p) => sum + p.latitude, 0) / members.length;
  return [lon, lat];
}

export default function PropertyMapView({
  items,
  mapStyle,
  credit,
  searchKey,
  committedArea,
  selectedId,
  searching,
  onSelect,
  onSearchArea,
  onOpenProperty,
  onFailure,
  obscuredBottom = 0,
  restingBottom = obscuredBottom,
  onInViewChange,
  onViewAll,
  fitRequest = 0,
  focusRequest = null,
  overlaysHidden = false,
}: PropertyMapViewProps) {
  const mapRef = useRef<MapRef>(null);
  const cameraRef = useRef<CameraRef>(null);
  const { points } = useMemo(() => projectPublicMapPoints(items), [items]);
  const pointById = useMemo(() => new Map(points.map((p) => [p.id, p])), [points]);
  const [groups, setGroups] = useState<MapMarkerGroup[] | null>(null);
  const [loaded, setLoaded] = useState(false);
  // The area offered for searching, and the results it was offered over: a new search or a return
  // to every marker withdraws it.
  const offerKey = `${searchKey}|${fitRequest}`;
  const [offer, setOffer] = useState<{ key: string; area: BoundsValidation } | null>(null);
  const draft = offer?.key === offerKey ? offer.area : null;
  // A list of stays to choose from: those stacked at one spot, or every stay on the map. The
  // full list is the non-gesture way to reach each marker (Android exposes no marker to TalkBack).
  const [chooser, setChooser] = useState<{ title: string; ids: string[] } | null>(null);
  const projection = useRef(0);
  const userMove = useRef(false);
  const failed = useRef(false);
  // The map view's measured size (dp). A new object on every change, so a pending conversion can
  // tell that the map was resized under it.
  const mapSize = useRef({ width: 0, height: 0 });
  const obscured = useRef(obscuredBottom);
  // Zooming keeps the offset of a stay shown from the results; without it the camera would slide it under the sheet.
  const focusPadding = useRef<ReturnType<typeof fitPadding> | undefined>(undefined);
  useLayoutEffect(() => {
    obscured.current = obscuredBottom;
  }, [obscuredBottom]);
  // Counts camera moves (user or programmatic), and whether the user has moved the map. The
  // searchable area is read from the live map, never from a stored draft or cached camera bounds.
  const cameraMoves = useRef(0);
  const drafted = useRef(false);
  const draftSeq = useRef(0);

  const fail = useCallback(() => {
    if (failed.current) return;
    failed.current = true;
    onFailure();
  }, [onFailure]);

  // A style that never finishes loading is a failure; the list stays usable.
  useEffect(() => {
    if (loaded) return;
    const timer = setTimeout(fail, STYLE_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [loaded, fail]);

  // Screen-space grouping with the shared Web algorithm; only the latest projection is applied.
  const regroup = useCallback(async () => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    const generation = ++projection.current;
    try {
      const screen = await Promise.all(
        points.map(async (p) => {
          const [x, y] = await map.project([p.longitude, p.latitude]);
          return { id: p.id, latitude: p.latitude, longitude: p.longitude, x, y };
        }),
      );
      if (generation === projection.current) setGroups(groupMarkers(screen, CLUSTER_RADIUS_DP));
    } catch {
      // A failed projection leaves the previous markers; the next camera move retries.
    }
  }, [points, loaded]);

  useEffect(() => {
    void regroup();
  }, [regroup]);

  // Which markers are in view. Every camera move, resize or new result starts the wait again, so the
  // list never changes under a moving map; this only filters loaded stays and requests nothing.
  const [inView, setInView] = useState<ReadonlySet<string> | null>(null);
  const viewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const viewSeq = useRef(0);
  const view = useRef({ points, loaded, restingBottom, onInViewChange, offerKey });
  useLayoutEffect(() => {
    view.current = { points, loaded, restingBottom, onInViewChange, offerKey };
  });
  const pauseInView = useCallback(() => {
    clearTimeout(viewTimer.current);
    viewSeq.current += 1;
  }, []);
  const refreshInView = useCallback(
    (delay = VIEW_SETTLE_MS) => {
      pauseInView();
      const seq = viewSeq.current;
      viewTimer.current = setTimeout(() => {
        void (async () => {
          const map = mapRef.current;
          const now = view.current;
          const { width, height } = mapSize.current;
          const bottom = height - now.restingBottom;
          if (!map || !now.loaded || width <= 0 || bottom <= 0) return;
          try {
            const spots = await Promise.all(
              now.points.map(async (p) => ({
                id: p.id,
                at: await map.project([p.longitude, p.latitude]),
              })),
            );
            if (seq !== viewSeq.current) return;
            const ids = new Set(
              spots
                .filter(({ at: [x, y] }) => x >= 0 && x <= width && y >= 0 && y <= bottom)
                .map(({ id }) => id),
            );
            setInView(ids);
            now.onInViewChange?.(ids);
          } catch {
            // The previous answer stays; the next move tries again.
          }
        })();
      }, delay);
    },
    [pauseInView],
  );
  useEffect(() => {
    if (loaded) refreshInView();
  }, [loaded, points, restingBottom, refreshInView]);
  useEffect(() => pauseInView, [pauseInView]);

  // Shows every marker. The earlier offer to search belonged to where the user had moved the map.
  const fitAll = useCallback(
    (duration: number) => {
      userMove.current = false;
      focusPadding.current = undefined;
      drafted.current = false;
      draftSeq.current += 1;
      const target = cameraTarget(null, points, obscured.current);
      if ('bounds' in target && target.bounds)
        cameraRef.current?.fitBounds(target.bounds, {
          padding: fitPadding(obscured.current),
          duration,
        });
      else if ('center' in target && target.center)
        cameraRef.current?.jumpTo({
          center: target.center,
          zoom: target.zoom ?? DEFAULT_MAP_ZOOM,
        });
      // A camera that is already there reports no move.
      refreshInView(duration + VIEW_SETTLE_MS);
    },
    [points, refreshInView],
  );

  // A new committed search refits the camera to its results (or keeps the committed area).
  const fittedKey = useRef<string | null>(null);
  useEffect(() => {
    if (!loaded || fittedKey.current === searchKey || (points.length === 0 && searching)) return;
    fittedKey.current = searchKey;
    if (committedArea) return;
    fitAll(0);
  }, [loaded, searchKey, points, searching, committedArea, fitAll]);

  const fitted = useRef(fitRequest);
  useEffect(() => {
    if (!loaded || fitted.current === fitRequest) return;
    fitted.current = fitRequest;
    fitAll(300);
  }, [loaded, fitRequest, fitAll]);

  // A stay chosen from the results is brought into view at the current zoom.
  const focusedNonce = useRef<number | null>(null);
  useEffect(() => {
    if (!loaded || !focusRequest || focusedNonce.current === focusRequest.nonce) return;
    const point = pointById.get(focusRequest.id);
    if (!point) return;
    focusedNonce.current = focusRequest.nonce;
    userMove.current = false;
    // Centred in the part that neither the sheet nor the stay's own preview covers.
    focusPadding.current = {
      top: 0,
      right: 0,
      bottom: obscured.current + PREVIEW_HEIGHT,
      left: 0,
    };
    cameraRef.current?.easeTo({
      center: [point.longitude, point.latitude],
      padding: focusPadding.current,
      duration: 300,
    });
    refreshInView(300 + VIEW_SETTLE_MS);
  }, [loaded, focusRequest, pointById, refreshInView]);

  // The usable viewport, read from the live native map: the north-west corner from the map's
  // top-left point and the south-east corner from the right end of the sheet's top edge (rotation
  // and pitch are off, so these two corners bound it). Cached camera-event bounds are never used:
  // they go stale when the map is resized without a camera event. If the camera, the sheet height
  // or the map size changes while `unproject` is pending, it starts again (at most three
  // attempts). Without a reliable answer there is no usable viewport, and nothing is searched.
  const visibleArea = useCallback(async (): Promise<BoundsValidation | null> => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const moves = cameraMoves.current;
      const sheet = obscured.current;
      const cover = Math.max(0, sheet);
      const size = mapSize.current;
      const map = mapRef.current;
      // The map has not been measured above the sheet yet, or cannot convert points.
      if (!map?.unproject || size.width <= 0 || size.height <= cover) return null;
      let corners: [number, number][];
      try {
        corners = await Promise.all([
          map.unproject([0, 0]),
          map.unproject([size.width, size.height - cover]),
        ]);
      } catch {
        return null;
      }
      if (cameraMoves.current === moves && obscured.current === sheet && mapSize.current === size) {
        const [[west, north], [east, south]] = corners as [[number, number], [number, number]];
        return normalizeViewportBounds({ west, south, east, north });
      }
    }
    return null;
  }, []);

  // Recomputes the offered area. Only the latest request may update it.
  const refreshDraft = useCallback(async () => {
    const seq = (draftSeq.current += 1);
    const next = await visibleArea();
    if (seq === draftSeq.current && next) setOffer({ key: view.current.offerKey, area: next });
  }, [visibleArea]);

  // Moving the sheet changes the usable viewport without a camera event: recompute the offered
  // area (this never searches).
  useEffect(() => {
    if (drafted.current) void refreshDraft();
  }, [obscuredBottom, refreshDraft]);

  const onRegionDidChange = (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
    void regroup();
    refreshInView();
    const { userInteraction } = event.nativeEvent;
    cameraMoves.current += 1;
    const byUser = userInteraction || userMove.current;
    userMove.current = false;
    if (!byUser) return;
    drafted.current = true;
    void refreshDraft();
  };

  // Search this area reads the usable viewport at press time, so a sheet change or camera move
  // since the offer was computed is never searched with stale bounds.
  const searchVisibleArea = async () => {
    draftSeq.current += 1;
    const area = await visibleArea();
    if (!area) return;
    setOffer({ key: offerKey, area });
    if (area.ok && !boundsEqual(area.bounds, committedArea)) onSearchArea(area.bounds);
  };

  const zoomBy = async (delta: number) => {
    const zoom = await mapRef.current?.getZoom();
    if (zoom === undefined) return;
    userMove.current = true;
    cameraRef.current?.zoomTo(Math.min(MAP_MAX_ZOOM, Math.max(1, zoom + delta)), {
      ...(focusPadding.current && { padding: focusPadding.current }),
      duration: 200,
    });
  };

  const selectGroup = (group: MapMarkerGroup) => {
    if (group.kind === 'property') {
      setChooser(null);
      onSelect(group.propertyId);
    } else if (group.kind === 'stack') {
      onSelect(null);
      setChooser({
        title: `${group.propertyIds.length} stays at this location`,
        ids: group.propertyIds,
      });
    } else {
      const members = group.propertyIds
        .map((id) => pointById.get(id))
        .filter((p): p is Point => p !== undefined);
      if (members.length === 0) return;
      userMove.current = false;
      focusPadding.current = undefined;
      cameraRef.current?.fitBounds(toLngLatBounds(boundsOfPoints(members)), {
        padding: { top: 96, right: 72, bottom: 96 + obscured.current, left: 72 },
        duration: 300,
      });
    }
  };

  const areaAction =
    draft === null
      ? null
      : draft.ok
        ? committedArea && contains(committedArea, draft.bounds)
          ? null
          : { kind: 'search' as const, bounds: draft.bounds }
        : { kind: 'hint' as const, reason: draft.reason };

  const selected = selectedId ? pointById.get(selectedId) : undefined;
  const chooserPoints = chooser?.ids
    .map((id) => pointById.get(id))
    .filter((p): p is Point => p !== undefined);
  const listed = inView ? points.filter((p) => inView.has(p.id)) : points;

  return (
    <View
      style={styles.container}
      testID="property-map"
      onLayout={(e) => {
        // A resize alone (such as the Map area chip row appearing) keeps the current offer; Search
        // this area reads the live size and corners when pressed, and a resize never searches.
        const { width, height } = e.nativeEvent.layout;
        if (width === mapSize.current.width && height === mapSize.current.height) return;
        mapSize.current = { width, height };
        refreshInView();
      }}
    >
      <MapLibreMap
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        mapStyle={mapStyle}
        attribution
        attributionPosition={{ top: 12, left: 12 }}
        logo={false}
        compass={false}
        touchRotate={false}
        touchPitch={false}
        onDidFinishLoadingMap={() => setLoaded(true)}
        onDidFailLoadingMap={fail}
        onRegionWillChange={pauseInView}
        onRegionDidChange={onRegionDidChange}
        onPress={() => {
          setChooser(null);
          onSelect(null);
        }}
        accessibilityLabel="Map of stays. Use the list for every result, or the zoom buttons to move the map."
      >
        <Camera
          ref={cameraRef}
          initialViewState={cameraTarget(committedArea, points, obscuredBottom)}
          maxZoom={MAP_MAX_ZOOM}
        />
        {/* Android delivers a tap on a marker to the Marker's onPress (MapLibre hit-tests it), not to the
            child Pressable; the Pressable keeps the accessible button and its action. The press event
            bubbles to the map, whose own onPress clears the selection, so it stops here. */}
        {(groups ?? []).map((group) => {
          const members =
            group.kind === 'property'
              ? [pointById.get(group.propertyId)]
              : group.propertyIds.map((id) => pointById.get(id));
          const present = members.filter((p): p is Point => p !== undefined);
          if (present.length === 0) return null;
          const active =
            selectedId !== null && present.some((p) => p.id === selectedId) ? true : false;
          if (group.kind === 'property') {
            const point = present[0] as Point;
            return (
              <Marker
                key={group.key}
                id={group.key}
                lngLat={[point.longitude, point.latitude]}
                onPress={(event) => {
                  event.stopPropagation();
                  selectGroup(group);
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={markerAccessibleLabel(point)}
                  accessibilityState={{ selected: active }}
                  onPress={() => selectGroup(group)}
                  hitSlop={8}
                  style={[styles.pill, active && styles.pillSelected]}
                  testID={`map-marker-${point.id}`}
                >
                  <Text style={[styles.pillText, active && styles.pillTextSelected]}>
                    {markerPriceLabel(point.startingMonthlyRent)}
                  </Text>
                </Pressable>
              </Marker>
            );
          }
          const label =
            group.kind === 'stack'
              ? `${present.length} stays at this location. Show them.`
              : `${present.length} stays nearby. Zoom in to see them.`;
          return (
            <Marker
              key={group.key}
              id={group.key}
              lngLat={groupCenter(present)}
              onPress={(event) => {
                event.stopPropagation();
                selectGroup(group);
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ selected: active }}
                onPress={() => selectGroup(group)}
                hitSlop={8}
                style={[styles.cluster, active && styles.clusterSelected]}
                testID={`map-cluster-${group.key}`}
              >
                <Text style={styles.clusterText}>{present.length}</Text>
              </Pressable>
            </Marker>
          );
        })}
      </MapLibreMap>

      <View style={styles.topBar} pointerEvents="box-none">
        {searching ? (
          <View style={styles.status} accessibilityLiveRegion="polite">
            <Text style={styles.statusText}>Searching approved stays…</Text>
          </View>
        ) : areaAction?.kind === 'search' ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => void searchVisibleArea()}
            style={styles.searchArea}
          >
            <Search size={16} color={t.colors.navy} accessible={false} />
            <Text style={styles.searchAreaText}>Search this area</Text>
          </Pressable>
        ) : areaAction?.kind === 'hint' ? (
          <View style={styles.status} accessibilityLiveRegion="polite">
            <Text style={styles.statusText}>
              {areaAction.reason === 'too-large'
                ? 'Zoom in to search this area'
                : 'Move the map to choose an area to search'}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.zoom}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Zoom in"
          onPress={() => void zoomBy(1)}
          style={styles.zoomButton}
          hitSlop={4}
        >
          <Plus size={18} color={t.colors.navy} accessible={false} />
        </Pressable>
        <View style={styles.zoomDivider} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Zoom out"
          onPress={() => void zoomBy(-1)}
          style={styles.zoomButton}
          hitSlop={4}
        >
          <Minus size={18} color={t.colors.navy} accessible={false} />
        </Pressable>
      </View>

      <View
        style={[styles.bottom, { bottom: obscuredBottom + 8 }]}
        pointerEvents="box-none"
        testID="map-overlay"
      >
        {overlaysHidden ? null : selected ? (
          <MapPreview
            item={selected.item}
            point={selected}
            onClose={() => onSelect(null)}
            onOpen={() => onOpenProperty(selected.item)}
          />
        ) : chooserPoints && chooserPoints.length > 0 ? (
          <View style={styles.preview} accessibilityLabel={chooser?.title} testID="map-chooser">
            <View style={styles.previewHeader}>
              <Text style={styles.previewTitle}>{chooser?.title}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={() => setChooser(null)}
                style={styles.close}
              >
                <X size={18} color={t.colors.slate} accessible={false} />
              </Pressable>
            </View>
            <ScrollView style={styles.chooserList} nestedScrollEnabled>
              {chooserPoints.map((p) => (
                <Pressable
                  key={p.id}
                  accessibilityRole="button"
                  accessibilityLabel={markerAccessibleLabel(p)}
                  onPress={() => {
                    setChooser(null);
                    onSelect(p.id);
                  }}
                  style={styles.chooserRow}
                >
                  <Text style={styles.chooserName} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Text style={styles.chooserPrice}>{markerPriceLabel(p.startingMonthlyRent)}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : onViewAll ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View all PGs"
            onPress={onViewAll}
            style={styles.listStays}
            testID="map-view-all"
          >
            <Text style={styles.listStaysText}>View all PGs</Text>
          </Pressable>
        ) : listed.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`List the ${listed.length} ${listed.length === 1 ? 'stay' : 'stays'} on this map`}
            onPress={() => setChooser({ title: 'Stays on this map', ids: listed.map((p) => p.id) })}
            style={styles.listStays}
            testID="map-list-stays"
          >
            <List size={16} color={t.colors.navy} accessible={false} />
            <Text style={styles.listStaysText}>Stays on this map</Text>
          </Pressable>
        ) : null}
        {/* Canonical credits stay visible; the native attribution button lists the style's own. */}
        <Text style={styles.credit} accessibilityLabel={`Map data: ${credit}`} testID="map-credit">
          {credit}
        </Text>
      </View>
    </View>
  );
}

function MapPreview({
  item,
  point,
  onClose,
  onOpen,
}: {
  item: PublicPropertySearchItem;
  point: Point;
  onClose: () => void;
  onOpen: () => void;
}) {
  const distance = formatDistance(item);
  const place = item.location?.public_address_text || item.location?.location_name;
  return (
    <View style={styles.preview} accessibilityLiveRegion="polite" testID="map-preview">
      <View style={styles.previewHeader}>
        <Text style={styles.previewTitle} numberOfLines={2}>
          {item.name}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close preview"
          onPress={onClose}
          style={styles.close}
        >
          <X size={18} color={t.colors.slate} accessible={false} />
        </Pressable>
      </View>
      {place ? (
        <Text style={styles.previewMeta} numberOfLines={1}>
          {place}
          {point.isExactLocation ? '' : ' · approximate location'}
        </Text>
      ) : null}
      {distance ? <Text style={styles.previewMeta}>{distance}</Text> : null}
      <View style={styles.previewFooter}>
        <Text style={styles.previewPrice}>
          {point.startingMonthlyRent === null
            ? 'Rent on request'
            : `From ${markerPriceLabel(point.startingMonthlyRent)} / month`}
        </Text>
        <Pressable accessibilityRole="button" onPress={onOpen} style={styles.previewOpen}>
          <Text style={styles.previewOpenText}>View details</Text>
        </Pressable>
      </View>
    </View>
  );
}

const shadow = {
  shadowColor: '#171923',
  shadowOpacity: 0.12,
  shadowRadius: 8,
  shadowOffset: { width: 0, height: 2 },
  elevation: 3,
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: t.colors.surfaceMuted, overflow: 'hidden' },
  pill: {
    minHeight: 32,
    minWidth: 44,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: t.radius.full,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: t.colors.border,
    ...shadow,
  },
  pillSelected: { backgroundColor: t.colors.violet, borderColor: t.colors.violet },
  pillText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.navy,
    fontVariant: ['tabular-nums'],
  },
  pillTextSelected: { color: t.colors.surface },
  cluster: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.navy,
    borderWidth: 3,
    borderColor: t.colors.surface,
    ...shadow,
  },
  clusterSelected: { borderColor: t.colors.violet },
  clusterText: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.surface },
  topBar: { position: 'absolute', top: 12, left: 64, right: 64, alignItems: 'center' },
  searchArea: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: t.colors.border,
    ...shadow,
  },
  searchAreaText: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.navy },
  status: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.surface,
    ...shadow,
  },
  statusText: { fontFamily: t.fonts.bold, fontSize: 12, color: t.colors.navy },
  zoom: {
    position: 'absolute',
    top: 12,
    right: 12,
    borderRadius: t.radius.control,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: t.colors.border,
    ...shadow,
  },
  // Compact 40 dp buttons; the 4 dp hit slop keeps a 48 dp touch target.
  zoomButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  zoomDivider: { height: 1, backgroundColor: t.colors.border },
  bottom: { position: 'absolute', left: 12, right: 12, gap: 8 },
  preview: {
    gap: 6,
    padding: t.spacing.lg,
    borderRadius: t.radius.card,
    backgroundColor: t.colors.surface,
    ...shadow,
  },
  previewHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  previewTitle: {
    flex: 1,
    fontFamily: t.fonts.heading,
    fontSize: 18,
    color: t.colors.textHeading,
  },
  close: {
    width: 40,
    height: 40,
    marginTop: -8,
    marginRight: -8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewMeta: { fontFamily: t.fonts.body, fontSize: 13, color: t.colors.slate },
  previewFooter: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  previewPrice: { flexShrink: 1, fontFamily: t.fonts.bold, fontSize: 15, color: t.colors.navy },
  previewOpen: {
    minHeight: 40,
    paddingHorizontal: 16,
    justifyContent: 'center',
    borderRadius: t.radius.full,
    backgroundColor: t.colors.violet,
  },
  previewOpenText: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.surface },
  chooserRow: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: t.colors.border,
  },
  // Three rows keep the title and close button inside the map frame; the rest scroll.
  chooserList: { maxHeight: 3 * t.target },
  listStays: {
    alignSelf: 'flex-start',
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: t.colors.border,
    ...shadow,
  },
  listStaysText: { fontFamily: t.fonts.bold, fontSize: 13, color: t.colors.navy },
  chooserName: { flex: 1, fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.charcoal },
  chooserPrice: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.navy },
  credit: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: t.radius.small,
    backgroundColor: 'rgba(255,255,255,0.9)',
    fontFamily: t.fonts.body,
    fontSize: 11,
    color: t.colors.charcoal,
  },
});
