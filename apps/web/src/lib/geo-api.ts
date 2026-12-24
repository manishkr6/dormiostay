import { apiClient, ApiError } from './api-client';
import type { PublicLocation } from './master-data-api';

export interface GeoSuggestion {
  attribution: string | null;
  formatted: string;
  address_line1: string | null;
  suburb: string | null;
  city: string | null;
  lat: number;
  lon: number;
  place_id: string | null;
  country_code: string | null;
}

export interface GeoAutocompleteResponse {
  suggestions: GeoSuggestion[];
  cached: boolean;
}

export interface SupportedAreaAssessment {
  status: 'inside' | 'outside' | 'unverified_boundary';
  message: string | null;
}

const sessionGeoCache = new Map<string, GeoAutocompleteResponse>();

export function clearGeoAutocompleteCache(): void {
  sessionGeoCache.clear();
}

export async function autocompleteGeo(
  text: string,
  accountScope: string,
  signal?: AbortSignal,
): Promise<GeoAutocompleteResponse> {
  const cleaned = text.trim();
  const cacheKey = `${accountScope}:${cleaned.toLowerCase()}`;
  const cached = sessionGeoCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const params = new URLSearchParams({ text: cleaned });
  const response = await apiClient<GeoAutocompleteResponse>(
    `/geo/autocomplete?${params.toString()}`,
    signal ? { signal } : {},
  );
  if (!signal?.aborted) sessionGeoCache.set(cacheKey, response);
  return response;
}

/**
 * The address at a position, or null when there is none. Our API asks the provider, so the browser
 * never contacts it. Five decimals are about one metre.
 */
export async function reverseGeocode(
  latitude: number,
  longitude: number,
  signal?: AbortSignal,
): Promise<GeoSuggestion | null> {
  const params = new URLSearchParams({ lat: latitude.toFixed(5), lon: longitude.toFixed(5) });
  const ask = () =>
    apiClient<{ result: GeoSuggestion | null }>(`/geo/reverse?${params.toString()}`, {
      timeoutMs: 10_000,
      ...(signal ? { signal } : {}),
    });
  // The provider leaves some requests hanging and answers the next one at once.
  const { result } = await ask().catch((error: unknown) => {
    if (error instanceof ApiError && error.code === 'GEO_TIMEOUT' && !signal?.aborted) return ask();
    throw error;
  });
  return result;
}

export function formatGeoFallbackMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'GEO_UNAVAILABLE') {
      return 'Address search is currently unavailable. You can enter the address and place the pin manually.';
    }
    if (err.code === 'GEO_QUOTA_EXCEEDED' || err.code === 'RATE_LIMITED') {
      return 'Address search limit reached. Please enter the address and coordinates manually.';
    }
    if (err.code === 'GEO_TIMEOUT') {
      return 'Address search timed out. Please try again or enter the address manually.';
    }
    return err.message;
  }
  return 'Address search could not be reached. Please enter the address and coordinates manually.';
}

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const EARTH_RADIUS_KM = 6371.0088;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function validCentre(loc: PublicLocation): boolean {
  return (
    (loc.type === 'city' || loc.type === 'neighbourhood') &&
    loc.latitude !== null &&
    Number.isFinite(loc.latitude) &&
    Math.abs(loc.latitude) <= 90 &&
    loc.longitude !== null &&
    Number.isFinite(loc.longitude) &&
    Math.abs(loc.longitude) <= 180
  );
}

function resolveConfiguredCentre(
  selectedLocation: PublicLocation | null,
  activeLocations: PublicLocation[],
  latitude: number,
  longitude: number,
): PublicLocation | null {
  const byId = new Map(activeLocations.map((loc) => [loc.id, loc]));
  const visited = new Set<string>();
  let cursor = selectedLocation ? byId.get(selectedLocation.id) : undefined;
  let localCentre: PublicLocation | null = null;
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    if (validCentre(cursor)) {
      if (cursor.type === 'city') return cursor;
      localCentre ??= cursor;
    }
    cursor = cursor.parent_id ? byId.get(cursor.parent_id) : undefined;
  }

  if (selectedLocation) return localCentre;
  let nearest: PublicLocation | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const loc of activeLocations) {
    if (loc.latitude === null || loc.longitude === null) continue;
    if (!validCentre(loc)) continue;
    const dist = haversineDistanceKm(latitude, longitude, loc.latitude, loc.longitude);
    if (dist < bestDist) {
      bestDist = dist;
      nearest = loc;
    }
  }
  return nearest;
}

/** Evaluate the current pin against the configured catalog centre and inclusive radius. */
export function assessSupportedArea(params: {
  latitude: number | null;
  longitude: number | null;
  selectedLocation: PublicLocation | null;
  activeLocations: PublicLocation[];
  selectedSuggestion: GeoSuggestion | null;
  configuredRadiusKm?: number | null;
}): SupportedAreaAssessment {
  const { latitude, longitude, selectedLocation, activeLocations, configuredRadiusKm } = params;

  if (
    latitude === null ||
    longitude === null ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return { status: 'unverified_boundary', message: null };
  }

  const radiusKm =
    configuredRadiusKm !== undefined
      ? configuredRadiusKm
      : (() => {
          const raw = import.meta.env.VITE_SUPPORTED_AREA_RADIUS_KM;
          if (!raw) return null;
          const parsed = Number(raw);
          return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
        })();

  const centre = resolveConfiguredCentre(selectedLocation, activeLocations, latitude, longitude);

  if (
    radiusKm !== null &&
    Number.isFinite(radiusKm) &&
    radiusKm > 0 &&
    centre &&
    centre.latitude !== null &&
    centre.longitude !== null
  ) {
    const distKm = haversineDistanceKm(latitude, longitude, centre.latitude, centre.longitude);
    if (distKm > radiusKm) {
      return {
        status: 'outside',
        message: `This pin is ${distKm.toFixed(1)} km (straight-line) from ${centre.name}, outside the configured ${radiusKm} km service radius. You can still save your draft.`,
      };
    }
    return { status: 'inside', message: null };
  }

  return {
    status: 'unverified_boundary',
    message: null,
  };
}
