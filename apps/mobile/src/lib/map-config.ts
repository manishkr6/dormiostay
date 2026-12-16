// T-26M native map configuration. Only the public, native-only EXPO_PUBLIC_GEOAPIFY_MAP_KEY is
// read here. The server GEOAPIFY_API_KEY and the Web VITE_GEOAPIFY_MAP_KEY are never used:
// geocoding stays behind FastAPI, and every EXPO_PUBLIC_ value is compiled into the app.
import type { StyleSpecification } from '@maplibre/maplibre-react-native';

/** Gangtok, used only as the empty-result viewport; never a property location. */
export const DEFAULT_MAP_CENTER: [number, number] = [88.6138, 27.3314];
export const DEFAULT_MAP_ZOOM = 12;
export const MAP_MAX_ZOOM = 18;
export const FIT_MAX_ZOOM = 15;
/** Screen-space marker grouping radius, in density-independent pixels (as on Web). */
export const CLUSTER_RADIUS_DP = 52;
/** A style that has not finished loading by then is treated as a failure (as on Web). */
export const STYLE_LOAD_TIMEOUT_MS = 20_000;

/**
 * Canonical credits for the Geoapify OSM Bright Smooth style. The native attribution button also lists the
 * style's own source credits; this line keeps them visible without a tap.
 */
export const GEOAPIFY_MAP_CREDIT =
  'Powered by Geoapify · © OpenMapTiles · © OpenStreetMap contributors';
export const FIXTURE_MAP_CREDIT = 'Local fixture map: not provider tiles';

export function readNativeMapKey(
  raw: string | undefined = process.env.EXPO_PUBLIC_GEOAPIFY_MAP_KEY,
): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

/** Documented Geoapify vector style `osm-bright-smooth`, the same OSM Bright Smooth base map as Web. */
export function buildGeoapifyStyleUrl(key: string): string {
  return `https://maps.geoapify.com/v1/styles/osm-bright-smooth/style.json?apiKey=${encodeURIComponent(key)}`;
}

/**
 * A fully local style (no sources fetched, no glyphs, no tiles) used for deterministic
 * development and test checks. A one-degree graticule gives the map visible movement.
 */
export function buildFixtureStyle(): StyleSpecification {
  const lines: GeoJSON.Feature[] = [];
  for (let lon = -180; lon <= 180; lon += 1)
    lines.push({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [lon, -85],
          [lon, 85],
        ],
      },
    });
  for (let lat = -85; lat <= 85; lat += 1)
    lines.push({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: [
          [-180, lat],
          [180, lat],
        ],
      },
    });
  return {
    version: 8,
    sources: {
      fixture: {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: lines },
        attribution: FIXTURE_MAP_CREDIT,
      },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#f3f1ec' } },
      {
        id: 'graticule',
        type: 'line',
        source: 'fixture',
        paint: { 'line-color': '#cfcabd', 'line-width': 1 },
      },
    ],
  };
}

export type NativeMapConfiguration =
  | {
      ok: true;
      mapStyle: string | StyleSpecification;
      source: 'geoapify' | 'fixture';
      credit: string;
    }
  | { ok: false; reason: 'missing-key' };

/**
 * The map style for this build. `fixture` is honoured only in development builds (`__DEV__`), so
 * release builds always use the configured key or show the missing-key notice.
 */
export function resolveNativeMapConfiguration(
  options: { fixture?: boolean; key?: string; dev?: boolean } = {},
): NativeMapConfiguration {
  const dev = options.dev ?? __DEV__;
  if (dev && options.fixture === true)
    return {
      ok: true,
      mapStyle: buildFixtureStyle(),
      source: 'fixture',
      credit: FIXTURE_MAP_CREDIT,
    };
  const key = readNativeMapKey(options.key);
  return key
    ? {
        ok: true,
        mapStyle: buildGeoapifyStyleUrl(key),
        source: 'geoapify',
        credit: GEOAPIFY_MAP_CREDIT,
      }
    : { ok: false, reason: 'missing-key' };
}
