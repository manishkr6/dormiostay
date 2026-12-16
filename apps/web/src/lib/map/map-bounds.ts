// T-26 viewport bounds: the map's visible area (draft) versus the committed "Search this area"
// constraint. The pure bounds contract is shared with native (T-26M) in `apps/discovery-map.ts`.

/**
 * Whether GET /api/v1/properties accepts the owner-authorized T-26 `bbox` filter. The API
 * validates it with the same rules as `validateBounds` (422 `VALIDATION_ERROR` on field `bbox`)
 * and matches public coordinates only. Setting this to `false` is a client kill switch: the
 * map stays available, "Search this area" is hidden, and URL `bbox` values are ignored.
 */
export const VIEWPORT_SEARCH_API_SUPPORTED = true;

export {
  BBOX_COORDINATE_DECIMALS,
  boundsEqual,
  confirmsAppliedBbox,
  MAX_SEARCH_AREA_SPAN_DEGREES,
  normalizeViewportBounds,
  parseBbox,
  serializeBbox,
  validateBounds,
  wireBbox,
  type BoundsRejection,
  type BoundsValidation,
  type MapBounds,
} from '../../../../discovery-map';
