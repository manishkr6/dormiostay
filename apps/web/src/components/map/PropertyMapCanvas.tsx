// T-26 MapLibre canvas. This module is the lazy chunk: MapLibre GL JS and its CSS load only when
// a map is actually shown, never as part of the initial property-list render.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import './property-map.css';
import { boundsEqual, normalizeViewportBounds, type MapBounds } from '../../lib/map/map-bounds';
import { loadMapLibre } from '../../lib/map/load-maplibre';
import {
  CLUSTER_RADIUS_PX,
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  FIT_MAX_ZOOM,
  MAP_MAX_ZOOM,
  missingMapCredits,
  prefersReducedMotion,
  STYLE_LOAD_TIMEOUT_MS,
} from '../../lib/map/map-config';
import { loadTintedStyle } from '../../lib/map/map-tint';
import {
  groupMarkers,
  markerAccessibleLabel,
  markerPriceLabel,
  type MapMarkerGroup,
} from '../../lib/map/map-features';
// The canvas reads only the shared point fields, so it accepts search results (T-26) and the
// single public location of a property details page (T-27) alike.
import type { MapPropertyPoint } from '../../../../discovery-map';

type MapLibreModule = typeof import('maplibre-gl');
type MapInstance = import('maplibre-gl').Map;
type MarkerInstance = import('maplibre-gl').Marker;

export type MapCanvasStatus =
  | { kind: 'ready' }
  | { kind: 'failed'; reason: 'init' | 'style' | 'timeout' }
  | { kind: 'tiles-degraded' };

export interface PropertyMapCanvasProps {
  styleUrl: string;
  points: readonly MapPropertyPoint[];
  /** Changes only when a new committed result set arrives; the map refits only then. */
  fitKey: string | null;
  /** Counts requests to show every marker again. */
  fitRequest?: number;
  /** Recolours the style with the Explore palette; falls back to the style as delivered. */
  tinted?: boolean;
  committedBounds: MapBounds | null;
  selectedId: string | null;
  highlightedId: string | null;
  onSelect: (id: string) => void;
  onHover: (id: string) => void;
  onUnhover: (id: string) => void;
  onShowGroup: (ids: string[]) => void;
  onViewportChange: (bounds: MapBounds, userInitiated: boolean) => void;
  /** The visible area, once the map has been still for a moment. Never while it moves. */
  onViewSettled?: (bounds: MapBounds) => void;
  onStatus: (status: MapCanvasStatus) => void;
  loadMapLibre?: () => Promise<MapLibreModule>;
}

const defaultLoadMapLibre = loadMapLibre;

/** How long the map rests before the visible area is reported. */
export const VIEW_SETTLE_MS = 300;

/** Clears the coverage note (top), attribution (bottom), zoom controls and half a price pill. */
const FIT_PADDING = { top: 104, bottom: 72, left: 72, right: 96 };
/** What the preview card covers: its width at the bottom left, and its height with the credits. */
const PREVIEW_WIDTH = 400;
const PREVIEW_HEIGHT = 264;
const PREVIEW_HEIGHT_NARROW = 270; // above the "Show list" button

function previewHeight(map: MapInstance) {
  return map.getContainer().clientWidth < 480 ? PREVIEW_HEIGHT_NARROW : PREVIEW_HEIGHT;
}

/** Leaves room for the preview, so choosing a pin does not cover it. Less on a very low map. */
function fitPadding(map: MapInstance) {
  const height = map.getContainer().clientHeight;
  return {
    ...FIT_PADDING,
    bottom: Math.max(FIT_PADDING.bottom, Math.min(previewHeight(map), height * 0.4)),
  };
}

function visibleBounds(map: MapInstance): MapBounds {
  const b = map.getBounds();
  return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
}

interface MarkerEntry {
  marker: MarkerInstance;
  wrapper: HTMLDivElement;
  button: HTMLButtonElement;
  group: MapMarkerGroup;
}

function memberIds(group: MapMarkerGroup): string[] {
  return group.kind === 'property' ? [group.propertyId] : group.propertyIds;
}

/**
 * Writes every presentation field derived from the current result data onto a marker's button:
 * price text, rent-on-request state, location precision and the accessible name (or, for a
 * group, its count and description). Called for new and retained markers alike, so a marker
 * kept by id never shows data from an earlier result set.
 */
function paintMarker(
  button: HTMLButtonElement,
  group: MapMarkerGroup,
  members: readonly MapPropertyPoint[],
) {
  if (group.kind === 'property') {
    const point = members[0] as MapPropertyPoint;
    button.className = 'dormio-map-pin';
    button.textContent = markerPriceLabel(point.startingMonthlyRent);
    button.setAttribute('aria-label', markerAccessibleLabel(point));
    button.dataset.exactLocation = String(point.isExactLocation);
    button.dataset.propertyId = point.id;
    return;
  }
  const count = group.propertyIds.length;
  button.className = 'dormio-map-cluster';
  button.textContent = String(count);
  button.dataset.groupKey = group.key;
  button.setAttribute(
    'aria-label',
    group.kind === 'stack'
      ? `${count} stays share this public location. Show them as a list.`
      : `Group of ${count} stays. Zoom in to separate them.`,
  );
}

/** Updates existing marker DOM for hover/selection; never recreates markers. */
function applyHighlight(
  markers: Map<string, MarkerEntry>,
  selectedId: string | null,
  highlightedId: string | null,
) {
  for (const entry of markers.values()) {
    const ids = memberIds(entry.group);
    const isSelected = entry.group.kind === 'property' && ids[0] === selectedId;
    const isHighlighted = highlightedId !== null && ids.includes(highlightedId);
    if (entry.group.kind === 'property') {
      entry.button.setAttribute('aria-pressed', String(isSelected));
    }
    entry.button.dataset.highlighted = String(
      isHighlighted || (selectedId !== null && ids.includes(selectedId)),
    );
    entry.wrapper.style.zIndex = isSelected ? '3' : isHighlighted ? '2' : '1';
  }
}

export default function PropertyMapCanvas(props: PropertyMapCanvasProps) {
  const { styleUrl, points, fitKey, committedBounds, selectedId, highlightedId } = props;
  const { fitRequest = 0, tinted = false } = props;
  const loadMapLibre = props.loadMapLibre ?? defaultLoadMapLibre;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const libRef = useRef<MapLibreModule | null>(null);
  const markersRef = useRef(new Map<string, MarkerEntry>());
  const [map, setMap] = useState<MapInstance | null>(null);

  // Latest props for imperative MapLibre/DOM handlers, so handlers never need re-binding.
  const latest = useRef({ props, points, selectedId, highlightedId, committedBounds });
  useEffect(() => {
    latest.current = { props, points, selectedId, highlightedId, committedBounds };
  });

  // Every movement starts the wait again, so the list never changes under a moving map.
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const settleView = useCallback((moved: MapInstance) => {
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      latest.current.props.onViewSettled?.(visibleBounds(moved));
    }, VIEW_SETTLE_MS);
  }, []);

  // ---- Map lifecycle: one instance per mount/style; Strict Mode double-mount safe. ----
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let disposed = false;
    let instance: MapInstance | null = null;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let sizeWatcher: ResizeObserver | null = null;
    const markers = markersRef.current;
    const report = (status: MapCanvasStatus) => {
      if (!disposed) latest.current.props.onStatus(status);
    };

    const start = async () => {
      let lib: MapLibreModule;
      let style: StyleSpecification | null;
      try {
        [lib, style] = await Promise.all([
          loadMapLibre(),
          tinted ? loadTintedStyle(styleUrl) : null,
        ]);
      } catch {
        report({ kind: 'failed', reason: 'init' });
        return;
      }
      if (disposed) return;
      try {
        instance = new lib.Map({
          container,
          style: style ?? styleUrl,
          center: DEFAULT_MAP_CENTER,
          zoom: DEFAULT_MAP_ZOOM,
          maxZoom: MAP_MAX_ZOOM,
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
        });
      } catch {
        // WebGL context creation can still fail after feature detection.
        report({ kind: 'failed', reason: 'init' });
        return;
      }
      libRef.current = lib;
      const created = instance;
      created.touchZoomRotate.disableRotation();
      created.addControl(
        new lib.NavigationControl({ showCompass: false, visualizePitch: false }),
        'top-right',
      );
      let loaded = false;
      timeout = setTimeout(() => {
        if (!loaded) report({ kind: 'failed', reason: 'timeout' });
      }, STYLE_LOAD_TIMEOUT_MS);
      created.on('load', () => {
        loaded = true;
        clearTimeout(timeout);
        if (disposed) return;
        // One attribution area: the style's own source credits, plus only the required credits
        // the style does not already carry (no duplicates). Added once the style and its sources
        // are known; until then the loading overlay covers the map.
        const sourceAttributions = Object.keys(created.getStyle()?.sources ?? {}).map(
          (id) => created.getSource(id)?.attribution,
        );
        const missing = missingMapCredits(sourceAttributions);
        created.addControl(
          new lib.AttributionControl({
            compact: false,
            ...(missing.length ? { customAttribution: missing } : {}),
          }),
          'bottom-right',
        );
        setMap(created);
        report({ kind: 'ready' });
      });
      created.on('error', () => {
        if (!loaded) {
          clearTimeout(timeout);
          report({ kind: 'failed', reason: 'style' });
        } else {
          report({ kind: 'tiles-degraded' });
        }
      });
      created.on('moveend', (event: { originalEvent?: unknown }) => {
        if (disposed) return;
        latest.current.props.onViewportChange(visibleBounds(created), Boolean(event.originalEvent));
        settleView(created);
      });
      created.on('movestart', () => clearTimeout(settleTimer.current));
    };

    // Never initialise inside a hidden or zero-sized container.
    const hasSize = () => container.clientWidth > 0 && container.clientHeight > 0;
    if (typeof ResizeObserver === 'undefined') {
      void start();
    } else {
      let started = false;
      sizeWatcher = new ResizeObserver(() => {
        if (!started && hasSize()) {
          started = true;
          void start();
        } else if (started) {
          instance?.resize();
        }
      });
      sizeWatcher.observe(container);
      if (hasSize()) {
        started = true;
        void start();
      }
    }

    return () => {
      disposed = true;
      clearTimeout(timeout);
      clearTimeout(settleTimer.current);
      sizeWatcher?.disconnect();
      for (const entry of markers.values()) entry.marker.remove();
      markers.clear();
      instance?.remove();
      instance = null;
      libRef.current = null;
      setMap(null);
    };
  }, [styleUrl, loadMapLibre, tinted, settleView]);

  // ---- Fit only when a new committed result set arrives (not on hover/selection/movement). ----
  useEffect(() => {
    if (!map || fitKey === null) return;
    const animate = !prefersReducedMotion();
    const { points: current, committedBounds: area } = latest.current;
    // Covers a camera that has nowhere to go; one that moves starts the wait again.
    settleView(map);
    if (area) {
      // Just searched from this very view: leave the map where the visitor put it.
      const now = normalizeViewportBounds(visibleBounds(map));
      if (now.ok && boundsEqual(now.bounds, area)) return;
      map.fitBounds(
        [
          [area.west, area.south],
          [area.east, area.north],
        ],
        // Padding keeps listings on the area's edges clear of the map overlays and controls.
        { padding: FIT_PADDING, animate: false },
      );
    } else if (current.length === 1) {
      const only = current[0] as MapPropertyPoint;
      map.jumpTo({ center: [only.longitude, only.latitude], zoom: 14 });
    } else if (current.length > 1) {
      const lons = current.map((p) => p.longitude);
      const lats = current.map((p) => p.latitude);
      map.fitBounds(
        [
          [Math.min(...lons), Math.min(...lats)],
          [Math.max(...lons), Math.max(...lats)],
        ],
        { padding: fitPadding(map), maxZoom: FIT_MAX_ZOOM, animate },
      );
    }
  }, [map, fitKey, fitRequest, settleView]);

  // ---- Markers: diffed by stable group key; regrouped on zoom and when results change. ----
  useEffect(() => {
    const lib = libRef.current;
    if (!map || !lib) return;
    const markers = markersRef.current;

    const render = () => {
      const pointById = new Map(latest.current.points.map((p) => [p.id, p]));
      const screen = latest.current.points.map((p) => {
        const projected = map.project([p.longitude, p.latitude]);
        return {
          id: p.id,
          latitude: p.latitude,
          longitude: p.longitude,
          x: projected.x,
          y: projected.y,
        };
      });
      const groups = groupMarkers(screen, CLUSTER_RADIUS_PX);
      const nextKeys = new Set(groups.map((g) => g.key));
      for (const [key, entry] of markers) {
        if (!nextKeys.has(key)) {
          entry.marker.remove();
          markers.delete(key);
        }
      }
      for (const group of groups) {
        const members = memberIds(group)
          .map((id) => pointById.get(id))
          .filter((p): p is MapPropertyPoint => p !== undefined);
        const lngLat: [number, number] = [
          members.reduce((s, p) => s + p.longitude, 0) / members.length,
          members.reduce((s, p) => s + p.latitude, 0) / members.length,
        ];
        const existing = markers.get(group.key);
        if (existing) {
          // Retained marker: keep the instance, refresh position and all presentation data.
          existing.group = group;
          existing.marker.setLngLat(lngLat);
          paintMarker(existing.button, group, members);
          continue;
        }
        const wrapper = document.createElement('div');
        const button = document.createElement('button');
        button.type = 'button';
        wrapper.appendChild(button);
        paintMarker(button, group, members);
        if (group.kind === 'property') {
          const id = (members[0] as MapPropertyPoint).id;
          button.addEventListener('click', (e) => {
            e.stopPropagation();
            latest.current.props.onSelect(id);
          });
          button.addEventListener('mouseenter', () => latest.current.props.onHover(id));
          button.addEventListener('focus', () => latest.current.props.onHover(id));
          button.addEventListener('mouseleave', () => latest.current.props.onUnhover(id));
          button.addEventListener('blur', () => latest.current.props.onUnhover(id));
        } else {
          button.addEventListener('click', (e) => {
            e.stopPropagation();
            const entry = markers.get(group.key);
            const current = entry?.group ?? group;
            const ids = memberIds(current);
            const atMaxZoom = map.getZoom() >= MAP_MAX_ZOOM - 0.5;
            if (current.kind === 'stack' || atMaxZoom) {
              latest.current.props.onShowGroup(ids);
              return;
            }
            const groupPoints = ids
              .map((id) => latest.current.points.find((p) => p.id === id))
              .filter((p): p is MapPropertyPoint => p !== undefined);
            map.fitBounds(
              [
                [
                  Math.min(...groupPoints.map((p) => p.longitude)),
                  Math.min(...groupPoints.map((p) => p.latitude)),
                ],
                [
                  Math.max(...groupPoints.map((p) => p.longitude)),
                  Math.max(...groupPoints.map((p) => p.latitude)),
                ],
              ],
              { padding: 80, maxZoom: MAP_MAX_ZOOM, animate: !prefersReducedMotion() },
            );
          });
        }
        const marker = new lib.Marker({ element: wrapper, anchor: 'center' })
          .setLngLat(lngLat)
          .addTo(map);
        markers.set(group.key, { marker, wrapper, button, group });
      }
      applyHighlight(markers, latest.current.selectedId, latest.current.highlightedId);
    };

    render();
    map.on('zoomend', render);
    return () => {
      map.off('zoomend', render);
    };
  }, [map, points]);

  // ---- A chosen pin that its preview would cover: move the map just enough to show it. ----
  useEffect(() => {
    if (!map || selectedId === null) return;
    const point = latest.current.points.find((p) => p.id === selectedId);
    const { clientWidth, clientHeight } = map.getContainer();
    if (!point || clientHeight === 0) return;
    const { x, y } = map.project([point.longitude, point.latitude]);
    const covered = y - (clientHeight - previewHeight(map));
    if (covered <= 0 || (x > PREVIEW_WIDTH && clientWidth >= 480)) return;
    map.panBy([0, covered], { animate: !prefersReducedMotion() });
  }, [map, selectedId]);

  // ---- Highlight/selection: update existing marker DOM only; never recreate markers. ----
  useEffect(() => {
    applyHighlight(markersRef.current, selectedId, highlightedId);
  }, [selectedId, highlightedId, map, points]);

  return (
    <div
      ref={containerRef}
      className="dormio-map-root h-full w-full"
      data-testid="property-map-canvas"
    />
  );
}
