import type { PublicPropertySearchItem } from './public-discovery-api';

/**
 * Straight-line distance text for the Web search card and map preview (T-25 display format).
 * The rendering boundary for the three defaulted distance fields: an older API may omit them, so
 * omitted, null, non-finite or mistyped distances show nothing, exactly like null. A valid zero
 * stays displayable. Only an API-computed distance is ever shown; nothing is inferred. A label
 * that already says "straight-line" is shown as is.
 */
export function formatStraightLineDistance(
  item: Partial<
    Pick<PublicPropertySearchItem, 'distance_km' | 'distance_label' | 'distance_is_approximate'>
  >,
): string | null {
  const km: unknown = item.distance_km;
  if (typeof km !== 'number' || !Number.isFinite(km)) return null;
  const label: unknown = item.distance_label;
  const text = typeof label === 'string' && label.trim() !== '' ? label : `${km.toFixed(1)} km`;
  // The API's full label ("1.4 km from X (straight-line, approximate)") already states the
  // straight-line meaning and approximation; repeating it would duplicate the wording.
  if (/straight-line/i.test(text)) return text;
  return `${text}, straight-line${item.distance_is_approximate === true ? ' (approximate)' : ''}`;
}
