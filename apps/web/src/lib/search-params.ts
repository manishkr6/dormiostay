import type { GenderPolicy, SharingType } from './properties-api';
import { parseBbox, serializeBbox, type MapBounds } from './map/map-bounds';
import {
  normalizeSearchParams,
  type PropertySearchSort,
  type PublicPropertySearchParams,
} from './public-discovery-api';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VALID_SHARING = new Set<SharingType>(['single', 'double', 'triple', 'four']);
const VALID_GENDER = new Set<GenderPolicy>(['boys', 'girls', 'coed']);
const VALID_SORT = new Set<PropertySearchSort>([
  'relevance',
  'price_asc',
  'price_desc',
  'recent',
  'distance',
]);

function parseOptionalUuid(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

function parseOptionalInt(raw: string | null, min: number, max: number): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < min || n > max) return null;
  return n;
}

export interface ParsedSearchParamsResult {
  params: ReturnType<typeof normalizeSearchParams>;
  invalidParamsRemoved: boolean;
}

export function parseSearchUrlParams(sp: URLSearchParams): ParsedSearchParamsResult {
  let invalidParamsRemoved = false;

  const rawLocId = sp.get('location_id');
  const locationId = parseOptionalUuid(rawLocId);
  if (rawLocId !== null && locationId === null) invalidParamsRemoved = true;

  const rawInstId = sp.get('institution_id');
  const institutionId = parseOptionalUuid(rawInstId);
  if (rawInstId !== null && institutionId === null) invalidParamsRemoved = true;

  const rawMinRent = sp.get('min_rent');
  const minRent = parseOptionalInt(rawMinRent, 0, 2_147_483_647);
  if (rawMinRent !== null && minRent === null) invalidParamsRemoved = true;

  const rawMaxRent = sp.get('max_rent');
  let maxRent = parseOptionalInt(rawMaxRent, 0, 2_147_483_647);
  if (rawMaxRent !== null && maxRent === null) invalidParamsRemoved = true;
  if (minRent !== null && maxRent !== null && maxRent < minRent) {
    maxRent = null;
    invalidParamsRemoved = true;
  }

  const rawSharing = sp.get('sharing_type');
  const sharingType =
    rawSharing && VALID_SHARING.has(rawSharing as SharingType) ? (rawSharing as SharingType) : null;
  if (rawSharing !== null && sharingType === null) invalidParamsRemoved = true;

  const rawGender = sp.get('gender_policy');
  const genderPolicy =
    rawGender && VALID_GENDER.has(rawGender as GenderPolicy) ? (rawGender as GenderPolicy) : null;
  if (rawGender !== null && genderPolicy === null) invalidParamsRemoved = true;

  const rawAmenities = sp.getAll('amenities');
  const amenities: string[] = [];
  for (const item of rawAmenities) {
    const parsed = parseOptionalUuid(item);
    if (parsed) {
      if (!amenities.includes(parsed) && amenities.length < 20) amenities.push(parsed);
    } else if (item.trim() !== '') {
      invalidParamsRemoved = true;
    }
  }

  const rawSort = sp.get('sort');
  let sort: PropertySearchSort = 'relevance';
  if (rawSort !== null) {
    if (VALID_SORT.has(rawSort as PropertySearchSort)) {
      sort = rawSort as PropertySearchSort;
    } else {
      invalidParamsRemoved = true;
    }
  }
  if (sort === 'distance' && !institutionId) {
    sort = 'relevance';
    invalidParamsRemoved = true;
  }

  const rawPage = sp.get('page');
  const parsedPage = parseOptionalInt(rawPage, 1, 500);
  if (rawPage !== null && parsedPage === null) invalidParamsRemoved = true;

  const locationQuery = sp.get('location_query');

  const params = normalizeSearchParams({
    location_id: locationId,
    location_query: locationQuery,
    areas: sp.getAll('areas'),
    institution_id: institutionId,
    min_rent: minRent,
    max_rent: maxRent,
    sharing_type: sharingType,
    gender_policy: genderPolicy,
    amenities,
    available_only: sp.get('available_only') === 'true',
    verified_only: sp.get('verified_only') === 'true',
    sort,
    page: parsedPage ?? 1,
  });

  return { params, invalidParamsRemoved };
}

/**
 * T-26 committed map area (`bbox=west,south,east,north`), kept separate from the shared T-24
 * filter contract and represented explicitly:
 * - `absent`: no area constraint;
 * - `valid`: a validated area, written back in canonical form;
 * - `rejected`: a URL area that failed validation. It is preserved verbatim through every
 *   unrelated URL change and blocks searching, so malformed bounds never read as "no bounds".
 *   Only "Remove map area" (or "Clear all") or a valid user-selected viewport replaces it;
 * - `ignored`: area search is switched off client-side (kill switch); reported, never applied.
 */
export type SearchAreaState =
  | { kind: 'absent' }
  | { kind: 'valid'; bounds: MapBounds }
  | { kind: 'rejected'; raw: string }
  | { kind: 'ignored' };

export const NO_SEARCH_AREA: SearchAreaState = { kind: 'absent' };

export function searchAreaFromBounds(bounds: MapBounds | null): SearchAreaState {
  return bounds ? { kind: 'valid', bounds } : NO_SEARCH_AREA;
}

export function parseSearchAreaParam(
  sp: URLSearchParams,
  viewportSearchSupported: boolean,
): SearchAreaState {
  const raw = sp.get('bbox');
  if (raw === null) return NO_SEARCH_AREA;
  if (!viewportSearchSupported) return { kind: 'ignored' };
  const bounds = parseBbox(raw);
  return bounds ? { kind: 'valid', bounds } : { kind: 'rejected', raw };
}

export function serializeSearchUrlParams(
  params: PublicPropertySearchParams,
  area: SearchAreaState = NO_SEARCH_AREA,
): URLSearchParams {
  const n = normalizeSearchParams(params);
  const sp = new URLSearchParams();
  if (n.location_id) sp.set('location_id', n.location_id);
  if (n.location_query) sp.set('location_query', n.location_query);
  for (const area of n.areas ?? []) sp.append('areas', area);
  if (n.institution_id) sp.set('institution_id', n.institution_id);
  if (n.min_rent !== null) sp.set('min_rent', String(n.min_rent));
  if (n.max_rent !== null) sp.set('max_rent', String(n.max_rent));
  if (n.sharing_type) sp.set('sharing_type', n.sharing_type);
  if (n.gender_policy) sp.set('gender_policy', n.gender_policy);
  for (const id of n.amenities) {
    sp.append('amenities', id);
  }
  if (n.available_only) sp.set('available_only', 'true');
  if (n.verified_only) sp.set('verified_only', 'true');
  if (n.sort !== 'relevance') sp.set('sort', n.sort);
  if (area.kind === 'valid') sp.set('bbox', serializeBbox(area.bounds));
  else if (area.kind === 'rejected') sp.set('bbox', area.raw);
  if (n.page > 1) sp.set('page', String(n.page));
  return sp;
}

export function buildSearchPath(
  params: PublicPropertySearchParams,
  area: SearchAreaState = NO_SEARCH_AREA,
): string {
  const qs = serializeSearchUrlParams(params, area).toString();
  return qs ? `/search?${qs}` : '/search';
}
