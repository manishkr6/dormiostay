import { haversineDistanceKm } from './geo-api';
import type { PublicLocation } from './master-data-api';

/** Beyond this the host is not near a locality we list, so its distance suggests nothing. */
export const MAX_LOCALITY_DISTANCE_KM = 25;
/** An address may still name a listed locality from a little further away, but not elsewhere. */
const MAX_NAMED_DISTANCE_KM = 40;
/** Within this distance of a neighbourhood, the host is in it rather than just in the city. */
const NEIGHBOURHOOD_KM = 1.5;
const CITY_HEAD_START_KM = 1;

const normalize = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** Kilometres to a locality, or null when an Admin has not given it coordinates. */
function distanceTo(latitude: number, longitude: number, location: PublicLocation): number | null {
  const { latitude: lat, longitude: lon } = location;
  return lat !== null && lon !== null && Number.isFinite(lat) && Number.isFinite(lon)
    ? haversineDistanceKm(latitude, longitude, lat, lon)
    : null;
}

/** The locality that a position belongs to, by distance. */
export function nearestLocality(
  latitude: number,
  longitude: number,
  locations: readonly PublicLocation[],
): PublicLocation | null {
  const near = locations.flatMap((location) => {
    const km = distanceTo(latitude, longitude, location);
    return km !== null && km <= MAX_LOCALITY_DISTANCE_KM ? [{ location, km }] : [];
  });
  // A city and its central neighbourhood are almost the same point. Away from the centre the city
  // is the honest answer, whichever of the two happens to be a few metres closer.
  const score = ({ location, km }: (typeof near)[number]) =>
    location.type === 'city' ? Math.max(km - CITY_HEAD_START_KM, NEIGHBOURHOOD_KM) : km;
  near.sort((a, b) => score(a) - score(b));
  return near[0]?.location ?? null;
}

/** The localities that an address found at this position could name. */
export const localitiesInReach = (
  latitude: number,
  longitude: number,
  locations: readonly PublicLocation[],
): PublicLocation[] =>
  locations.filter(
    (location) => (distanceTo(latitude, longitude, location) ?? 0) <= MAX_NAMED_DISTANCE_KM,
  );

/** The first of these names that is exactly the name or an alias of a listed locality. */
export function localityNamed(
  names: readonly (string | null)[],
  locations: readonly PublicLocation[],
): PublicLocation | null {
  for (const name of names) {
    const wanted = normalize(name ?? '');
    if (!wanted) continue;
    const found =
      locations.find((location) => normalize(location.name) === wanted) ??
      locations.find((location) => location.aliases.some((alias) => normalize(alias) === wanted));
    if (found) return found;
  }
  return null;
}
