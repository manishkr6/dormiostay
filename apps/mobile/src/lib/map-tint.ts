// The greener hillside look of the Explore map. The provider's own style is fetched once, a fixed
// list of its layers is recoloured, and everything else (sources, credits, labels, zoom rules) is
// left as delivered. Any problem falls back to the untouched style URL.
import { useEffect, useState } from 'react';
import type { StyleSpecification } from '@maplibre/maplibre-react-native';

/** How long the map may wait for the recoloured style before it opens with the original. */
export const TINT_TIMEOUT_MS = 5_000;

const LAND = '#EEF4ED';
const GRASS = '#CFE9D2';
const WOOD = '#B9DEBF';
const WATER = '#B4DCF5';
const STREAM = '#93C6E6';
const ROAD = '#FFFFFF';
const ROAD_EDGE = '#C5CED6';
const MAIN_ROAD_EDGE = '#9FACBA';
const PATH = '#BFCAC3';

type LayerType = 'background' | 'fill' | 'line';
type Tint = { type: LayerType; paint: Record<string, unknown> };
const fill = (color: string, more: Record<string, unknown> = {}): Tint => ({
  type: 'fill',
  paint: { 'fill-color': color, ...more },
});
const line = (color: string): Tint => ({ type: 'line', paint: { 'line-color': color } });
const each = (ids: string[], tint: Tint) =>
  Object.fromEntries(ids.map((id) => [id, tint])) as Record<string, Tint>;

/** Layer ids read from Geoapify's `osm-bright-smooth` style on 2026-12-25. */
export const LAYER_TINTS: Readonly<Record<string, Tint>> = {
  background: { type: 'background', paint: { 'background-color': LAND } },
  'landuse-residential': fill('rgba(226, 232, 225, 0.45)'),
  'landuse-cemetery': fill('#DCECDD'),
  // Opacities too: the original draws woods at 10% and fades parks out as the map zooms in.
  park: fill(GRASS, { 'fill-opacity': 0.6 }),
  'park-outline': line(WOOD),
  'landcover-grass': fill(GRASS, { 'fill-opacity': 0.8 }),
  'landcover-grass-park': fill(GRASS, { 'fill-opacity': 0.9 }),
  'landcover-wood': fill(WOOD, { 'fill-opacity': 0.7 }),

  water: fill(WATER),
  'water-offset': fill(WATER),
  // A grey wave texture that would cover the blue.
  'water-pattern': { type: 'fill', paint: { 'fill-opacity': 0 } },
  ...each(
    ['waterway_tunnel', 'waterway-other', 'waterway-stream-canal', 'waterway-river'],
    line(STREAM),
  ),

  building: fill('#E4E9E3'),
  'building-top': fill('#ECEFEA', { 'fill-outline-color': '#D6DDD5' }),

  'highway-area': fill('#F6F8F6', { 'fill-outline-color': ROAD_EDGE }),
  ...each(
    [
      'highway-minor',
      'highway-link',
      'highway-secondary-tertiary',
      'highway-primary',
      'highway-trunk',
      'highway-motorway-link',
      'highway-motorway',
      'bridge-link',
      'bridge-secondary-tertiary',
      'bridge-trunk-primary',
      'bridge-motorway-link',
      'bridge-motorway',
    ],
    line(ROAD),
  ),
  ...each(
    [
      'highway-minor-casing',
      'highway-link-casing',
      'highway-secondary-tertiary-casing',
      'bridge-link-casing',
      'bridge-secondary-tertiary-casing',
    ],
    line(ROAD_EDGE),
  ),
  ...each(
    [
      'highway-primary-casing',
      'highway-trunk-casing',
      'highway-motorway-link-casing',
      'highway-motorway-casing',
      'bridge-trunk-primary-casing',
      'bridge-motorway-link-casing',
      'bridge-motorway-casing',
    ],
    line(MAIN_ROAD_EDGE),
  ),
  ...each(['highway-path', 'bridge-path'], line(PATH)),
  'bridge-path-casing': line(LAND),
};

/** A recoloured copy. Layers that are missing, or are no longer of the expected type, are skipped. */
export function tintMapStyle(style: StyleSpecification): StyleSpecification {
  return {
    ...style,
    layers: style.layers.map((layer) => {
      const tint = Object.hasOwn(LAYER_TINTS, layer.id) ? LAYER_TINTS[layer.id] : undefined;
      if (!tint || tint.type !== layer.type) return layer;
      return { ...layer, paint: { ...layer.paint, ...tint.paint } } as typeof layer;
    }),
  };
}

function isStyle(value: unknown): value is StyleSpecification {
  if (typeof value !== 'object' || value === null) return false;
  const style = value as Partial<StyleSpecification>;
  return (
    style.version === 8 &&
    typeof style.sources === 'object' &&
    style.sources !== null &&
    Array.isArray(style.layers) &&
    style.layers.length > 0 &&
    style.layers.every((layer) => typeof layer?.id === 'string')
  );
}

// In memory only, for as long as the app runs. The URL holds the public map key, so neither it nor
// an error that may quote it is ever logged.
const ready = new Map<string, StyleSpecification>();
const loading = new Map<string, Promise<StyleSpecification | null>>();

/** The recoloured style, or null when it cannot be had; a failure is tried again next time. */
export function loadTintedStyle(url: string): Promise<StyleSpecification | null> {
  const known = ready.get(url);
  if (known) return Promise.resolve(known);
  const current = loading.get(url);
  if (current) return current;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TINT_TIMEOUT_MS);
  const request = (async () => {
    try {
      const response = await fetch(url, { signal: abort.signal });
      const body: unknown = response.ok ? await response.json() : null;
      if (!isStyle(body)) return null;
      const tinted = tintMapStyle(body);
      ready.set(url, tinted);
      return tinted;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      loading.delete(url);
    }
  })();
  loading.set(url, request);
  return request;
}

/**
 * The style for the Explore map, or null while it is on its way. A style object (the local fixture
 * map) is returned as it is. Nothing is fetched until the map is `wanted`.
 */
export function useTintedMapStyle(
  mapStyle: string | StyleSpecification | null,
  wanted: boolean,
): string | StyleSpecification | null {
  const url = typeof mapStyle === 'string' ? mapStyle : null;
  const [settled, setSettled] = useState<{ url: string; style: string | StyleSpecification }>();
  useEffect(() => {
    if (url === null || !wanted) return;
    let live = true;
    void loadTintedStyle(url).then((style) => {
      if (live) setSettled({ url, style: style ?? url });
    });
    return () => {
      live = false;
    };
  }, [url, wanted]);
  if (url === null) return mapStyle;
  return settled?.url === url ? settled.style : (ready.get(url) ?? null);
}
