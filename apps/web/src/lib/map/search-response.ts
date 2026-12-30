// Structural validation of a `GET /api/v1/properties` response before the Web search page treats
// it as authoritative (T-26). It mirrors the backend `PublicPropertySearchResponse` schema
// (apps/api/app/schemas/property.py) and the T-24 paging contract (fixed page size, requested
// page echoed, a page never extends past `total`). Enumerated values are checked as
// strings only, and nullable or defaulted fields accept null or absence, so additive API changes
// and legitimate nullable data are never rejected.
import {
  FIXED_PUBLIC_SEARCH_PAGE_SIZE,
  type PublicPropertySearchItem,
  type PublicPropertySearchResponse,
} from '../public-discovery-api';

type Rec = Record<string, unknown>;

const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';
const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const nullable =
  <T>(check: (v: unknown) => v is T) =>
  (v: unknown): boolean =>
    v === null || check(v);
/** Fields with a backend default may be omitted by an older API as well as null. */
const optionalNullable =
  <T>(check: (v: unknown) => v is T) =>
  (v: unknown): boolean =>
    v === undefined || v === null || check(v);
const isFiniteIn = (limit: number) => (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limit;
const isBoolean = (v: unknown): v is boolean => typeof v === 'boolean';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function isLocation(v: unknown): boolean {
  return (
    isRecord(v) &&
    isId(v.location_id) &&
    isString(v.location_name) &&
    isString(v.public_address_text) &&
    isFiniteIn(90)(v.public_latitude) &&
    isFiniteIn(180)(v.public_longitude) &&
    nullable(isString)(v.landmark) &&
    isBoolean(v.is_exact_location)
  );
}

function isCoverImage(v: unknown): boolean {
  return isRecord(v) && isString(v.url) && isString(v.alt_text);
}

function isAmenity(v: unknown): boolean {
  return isRecord(v) && isId(v.id) && isString(v.name) && nullable(isString)(v.icon);
}

function isSharingPrice(v: unknown): boolean {
  return isRecord(v) && isString(v.sharing_type) && isCount(v.monthly_rent);
}

/** A renderable public search card (list row, map marker and preview). */
export function isPublicPropertySearchItem(v: unknown): v is PublicPropertySearchItem {
  return (
    isRecord(v) &&
    isId(v.id) &&
    isString(v.name) &&
    isString(v.slug) &&
    isId(v.category_id) &&
    isString(v.category_name) &&
    nullable(isString)(v.gender_policy) &&
    isString(v.verification_status) &&
    nullable(isString)(v.published_at) &&
    isString(v.updated_at) &&
    nullable(isString)(v.last_availability_update_at) &&
    (v.starting_monthly_rent === null ||
      (typeof v.starting_monthly_rent === 'number' && Number.isInteger(v.starting_monthly_rent))) &&
    isCount(v.matching_available_beds) &&
    isCount(v.total_available_beds) &&
    Array.isArray(v.sharing_types) &&
    v.sharing_types.every(isString) &&
    (v.sharing_prices === undefined ||
      (Array.isArray(v.sharing_prices) && v.sharing_prices.every(isSharingPrice))) &&
    (v.location === null || isLocation(v.location)) &&
    (v.cover_image === null || isCoverImage(v.cover_image)) &&
    (v.images === undefined || (Array.isArray(v.images) && v.images.every(isCoverImage))) &&
    Array.isArray(v.amenities) &&
    v.amenities.every(isAmenity) &&
    optionalNullable(isNumber)(v.distance_km) &&
    optionalNullable(isBoolean)(v.distance_is_approximate) &&
    optionalNullable(isString)(v.distance_label)
  );
}

/**
 * True only for a well-formed response to a request for `requestedPage`: valid cards, a
 * nonnegative integer total, the requested page, the fixed page size and consistent paging.
 * (`applied_bbox` confirmation for area requests is checked separately, with its own error.)
 */
export function isValidSearchResponse(
  value: unknown,
  requestedPage: number,
): value is PublicPropertySearchResponse {
  if (!isRecord(value) || !Array.isArray(value.items)) return false;
  const { items, total, page, page_size: pageSize } = value;
  if (!isCount(total) || page !== requestedPage || pageSize !== FIXED_PUBLIC_SEARCH_PAGE_SIZE) {
    return false;
  }
  if (items.length > pageSize || !items.every(isPublicPropertySearchItem)) return false;
  if (new Set(items.map((item) => item.id)).size !== items.length) return false;
  // A returned page never extends past the reported total. An empty page (including one beyond
  // the last) is valid with any total.
  return items.length === 0 || (requestedPage - 1) * pageSize + items.length <= total;
}
