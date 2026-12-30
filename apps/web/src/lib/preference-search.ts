import type { OwnProfileData, ProfileGender } from './profile-api';
import type { GenderPolicy } from './properties-api';
import { buildSearchPath } from './search-params';

/** The stay type searched for each profile answer; the other answers do not narrow the search. */
export const GENDER_STAYS: Partial<Record<ProfileGender, { policy: GenderPolicy; label: string }>> =
  {
    female: { policy: 'girls', label: 'Girls' },
    male: { policy: 'boys', label: 'Boys' },
  };

/** Search link that applies the stay preferences saved in a profile. */
export function buildPreferenceSearchPath(profile: OwnProfileData): string {
  return buildSearchPath({
    min_rent: profile.preferred_budget_min,
    max_rent: profile.preferred_budget_max,
    gender_policy: (profile.gender && GENDER_STAYS[profile.gender]?.policy) ?? null,
    areas: profile.preferred_areas,
  });
}
