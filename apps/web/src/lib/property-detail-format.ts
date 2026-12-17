// Property-detail formatting (T-27). The platform-neutral helpers live in the shared module
// (`apps/property-detail.ts`, also used by native T-27M) and are re-exported unchanged here.
import { prefersReducedMotion } from './map/map-config';

export {
  describeFreshness,
  formatCurfew,
  localityText,
  orderGalleryPhotos,
  rentText,
  summarizeProperty,
  type GalleryPhoto,
  type PropertyFreshness,
  type PropertySummary,
} from '../../../property-detail';

/** Scrolls to an in-page section, respecting reduced-motion preferences. */
export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth';
}
