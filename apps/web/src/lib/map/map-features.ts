// T-26 map features. Built only from the public search projection
// (`item.location.public_latitude` / `public_longitude`), never from private or owner data.
import { formatRupees } from '../properties-api';
import type { PublicPropertySearchItem } from '../public-discovery-api';

export interface MapPropertyPoint {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  /** True only when the API marks the public coordinates as the exact permitted location. */
  isExactLocation: boolean;
  startingMonthlyRent: number | null;
  item: PublicPropertySearchItem;
}

export interface MapProjection {
  points: MapPropertyPoint[];
  /** Listings that stay in the list but receive no marker (no valid public coordinates). */
  unmappedIds: string[];
}

function isCoordinate(value: unknown, limit: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
}

/** Projects search items onto map points; invalid or missing public coordinates get no marker. */
export function projectPublicMapPoints(items: readonly PublicPropertySearchItem[]): MapProjection {
  const points: MapPropertyPoint[] = [];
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
  return rent === null ? 'Rent on request' : formatRupees(rent);
}

export function markerAccessibleLabel(point: MapPropertyPoint): string {
  const price =
    point.startingMonthlyRent === null
      ? 'rent on request'
      : `from ${formatRupees(point.startingMonthlyRent)} per month`;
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

export interface MapCoverage {
  /** Listings on the loaded page that have markers. */
  mapped: number;
  /** Listings on the loaded page without valid public coordinates. */
  unmapped: number;
  /** Server total for the committed search. */
  total: number;
  page: number;
  totalPages: number;
}

/** Honest description of marker coverage: markers represent the current result page only. */
export function describeMapCoverage(coverage: MapCoverage): string {
  const { mapped, unmapped, total, page, totalPages } = coverage;
  if (total === 0) return 'No matching stays to show on the map.';
  const stays = (n: number) => `${n} ${n === 1 ? 'stay' : 'stays'}`;
  const scope =
    totalPages > 1
      ? `Map shows ${stays(mapped)} from page ${page} of ${totalPages} (${stays(total)} match in total).`
      : `Map shows ${stays(mapped)} of ${stays(total)} matching.`;
  return unmapped > 0
    ? `${scope} ${unmapped} without a public map location ${unmapped === 1 ? 'is' : 'are'} listed only.`
    : scope;
}
