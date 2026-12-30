import { describe, expect, it } from 'vitest';
import { buildPreferenceSearchPath } from './preference-search';
import type { OwnProfileData } from './profile-api';

const EMPTY: OwnProfileData = {
  full_name: 'Test Student',
  phone: null,
  avatar_url: null,
  gender: null,
  preferred_budget_min: null,
  preferred_budget_max: null,
  preferred_areas: [],
  institution_id: null,
};

describe('buildPreferenceSearchPath', () => {
  it('searches everything when nothing is saved', () => {
    expect(buildPreferenceSearchPath(EMPTY)).toBe('/search');
  });

  it.each([
    ['female', '/search?gender_policy=girls'],
    ['male', '/search?gender_policy=boys'],
    ['non_binary', '/search'],
    ['prefer_not_to_say', '/search'],
  ] as const)('maps %s to %s', (gender, path) => {
    expect(buildPreferenceSearchPath({ ...EMPTY, gender })).toBe(path);
  });
});
