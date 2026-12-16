// T-26M Owner pin placement: pure coordinate rules for the reusable native adapter (T-21M).
// No geocoding happens here; address search stays behind the shared FastAPI Geoapify endpoints.

export interface PinCoordinate {
  latitude: number;
  longitude: number;
}

/** Seven decimals (about 1 cm) is the stored precision; finer input is rounded, never rejected. */
export const PIN_COORDINATE_DECIMALS = 7;
/** One nudge moves the pin by 0.0001 degrees (about 11 m of latitude). */
export const PIN_NUDGE_DEGREES = 0.0001;

const NUMBER_RE = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;

function round(value: number): number {
  const factor = 10 ** PIN_COORDINATE_DECIMALS;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** A valid, rounded coordinate, or null for anything outside the geographic range. */
export function normalizePinCoordinate(
  value: { latitude: unknown; longitude: unknown } | null | undefined,
): PinCoordinate | null {
  if (!value) return null;
  const { latitude, longitude } = value;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude: round(latitude), longitude: round(longitude) };
}

export type CoordinateInputResult =
  | { ok: true; value: PinCoordinate }
  | { ok: false; latitudeError: string | null; longitudeError: string | null };

function parseAxis(text: string, limit: number, name: string): number | string {
  const trimmed = text.trim();
  if (trimmed === '') return `Enter a ${name}.`;
  if (!NUMBER_RE.test(trimmed))
    return `Enter the ${name} as a decimal number, for example 27.3314.`;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || Math.abs(value) > limit)
    return `The ${name} must be between -${limit} and ${limit}.`;
  return value;
}

/** Validates typed coordinates (the failure-safe manual fallback). */
export function parseCoordinateInput(
  latitudeText: string,
  longitudeText: string,
): CoordinateInputResult {
  const latitude = parseAxis(latitudeText, 90, 'latitude');
  const longitude = parseAxis(longitudeText, 180, 'longitude');
  if (typeof latitude === 'number' && typeof longitude === 'number') {
    return { ok: true, value: normalizePinCoordinate({ latitude, longitude }) as PinCoordinate };
  }
  return {
    ok: false,
    latitudeError: typeof latitude === 'string' ? latitude : null,
    longitudeError: typeof longitude === 'string' ? longitude : null,
  };
}

export type NudgeDirection = 'north' | 'south' | 'east' | 'west';

/** Moves the pin one step; latitude is clamped to the poles and longitude wraps at ±180. */
export function nudgePinCoordinate(
  value: PinCoordinate,
  direction: NudgeDirection,
  step = PIN_NUDGE_DEGREES,
): PinCoordinate {
  let { latitude, longitude } = value;
  if (direction === 'north') latitude = Math.min(90, latitude + step);
  if (direction === 'south') latitude = Math.max(-90, latitude - step);
  if (direction === 'east') longitude += step;
  if (direction === 'west') longitude -= step;
  if (longitude > 180) longitude -= 360;
  if (longitude < -180) longitude += 360;
  return normalizePinCoordinate({ latitude, longitude }) as PinCoordinate;
}

export function formatPinCoordinate(value: number): string {
  return value.toFixed(6).replace(/\.?0+$/, '');
}
