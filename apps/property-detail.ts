// Platform-neutral property-detail helpers shared by Web (T-27) and Native Mobile (T-27M). Pure
// functions and constants only: no DOM, React Native, network or storage access. Behaviour is
// moved unchanged from the accepted T-27 Web implementation; Web re-exports these names.
import { describeAvailability, formatUpdatedAgo, type GenderPolicy } from './discovery-search';
import { formatRupeeAmount } from './discovery-map';

export type FoodPolicy = 'included' | 'optional' | 'not_provided';
export type VisitorPolicy = 'allowed_daytime' | 'restricted' | 'not_allowed';
export type SmokingPolicy = 'allowed' | 'designated_area' | 'not_allowed';

/** The API's uniform answer for unknown, hidden, non-approved and unauthorized listings. */
export const PROPERTY_NOT_FOUND_CODE = 'PROPERTY_NOT_FOUND';

/**
 * Listing slugs as the API creates them: ASCII lowercase letters and digits with inner hyphens,
 * at most 120 characters (the T-27M native view-path exemption uses the same bound).
 */
export const PROPERTY_SLUG_MAX_LENGTH = 120;
const PROPERTY_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,118}[a-z0-9])?$/;

export function isValidPropertySlug(value: unknown): value is string {
  return typeof value === 'string' && PROPERTY_SLUG_RE.test(value);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Only a well-formed UUID is ever forwarded as an institution selection. */
export function normalizeInstitutionId(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return UUID_RE.test(trimmed) ? trimmed.toLowerCase() : null;
}

export interface PropertyDetailRequest {
  institutionId?: string | null | undefined;
  preview?: boolean | undefined;
}

/** API resource path for a listing's details (`preview` is a Web-only Owner/Admin option). */
export function propertyDetailApiPath(slug: string, request: PropertyDetailRequest = {}): string {
  const params = new URLSearchParams();
  const institutionId = normalizeInstitutionId(request.institutionId);
  if (institutionId) params.set('institution_id', institutionId);
  if (request.preview) params.set('preview', 'true');
  const qs = params.toString();
  return `/properties/${encodeURIComponent(slug)}${qs ? `?${qs}` : ''}`;
}

export interface GalleryPhoto {
  id: string;
  url: string;
  alt: string;
}

export interface GalleryImageInput {
  id: string;
  url: string;
  alt_text: string;
  sort_order: number;
  is_cover: boolean;
}

/** Cover photo first, then the Owner's display order; inactive photos never reach the client. */
export function orderGalleryPhotos(
  images: readonly GalleryImageInput[],
  propertyName: string,
): GalleryPhoto[] {
  const sorted = [...images].sort((a, b) => a.sort_order - b.sort_order);
  const coverIndex = sorted.findIndex((image) => image.is_cover);
  if (coverIndex > 0) sorted.unshift(...sorted.splice(coverIndex, 1));
  return sorted.map((image, index) => ({
    id: image.id,
    url: image.url,
    alt: image.alt_text?.trim() || `${propertyName}, photo ${index + 1}`,
  }));
}

/**
 * What the "last updated" stamp is based on: the Owner's availability confirmation, the
 * listing's own edit time when no availability confirmation exists, or neither.
 */
export type PropertyFreshness =
  | { kind: 'availability'; text: string }
  | { kind: 'listing'; text: string }
  | { kind: 'unknown'; text: string };

const API_TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|[+-](\d{2}):(\d{2}))$/;

function daysInMonth(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/**
 * The timestamp, only if it is a real calendar date and time in the API's format. `Date.parse`
 * alone would roll impossible dates over (2026-02-30 → 2 March) and present them as recent.
 */
export function strictApiTimestamp(value: string | null | undefined): string | null {
  const match = value ? API_TIMESTAMP_RE.exec(value) : null;
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const valid =
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month) &&
    hour <= 23 &&
    minute <= 59 &&
    second <= 59 &&
    (match[7] === undefined || (Number(match[7]) <= 23 && Number(match[8]) <= 59));
  return valid && !Number.isNaN(Date.parse(value as string)) ? (value as string) : null;
}

/** "Updated 2 days ago" → "updated 2 days ago", reusing the shared discovery wording. */
function updatedAgo(iso: string, now: number): string {
  return formatUpdatedAgo(iso, now).replace(/^Updated/, 'updated');
}

export function describeFreshness(
  detail: {
    last_availability_update_at: string | null;
    updated_at?: string | null | undefined;
  },
  now = Date.now(),
): PropertyFreshness {
  const availabilityIso = strictApiTimestamp(detail.last_availability_update_at);
  if (availabilityIso) {
    return { kind: 'availability', text: `Availability ${updatedAgo(availabilityIso, now)}` };
  }
  const listingIso = strictApiTimestamp(detail.updated_at);
  if (listingIso) return { kind: 'listing', text: `Listing ${updatedAgo(listingIso, now)}` };
  return { kind: 'unknown', text: 'Last update not available' };
}

export interface PropertySummary {
  minRent: number | null;
  maxRent: number | null;
  availableBeds: number;
  totalBeds: number;
  roomCount: number;
  availability: { label: string; tone: 'success' | 'warning' } | null;
  freshness: PropertyFreshness;
}

export interface SummaryInput {
  rooms: readonly { monthly_rent: number; available_beds: number; total_beds: number }[];
  last_availability_update_at: string | null;
  updated_at?: string | null | undefined;
}

export function summarizeProperty(detail: SummaryInput, now = Date.now()): PropertySummary {
  const rents = detail.rooms.map((room) => room.monthly_rent).filter(Number.isFinite);
  const availableBeds = detail.rooms.reduce(
    (sum, room) => sum + Math.max(0, room.available_beds),
    0,
  );
  const totalBeds = detail.rooms.reduce((sum, room) => sum + Math.max(0, room.total_beds), 0);
  const availability =
    detail.rooms.length === 0
      ? null
      : describeAvailability(
          { matching_available_beds: availableBeds, total_available_beds: availableBeds },
          false,
        );
  return {
    minRent: rents.length ? Math.min(...rents) : null,
    maxRent: rents.length ? Math.max(...rents) : null,
    availableBeds,
    totalBeds,
    roomCount: detail.rooms.length,
    availability: availability
      ? { label: availability.label, tone: availability.tone === 'warning' ? 'warning' : 'success' }
      : null,
    // Availability freshness first; the listing's own edit time, labelled as such, otherwise.
    freshness: describeFreshness(detail, now),
  };
}

export function rentText(summary: Pick<PropertySummary, 'minRent' | 'maxRent'>): string | null {
  if (summary.minRent === null || summary.maxRent === null) return null;
  return summary.minRent === summary.maxRent
    ? formatRupeeAmount(summary.minRent)
    : `${formatRupeeAmount(summary.minRent)} – ${formatRupeeAmount(summary.maxRent)}`;
}

/** "22:00:00" → "10:00 PM"; anything unparseable is treated as not specified. */
export function formatCurfew(value: string | null | undefined): string | null {
  const match = /^(\d{2}):(\d{2})/.exec(value ?? '');
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = match[2] as string;
  if (hours > 23 || Number(minutes) > 59) return null;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  return `${hours % 12 === 0 ? 12 : hours % 12}:${minutes} ${suffix}`;
}

export function localityText(detail: {
  location: { public_address_text: string; location_name?: string | null | undefined } | null;
}): string | null {
  const address = detail.location?.public_address_text?.trim() ?? '';
  const area = detail.location?.location_name?.trim() ?? '';
  // Avoid "MG Marg, Gangtok, Gangtok" when the public address already names the locality.
  if (!area || address.toLowerCase().includes(area.toLowerCase())) return address || null;
  return address ? `${address}, ${area}` : area;
}

// Single source for house-rule wording, shared by the Owner wizard (T-21), Web property details
// (T-27) and native property details (T-27M). Raw enum values are never shown to users.
export const GENDER_POLICY_OPTIONS: readonly { value: GenderPolicy; label: string }[] = [
  { value: 'boys', label: 'Boys only' },
  { value: 'girls', label: 'Girls only' },
  { value: 'coed', label: 'Co-ed / Mixed' },
];

export const FOOD_POLICY_OPTIONS: readonly { value: FoodPolicy; label: string }[] = [
  { value: 'included', label: 'Meals included' },
  { value: 'optional', label: 'Optional meal plan' },
  { value: 'not_provided', label: 'Not provided' },
];

export const VISITOR_POLICY_OPTIONS: readonly { value: VisitorPolicy; label: string }[] = [
  { value: 'allowed_daytime', label: 'Allowed (daytime)' },
  { value: 'restricted', label: 'Restricted / prior approval' },
  { value: 'not_allowed', label: 'Not allowed' },
];

export const SMOKING_POLICY_OPTIONS: readonly { value: SmokingPolicy; label: string }[] = [
  { value: 'not_allowed', label: 'Not allowed' },
  { value: 'designated_area', label: 'Designated area' },
  { value: 'allowed', label: 'Allowed' },
];

function labelFor<T extends string>(
  options: readonly { value: T; label: string }[],
  value: T | null | undefined,
): string | null {
  return options.find((option) => option.value === value)?.label ?? null;
}

export const genderPolicyLabel = (value: GenderPolicy | null | undefined) =>
  labelFor(GENDER_POLICY_OPTIONS, value);
export const foodPolicyLabel = (value: FoodPolicy | null | undefined) =>
  labelFor(FOOD_POLICY_OPTIONS, value);
export const visitorPolicyLabel = (value: VisitorPolicy | null | undefined) =>
  labelFor(VISITOR_POLICY_OPTIONS, value);
export const smokingPolicyLabel = (value: SmokingPolicy | null | undefined) =>
  labelFor(SMOKING_POLICY_OPTIONS, value);
