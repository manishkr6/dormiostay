// T-27 property detail helpers: contract paths, display transforms and honest derivations.
import { describe, expect, it } from 'vitest';
import { ApiError } from './api-client';
import { getSafeReturnTo } from './auth-api';
import {
  cloudinaryDisplayUrl,
  isPropertyNotFound,
  normalizeInstitutionId,
  propertyDetailApiPath,
  propertyDetailPath,
  propertyPreviewPath,
  type PublicPropertyDetail,
} from './property-detail-api';
import {
  formatCurfew,
  localityText,
  orderGalleryPhotos,
  rentText,
  summarizeProperty,
  describeFreshness,
} from './property-detail-format';
import {
  foodPolicyLabel,
  genderPolicyLabel,
  smokingPolicyLabel,
  visitorPolicyLabel,
} from './property-policy-labels';

const INST = '33333333-3333-4333-8333-333333333333';

function detail(extra: Partial<PublicPropertyDetail> = {}): PublicPropertyDetail {
  return {
    id: 'p',
    name: 'Fixture',
    slug: 'fixture',
    category_id: 'c',
    description: null,
    gender_policy: null,
    food_policy: null,
    visitor_policy: null,
    curfew_time: null,
    smoking_policy: null,
    verification_status: 'unverified',
    published_at: null,
    last_availability_update_at: null,
    location: null,
    rooms: [],
    images: [],
    amenity_ids: [],
    ...extra,
  };
}

const room = (rent: number, available: number, total: number) => ({
  id: `r${rent}`,
  property_id: 'p',
  sharing_type: 'double' as const,
  description: null,
  monthly_rent: rent,
  security_deposit: rent * 2,
  additional_charges: null,
  total_beds: total,
  available_beds: available,
  is_active: true,
  created_at: '',
  updated_at: '',
});

describe('property detail API helpers', () => {
  it('builds encoded canonical client and API paths and forwards only UUID institutions', () => {
    expect(propertyDetailPath('a b/c')).toBe('/property/a%20b%2Fc');
    expect(propertyDetailPath('pg', { institutionId: INST.toUpperCase() })).toBe(
      `/property/pg?institution_id=${INST}`,
    );
    expect(propertyDetailPath('pg', { institutionId: 'not-a-uuid' })).toBe('/property/pg');
    expect(normalizeInstitutionId(' x ')).toBeNull();
    expect(propertyDetailApiPath('pg', { institutionId: INST, preview: true })).toBe(
      `/properties/pg?institution_id=${INST}&preview=true`,
    );
    expect(propertyDetailApiPath('pg')).toBe('/properties/pg');
  });

  it('keeps private preview links separate from public detail links (C5)', () => {
    expect(propertyPreviewPath('hill-view-pg')).toBe('/property/hill-view-pg?preview=true');
    expect(propertyPreviewPath('a b/c')).toBe('/property/a%20b%2Fc?preview=true');
    // A public link can never request a preview, even from a hostile slug or extra options.
    const hostile = propertyDetailPath('pg?preview=true', {
      institutionId: INST,
      preview: true,
    } as Parameters<typeof propertyDetailPath>[1]);
    expect(hostile).toBe(`/property/pg%3Fpreview%3Dtrue?institution_id=${INST}`);
    expect(new URL(hostile, 'https://x.test').searchParams.has('preview')).toBe(false);
  });

  it('treats only the API PROPERTY_NOT_FOUND answer as not found', () => {
    expect(isPropertyNotFound(new ApiError(404, 'PROPERTY_NOT_FOUND', 'x'))).toBe(true);
    expect(isPropertyNotFound(new ApiError(404, 'NOT_FOUND', 'x'))).toBe(false);
    expect(isPropertyNotFound(new ApiError(0, 'NETWORK_ERROR', 'x'))).toBe(false);
    expect(isPropertyNotFound(new Error('x'))).toBe(false);
  });

  it('adds Cloudinary display transformations only to untransformed Cloudinary URLs', () => {
    expect(
      cloudinaryDisplayUrl('https://res.cloudinary.com/demo/image/upload/v1/a/b.jpg', 800),
    ).toBe('https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_800/v1/a/b.jpg');
    const transformed = 'https://res.cloudinary.com/demo/image/upload/w_400/v1/a.jpg';
    expect(cloudinaryDisplayUrl(transformed, 800)).toBe(transformed);
    expect(cloudinaryDisplayUrl('http://res.cloudinary.com/demo/image/upload/v1/a.jpg', 800)).toBe(
      'http://res.cloudinary.com/demo/image/upload/v1/a.jpg',
    );
    expect(cloudinaryDisplayUrl('/dev/fixture.jpg', 800)).toBe('/dev/fixture.jpg');
    expect(cloudinaryDisplayUrl('https://example.com/image/upload/a.jpg', 800)).toBe(
      'https://example.com/image/upload/a.jpg',
    );
  });

  it('accepts property pages as post-login destinations with their safe query only', () => {
    expect(getSafeReturnTo('/property/hill-view-pg')).toBe('/property/hill-view-pg');
    expect(getSafeReturnTo(`/property/hill-view-pg?institution_id=${INST}`)).toBe(
      `/property/hill-view-pg?institution_id=${INST}`,
    );
    expect(getSafeReturnTo('/property/Hill%2F..')).toBe('/');
    expect(getSafeReturnTo('/property/a#x')).toBe('/');
    expect(getSafeReturnTo('/property/a\\b')).toBe('/');
    expect(getSafeReturnTo('//evil.example/property/a')).toBe('/');
  });
});

describe('property detail display derivations', () => {
  it('labels freshness by its real source and never invents a date (C6)', () => {
    const now = Date.parse('2026-12-16T00:00:00Z');
    // 1. A genuine availability confirmation.
    expect(
      describeFreshness(
        { last_availability_update_at: '2026-12-15T12:00:00Z', updated_at: '2026-12-01T00:00:00Z' },
        now,
      ),
    ).toEqual({ kind: 'availability', text: 'Availability updated 12h ago' });
    // 2. No availability confirmation: the listing's edit time, labelled as such.
    expect(
      describeFreshness(
        { last_availability_update_at: null, updated_at: '2026-12-13T00:00:00Z' },
        now,
      ),
    ).toEqual({ kind: 'listing', text: 'Listing updated 3 days ago' });
    // 3. Neither (or only unparseable values): an honest missing-information state.
    for (const value of [
      { last_availability_update_at: null, updated_at: null },
      { last_availability_update_at: null },
      { last_availability_update_at: 'not-a-date', updated_at: 'also-not-a-date' },
    ]) {
      expect(describeFreshness(value, now)).toEqual({
        kind: 'unknown',
        text: 'Last update not available',
      });
    }
  });

  it('accepts only genuine calendar timestamps as freshness evidence (C6)', () => {
    const now = Date.parse('2026-12-16T00:00:00Z');
    const availability = (value: string | null) =>
      describeFreshness({ last_availability_update_at: value, updated_at: null }, now);
    // Valid ordinary and leap-day dates, fractional seconds and supported UTC offsets.
    for (const valid of [
      '2026-12-15T12:00:00Z',
      '2024-02-29T12:00:00Z',
      '2000-02-29T00:00:00Z',
      '2026-12-15T12:00:00.123456Z',
      '2026-12-15T12:00:00.5+00:00',
      '2026-12-15T17:30:00+05:30',
      '2026-12-15T06:30:00-05:30',
      '2026-12-15T23:59:59Z',
    ]) {
      expect(availability(valid).kind, valid).toBe('availability');
    }
    expect(availability('2026-12-15T17:30:00+05:30').text).toBe('Availability updated 12h ago');
    expect(availability('2026-12-15T12:00:00.123456Z').text).toBe('Availability updated 11h ago');
    // Impossible calendar dates, components and malformed values are never accepted (they
    // would otherwise roll over, e.g. 2026-02-30 → 2 March, and read as recent).
    for (const invalid of [
      '2026-02-30T12:00:00Z',
      '2026-02-29T12:00:00Z',
      '1900-02-29T12:00:00Z',
      '2026-04-31T12:00:00Z',
      '2026-06-31T12:00:00Z',
      '2026-13-01T00:00:00Z',
      '2026-00-10T00:00:00Z',
      '2026-12-00T00:00:00Z',
      '2026-12-32T00:00:00Z',
      '2026-12-15T24:00:00Z',
      '2026-12-15T12:60:00Z',
      '2026-12-15T12:00:60Z',
      '2026-12-15T12:00:00+24:00',
      '2026-12-15T12:00:00+05:60',
      '2026-12-15T12:00:00',
      '2026-12-15',
      '2026-12-15 12:00:00Z',
      ' 2026-12-15T12:00:00Z',
      '2026-1-5T12:00:00Z',
      'Tue, 15 Dec 2026 12:00:00 GMT',
      '1765800000000',
      '',
      'not-a-date',
    ]) {
      expect(availability(invalid), invalid).toEqual({
        kind: 'unknown',
        text: 'Last update not available',
      });
    }
    // An invalid availability timestamp falls back to a valid listing edit time, labelled as such.
    expect(
      describeFreshness(
        { last_availability_update_at: '2026-02-30T12:00:00Z', updated_at: '2026-12-13T00:00:00Z' },
        now,
      ),
    ).toEqual({ kind: 'listing', text: 'Listing updated 3 days ago' });
    // The original reproduction: never "Availability updated just now" for 30 February.
    expect(
      describeFreshness(
        { last_availability_update_at: '2026-02-30T12:00:00Z', updated_at: null },
        Date.parse('2026-03-02T12:30:00Z'),
      ),
    ).toEqual({ kind: 'unknown', text: 'Last update not available' });
    // Neither valid: the missing-information state.
    expect(
      describeFreshness(
        { last_availability_update_at: '2026-04-31T00:00:00Z', updated_at: '2026-02-30T00:00:00Z' },
        now,
      ),
    ).toEqual({ kind: 'unknown', text: 'Last update not available' });
  });

  it('summarises real rooms and prefers availability freshness over the update time', () => {
    const now = Date.parse('2026-12-16T00:00:00Z');
    const s = summarizeProperty(
      detail({
        rooms: [room(9000, 0, 2), room(6500, 3, 4)],
        last_availability_update_at: '2026-12-14T00:00:00Z',
        updated_at: '2026-11-01T00:00:00Z',
      }),
      now,
    );
    expect(s).toMatchObject({ minRent: 6500, maxRent: 9000, availableBeds: 3, totalBeds: 6 });
    expect(s.availability?.tone).toBe('success');
    expect(s.freshness).toEqual({ kind: 'availability', text: 'Availability updated 2 days ago' });
    expect(rentText(s)).toBe('₹6,500 – ₹9,000');

    const full = summarizeProperty(detail({ rooms: [room(5000, 0, 2)], updated_at: null }), now);
    expect(full.availability).toEqual({ label: 'Currently full', tone: 'warning' });
    expect(full.freshness).toEqual({ kind: 'unknown', text: 'Last update not available' });
    expect(rentText(full)).toBe('₹5,000');

    const empty = summarizeProperty(detail(), now);
    expect(empty.availability).toBeNull();
    expect(rentText(empty)).toBeNull();
  });

  it('formats curfews and localities without inventing values', () => {
    expect(formatCurfew('22:00:00')).toBe('10:00 PM');
    expect(formatCurfew('00:30')).toBe('12:30 AM');
    expect(formatCurfew('12:05:00')).toBe('12:05 PM');
    expect(formatCurfew('25:00')).toBeNull();
    expect(formatCurfew(null)).toBeNull();
    const loc = {
      location_id: 'l',
      public_address_text: 'MG Marg, Gangtok',
      public_latitude: 1,
      public_longitude: 1,
      landmark: null,
    };
    expect(localityText(detail({ location: { ...loc, location_name: 'Gangtok' } }))).toBe(
      'MG Marg, Gangtok',
    );
    expect(localityText(detail({ location: { ...loc, location_name: 'Tadong' } }))).toBe(
      'MG Marg, Gangtok, Tadong',
    );
    expect(localityText(detail())).toBeNull();
  });

  it('orders photos cover first without duplicating or inventing any', () => {
    const ordered = orderGalleryPhotos(
      [
        { id: 'b', url: 'b', alt_text: '', sort_order: 1, is_cover: false },
        { id: 'c', url: 'c', alt_text: 'C', sort_order: 2, is_cover: true },
        { id: 'a', url: 'a', alt_text: 'A', sort_order: 0, is_cover: false },
      ],
      'Fixture',
    );
    expect(ordered.map((p) => p.id)).toEqual(['c', 'a', 'b']);
    expect(ordered[2]!.alt).toBe('Fixture, photo 3');
  });

  it('maps every house-rule value to the wizard wording and unknown values to null', () => {
    expect(genderPolicyLabel('coed')).toBe('Co-ed / Mixed');
    expect(foodPolicyLabel('not_provided')).toBe('Not provided');
    expect(visitorPolicyLabel('restricted')).toBe('Restricted / prior approval');
    expect(smokingPolicyLabel('designated_area')).toBe('Designated area');
    expect(smokingPolicyLabel(null)).toBeNull();
    expect(genderPolicyLabel('unknown' as never)).toBeNull();
  });
});
