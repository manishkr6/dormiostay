// T-26 map features. Built only from the public search projection
// (`item.location.public_latitude` / `public_longitude`), never from private or owner data.
// The platform-independent helpers are shared with native (T-26M) in `apps/discovery-map.ts`.
import {
  projectPublicMapPoints as projectSharedMapPoints,
  type MapProjection as SharedMapProjection,
  type MapPropertyPoint as SharedMapPropertyPoint,
} from '../../../../discovery-map';
import type { PublicPropertySearchItem } from '../public-discovery-api';

export {
  coordinateKey,
  groupMarkers,
  markerAccessibleLabel,
  markerPriceLabel,
  type MapMarkerGroup,
  type ScreenPoint,
} from '../../../../discovery-map';

export type MapPropertyPoint = SharedMapPropertyPoint<PublicPropertySearchItem>;
export type MapProjection = SharedMapProjection<PublicPropertySearchItem>;

/** Projects search items onto map points; invalid or missing public coordinates get no marker. */
export function projectPublicMapPoints(items: readonly PublicPropertySearchItem[]): MapProjection {
  return projectSharedMapPoints(items);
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
