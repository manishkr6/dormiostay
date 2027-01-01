// Pure public-discovery rules shared by the native client and Web parity tests. They mirror the
// accepted T-24/T-25 contract: GET /api/v1/properties with a fixed server page size of 12.
// No platform APIs (no URLSearchParams, DOM or React Native) so every client can import it.

export type SharingType = 'single' | 'double' | 'triple' | 'four';
export type GenderPolicy = 'boys' | 'girls' | 'coed';
export type PropertyVerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected';
export type PropertySearchSort = 'relevance' | 'price_asc' | 'price_desc' | 'recent' | 'distance';

export const FIXED_PUBLIC_SEARCH_PAGE_SIZE = 12;
export const MAX_PUBLIC_SEARCH_PAGE = 500;
export const MAX_SEARCH_AMENITIES = 20;
export const MAX_RENT_VALUE = 2_147_483_647;
export const MAX_LOCATION_QUERY_LENGTH = 120;

export const SHARING_TYPES: readonly SharingType[] = ['single', 'double', 'triple', 'four'];
export const GENDER_POLICIES: readonly GenderPolicy[] = ['boys', 'girls', 'coed'];
export const SEARCH_SORTS: readonly PropertySearchSort[] = [
  'relevance',
  'price_asc',
  'price_desc',
  'recent',
  'distance',
];

export interface PublicPropertySearchLocation {
  location_id: string;
  location_name: string;
  public_address_text: string;
  public_latitude: number;
  public_longitude: number;
  landmark: string | null;
  is_exact_location: boolean;
}

export interface PublicPropertySearchItem {
  id: string;
  name: string;
  slug: string;
  category_id: string;
  category_name: string;
  gender_policy: GenderPolicy | null;
  verification_status: PropertyVerificationStatus | string;
  published_at: string | null;
  updated_at: string;
  last_availability_update_at: string | null;
  starting_monthly_rent: number | null;
  matching_available_beds: number | null;
  total_available_beds: number | null;
  sharing_types: SharingType[];
  sharing_prices?: { sharing_type: SharingType; monthly_rent: number }[] | undefined;
  location: PublicPropertySearchLocation | null;
  cover_image: { url: string; alt_text: string } | null;
  images?: { url: string; alt_text: string }[] | undefined;
  amenities: { id: string; name: string; icon: string | null }[];
  distance_km: number | null;
  distance_is_approximate: boolean | null;
  distance_label: string | null;
}

export interface PublicPropertySearchResponse {
  items: PublicPropertySearchItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface PublicPropertySearchParams {
  location_id?: string | null;
  location_query?: string | null;
  institution_id?: string | null;
  min_rent?: number | null;
  max_rent?: number | null;
  sharing_type?: SharingType | null;
  gender_policy?: GenderPolicy | null;
  amenities?: readonly string[];
  available_only?: boolean;
  verified_only?: boolean;
  sort?: PropertySearchSort;
  page?: number;
}

export interface NormalizedSearchParams {
  location_id: string | null;
  location_query: string | null;
  institution_id: string | null;
  min_rent: number | null;
  max_rent: number | null;
  sharing_type: SharingType | null;
  gender_policy: GenderPolicy | null;
  amenities: string[];
  available_only: boolean;
  verified_only: boolean;
  sort: PropertySearchSort;
  page: number;
}

/** Same normalisation as Web `normalizeSearchParams` (apps/web/src/lib/public-discovery-api.ts). */
export function normalizeSearchParams(params: PublicPropertySearchParams): NormalizedSearchParams {
  const institutionId = params.institution_id || null;
  const sort: PropertySearchSort =
    params.sort === 'distance' && !institutionId ? 'relevance' : (params.sort ?? 'relevance');
  const trimmedQuery = params.location_query?.trim().replace(/\s+/g, ' ') || null;
  return {
    location_id: params.location_id || null,
    location_query: trimmedQuery ? trimmedQuery.slice(0, MAX_LOCATION_QUERY_LENGTH) : null,
    institution_id: institutionId,
    min_rent: typeof params.min_rent === 'number' && params.min_rent >= 0 ? params.min_rent : null,
    max_rent: typeof params.max_rent === 'number' && params.max_rent >= 0 ? params.max_rent : null,
    sharing_type: params.sharing_type ?? null,
    gender_policy: params.gender_policy ?? null,
    amenities: Array.from(new Set(params.amenities ?? [])).slice(0, MAX_SEARCH_AMENITIES),
    available_only: Boolean(params.available_only),
    verified_only: Boolean(params.verified_only),
    sort,
    page:
      typeof params.page === 'number' && params.page >= 1
        ? Math.min(params.page, MAX_PUBLIC_SEARCH_PAGE)
        : 1,
  };
}

/**
 * Replaces unpaired UTF-16 surrogates with U+FFFD, exactly as WebIDL USVString conversion does
 * for URLSearchParams. Needed because the 120-unit location_query truncation may split a pair,
 * and encodeURIComponent throws URIError on a lone surrogate.
 */
export function toWellFormedString(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const unit = value.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += value.charAt(i) + value.charAt(i + 1);
        i += 1;
      } else out += '\uFFFD';
    } else if (unit >= 0xdc00 && unit <= 0xdfff) out += '\uFFFD';
    else out += value.charAt(i);
  }
  return out;
}

// application/x-www-form-urlencoded, byte-identical to URLSearchParams#toString.
function formEncode(value: string): string {
  return encodeURIComponent(toWellFormedString(value))
    .replace(/%20/g, '+')
    .replace(/[!'()~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** Same query string as Web `buildPropertySearchQueryString`; never sends `page_size`. */
export function buildPropertySearchQueryString(params: PublicPropertySearchParams): string {
  const n = normalizeSearchParams(params);
  const pairs: [string, string][] = [];
  if (n.location_id) pairs.push(['location_id', n.location_id]);
  if (n.location_query) pairs.push(['location_query', n.location_query]);
  if (n.institution_id) pairs.push(['institution_id', n.institution_id]);
  if (n.min_rent !== null) pairs.push(['min_rent', String(n.min_rent)]);
  if (n.max_rent !== null) pairs.push(['max_rent', String(n.max_rent)]);
  if (n.sharing_type) pairs.push(['sharing_type', n.sharing_type]);
  if (n.gender_policy) pairs.push(['gender_policy', n.gender_policy]);
  for (const amenityId of n.amenities) pairs.push(['amenities', amenityId]);
  if (n.available_only) pairs.push(['available_only', 'true']);
  if (n.verified_only) pairs.push(['verified_only', 'true']);
  pairs.push(['sort', n.sort]);
  pairs.push(['page', String(n.page)]);
  return pairs.map(([k, v]) => `${formEncode(k)}=${formEncode(v)}`).join('&');
}

export interface DistanceSortCampus {
  id: string;
  latitude: number | null;
  longitude: number | null;
}

export type DistanceSortSupport = 'supported' | 'unsupported' | 'unknown';

/**
 * Whether the API can sort by distance for this campus: `unknown` until the campus catalog has
 * loaded, so callers can defer a Distance request instead of sending one the API may refuse.
 */
export function distanceSortSupport(
  institutionId: string | null,
  campuses: readonly DistanceSortCampus[] | undefined,
): DistanceSortSupport {
  if (!institutionId) return 'unsupported';
  if (!campuses) return 'unknown';
  const campus = campuses.find((row) => row.id === institutionId);
  return campus && campus.latitude !== null && campus.longitude !== null
    ? 'supported'
    : 'unsupported';
}

/**
 * Keeps Distance only when it is (or may still turn out to be) supported; a known-unsupported
 * or missing campus falls back to relevance. Returns the same object when nothing changes.
 */
export function reconcileDistanceSort(
  params: NormalizedSearchParams,
  campuses: readonly DistanceSortCampus[] | undefined,
): NormalizedSearchParams {
  return params.sort === 'distance' &&
    distanceSortSupport(params.institution_id, campuses) === 'unsupported'
    ? { ...params, sort: 'relevance' }
    : params;
}

// ---- Route parameters (native Expo Router params mirror the Web /search URL keys) ----

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type RawParam = string | string[] | undefined;
export type SearchRouteParams = Record<string, string>;

function first(raw: RawParam): string | null {
  if (raw === undefined) return null;
  return Array.isArray(raw) ? (raw[0] ?? null) : raw;
}

function parseUuid(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

function parseInteger(raw: string | null, min: number, max: number): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
}

export interface ParsedSearchRouteParams {
  params: NormalizedSearchParams;
  invalidParamsRemoved: boolean;
}

/**
 * Parses route/deep-link params with the same rules as Web `parseSearchUrlParams`: invalid
 * values are dropped (and reported), max_rent below min_rent is dropped, distance sort needs an
 * institution. Repeated `amenities` may arrive as an array or a comma-joined string.
 */
export function parseSearchRouteParams(
  raw: Readonly<Record<string, RawParam>>,
): ParsedSearchRouteParams {
  let invalid = false;
  const uuidParam = (key: string) => {
    const value = first(raw[key]);
    const parsed = parseUuid(value);
    if (value !== null && parsed === null) invalid = true;
    return parsed;
  };
  const locationId = uuidParam('location_id');
  const institutionId = uuidParam('institution_id');

  const rawMin = first(raw.min_rent);
  const minRent = parseInteger(rawMin, 0, MAX_RENT_VALUE);
  if (rawMin !== null && minRent === null) invalid = true;
  const rawMax = first(raw.max_rent);
  let maxRent = parseInteger(rawMax, 0, MAX_RENT_VALUE);
  if (rawMax !== null && maxRent === null) invalid = true;
  if (minRent !== null && maxRent !== null && maxRent < minRent) {
    maxRent = null;
    invalid = true;
  }

  const rawSharing = first(raw.sharing_type);
  const sharing = SHARING_TYPES.find((s) => s === rawSharing) ?? null;
  if (rawSharing !== null && sharing === null) invalid = true;
  const rawGender = first(raw.gender_policy);
  const gender = GENDER_POLICIES.find((g) => g === rawGender) ?? null;
  if (rawGender !== null && gender === null) invalid = true;

  const amenityValues = (
    raw.amenities === undefined
      ? []
      : Array.isArray(raw.amenities)
        ? raw.amenities
        : [raw.amenities]
  ).flatMap((v) => v.split(','));
  const amenities: string[] = [];
  for (const value of amenityValues) {
    const parsed = parseUuid(value);
    if (parsed) {
      if (!amenities.includes(parsed) && amenities.length < MAX_SEARCH_AMENITIES)
        amenities.push(parsed);
    } else if (value.trim() !== '') invalid = true;
  }

  const rawSort = first(raw.sort);
  let sort: PropertySearchSort = 'relevance';
  if (rawSort !== null) {
    const found = SEARCH_SORTS.find((s) => s === rawSort);
    if (found) sort = found;
    else invalid = true;
  }
  if (sort === 'distance' && !institutionId) {
    sort = 'relevance';
    invalid = true;
  }

  const params = normalizeSearchParams({
    location_id: locationId,
    location_query: first(raw.location_query),
    institution_id: institutionId,
    min_rent: minRent,
    max_rent: maxRent,
    sharing_type: sharing,
    gender_policy: gender,
    amenities,
    available_only: first(raw.available_only) === 'true',
    verified_only: first(raw.verified_only) === 'true',
    sort,
    page: 1,
  });
  return { params, invalidParamsRemoved: invalid };
}

/** Route params for committed filters. Pagination is list state, so `page` is never included. */
export function toSearchRouteParams(params: PublicPropertySearchParams): SearchRouteParams {
  const n = normalizeSearchParams(params);
  const out: SearchRouteParams = {};
  if (n.location_id) out.location_id = n.location_id;
  // Route URLs are encoded too, so a truncation-split surrogate must not reach them.
  if (n.location_query) out.location_query = toWellFormedString(n.location_query);
  if (n.institution_id) out.institution_id = n.institution_id;
  if (n.min_rent !== null) out.min_rent = String(n.min_rent);
  if (n.max_rent !== null) out.max_rent = String(n.max_rent);
  if (n.sharing_type) out.sharing_type = n.sharing_type;
  if (n.gender_policy) out.gender_policy = n.gender_policy;
  if (n.amenities.length > 0) out.amenities = n.amenities.join(',');
  if (n.available_only) out.available_only = 'true';
  if (n.verified_only) out.verified_only = 'true';
  if (n.sort !== 'relevance') out.sort = n.sort;
  return out;
}

// ---- Draft validation for the native filter sheet ----

export interface RentValidation {
  minRent: number | null;
  maxRent: number | null;
  minError: string | null;
  maxError: string | null;
}

function parseRentInput(text: string): { value: number | null; error: string | null } {
  const trimmed = text.trim();
  if (trimmed === '') return { value: null, error: null };
  if (!/^\d+$/.test(trimmed))
    return { value: null, error: 'Enter whole rupees using digits only.' };
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value > MAX_RENT_VALUE)
    return { value: null, error: 'Enter a smaller amount.' };
  return { value, error: null };
}

/** Inclusive rent range validation. Max below min is contradictory and blocks Apply. */
export function validateRentInputs(minText: string, maxText: string): RentValidation {
  const min = parseRentInput(minText);
  const max = parseRentInput(maxText);
  let maxError = max.error;
  if (!min.error && !max.error && min.value !== null && max.value !== null && max.value < min.value)
    maxError = 'Maximum rent must be at least the minimum rent.';
  return { minRent: min.value, maxRent: max.value, minError: min.error, maxError };
}

// ---- Result presentation rules (identical to the accepted Web T-25 card) ----

/** Rent, sharing type and available-only filters restrict which rooms count as matching. */
export function hasActiveRoomFilters(params: PublicPropertySearchParams): boolean {
  const n = normalizeSearchParams(params);
  return n.min_rent !== null || n.max_rent !== null || n.sharing_type !== null || n.available_only;
}

function isKnownBedCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function bedsLabel(count: number, matching: boolean) {
  return `${count} ${matching ? 'matching ' : ''}${count === 1 ? 'bed' : 'beds'} left`;
}

export interface AvailabilityBadge {
  label: string;
  tone: 'success' | 'warning';
}

/**
 * Accepted T-25 availability rules: known zero total is "Currently full" (checked first); with
 * room filters, an unknown matching count shows no badge; unknown counts are never zero.
 */
export function describeAvailability(
  item: Pick<PublicPropertySearchItem, 'matching_available_beds' | 'total_available_beds'>,
  roomFiltersActive: boolean,
): AvailabilityBadge | null {
  const total = item.total_available_beds;
  const matching = item.matching_available_beds;
  if (isKnownBedCount(total) && total === 0) return { label: 'Currently full', tone: 'warning' };
  if (roomFiltersActive) {
    if (!isKnownBedCount(matching)) return null;
    return matching > 0
      ? { label: bedsLabel(matching, true), tone: 'success' }
      : { label: 'No matching beds available', tone: 'warning' };
  }
  if (isKnownBedCount(total)) return { label: bedsLabel(total, false), tone: 'success' };
  return null;
}

export function formatGenderLabel(policy: GenderPolicy | null | undefined): string | null {
  if (policy === 'boys') return 'Boys';
  if (policy === 'girls') return 'Girls';
  if (policy === 'coed') return 'Co-ed';
  return null;
}

export function formatSharingLabel(sharing: SharingType): string {
  return { single: 'Single', double: 'Double', triple: 'Triple', four: 'Four sharing' }[sharing];
}

export function formatUpdatedAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return 'Recently updated';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Recently updated';
  const diffHours = Math.floor(Math.max(0, now - ts) / 3_600_000);
  if (diffHours < 1) return 'Updated just now';
  if (diffHours < 24) return `Updated ${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Updated 1 day ago';
  if (diffDays < 30) return `Updated ${diffDays} days ago`;
  const diffMonths = Math.floor(diffDays / 30);
  return diffMonths === 1 ? 'Updated 1 month ago' : `Updated ${diffMonths} months ago`;
}

/** Straight-line distance text, only when the API computed one for a selected institution. */
export function formatDistance(
  item: Pick<
    PublicPropertySearchItem,
    'distance_km' | 'distance_label' | 'distance_is_approximate'
  >,
): string | null {
  if (typeof item.distance_km !== 'number' || !Number.isFinite(item.distance_km)) return null;
  // The API label is already qualified ("… km from <campus> (straight-line, approximate)").
  if (item.distance_label) return item.distance_label;
  return `${item.distance_km.toFixed(1)} km, straight-line${
    item.distance_is_approximate ? ' (approximate)' : ''
  }`;
}

export const SORT_LABELS: Record<PropertySearchSort, string> = {
  relevance: 'Most Relevant',
  price_asc: 'Price: Low to High',
  price_desc: 'Price: High to Low',
  recent: 'Recently Updated',
  distance: 'Distance (Nearest to Campus)',
};

/** Merges server pages in order, keeping the first occurrence of each property id. */
export function mergeResultPages(
  pages: readonly Pick<PublicPropertySearchResponse, 'items'>[],
): PublicPropertySearchItem[] {
  const seen = new Set<string>();
  const items: PublicPropertySearchItem[] = [];
  for (const page of pages) {
    for (const item of page.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
  }
  return items;
}

/** Next server page, or undefined when the reported total is exhausted. */
export function nextResultPage(
  last: Pick<PublicPropertySearchResponse, 'page' | 'page_size' | 'total'>,
): number | undefined {
  const size = last.page_size > 0 ? last.page_size : FIXED_PUBLIC_SEARCH_PAGE_SIZE;
  return last.page * size < last.total && last.page < MAX_PUBLIC_SEARCH_PAGE
    ? last.page + 1
    : undefined;
}
