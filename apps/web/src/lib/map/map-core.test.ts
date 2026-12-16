import { describe, expect, it } from 'vitest';
import type { PublicPropertySearchItem } from '../public-discovery-api';
import { normalizeSearchParams } from '../public-discovery-api';
import {
  parseSearchAreaParam,
  parseSearchUrlParams,
  serializeSearchUrlParams,
} from '../search-params';
import {
  boundsEqual,
  type MapBounds,
  MAX_SEARCH_AREA_SPAN_DEGREES,
  normalizeViewportBounds,
  parseBbox,
  serializeBbox,
  validateBounds,
  VIEWPORT_SEARCH_API_SUPPORTED,
} from './map-bounds';
import {
  describeMapCoverage,
  groupMarkers,
  markerAccessibleLabel,
  markerPriceLabel,
  projectPublicMapPoints,
} from './map-features';
import { highlightedId, INITIAL_MAP_SELECTION, mapSelectionReducer } from './map-selection';
import {
  buildGeoapifyStyleUrl,
  MAP_ATTRIBUTION_HTML,
  missingMapCredits,
  resolveMapConfiguration,
} from './map-config';
import { formatStraightLineDistance } from '../distance-text';
import { buildGuardedQueryString, deriveSearchRequest } from './guarded-search';

const INST = '22222222-2222-4222-8222-222222222222';
const LOC = '11111111-1111-4111-8111-111111111111';
const GANGTOK = { west: 88.55, south: 27.28, east: 88.68, north: 27.38 };

function item(
  id: string,
  overrides: Partial<PublicPropertySearchItem> = {},
): PublicPropertySearchItem {
  return {
    id,
    name: `Stay ${id}`,
    slug: `stay-${id}`,
    category_id: 'c',
    category_name: 'PG',
    gender_policy: null,
    verification_status: 'verified',
    published_at: null,
    updated_at: '2026-12-01T00:00:00Z',
    last_availability_update_at: null,
    starting_monthly_rent: 6500,
    matching_available_beds: 1,
    total_available_beds: 2,
    sharing_types: ['double'],
    location: {
      location_id: LOC,
      location_name: 'Tadong',
      public_address_text: 'Tadong, Gangtok',
      public_latitude: 27.31,
      public_longitude: 88.6,
      landmark: null,
      is_exact_location: false,
    },
    cover_image: null,
    amenities: [],
    distance_km: null,
    distance_is_approximate: null,
    distance_label: null,
    ...overrides,
  };
}

describe('viewport bounds contract', () => {
  it('ships with area search enabled now that the API validates bbox', () => {
    expect(VIEWPORT_SEARCH_API_SUPPORTED).toBe(true);
  });

  it('accepts ordered, finite, bounded areas and rejects everything else', () => {
    expect(validateBounds(GANGTOK)).toEqual({ ok: true, bounds: GANGTOK });
    expect(validateBounds(null)).toEqual({ ok: false, reason: 'invalid' });
    expect(validateBounds({ ...GANGTOK, north: undefined })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(validateBounds({ ...GANGTOK, south: Number.NaN })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(validateBounds({ ...GANGTOK, south: 27.38, north: 27.28 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(validateBounds({ ...GANGTOK, north: 91 })).toEqual({ ok: false, reason: 'invalid' });
    expect(validateBounds({ ...GANGTOK, east: 181 })).toEqual({ ok: false, reason: 'invalid' });
    expect(validateBounds({ west: 179, south: 0, east: -179, north: 1 })).toEqual({
      ok: false,
      reason: 'antimeridian',
    });
    expect(
      validateBounds({
        west: 80,
        south: 20,
        east: 80 + MAX_SEARCH_AREA_SPAN_DEGREES + 0.1,
        north: 21,
      }),
    ).toEqual({ ok: false, reason: 'too-large' });
  });

  it('normalizes wrapped viewports, rounds outward and rejects antimeridian crossings', () => {
    const wrapped = normalizeViewportBounds({
      west: 88.551234 + 360,
      south: 27.281234,
      east: 88.681234 + 360,
      north: 27.381234,
    });
    expect(wrapped).toEqual({
      ok: true,
      bounds: { west: 88.55123, south: 27.28123, east: 88.68124, north: 27.38124 },
    });
    expect(normalizeViewportBounds({ west: 178, south: 0, east: 182, north: 1 })).toEqual({
      ok: false,
      reason: 'antimeridian',
    });
    expect(normalizeViewportBounds({ west: -200, south: -80, east: 200, north: 80 })).toEqual({
      ok: false,
      reason: 'too-large',
    });
    expect(normalizeViewportBounds({ west: 1, south: 0, east: 1, north: 1 }).ok).toBe(false);
  });

  it('keeps on-grid gesture coordinates exact (decimal-safe outward rounding)', () => {
    // Reported: both longitudes already lie on the five-decimal grid; the span is exactly 5°.
    expect(normalizeViewportBounds({ west: 0.00006, east: 5.00006, south: 0, north: 1 })).toEqual({
      ok: true,
      bounds: { west: 0.00006, south: 0, east: 5.00006, north: 1 },
    });
    // Negative on-grid coordinates on every side, including an exact five-degree latitude span.
    expect(
      normalizeViewportBounds({
        west: -88.68124,
        south: -27.38123,
        east: -83.68124,
        north: -22.38123,
      }),
    ).toEqual({
      ok: true,
      bounds: { west: -88.68124, south: -27.38123, east: -83.68124, north: -22.38123 },
    });
    // Further on-grid values whose binary products sit just above or below the grid.
    for (const v of [0.00007, 1.00001, 4.35, 8.20003, 27.38124, 88.55123, 179.99999]) {
      const r = normalizeViewportBounds({ west: v - 0.1, east: v, south: 0, north: 0.00007 });
      expect(r.ok && r.bounds.east).toBe(v);
      const l = normalizeViewportBounds({ west: -v, east: -v + 0.1, south: -0.00007, north: 0 });
      expect(l.ok && l.bounds.west).toBe(-v);
      expect(l.ok && l.bounds.south).toBe(-0.00007);
    }
  });

  it('still rounds genuinely off-grid gestures outward without collapsing narrow viewports', () => {
    expect(
      normalizeViewportBounds({
        west: 0.000061,
        east: 0.000062,
        south: -0.0000001,
        north: 0.0000001,
      }),
    ).toEqual({
      ok: true,
      bounds: { west: 0.00006, south: -0.00001, east: 0.00007, north: 0.00001 },
    });
    expect(
      normalizeViewportBounds({
        west: -1.000011,
        east: -0.999989,
        south: 10.123451,
        north: 10.123459,
      }),
    ).toEqual({
      ok: true,
      bounds: { west: -1.00002, south: 10.12345, east: -0.99998, north: 10.12346 },
    });
    // Ten-decimal wire precision is preserved for committed bounds.
    const narrow = normalizeViewportBounds({
      west: 1.2345678901,
      east: 1.2345678902,
      south: 0,
      north: 1,
    });
    expect(narrow).toEqual({
      ok: true,
      bounds: { west: 1.23456, south: 0, east: 1.23457, north: 1 },
    });
  });

  it('accepts exactly five degrees and rejects any genuine outward expansion beyond it', () => {
    // Near-limit, on grid: exactly 5° is allowed.
    expect(normalizeViewportBounds({ west: 10.00001, east: 15.00001, south: 0, north: 5 }).ok).toBe(
      true,
    );
    // Off-grid by one ten-decimal unit on either side: outward rounding exceeds 5°, rejected.
    expect(
      normalizeViewportBounds({ west: 10.0000099999, east: 15.00001, south: 0, north: 1 }),
    ).toEqual({
      ok: false,
      reason: 'too-large',
    });
    expect(
      normalizeViewportBounds({ west: 10.00001, east: 15.0000100001, south: 0, north: 1 }),
    ).toEqual({
      ok: false,
      reason: 'too-large',
    });
    expect(
      normalizeViewportBounds({ west: 0, east: 1, south: 40.0000000001, north: 45.00001 }),
    ).toEqual({
      ok: false,
      reason: 'too-large',
    });
    // Geographic limits and antimeridian handling are unchanged.
    expect(normalizeViewportBounds({ west: 176, east: 180, south: 85, north: 95 })).toEqual({
      ok: true,
      bounds: { west: 176, south: 85, east: 180, north: 90 },
    });
    expect(
      normalizeViewportBounds({ west: 179.99999, east: 180.000001, south: 0, north: 1 }),
    ).toEqual({
      ok: false,
      reason: 'antimeridian',
    });
  });

  it('round-trips the URL bbox and refuses malformed values', () => {
    const text = serializeBbox(GANGTOK);
    expect(text).toBe('88.55,27.28,88.68,27.38');
    expect(parseBbox(text)).toEqual(GANGTOK);
    for (const bad of [
      '',
      '1,2,3',
      '88.55,27.28,88.68,x',
      '88.55,27.38,88.68,27.28',
      '1e2,0,2,1',
      '88,27,88,28,1',
    ]) {
      expect(parseBbox(bad)).toBeNull();
    }
    // Equality is at wire precision (ten decimals); gesture jitter is absorbed at capture time.
    expect(boundsEqual(GANGTOK, { ...GANGTOK, west: 88.55000000001 })).toBe(true);
    expect(boundsEqual(GANGTOK, { ...GANGTOK, west: 88.550001 })).toBe(false);
    expect(boundsEqual(GANGTOK, { ...GANGTOK, west: 88.56 })).toBe(false);
    expect(boundsEqual(null, null)).toBe(true);
  });

  it('keeps every unrelated filter when a map area is committed and resets nothing else', () => {
    const sp = new URLSearchParams(
      `location_id=${LOC}&institution_id=${INST}&min_rent=4000&max_rent=9000&sharing_type=double&gender_policy=girls&amenities=${LOC}&available_only=true&verified_only=true&sort=distance&page=3`,
    );
    const { params } = parseSearchUrlParams(sp);
    const committed = serializeSearchUrlParams(
      { ...params, page: 1 },
      { kind: 'valid', bounds: GANGTOK },
    );
    const reparsed = parseSearchUrlParams(committed).params;
    expect(reparsed).toEqual({ ...params, page: 1 });
    expect(parseSearchAreaParam(committed, true)).toEqual({ kind: 'valid', bounds: GANGTOK });
    // With the client kill switch off, a shared bbox link is reported as ignored, not applied.
    expect(parseSearchAreaParam(committed, false)).toEqual({ kind: 'ignored' });
    // A malformed area is an explicit rejected state, preserved verbatim by every URL writer.
    const rejected = parseSearchAreaParam(new URLSearchParams('bbox=abc'), true);
    expect(rejected).toEqual({ kind: 'rejected', raw: 'abc' });
    const rewritten = serializeSearchUrlParams({ ...params, sort: 'price_asc', page: 2 }, rejected);
    expect(rewritten.get('bbox')).toBe('abc');
    expect(parseSearchAreaParam(rewritten, true)).toEqual(rejected);
    expect(parseSearchAreaParam(new URLSearchParams(''), true)).toEqual({ kind: 'absent' });
  });
});

describe('request eligibility boundary', () => {
  const base = normalizeSearchParams({ institution_id: INST, sort: 'distance' });
  const campuses = [{ id: INST, latitude: 27.3, longitude: 88.6 }];

  it('never issues a distance request while campus support is unknown', () => {
    expect(
      deriveSearchRequest({
        params: base,
        bounds: null,
        campuses: undefined,
        campusCatalogFailed: false,
        viewportSearchSupported: false,
      }),
    ).toEqual({ status: 'pending-campus', catalogFailed: false });
    expect(
      deriveSearchRequest({
        params: base,
        bounds: null,
        campuses: undefined,
        campusCatalogFailed: true,
        viewportSearchSupported: false,
      }),
    ).toEqual({ status: 'pending-campus', catalogFailed: true });
  });

  it('sends distance for a supported campus and falls back to relevance for an unsupported one', () => {
    expect(
      deriveSearchRequest({
        params: base,
        bounds: null,
        campuses,
        campusCatalogFailed: false,
        viewportSearchSupported: false,
      }),
    ).toEqual({ status: 'eligible', params: base, bounds: null });
    const unsupported = deriveSearchRequest({
      params: base,
      bounds: null,
      campuses: [{ id: INST, latitude: null, longitude: null }],
      campusCatalogFailed: false,
      viewportSearchSupported: false,
    });
    expect(unsupported.status === 'eligible' && unsupported.params.sort).toBe('relevance');
  });

  it('refuses unsupported or invalid areas instead of sending an unconstrained search', () => {
    const params = normalizeSearchParams({});
    expect(
      deriveSearchRequest({
        params,
        bounds: GANGTOK,
        campuses,
        campusCatalogFailed: false,
        viewportSearchSupported: false,
      }),
    ).toEqual({ status: 'invalid-bounds' });
    expect(
      deriveSearchRequest({
        params,
        bounds: { ...GANGTOK, south: 30 },
        campuses,
        campusCatalogFailed: false,
        viewportSearchSupported: true,
      }),
    ).toEqual({ status: 'invalid-bounds' });
    const ok = deriveSearchRequest({
      params,
      bounds: GANGTOK,
      campuses,
      campusCatalogFailed: false,
      viewportSearchSupported: true,
    });
    expect(ok).toEqual({ status: 'eligible', params, bounds: GANGTOK });
    const rejected = { params, bounds: null, boundsRejected: true, campuses };
    expect(
      deriveSearchRequest({
        ...rejected,
        campusCatalogFailed: false,
        viewportSearchSupported: true,
      }),
    ).toEqual({ status: 'invalid-bounds' });
    // Kill switch off: the URL area is ignored (reported separately), the plain search proceeds.
    expect(
      deriveSearchRequest({
        ...rejected,
        campusCatalogFailed: false,
        viewportSearchSupported: false,
      }),
    ).toEqual({ status: 'eligible', params, bounds: null });
    expect(buildGuardedQueryString(params, GANGTOK)).toBe(
      'sort=relevance&page=1&bbox=88.55%2C27.28%2C88.68%2C27.38',
    );
    expect(buildGuardedQueryString(params, null)).toBe('sort=relevance&page=1');
  });
});

describe('public-coordinate projection', () => {
  it('uses only public coordinates and excludes missing or invalid ones without inventing markers', () => {
    const items = [
      item('a'),
      item('b', { location: null }),
      item('c', { location: { ...item('c').location!, public_latitude: Number.NaN } }),
      item('d', { location: { ...item('d').location!, public_longitude: 200 } }),
      item('e', {
        location: { ...item('e').location!, public_latitude: '27.3' as unknown as number },
      }),
      item('f', {
        location: { ...item('f').location!, is_exact_location: true },
        starting_monthly_rent: null,
      }),
      item('a'),
    ];
    const { points, unmappedIds } = projectPublicMapPoints(items);
    expect(points.map((p) => p.id)).toEqual(['a', 'f']);
    expect(unmappedIds).toEqual(['b', 'c', 'd', 'e']);
    expect(points[0]).toMatchObject({ latitude: 27.31, longitude: 88.6, isExactLocation: false });
    expect(points[1]).toMatchObject({ isExactLocation: true, startingMonthlyRent: null });
  });

  it('ignores private fields even if a response unexpectedly carries them', () => {
    const leaky = item('x', {
      location: {
        ...item('x').location!,
        latitude: 1,
        longitude: 2,
        private_full_address: 'secret',
      } as unknown as PublicPropertySearchItem['location'],
    });
    const [point] = projectPublicMapPoints([leaky]).points;
    expect(point).toMatchObject({ latitude: 27.31, longitude: 88.6 });
    expect(JSON.stringify({ ...point, item: undefined })).not.toContain('secret');
  });

  it('labels markers from real rent and states location precision', () => {
    expect(markerPriceLabel(6500)).toBe('₹6,500');
    expect(markerPriceLabel(null)).toBe('Rent on request');
    const [point] = projectPublicMapPoints([item('a')]).points;
    expect(markerAccessibleLabel(point!)).toBe(
      'Stay a, from ₹6,500 per month, approximate location',
    );
  });
});

describe('marker grouping', () => {
  const sp = (id: string, x: number, y: number, lat = 27.3, lon = 88.6 + x / 1000) => ({
    id,
    x,
    y,
    latitude: lat,
    longitude: lon,
  });

  it('produces stable keys from property ids regardless of input order', () => {
    const a = groupMarkers([sp('b', 0, 0), sp('a', 10, 0), sp('c', 500, 0)], 40);
    const b = groupMarkers([sp('c', 500, 0), sp('a', 10, 0), sp('b', 0, 0)], 40);
    expect(a.map((g) => g.key)).toEqual(['cluster:a|b', 'property:c']);
    expect(b.map((g) => g.key)).toEqual(a.map((g) => g.key));
    expect(a[0]).toMatchObject({ kind: 'cluster', propertyIds: ['a', 'b'] });
  });

  it('merges groups whose centroids still overlap after the greedy pass', () => {
    // Greedy: b joins a (anchor x=0), moving that centroid to x=20; c (x=45) is > 40 px from the
    // anchor so starts its own group, yet sits 25 px from the a|b centroid: they must merge.
    expect(
      groupMarkers([sp('a', 0, 0), sp('b', 40, 0), sp('c', 45, 0)], 40).map((g) => g.key),
    ).toEqual(['cluster:a|b|c']);
    // Groups that remain apart are always farther than the radius from each other.
    const apart = groupMarkers([sp('a', 0, 0), sp('b', 60, 0), sp('c', 65, 0)], 40);
    expect(apart.map((g) => g.key)).toEqual(['property:a', 'cluster:b|c']);
    expect(Math.hypot(apart[0]!.x - apart[1]!.x, apart[0]!.y - apart[1]!.y)).toBeGreaterThan(40);
  });

  it('keeps coincident coordinates as an unexpandable stack with a genuine count', () => {
    const groups = groupMarkers(
      [sp('a', 5, 5, 27.3, 88.6), sp('b', 5, 5, 27.3, 88.6), sp('c', 5, 5, 27.3, 88.6)],
      40,
    );
    expect(groups).toEqual([
      { kind: 'stack', key: 'stack:a|b|c', propertyIds: ['a', 'b', 'c'], x: 5, y: 5 },
    ]);
  });

  it('describes coverage honestly as the current page, never the whole catalogue', () => {
    expect(
      describeMapCoverage({ mapped: 10, unmapped: 2, total: 40, page: 2, totalPages: 4 }),
    ).toBe(
      'Map shows 10 stays from page 2 of 4 (40 stays match in total). 2 without a public map location are listed only.',
    );
    expect(describeMapCoverage({ mapped: 3, unmapped: 0, total: 3, page: 1, totalPages: 1 })).toBe(
      'Map shows 3 stays of 3 stays matching.',
    );
    expect(describeMapCoverage({ mapped: 0, unmapped: 0, total: 0, page: 1, totalPages: 1 })).toBe(
      'No matching stays to show on the map.',
    );
  });
});

describe('selection state', () => {
  it('separates transient hover from committed selection and clears ineligible ids', () => {
    let s = mapSelectionReducer(INITIAL_MAP_SELECTION, { type: 'select', id: 'a' });
    s = mapSelectionReducer(s, { type: 'hover', id: 'b', source: 'list' });
    expect(highlightedId(s)).toBe('b');
    // A late map "leave" for another id cannot clear the card hover.
    expect(mapSelectionReducer(s, { type: 'unhover', id: 'b', source: 'map' })).toBe(s);
    s = mapSelectionReducer(s, { type: 'unhover', id: 'b', source: 'list' });
    expect(highlightedId(s)).toBe('a');
    const same = mapSelectionReducer(s, { type: 'reconcile', eligibleIds: new Set(['a', 'c']) });
    expect(same).toBe(s);
    s = mapSelectionReducer(s, { type: 'reconcile', eligibleIds: new Set(['c']) });
    expect(s).toEqual({ selectedId: null, hover: null });
  });

  it('is idempotent for repeated selection', () => {
    const s = mapSelectionReducer(INITIAL_MAP_SELECTION, { type: 'select', id: 'a' });
    expect(mapSelectionReducer(s, { type: 'select', id: 'a' })).toBe(s);
  });
});

describe('T-26 coordinate precision (acceptance correction)', () => {
  it('keeps ten-decimal precision in URLs, query keys and the API request', () => {
    const narrow = parseBbox('88.600001,27,88.600002,28');
    expect(narrow).not.toBeNull();
    expect(serializeBbox(narrow!)).toBe('88.600001,27,88.600002,28');
    expect(buildGuardedQueryString(normalizeSearchParams({}), narrow)).toContain(
      `bbox=${encodeURIComponent('88.600001,27,88.600002,28')}`,
    );
    const finest = '88.1234567891,-27.0000000001,88.1234567892,-26.9999999999';
    expect(serializeBbox(parseBbox(finest)!)).toBe(finest);
    expect(
      boundsEqual(parseBbox('88.600001,27,88.600002,28'), parseBbox('88.6,27,88.600002,28')),
    ).toBe(false);
  });

  it('uses one canonical serialization for equivalent decimal spellings', () => {
    expect(serializeBbox(parseBbox('88.60,27.30,88.70,27.40')!)).toBe('88.6,27.3,88.7,27.4');
    expect(serializeBbox(parseBbox('-0,0,1,1')!)).toBe('0,0,1,1');
    expect(serializeBbox(parseBbox('-0.5000,-1.250,0.0001,1')!)).toBe('-0.5,-1.25,0.0001,1');
  });

  it('accepts exact five-degree spans despite binary floating-point subtraction', () => {
    for (const raw of [
      '3.05,20,8.05,21',
      '-8.05,-21,-3.05,-20',
      '0.1,0.2,5.1,5.2',
      '88.15,27.15,93.15,32.15',
      '-180,-90,-175,-85',
      '175,85,180,90',
    ]) {
      const parsed = parseBbox(raw);
      expect(parsed, raw).not.toBeNull();
      expect(validateBounds(parsed!).ok, raw).toBe(true);
    }
    expect(validateBounds({ west: 3.05, south: 20, east: 8.05, north: 21 }).ok).toBe(true);
  });

  it('rejects spans just above five degrees, zero areas, antimeridian and non-finite input', () => {
    expect(validateBounds({ west: 3.05, south: 20, east: 8.0500000001, north: 21 })).toEqual({
      ok: false,
      reason: 'too-large',
    });
    expect(validateBounds({ west: 1, south: 20.05, east: 2, north: 25.0500000001 })).toEqual({
      ok: false,
      reason: 'too-large',
    });
    for (const raw of [
      '3.05,20,8.0500000001,21',
      '88.6,27,88.6,28',
      '88.6,27,88.7,27',
      '179,0,-179,1',
      '-180.0000000001,0,-179,1',
      '0,90.0000000001,1,1',
      '88.12345678901,27,88.2,28',
      'Infinity,0,1,1',
      'NaN,0,1,1',
    ]) {
      expect(parseBbox(raw), raw).toBeNull();
    }
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(validateBounds({ west: bad, south: 0, east: 1, north: 1 }).ok).toBe(false);
    }
  });

  it('keeps five-decimal rounding to gesture capture without collapsing narrow viewports', () => {
    const tiny = normalizeViewportBounds({
      west: 88.600001,
      south: 27.0000001,
      east: 88.600002,
      north: 27.0000002,
    });
    expect(tiny.ok).toBe(true);
    if (tiny.ok) {
      expect(tiny.bounds.west).toBeLessThan(tiny.bounds.east);
      expect(tiny.bounds.south).toBeLessThan(tiny.bounds.north);
      expect(serializeBbox(tiny.bounds)).toBe('88.6,27,88.60001,27.00001');
    }
    // Outward rounding that pushes a viewport over the limit is refused visibly, never clipped.
    expect(
      normalizeViewportBounds({ west: 3.050001, south: 20, east: 8.050001, north: 21 }),
    ).toEqual({
      ok: false,
      reason: 'too-large',
    });
  });
});

describe('T-26 gesture rounding contains the raw viewport (exact decimal invariant)', () => {
  /** Independent exact reader: a decimal string as units * 10^-scale. */
  const dec = (text: string) => {
    const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(text);
    if (!m) throw new Error(`not decimal: ${text}`);
    const scale = (m[3] ?? '').length - Number(m[4] ?? 0);
    const units = BigInt(`${m[1]}${m[2]}${m[3] ?? ''}`);
    return scale >= 0 ? { units, scale } : { units: units * 10n ** BigInt(-scale), scale: 0 };
  };
  type Dec = { units: bigint; scale: number };
  const cmp = (a: string, b: Dec) => {
    const x = dec(a);
    const s = Math.max(x.scale, b.scale);
    const l = x.units * 10n ** BigInt(s - x.scale);
    const r = b.units * 10n ** BigInt(s - b.scale);
    return l < r ? -1 : l > r ? 1 : 0;
  };
  /** Asserts containment of the raw viewport (unwrapped by `turns`, latitudes clamped). */
  function expectContains(raw: MapBounds, turns = 0) {
    const result = normalizeViewportBounds(raw);
    if (!result.ok) return result;
    const [w, s, e, n] = serializeBbox(result.bounds).split(',') as [
      string,
      string,
      string,
      string,
    ];
    // Exact unwrap by whole turns, independent of double subtraction.
    const shift = (v: number): Dec => {
      const d = dec(String(v));
      return { units: d.units - BigInt(360 * turns) * 10n ** BigInt(d.scale), scale: d.scale };
    };
    const clampLat = (v: number) => dec(String(Math.min(90, Math.max(-90, v))));
    const toNumber = (d: Dec) => Number(d.units) / 10 ** d.scale;
    expect(cmp(w, shift(raw.west))).toBeLessThanOrEqual(0);
    expect(cmp(e, shift(raw.east))).toBeGreaterThanOrEqual(0);
    expect(cmp(s, clampLat(raw.south))).toBeLessThanOrEqual(0);
    expect(cmp(n, clampLat(raw.north))).toBeGreaterThanOrEqual(0);
    if (turns === 0) {
      // The same containment holds for the raw doubles themselves.
      expect(Number(w)).toBeLessThanOrEqual(raw.west);
      expect(Number(e)).toBeGreaterThanOrEqual(raw.east);
    }
    // Outward rounding moves each bound by less than one five-decimal step.
    expect(Math.abs(Number(e) - toNumber(shift(raw.east)))).toBeLessThan(0.00001 + 1e-9);
    expect(Math.abs(Number(w) - toNumber(shift(raw.west)))).toBeLessThan(0.00001 + 1e-9);
    return result;
  }

  it('rejects the reported beyond-grid case instead of dropping the genuine excess', () => {
    // Raw span 5.00000000004° genuinely exceeds the limit (previously accepted as 0.00006..5.00006,
    // which did not contain the raw east edge).
    expect(
      normalizeViewportBounds({ west: 0.00006, east: 5.00006000004, south: 0, north: 1 }),
    ).toEqual({ ok: false, reason: 'too-large' });
    expect(
      normalizeViewportBounds({ west: -5.00006000004, east: -0.00006, south: 0, north: 1 }),
    ).toEqual({ ok: false, reason: 'too-large' });
    expect(
      normalizeViewportBounds({ west: 0, east: 1, south: -5.00006000004, north: -0.00006 }),
    ).toEqual({ ok: false, reason: 'too-large' });
    expect(
      normalizeViewportBounds({ west: 0, east: 1, south: 0.00006, north: 5.00006000004 }),
    ).toEqual({ ok: false, reason: 'too-large' });
    // The original exact-five-degree on-grid case stays accepted and unchanged.
    expect(normalizeViewportBounds({ west: 0.00006, east: 5.00006, south: 0, north: 1 })).toEqual({
      ok: true,
      bounds: { west: 0.00006, south: 0, east: 5.00006, north: 1 },
    });
  });

  it('expands outward for excess beyond ten decimals, positive and negative', () => {
    expect(
      normalizeViewportBounds({ west: 0.00006, east: 4.00006000004, south: 0, north: 1 }),
    ).toEqual({ ok: true, bounds: { west: 0.00006, south: 0, east: 4.00007, north: 1 } });
    expect(
      normalizeViewportBounds({ west: -4.00006000004, east: -0.00006, south: 0, north: 1 }),
    ).toEqual({ ok: true, bounds: { west: -4.00007, south: 0, east: -0.00006, north: 1 } });
    // Fifteen and more significant decimals (one ulp above / below a grid value).
    expect(
      normalizeViewportBounds({
        west: 1.000009999999999,
        east: 1.000010000000001,
        south: -2.000010000000001,
        north: -1.999999999999999,
      }),
    ).toEqual({ ok: true, bounds: { west: 1, south: -2.00002, east: 1.00002, north: -1.99999 } });
    // Tiny magnitudes written in exponent form.
    expect(
      normalizeViewportBounds({ west: -1e-12, east: 1e-12, south: -3e-7, north: 3e-7 }),
    ).toEqual({
      ok: true,
      bounds: { west: -0.00001, south: -0.00001, east: 0.00001, north: 0.00001 },
    });
  });

  it('handles geographic boundaries and the maximum span exactly', () => {
    expect(normalizeViewportBounds({ west: -180, east: -175, south: -90, north: -85 })).toEqual({
      ok: true,
      bounds: { west: -180, south: -90, east: -175, north: -85 },
    });
    expect(normalizeViewportBounds({ west: 175, east: 180, south: 85, north: 90 })).toEqual({
      ok: true,
      bounds: { west: 175, south: 85, east: 180, north: 90 },
    });
    // Latitudes beyond the poles are clamped (documented boundary handling).
    expect(normalizeViewportBounds({ west: 0, east: 1, south: -95, north: -89 })).toEqual({
      ok: true,
      bounds: { west: 0, south: -90, east: 1, north: -89 },
    });
    // One ulp beyond five degrees is a genuine expansion and is rejected.
    expect(
      normalizeViewportBounds({ west: 10, east: 15.000000000000002, south: 0, north: 1 }),
    ).toEqual({ ok: false, reason: 'too-large' });
    expect(
      normalizeViewportBounds({ west: 9.999999999999998, east: 15, south: 0, north: 1 }),
    ).toEqual({ ok: false, reason: 'too-large' });
    // Wrapped longitudes unwrap by exact whole turns, including far-unwrapped values.
    expect(expectContains({ west: 448.551234, south: 0, east: 448.681234, north: 1 }, 1)).toEqual({
      ok: true,
      bounds: { west: 88.55123, south: 0, east: 88.68124, north: 1 },
    });
    expect(expectContains({ west: -631.000011, south: 0, east: -630.9, north: 1 }, -2)).toEqual({
      ok: true,
      bounds: { west: 88.99998, south: 0, east: 89.1, north: 1 },
    });
    expect(
      normalizeViewportBounds({ west: 539.99999, east: 540.000001, south: 0, north: 1 }),
    ).toEqual({ ok: false, reason: 'antimeridian' });
  });

  it('contains every raw viewport in a deterministic table across representative boundaries', () => {
    let seed = 0x2b26;
    const rand = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed / 2 ** 32;
    };
    const anchors = [-180, -179.99999, -90, -45.00001, -5, -0.00001, 0, 0.00006, 4.99999, 88.6];
    const nudges = [0, 1e-11, -1e-11, 4e-11, 1e-15, -1e-15, 3.3e-6, -7.7e-6, 0.123456789012];
    let accepted = 0;
    let rejected = 0;
    for (const anchor of anchors) {
      for (const nudge of nudges) {
        for (let i = 0; i < 6; i += 1) {
          const lonSpan = [0.000001, 0.37, 2.5, 4.99998, 5, 5.000001][i]! * (0.5 + rand());
          const west = Math.max(-180, Math.min(179.9, anchor + nudge));
          const east = Math.min(180, west + lonSpan);
          const south = Math.max(-90, Math.min(89.9, anchor / 2 + nudge));
          const north = Math.min(90, south + lonSpan * rand());
          if (!(east > west) || !(north > south)) continue;
          const raw = { west, south, east, north };
          const result = expectContains(raw);
          if (result.ok) {
            accepted += 1;
            const b = result.bounds;
            expect(b.east - b.west).toBeLessThanOrEqual(5 + 1e-9);
            expect(b.north - b.south).toBeLessThanOrEqual(5 + 1e-9);
          } else {
            rejected += 1;
            // A rejection is never spurious: only when the outward grid span exceeds the limit.
            expect(result.reason).toBe('too-large');
            // Outward rounding widens a span by less than two five-decimal steps.
            expect(Math.max(east - west, north - south)).toBeGreaterThan(5 - 0.00002);
          }
        }
      }
    }
    expect(accepted).toBeGreaterThan(300);
    expect(rejected).toBeGreaterThan(0);
  });

  it('never moves coordinates already on the five-decimal grid', () => {
    for (const v of [0.00006, 1.00001, 4.35, 8.20003, 27.38124, 88.55123, 179.4]) {
      for (const sign of [1, -1]) {
        const x = sign * v;
        const r = normalizeViewportBounds({
          west: x - 0.5,
          east: x,
          south: x / 2 - 0.1,
          north: x / 2,
        });
        expect(r.ok && serializeBbox(r.bounds).split(',')[2]).toBe(String(x));
        const l = normalizeViewportBounds({
          west: x,
          east: x + 0.5,
          south: x / 2,
          north: x / 2 + 0.1,
        });
        expect(l.ok && serializeBbox(l.bounds).split(',')[0]).toBe(String(x));
      }
    }
  });
});

describe('T-26 visual refinement: base-map style, single attribution, distance wording', () => {
  it('uses the documented Geoapify OSM Bright Smooth style with the browser key only (T-26M)', () => {
    expect(buildGeoapifyStyleUrl('public key/1')).toBe(
      'https://maps.geoapify.com/v1/styles/osm-bright-smooth/style.json?apiKey=public%20key%2F1',
    );
    expect(
      resolveMapConfiguration({ PROD: true, VITE_GEOAPIFY_MAP_KEY: ' synthetic-browser ' }),
    ).toEqual({
      ok: true,
      source: 'geoapify',
      styleUrl:
        'https://maps.geoapify.com/v1/styles/osm-bright-smooth/style.json?apiKey=synthetic-browser',
    });
  });

  const GEO = '<a href="https://www.geoapify.com/" target="_blank">Powered by Geoapify</a>';
  const OMT = '<a href="https://openmaptiles.org/" target="_blank">© OpenMapTiles</a>';
  const OSM =
    '<a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a> contributors';

  it('adds only the required credits the style does not already carry, with links', () => {
    expect(missingMapCredits([])).toHaveLength(3);
    expect(missingMapCredits(['Local fixture style'])).toHaveLength(3);
    expect(missingMapCredits([`${GEO} | ${OMT} ${OSM}`])).toEqual([]); // no duplicates
    expect(missingMapCredits([`${OMT} ${OSM}`, undefined])).toEqual([
      expect.stringContaining('Powered by Geoapify'),
    ]);
    // Wording without its source link does not satisfy a credit.
    expect(missingMapCredits(['© OpenMapTiles © OpenStreetMap contributors'])).toHaveLength(3);
    // "© Geoapify" is not the required "Powered by Geoapify" wording.
    expect(
      missingMapCredits([`<a href="https://www.geoapify.com/">© Geoapify</a> ${OMT} ${OSM}`]),
    ).toEqual([expect.stringContaining('Powered by Geoapify')]);
    expect(MAP_ATTRIBUTION_HTML.split(' | ')).toHaveLength(3);
  });

  // Live Geoapify Positron attribution observed in T-26 report §22 (wording split across markup).
  const LIVE_POSITRON_GEOAPIFY =
    'Powered by <a href="https://www.geoapify.com/" target="_blank">Geoapify</a>';
  const LIVE_POSITRON_DATA =
    '<a href="https://openmaptiles.org/" target="_blank">© OpenMapTiles</a> ' +
    '<a href="https://www.openstreetmap.org/copyright" target="_blank">© OpenStreetMap</a> contributors';

  it('recognises the live Positron credits, so each required credit appears exactly once', () => {
    const visible = (html: string) => html.replace(/<[^>]*>/g, '');
    for (const sources of [
      [`${LIVE_POSITRON_GEOAPIFY} | ${LIVE_POSITRON_DATA}`], // one source
      [LIVE_POSITRON_GEOAPIFY, LIVE_POSITRON_DATA], // two sources
    ]) {
      const added = missingMapCredits(sources);
      expect(added).toEqual([]); // nothing duplicated by the application
      const shown = [...sources, ...added].join(' | ');
      const count = (re: RegExp) => (visible(shown).match(re) ?? []).length;
      expect(count(/Powered by Geoapify/g)).toBe(1);
      expect(count(/OpenMapTiles/g)).toBe(1);
      expect(count(/OpenStreetMap/g)).toBe(1);
      for (const href of [
        'https://www.geoapify.com/',
        'https://openmaptiles.org/',
        'https://www.openstreetmap.org/copyright',
      ]) {
        expect(shown.split(`href="${href}"`)).toHaveLength(2);
      }
    }
    // The Geoapify credit split across markup still needs its link to count.
    expect(missingMapCredits(['Powered by Geoapify', LIVE_POSITRON_DATA])).toEqual([
      expect.stringContaining('Powered by Geoapify'),
    ]);
  });

  // Final attribution correction (T-26 report §23): wording, destination and link association.
  const LINK = {
    geo: (text: string, href = 'https://www.geoapify.com/') => `<a href="${href}">${text}</a>`,
    omt: '<a href="https://openmaptiles.org/">© OpenMapTiles</a>',
    osm: (text = '© OpenStreetMap', href = 'https://www.openstreetmap.org/copyright') =>
      `<a href="${href}">${text}</a>`,
  };
  const OSM_OK = `${LINK.osm()} contributors`;
  const GEO_OK = `Powered by ${LINK.geo('Geoapify')}`;
  const ADD = {
    geo: 'Powered by Geoapify',
    omt: 'OpenMapTiles',
    osm: 'OpenStreetMap contributors',
  };
  it.each<[string, string[], (keyof typeof ADD)[]]>([
    ['exact live Positron attribution', [`${LIVE_POSITRON_GEOAPIFY} | ${LIVE_POSITRON_DATA}`], []],
    ['valid wording split across markup', [`${GEO_OK} | ${LINK.omt} ${OSM_OK}`], []],
    ['OSM without "contributors"', [`${GEO_OK} | ${LINK.omt} ${LINK.osm()}`], ['osm']],
    [
      'OSM link to the wrong path',
      [
        `${GEO_OK} | ${LINK.omt} ${LINK.osm('© OpenStreetMap', 'https://www.openstreetmap.org/')} contributors`,
      ],
      ['osm'],
    ],
    [
      'Geoapify hostname suffix impersonation',
      [
        `Powered by ${LINK.geo('Geoapify', 'https://www.geoapify.com.attacker.example/')} | ${LINK.omt} ${OSM_OK}`,
      ],
      ['geo'],
    ],
    [
      'Geoapify lookalike hostname',
      [`Powered by ${LINK.geo('Geoapify', 'https://notgeoapify.com/')} | ${LINK.omt} ${OSM_OK}`],
      ['geo'],
    ],
    [
      'Geoapify over plain http',
      [`Powered by ${LINK.geo('Geoapify', 'http://www.geoapify.com/')} | ${LINK.omt} ${OSM_OK}`],
      ['geo'],
    ],
    ['correct wording, no link', [`Powered by Geoapify | ${LINK.omt} ${OSM_OK}`], ['geo']],
    [
      'correct wording, unparsable link',
      [`Powered by ${LINK.geo('Geoapify', 'not a url')} | ${LINK.omt} ${OSM_OK}`],
      ['geo'],
    ],
    ['correct link, missing wording', [`${LINK.geo('Geoapify')} | ${LINK.omt} ${OSM_OK}`], ['geo']],
    [
      'correct link with other wording',
      [`${LINK.geo('© Geoapify')} | ${LINK.omt} ${OSM_OK}`],
      ['geo'],
    ],
    [
      'unrelated correct link elsewhere',
      [`Powered by Geoapify | ${LINK.geo('Docs')} | ${LINK.omt} ${OSM_OK}`],
      ['geo'],
    ],
    [
      'wording separated from its link by "|"',
      [`Powered by | ${LINK.geo('Geoapify')} | ${LINK.omt} ${OSM_OK}`],
      ['geo'],
    ],
    [
      'OpenMapTiles link used for the OSM wording',
      [
        `${GEO_OK} | ${LINK.omt} <a href="https://openmaptiles.org/">© OpenStreetMap</a> contributors`,
      ],
      ['osm'],
    ],
    ['nothing provided', [], ['geo', 'omt', 'osm']],
    // Astra probe (T-26 report §24): the phrase must overlap the source name inside its own link.
    [
      'Geoapify: phrase beside an unrelated Geoapify link (Astra probe)',
      [
        'Powered by Geoapify. For help see <a href="https://www.geoapify.com/docs/">Geoapify documentation</a> | ' +
          `${LINK.omt} ${OSM_OK}`,
      ],
      ['geo'],
    ],
    [
      'OpenMapTiles: phrase beside an unrelated OpenMapTiles link',
      [
        `${GEO_OK} | © OpenMapTiles. Schema: <a href="https://openmaptiles.org/schema/">OpenMapTiles schema</a> ${OSM_OK}`,
      ],
      ['omt'],
    ],
    [
      'OSM: phrase beside an unrelated OSM copyright link',
      [
        `${GEO_OK} | ${LINK.omt} © OpenStreetMap contributors, see ${LINK.osm('OpenStreetMap licence')}`,
      ],
      ['osm'],
    ],
    [
      'Geoapify: link text extends beyond the phrase (ambiguous)',
      [`Powered by ${LINK.geo('Geoapify documentation')} | ${LINK.omt} ${OSM_OK}`],
      ['geo'],
    ],
    [
      'OSM: link covers the whole phrase',
      [
        `${LINK.geo('Powered by Geoapify')} | ${LINK.omt} ${LINK.osm('© OpenStreetMap contributors')}`,
      ],
      [],
    ],
    [
      'OSM: phrase split around the link',
      [`${GEO_OK} | ${LINK.omt} © ${LINK.osm('OpenStreetMap')} contributors`],
      [],
    ],
  ])('%s', (_name, sources, expected) => {
    const added = missingMapCredits(sources);
    expect(added).toHaveLength(expected.length);
    expected.forEach((key, i) => expect(added[i]).toContain(ADD[key]));
  });

  it('never repeats the straight-line wording of a full API distance label', () => {
    expect(
      formatStraightLineDistance({
        distance_km: 1.4,
        distance_is_approximate: true,
        distance_label: '1.4 km from Sikkim University (straight-line, approximate)',
      }),
    ).toBe('1.4 km from Sikkim University (straight-line, approximate)');
    expect(
      formatStraightLineDistance({
        distance_km: 1.4,
        distance_is_approximate: true,
        distance_label: '1.4 km',
      }),
    ).toBe('1.4 km, straight-line (approximate)');
    expect(
      formatStraightLineDistance({
        distance_km: 0,
        distance_is_approximate: false,
        distance_label: null,
      }),
    ).toBe('0.0 km, straight-line');
  });
});
