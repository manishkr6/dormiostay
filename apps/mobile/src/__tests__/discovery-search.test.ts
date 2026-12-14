import {
  buildPropertySearchQueryString,
  describeAvailability,
  FIXED_PUBLIC_SEARCH_PAGE_SIZE,
  formatDistance,
  hasActiveRoomFilters,
  mergeResultPages,
  nextResultPage,
  normalizeSearchParams,
  parseSearchRouteParams,
  reconcileDistanceSort,
  toSearchRouteParams,
  validateRentInputs,
  type PublicPropertySearchItem,
} from '../../../discovery-search';

const LOC = '6b34e2c7-ea08-4b8b-9c09-8086cfea4edd';
const INST = 'b138d8f0-e5bc-46a8-a46a-37529daba78d';
const AM1 = '59daf4c5-643d-482a-93fd-0cd05ea2d17a';
const AM2 = 'b642c8e1-b894-45d2-9744-906c1142cc53';

const item = (id: string) => ({ id }) as PublicPropertySearchItem;

describe('shared discovery search contract', () => {
  it('builds the Web query string, never sending page_size', () => {
    expect(buildPropertySearchQueryString({})).toBe('sort=relevance&page=1');
    const qs = buildPropertySearchQueryString({
      location_id: LOC,
      location_query: '  Tadong   (5th mile)!  ',
      institution_id: INST,
      min_rent: 0,
      max_rent: 8000,
      sharing_type: 'double',
      gender_policy: 'coed',
      amenities: [AM1, AM2, AM1],
      available_only: true,
      verified_only: true,
      sort: 'distance',
      page: 3,
    });
    expect(qs).toBe(
      `location_id=${LOC}&location_query=Tadong+%285th+mile%29%21&institution_id=${INST}` +
        `&min_rent=0&max_rent=8000&sharing_type=double&gender_policy=coed` +
        `&amenities=${AM1}&amenities=${AM2}&available_only=true&verified_only=true` +
        `&sort=distance&page=3`,
    );
    expect(qs).not.toContain('page_size');
    // Identical to URLSearchParams serialisation (the Web builder).
    const web = new URLSearchParams();
    web.append('location_query', 'Tadong (5th mile)!');
    expect(buildPropertySearchQueryString({ location_query: 'Tadong (5th mile)!' })).toContain(
      web.toString(),
    );
  });

  it('drops distance sort without a campus and clamps the page', () => {
    expect(normalizeSearchParams({ sort: 'distance' }).sort).toBe('relevance');
    expect(normalizeSearchParams({ sort: 'distance', institution_id: INST }).sort).toBe('distance');
    expect(normalizeSearchParams({ page: 9999 }).page).toBe(500);
    expect(normalizeSearchParams({ page: 0 }).page).toBe(1);
    expect(normalizeSearchParams({ location_query: 'x'.repeat(200) }).location_query).toHaveLength(
      120,
    );
  });

  it('parses deep-link params with Web rules and reports removed values', () => {
    const ok = parseSearchRouteParams({
      location_id: LOC,
      max_rent: '8000',
      amenities: `${AM1},${AM2}`,
      verified_only: 'true',
      page: '7',
    });
    expect(ok.invalidParamsRemoved).toBe(false);
    expect(ok.params).toMatchObject({
      location_id: LOC,
      max_rent: 8000,
      amenities: [AM1, AM2],
      verified_only: true,
      page: 1,
    });
    expect(parseSearchRouteParams({ amenities: [AM1, AM2] }).params.amenities).toEqual([AM1, AM2]);

    const bad = parseSearchRouteParams({
      location_id: 'not-a-uuid',
      min_rent: '9000',
      max_rent: '100',
      sharing_type: 'quad',
      gender_policy: 'co-living',
      sort: 'distance',
    });
    expect(bad.invalidParamsRemoved).toBe(true);
    expect(bad.params).toMatchObject({
      location_id: null,
      min_rent: 9000,
      max_rent: null,
      sharing_type: null,
      gender_policy: null,
      sort: 'relevance',
    });
  });

  it('round-trips committed filters through route params without page', () => {
    const filters = normalizeSearchParams({
      institution_id: INST,
      sort: 'distance',
      amenities: [AM1],
      available_only: true,
      page: 4,
    });
    const route = toSearchRouteParams(filters);
    expect(route).not.toHaveProperty('page');
    expect(parseSearchRouteParams(route).params).toEqual({ ...filters, page: 1 });
  });

  it('validates inclusive rent drafts', () => {
    expect(validateRentInputs('', '')).toEqual({
      minRent: null,
      maxRent: null,
      minError: null,
      maxError: null,
    });
    expect(validateRentInputs('5000', '5000')).toMatchObject({ minRent: 5000, maxRent: 5000 });
    expect(validateRentInputs('5,000', '').minError).toBe('Enter whole rupees using digits only.');
    expect(validateRentInputs('', '99999999999').maxError).toBe('Enter a smaller amount.');
    expect(validateRentInputs('9000', '8000').maxError).toBe(
      'Maximum rent must be at least the minimum rent.',
    );
  });

  it('applies the accepted T-25 availability rules', () => {
    const beds = (matching: number | null, total: number | null) => ({
      matching_available_beds: matching,
      total_available_beds: total,
    });
    expect(describeAvailability(beds(3, 0), true)?.label).toBe('Currently full');
    expect(describeAvailability(beds(null, 0), false)?.label).toBe('Currently full');
    expect(describeAvailability(beds(null, 5), true)).toBeNull();
    expect(describeAvailability(beds(0, 5), true)?.label).toBe('No matching beds available');
    expect(describeAvailability(beds(1, 5), true)?.label).toBe('1 matching bed left');
    expect(describeAvailability(beds(2, 5), true)?.label).toBe('2 matching beds left');
    expect(describeAvailability(beds(0, 1), false)?.label).toBe('1 bed left');
    expect(describeAvailability(beds(null, null), false)).toBeNull();
    expect(describeAvailability(beds(null, null), true)).toBeNull();
  });

  it('treats only rent, sharing and available-only as room filters', () => {
    expect(hasActiveRoomFilters({ gender_policy: 'girls', verified_only: true })).toBe(false);
    expect(hasActiveRoomFilters({ max_rent: 0 })).toBe(true);
    expect(hasActiveRoomFilters({ sharing_type: 'single' })).toBe(true);
    expect(hasActiveRoomFilters({ available_only: true })).toBe(true);
  });

  it('labels distance as straight-line and only when the API computed it', () => {
    expect(
      formatDistance({ distance_km: null, distance_label: null, distance_is_approximate: null }),
    ).toBeNull();
    expect(
      formatDistance({ distance_km: 1.24, distance_label: null, distance_is_approximate: true }),
    ).toBe('1.2 km, straight-line (approximate)');
    // The API label is shown as given, never qualified twice.
    const label = '28.9 km from Sikkim Govt College (straight-line, approximate)';
    expect(
      formatDistance({ distance_km: 28.9, distance_label: label, distance_is_approximate: true }),
    ).toBe(label);
  });

  it('merges pages without duplicates and stops at the reported total', () => {
    expect(
      mergeResultPages([{ items: [item('a'), item('b')] }, { items: [item('b'), item('c')] }]).map(
        (i) => i.id,
      ),
    ).toEqual(['a', 'b', 'c']);
    const size = FIXED_PUBLIC_SEARCH_PAGE_SIZE;
    expect(nextResultPage({ page: 1, page_size: size, total: 13 })).toBe(2);
    expect(nextResultPage({ page: 2, page_size: size, total: 13 })).toBeUndefined();
    expect(nextResultPage({ page: 1, page_size: size, total: 12 })).toBeUndefined();
    expect(nextResultPage({ page: 500, page_size: size, total: 100000 })).toBeUndefined();
  });
});

describe('Unicode-safe location_query serialisation (Astra T-25M)', () => {
  const PIN = '\u{1F4CD}';
  const sent = (raw: string) =>
    new URLSearchParams(buildPropertySearchQueryString({ location_query: raw })).get(
      'location_query',
    );

  it('does not throw for 119 ASCII characters followed by a pin emoji', () => {
    const raw = `${'a'.repeat(119)}${PIN}`;
    expect(() => buildPropertySearchQueryString({ location_query: raw })).not.toThrow();
    expect(sent(raw)).toBe(`${'a'.repeat(119)}�`);
    expect(() => toSearchRouteParams({ location_query: raw })).not.toThrow();
    expect(toSearchRouteParams({ location_query: raw }).location_query).toBe(`${'a'.repeat(119)}�`);
  });

  it('keeps complete emoji that fit within 120 units', () => {
    expect(sent(`${'a'.repeat(118)}${PIN}`)).toBe(`${'a'.repeat(118)}${PIN}`);
  });

  it('replaces unpaired high and low surrogates with U+FFFD, like URLSearchParams', () => {
    for (const raw of ['x\uD83Dy', 'x\uDCCDy', '\uDCCD\uD83D', 'x\uDCCD\uDCCDy']) {
      const native = buildPropertySearchQueryString({ location_query: raw });
      const web = new URLSearchParams({ location_query: raw, sort: 'relevance', page: '1' });
      expect(native).toBe(web.toString());
    }
  });

  it('leaves ASCII and supported Unicode names unchanged', () => {
    expect(sent('MG Marg')).toBe('MG Marg');
    expect(sent('São Tadong · गंगटोक')).toBe('São Tadong · गंगटोक');
  });
});

describe('reconcileDistanceSort', () => {
  const withCoords = { id: INST, latitude: 27.3, longitude: 88.6 };
  const noCoords = { id: AM1, latitude: null, longitude: 88.6 };
  const distance = (institution_id: string | null) =>
    normalizeSearchParams({ institution_id, sort: 'distance' });

  it('keeps distance for a campus with coordinates and while the catalog is unknown', () => {
    expect(reconcileDistanceSort(distance(INST), [withCoords]).sort).toBe('distance');
    expect(reconcileDistanceSort(distance(INST), undefined).sort).toBe('distance');
  });

  it('falls back to relevance for a campus without coordinates, unknown campus or no campus', () => {
    expect(reconcileDistanceSort(distance(AM1), [withCoords, noCoords]).sort).toBe('relevance');
    expect(reconcileDistanceSort(distance(AM2), [withCoords]).sort).toBe('relevance');
    expect(reconcileDistanceSort(distance(null), [withCoords]).sort).toBe('relevance');
  });

  it('leaves other sorts untouched', () => {
    const p = normalizeSearchParams({ institution_id: AM1, sort: 'price_asc' });
    expect(reconcileDistanceSort(p, [noCoords])).toBe(p);
  });
});
