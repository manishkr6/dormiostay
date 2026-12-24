import { ApiError } from './api-client';
import { apiClient } from './client';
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

const MAX_CACHE_ENTRIES = 50;
const autocompleteCache = new Map<string, GeoAutocompleteResponse>();

export function clearGeoAutocompleteCache(scopePrefix?: string): void {
  if (!scopePrefix) {
    autocompleteCache.clear();
    return;
  }
  for (const key of autocompleteCache.keys()) {
    if (key.startsWith(`${scopePrefix}:`)) {
      autocompleteCache.delete(key);
    }
  }
}

export async function autocompleteGeo(
  text: string,
  accountScope: string,
  bearer?: string,
  signal?: AbortSignal,
): Promise<GeoAutocompleteResponse> {
  const normalized = text.trim();
  if (normalized.length < 3) {
    return { suggestions: [], cached: false };
  }

  const cacheKey = `${accountScope}:${normalized.toLowerCase()}`;
  const cached = autocompleteCache.get(cacheKey);
  if (cached) {
    autocompleteCache.delete(cacheKey);
    autocompleteCache.set(cacheKey, cached);
    return cached;
  }

  const qs = new URLSearchParams({ text: normalized });
  const response = await apiClient<GeoAutocompleteResponse>(`/geo/autocomplete?${qs.toString()}`, {
    ...(bearer ? { bearer } : {}),
    ...(signal ? { signal } : {}),
  });

  if (autocompleteCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = autocompleteCache.keys().next().value;
    if (oldest !== undefined) autocompleteCache.delete(oldest);
  }
  autocompleteCache.set(cacheKey, response);
  return response;
}

/**
 * The address at a position, or null when there is none. Our API asks the provider, so the app
 * never contacts it. Five decimals are about one metre.
 */
export async function reverseGeocode(
  latitude: number,
  longitude: number,
  bearer: string,
  signal?: AbortSignal,
): Promise<GeoSuggestion | null> {
  const params = new URLSearchParams({ lat: latitude.toFixed(5), lon: longitude.toFixed(5) });
  const ask = () =>
    apiClient<{ result: GeoSuggestion | null }>(`/geo/reverse?${params.toString()}`, {
      bearer,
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
    if (err.status === 429 || err.code === 'RATE_LIMITED' || err.code === 'GEO_QUOTA_EXCEEDED') {
      return 'Address search is temporarily busy. Enter your address manually and place the map pin.';
    }
    if (
      err.status === 503 ||
      err.status === 504 ||
      err.code === 'GEO_UNAVAILABLE' ||
      err.code === 'GEO_TIMEOUT'
    ) {
      return 'Address lookup is temporarily unavailable. Enter your address manually and place the map pin.';
    }
    return err.message;
  }
  return 'Address search is unavailable right now. Enter your address manually and place the map pin.';
}

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function validCentre(loc: PublicLocation): boolean {
  return (
    loc.latitude !== null &&
    loc.longitude !== null &&
    Number.isFinite(loc.latitude) &&
    Number.isFinite(loc.longitude) &&
    !(loc.latitude === 0 && loc.longitude === 0)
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

export function assessSupportedArea(params: {
  latitude: number | null;
  longitude: number | null;
  selectedLocation: PublicLocation | null;
  activeLocations: PublicLocation[];
  configuredRadiusKm?: number | null | undefined;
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
    return {
      status: 'unverified_boundary',
      message: 'Place the map pin so coverage can be checked.',
    };
  }

  const radiusKm =
    configuredRadiusKm !== undefined
      ? configuredRadiusKm
      : (() => {
          const raw = process.env.EXPO_PUBLIC_SUPPORTED_AREA_RADIUS_KM;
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
    message:
      'Service-area radius is not configured for client-side verification; you can still save your draft and verify the pin on the map.',
  };
}
