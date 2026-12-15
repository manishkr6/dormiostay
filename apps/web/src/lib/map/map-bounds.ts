// T-26 viewport bounds: the map's visible area (draft) versus the committed "Search this area"
// constraint. Bounds use GeoJSON/OGC `bbox` order: west,south,east,north (longitude first).

/**
 * Whether GET /api/v1/properties accepts the owner-authorized T-26 `bbox` filter. The API
 * validates it with the same rules as `validateBounds` (422 `VALIDATION_ERROR` on field `bbox`)
 * and matches public coordinates only. Setting this to `false` is a client kill switch: the
 * map stays available, "Search this area" is hidden, and URL `bbox` values are ignored.
 */
export const VIEWPORT_SEARCH_API_SUPPORTED = true;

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
