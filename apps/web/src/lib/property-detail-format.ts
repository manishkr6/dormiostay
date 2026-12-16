// T-27 property details: display-only derivations shared by the page and its sections. Every
// value is computed from the public details response; nothing is inferred or invented.
import { describeAvailability, formatUpdatedAgo } from '../../../discovery-search';
import { prefersReducedMotion } from './map/map-config';
import { formatRupees } from './properties-api';
import type { PublicPropertyDetail, PublicPropertyDetailImage } from './property-detail-api';

export interface GalleryPhoto {
  id: string;
  url: string;
  alt: string;
}

/** Cover photo first, then the Owner's display order; inactive photos never reach the client. */
export function orderGalleryPhotos(
  images: readonly PublicPropertyDetailImage[],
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

export interface PropertySummary {
  minRent: number | null;
  maxRent: number | null;
  availableBeds: number;
  totalBeds: number;
  roomCount: number;
  availability: { label: string; tone: 'success' | 'warning' } | null;
  freshness: PropertyFreshness;
}

/**
 * What the "last updated" stamp is based on: the Owner's availability confirmation, the
 * listing's own edit time when no availability confirmation exists, or neither.
 */
export type PropertyFreshness =
  | { kind: 'availability'; text: string }
  | { kind: 'listing'; text: string }
  | { kind: 'unknown'; text: string };

// The API's timestamp form: an ISO-8601 date-time with seconds, optional fractional seconds and a
// UTC designator or offset (for example 2026-12-15T10:20:30.123456Z or …+05:30).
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
function strictApiTimestamp(value: string | null | undefined): string | null {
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
  detail: Pick<PublicPropertyDetail, 'last_availability_update_at' | 'updated_at'>,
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

export function summarizeProperty(detail: PublicPropertyDetail, now = Date.now()): PropertySummary {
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
    ? formatRupees(summary.minRent)
    : `${formatRupees(summary.minRent)} – ${formatRupees(summary.maxRent)}`;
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

export function localityText(detail: PublicPropertyDetail): string | null {
  const address = detail.location?.public_address_text?.trim() ?? '';
  const area = detail.location?.location_name?.trim() ?? '';
  // Avoid "MG Marg, Gangtok, Gangtok" when the public address already names the locality.
  if (!area || address.toLowerCase().includes(area.toLowerCase())) return address || null;
  return address ? `${address}, ${area}` : area;
}

/** Scrolls to an in-page section, respecting reduced-motion preferences. */
export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth';
}
