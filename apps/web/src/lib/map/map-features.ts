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
