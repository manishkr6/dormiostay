// Shared, platform-independent map helpers for Web (T-26) and native (T-26M).
// Pure TypeScript only: no DOM, React or map-library code. Every marker is built from the public
// search projection (`location.public_latitude` / `public_longitude`), never from private data.

// ---- Viewport bounds: the visible area (draft) versus the committed "Search this area" filter.
// Bounds use GeoJSON/OGC `bbox` order: west,south,east,north (longitude first).

/** Largest committable span, in degrees, on either axis (keeps area queries bounded). */
export const MAX_SEARCH_AREA_SPAN_DEGREES = 5;
/**
 * The documented coordinate precision of the shared URL, query key and API `bbox` value: at
 * most ten decimal places (the API accepts exactly the same). Validation runs on integers
 * scaled by 10^10, which is exact for every value this precision can express (|v| <= 180 gives
 * at most 1.8e12, far below 2^53), so a span such as 3.05..8.05 is exactly five degrees.
 */
export const BBOX_COORDINATE_DECIMALS = 10;
const COORDINATE_SCALE = 10 ** BBOX_COORDINATE_DECIMALS;
/**
 * Five decimals (about 1.1 m) is used only to capture map gestures, so harmless jitter does not
 * produce a new area. It is applied by rounding outward, which can never collapse a viewport.
 */
const GESTURE_DECIMALS = 5;
const GESTURE_STEP = 10 ** (BBOX_COORDINATE_DECIMALS - GESTURE_DECIMALS);

export interface MapBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export type BoundsRejection = 'invalid' | 'antimeridian' | 'too-large';

export type BoundsValidation =
  { ok: true; bounds: MapBounds } | { ok: false; reason: BoundsRejection };

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function toScaled(value: number): number {
  return Math.round(value * COORDINATE_SCALE);
}

/** An exact decimal `units * 10^-scale` (scale >= 0). */
interface ExactDecimal {
  units: bigint;
  scale: number;
}

const DECIMAL_RE = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/;

/**
 * The exact decimal identity of a finite JavaScript number: its ECMAScript shortest round-trip
 * text (`String(x)`), the unique shortest decimal whose nearest double is `x`. Coordinates that
 * are already on a decimal grid therefore stay on it (no binary representation error), while any
 * genuine excess, at any number of decimal places, is retained. Because rounding a decimal to the
 * nearest double is monotonic, a decimal bound that contains this value also contains `x` itself.
 */
function exactDecimal(value: number): ExactDecimal {
  const match = DECIMAL_RE.exec(String(value));
  if (!match) throw new RangeError('non-finite coordinate');
  const [, sign, int = '', frac = '', exp = '0'] = match;
  let units = BigInt(int + frac);
  let scale = frac.length - Number(exp);
  if (scale < 0) {
    units *= 10n ** BigInt(-scale);
    scale = 0;
  }
  return { units: sign === '-' ? -units : units, scale };
}

const pow10 = (n: number) => 10n ** BigInt(n);

/** Exact floor division for BigInt (BigInt `/` truncates toward zero). */
function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}

/** Exact `a + whole * k` on the decimal (used to unwrap longitudes by whole turns). */
function addWhole(a: ExactDecimal, whole: bigint): ExactDecimal {
  return { units: a.units + whole * pow10(a.scale), scale: a.scale };
}

/** Exact comparison of two decimals. */
function compareDecimal(a: ExactDecimal, b: ExactDecimal): number {
  const scale = Math.max(a.scale, b.scale);
  const x = a.units * pow10(scale - a.scale);
  const y = b.units * pow10(scale - b.scale);
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * Exact outward gesture rounding: the decimal is moved down (`floor`) or up (`ceil`) to the
 * five-decimal grid with integer arithmetic, clamped to `limit` degrees (the documented
 * geographic boundary handling), and returned as the double whose canonical ten-decimal wire
 * text is exactly that grid value.
 */
function toGestureGrid(value: ExactDecimal, direction: 'floor' | 'ceil', limit: number): number {
  // steps = floor or ceil of value * 10^5, computed as units * 10^5 / 10^scale.
  const numerator = value.units * pow10(GESTURE_DECIMALS);
  const denominator = pow10(value.scale);
  const steps =
    direction === 'floor' ? floorDiv(numerator, denominator) : -floorDiv(-numerator, denominator);
  const bound = BigInt(limit) * pow10(GESTURE_DECIMALS);
  const clamped = steps > bound ? bound : steps < -bound ? -bound : steps;
  return (Number(clamped) * GESTURE_STEP) / COORDINATE_SCALE;
}

/**
 * Validates bounds exactly as the API does, at the precision actually sent on the wire (ten
 * decimals). Never repairs them silently. The returned bounds are the wire values.
 */
export function validateBounds(
  bounds: { [K in keyof MapBounds]?: number | undefined } | null | undefined,
): BoundsValidation {
  if (!bounds) return { ok: false, reason: 'invalid' };
  const { west, south, east, north } = bounds;
  if (![west, south, east, north].every(isFiniteNumber)) return { ok: false, reason: 'invalid' };
  const w = toScaled(west as number);
  const s = toScaled(south as number);
  const e = toScaled(east as number);
  const n = toScaled(north as number);
  const lat = 90 * COORDINATE_SCALE;
  const lon = 180 * COORDINATE_SCALE;
  const maxSpan = MAX_SEARCH_AREA_SPAN_DEGREES * COORDINATE_SCALE;
  if (s < -lat || n > lat || s >= n) return { ok: false, reason: 'invalid' };
  if (w < -lon || e > lon || w === e) return { ok: false, reason: 'invalid' };
  if (w > e) return { ok: false, reason: 'antimeridian' };
  if (e - w > maxSpan || n - s > maxSpan) return { ok: false, reason: 'too-large' };
  return {
    ok: true,
    bounds: {
      west: w / COORDINATE_SCALE,
      south: s / COORDINATE_SCALE,
      east: e / COORDINATE_SCALE,
      north: n / COORDINATE_SCALE,
    },
  };
}

/**
 * Converts a raw MapLibre viewport (longitudes may be unwrapped beyond +/-180) into committable
 * bounds. Rounds outward so the committed area always contains the visible viewport: every
 * accepted wire bound contains the raw coordinate (exact decimal arithmetic, see `exactDecimal`),
 * except that latitudes beyond +/-90 are clamped to the poles. A viewport crossing the
 * antimeridian or wider than the world is rejected instead of being split; one whose outward
 * rounding exceeds the span limit is rejected as too large, never clipped.
 */
export function normalizeViewportBounds(raw: MapBounds): BoundsValidation {
  const { west, south, east, north } = raw;
  if (![west, south, east, north].every(isFiniteNumber)) return { ok: false, reason: 'invalid' };
  const rawWest = exactDecimal(west);
  const rawEast = exactDecimal(east);
  if (compareDecimal(rawEast, rawWest) <= 0) return { ok: false, reason: 'invalid' };
  if (compareDecimal(rawEast, addWhole(rawWest, 360n)) >= 0) {
    return { ok: false, reason: 'too-large' };
  }
  // Unwrap by whole turns, exactly: turns = floor((west + 180) / 360).
  const turns = floorDiv(rawWest.units + 180n * pow10(rawWest.scale), 360n * pow10(rawWest.scale));
  const w = addWhole(rawWest, -360n * turns);
  const e = addWhole(rawEast, -360n * turns);
  if (compareDecimal(e, { units: 180n, scale: 0 }) > 0)
    return { ok: false, reason: 'antimeridian' };
  return validateBounds({
    west: toGestureGrid(w, 'floor', 180),
    south: toGestureGrid(exactDecimal(south), 'floor', 90),
    east: toGestureGrid(e, 'ceil', 180),
    north: toGestureGrid(exactDecimal(north), 'ceil', 90),
  });
}

/** Canonical coordinate text: plain decimal, at most ten fraction digits, no trailing zeros. */
function formatCoord(value: number): string {
  const text = (toScaled(value) / COORDINATE_SCALE)
    .toFixed(BBOX_COORDINATE_DECIMALS)
    .replace(/\.?0+$/, '');
  return text === '-0' || text === '' ? '0' : text;
}

/**
 * Canonical `west,south,east,north` for the URL, the query key and the API `bbox` parameter.
 * The API echoes the same canonical text as `applied_bbox` (see `confirmsAppliedBbox`).
 */
export function serializeBbox(bounds: MapBounds): string {
  return [bounds.west, bounds.south, bounds.east, bounds.north].map(formatCoord).join(',');
}

const NUMBER_RE = /^-?\d{1,3}(\.\d{1,10})?$/;

/** Parses a URL `bbox`; returns null for any malformed, out-of-range or reversed value. */
export function parseBbox(raw: string | null): MapBounds | null {
  if (raw === null) return null;
  const parts = raw.split(',');
  if (parts.length !== 4 || !parts.every((part) => NUMBER_RE.test(part.trim()))) return null;
  const [west, south, east, north] = parts.map((part) => Number(part.trim())) as [
    number,
    number,
    number,
    number,
  ];
  const result = validateBounds({ west, south, east, north });
  return result.ok ? result.bounds : null;
}

/**
 * The exact wire value for committed bounds, or null when the serialized text would not itself
 * be accepted (for example if precision loss collapsed it). Requests are built only from this.
 */
export function wireBbox(bounds: MapBounds): string | null {
  const text = serializeBbox(bounds);
  const reparsed = parseBbox(text);
  return reparsed !== null && serializeBbox(reparsed) === text ? text : null;
}

/**
 * True only when an API response's `applied_bbox` is a well-formed area equal to the requested
 * wire area. An absent, malformed or different value means the area was not (provably) applied,
 * for example by an API revision that ignores `bbox`.
 */
export function confirmsAppliedBbox(applied: unknown, requestedWire: string): boolean {
  if (typeof applied !== 'string') return false;
  const parsed = parseBbox(applied);
  return parsed !== null && serializeBbox(parsed) === requestedWire;
}

/** Equality at wire precision: two areas are the same search exactly when they serialize alike. */
export function boundsEqual(a: MapBounds | null, b: MapBounds | null): boolean {
  if (a === null || b === null) return a === b;
  return serializeBbox(a) === serializeBbox(b);
}

// ---- Public map points and marker labels ----

/** Indian rupee amount, formatted exactly as the Web `formatRupees`. */
export function formatRupeeAmount(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

/** The public search fields a marker needs (Web and native item types both satisfy it). */
export interface MapSourceItem {
  id: string;
  name: string;
  starting_monthly_rent: number | null;
  location: {
    public_latitude: number;
    public_longitude: number;
    is_exact_location: boolean;
  } | null;
}

export interface MapPropertyPoint<T extends MapSourceItem = MapSourceItem> {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  /** True only when the API marks the public coordinates as the exact permitted location. */
  isExactLocation: boolean;
  startingMonthlyRent: number | null;
  item: T;
}

export interface MapProjection<T extends MapSourceItem = MapSourceItem> {
  points: MapPropertyPoint<T>[];
  /** Listings that stay in the list but receive no marker (no valid public coordinates). */
  unmappedIds: string[];
}

function isCoordinate(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
}

/** Projects search items onto map points; invalid or missing public coordinates get no marker. */
export function projectPublicMapPoints<T extends MapSourceItem>(
  items: readonly T[],
): MapProjection<T> {
  const points: MapPropertyPoint<T>[] = [];
  const unmappedIds: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const location = item.location;
    const latitude = location?.public_latitude;
    const longitude = location?.public_longitude;
    if (!location || !isCoordinate(latitude, 90) || !isCoordinate(longitude, 180)) {
      unmappedIds.push(item.id);
      continue;
    }
    points.push({
      id: item.id,
      name: item.name,
      latitude,
      longitude,
      isExactLocation: location.is_exact_location === true,
      startingMonthlyRent:
        typeof item.starting_monthly_rent === 'number' &&
        Number.isFinite(item.starting_monthly_rent)
          ? item.starting_monthly_rent
          : null,
      item,
    });
  }
  return { points, unmappedIds };
}

/** Marker text from the real public monthly rent; never an invented price. */
export function markerPriceLabel(rent: number | null): string {
  return rent === null ? 'Rent on request' : formatRupeeAmount(rent);
}

export function markerAccessibleLabel(point: MapPropertyPoint): string {
  const price =
    point.startingMonthlyRent === null
      ? 'rent on request'
      : `from ${formatRupeeAmount(point.startingMonthlyRent)} per month`;
  const precision = point.isExactLocation ? 'exact location' : 'approximate location';
  return `${point.name}, ${price}, ${precision}`;
}

/** Coordinate key at about 0.1 m; identical public coordinates share one marker position. */
export function coordinateKey(latitude: number, longitude: number): string {
  return `${latitude.toFixed(6)},${longitude.toFixed(6)}`;
}

export interface ScreenPoint {
  id: string;
  latitude: number;
  longitude: number;
  x: number;
  y: number;
}

export type MapMarkerGroup =
  | { kind: 'property'; key: string; propertyId: string; x: number; y: number }
  /** Several listings at identical public coordinates; zooming can never separate them. */
  | { kind: 'stack'; key: string; propertyIds: string[]; x: number; y: number }
  /** Nearby listings that separate when zoomed in. */
  | { kind: 'cluster'; key: string; propertyIds: string[]; x: number; y: number };

/**
 * Deterministic screen-space clustering. Points are processed in property-id order, so the same
 * inputs always yield the same groups regardless of list order, hover or selection. Group keys
 * derive from member property ids, giving stable marker identities.
 */
export function groupMarkers(points: readonly ScreenPoint[], radiusPx: number): MapMarkerGroup[] {
  const sorted = [...points].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const buckets: { members: ScreenPoint[]; x: number; y: number }[] = [];
  for (const point of sorted) {
    const bucket = buckets.find(
      (candidate) => Math.hypot(candidate.x - point.x, candidate.y - point.y) <= radiusPx,
    );
    if (bucket) {
      bucket.members.push(point);
    } else {
      buckets.push({ members: [point], x: point.x, y: point.y });
    }
  }
  // Merge pass: greedy assignment can leave two groups whose centroids still overlap. Merge the
  // first such pair (in deterministic order) until none remain; at most n - 1 merges.
  const centroid = (members: ScreenPoint[]) => ({
    x: members.reduce((sum, m) => sum + m.x, 0) / members.length,
    y: members.reduce((sum, m) => sum + m.y, 0) / members.length,
  });
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < buckets.length; i += 1) {
      for (let j = i + 1; j < buckets.length; j += 1) {
        const a = centroid(buckets[i]!.members);
        const b = centroid(buckets[j]!.members);
        if (Math.hypot(a.x - b.x, a.y - b.y) <= radiusPx) {
          buckets[i]!.members.push(...buckets[j]!.members);
          buckets[i]!.members.sort((m, n) => (m.id < n.id ? -1 : m.id > n.id ? 1 : 0));
          buckets.splice(j, 1);
          merged = true;
          break outer;
        }
      }
    }
  }
  return buckets.map(({ members }) => {
    const ids = members.map((member) => member.id);
    const x = members.reduce((sum, member) => sum + member.x, 0) / members.length;
    const y = members.reduce((sum, member) => sum + member.y, 0) / members.length;
    if (members.length === 1) {
      return { kind: 'property', key: `property:${ids[0]}`, propertyId: ids[0] as string, x, y };
    }
    const coincident = new Set(members.map((m) => coordinateKey(m.latitude, m.longitude)));
    return {
      kind: coincident.size === 1 ? 'stack' : 'cluster',
      key: `${coincident.size === 1 ? 'stack' : 'cluster'}:${ids.join('|')}`,
      propertyIds: ids,
      x,
      y,
    };
  });
}

// ---- List/map selection: one committed selection plus one transient hover ----
// Map and list components only dispatch user intents; neither echoes state back as an event,
// so selection cannot loop between the card and the marker.

export type InteractionSource = 'list' | 'map';

export interface MapSelectionState {
  /** The single authoritative committed selection (opens the preview). */
  selectedId: string | null;
  /** Transient highlight from hovering/focusing a card or marker; never opens a preview. */
  hover: { id: string; source: InteractionSource } | null;
}

export type MapSelectionAction =
  | { type: 'select'; id: string }
  | { type: 'clear-selection' }
  | { type: 'hover'; id: string; source: InteractionSource }
  | { type: 'unhover'; id: string; source: InteractionSource }
  | { type: 'reconcile'; eligibleIds: ReadonlySet<string> };

export const INITIAL_MAP_SELECTION: MapSelectionState = { selectedId: null, hover: null };

export function mapSelectionReducer(
  state: MapSelectionState,
  action: MapSelectionAction,
): MapSelectionState {
  switch (action.type) {
    case 'select':
      return state.selectedId === action.id ? state : { ...state, selectedId: action.id };
    case 'clear-selection':
      return state.selectedId === null ? state : { ...state, selectedId: null };
    case 'hover':
      return state.hover?.id === action.id && state.hover.source === action.source
        ? state
        : { ...state, hover: { id: action.id, source: action.source } };
    case 'unhover':
      // Only the source that set the hover may clear it (a late map leave cannot clear a card hover).
      return state.hover?.id === action.id && state.hover.source === action.source
        ? { ...state, hover: null }
        : state;
    case 'reconcile': {
      const selectedId =
        state.selectedId !== null && action.eligibleIds.has(state.selectedId)
          ? state.selectedId
          : null;
      const hover = state.hover && action.eligibleIds.has(state.hover.id) ? state.hover : null;
      return selectedId === state.selectedId && hover === state.hover
        ? state
        : { selectedId, hover };
    }
  }
}

/** The id to emphasise: the transient hover wins visually, the selection persists underneath. */
export function highlightedId(state: MapSelectionState): string | null {
  return state.hover?.id ?? state.selectedId;
}
