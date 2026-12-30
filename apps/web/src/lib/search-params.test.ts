import { describe, expect, it } from 'vitest';
import { buildSearchPath, parseSearchUrlParams, serializeSearchUrlParams } from './search-params';

const LOC_ID = '11111111-1111-4111-8111-111111111111';
const INST_ID = '22222222-2222-4222-8222-222222222222';
const AMENITY_1 = '33333333-3333-4333-8333-333333333333';
const AMENITY_2 = '44444444-4444-4444-8444-444444444444';

describe('search-params URL parsing and serialization', () => {
  it('round-trips all supported filters and repeated amenities deterministically', () => {
    const serialized = serializeSearchUrlParams({
      location_id: LOC_ID,
      location_query: '  Tadong   Road  ',
      institution_id: INST_ID,
      min_rent: 4000,
      max_rent: 9500,
      sharing_type: 'double',
      gender_policy: 'girls',
      amenities: [AMENITY_1, AMENITY_2, AMENITY_1],
      available_only: true,
      verified_only: true,
      sort: 'distance',
      page: 2,
    });

    expect(serialized.getAll('amenities')).toEqual([AMENITY_1, AMENITY_2]);
    expect(serialized.get('location_query')).toBe('Tadong Road');
    expect(serialized.get('sort')).toBe('distance');
    expect(serialized.get('page')).toBe('2');

    const { params, invalidParamsRemoved } = parseSearchUrlParams(serialized);
    expect(invalidParamsRemoved).toBe(false);
    expect(params).toEqual({
      location_id: LOC_ID,
      location_query: 'Tadong Road',
      institution_id: INST_ID,
      min_rent: 4000,
      max_rent: 9500,
      sharing_type: 'double',
      gender_policy: 'girls',
      amenities: [AMENITY_1, AMENITY_2],
      available_only: true,
      verified_only: true,
      sort: 'distance',
      page: 2,
    });
  });

  it('normalizes invalid enums, malformed UUIDs, inverted rent bounds, and distance without institution', () => {
    const sp = new URLSearchParams(
      'location_id=not-a-uuid&min_rent=9000&max_rent=5000&sharing_type=penthouse&gender_policy=other&amenities=bad&sort=distance&page=999',
    );
    const { params, invalidParamsRemoved } = parseSearchUrlParams(sp);
    expect(invalidParamsRemoved).toBe(true);
    expect(params.location_id).toBeNull();
    expect(params.min_rent).toBe(9000);
    expect(params.max_rent).toBeNull();
    expect(params.sharing_type).toBeNull();
    expect(params.gender_policy).toBeNull();
    expect(params.amenities).toEqual([]);
    expect(params.sort).toBe('relevance');
    expect(params.page).toBe(1);
  });

  it('keeps several areas, and lets a single location replace them', () => {
    const sp = serializeSearchUrlParams({
      areas: ['Tadong', ' tadong ', '', '5th  Mile'],
      gender_policy: 'girls',
    });
    expect(sp.toString()).toBe('areas=Tadong&areas=5th+Mile&gender_policy=girls');
    const { params, invalidParamsRemoved } = parseSearchUrlParams(sp);
    expect(invalidParamsRemoved).toBe(false);
    expect(params.areas).toEqual(['Tadong', '5th Mile']);

    expect(buildSearchPath({ ...params, location_id: LOC_ID })).toBe(
      `/search?location_id=${LOC_ID}&gender_policy=girls`,
    );
    expect(buildSearchPath({ ...params, location_query: 'Ranipool' })).toBe(
      '/search?location_query=Ranipool&gender_policy=girls',
    );
  });

  it('omits default parameters in buildSearchPath', () => {
    expect(buildSearchPath({ sort: 'relevance', page: 1 })).toBe('/search');
    expect(buildSearchPath({ max_rent: 8000, sort: 'price_asc', page: 1 })).toBe(
      '/search?max_rent=8000&sort=price_asc',
    );
  });
});
