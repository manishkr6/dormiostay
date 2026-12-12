import { describe, expect, it } from 'vitest';
import { assessSupportedArea, haversineDistanceKm, type GeoSuggestion } from './geo-api';
import type { PublicLocation } from './master-data-api';

const TADONG_WITH_COORDS: PublicLocation = {
  id: '22222222-2222-4222-8222-222222222221',
  name: 'Tadong',
  type: 'neighbourhood',
  parent_id: null,
  latitude: 27.318,
  longitude: 88.602,
  aliases: ['Tadong Bazaar'],
  display_order: 1,
};

const TADONG_NO_COORDS: PublicLocation = {
  ...TADONG_WITH_COORDS,
  latitude: null,
  longitude: null,
};

const SUPPORTED_SUGGESTION: GeoSuggestion = {
  attribution: '© Geoapify',
  formatted: 'NH-10, Tadong, Gangtok, India',
  address_line1: 'NH-10',
  suburb: 'Tadong',
  city: 'Gangtok',
  lat: 27.3189,
  lon: 88.6024,
  place_id: 'p1',
  country_code: 'in',
};

const UNSUPPORTED_SUGGESTION: GeoSuggestion = {
  attribution: '© Geoapify',
  formatted: 'Connaught Place, New Delhi, India',
  address_line1: 'Connaught Place',
  suburb: 'Connaught Place',
  city: 'New Delhi',
  lat: 28.6315,
  lon: 77.2167,
  place_id: 'p2',
  country_code: 'in',
};

describe('assessSupportedArea (T-21)', () => {
  it('marks matching active location suggestion as inside', () => {
    const res = assessSupportedArea({
      latitude: 27.3189,
      longitude: 88.6024,
      selectedLocation: TADONG_WITH_COORDS,
      activeLocations: [TADONG_WITH_COORDS],
      selectedSuggestion: SUPPORTED_SUGGESTION,
      configuredRadiusKm: 15,
    });
    expect(res.status).toBe('inside');
    expect(res.message).toBeNull();
  });

  it('warns on unsupported city/suburb suggestion', () => {
    const res = assessSupportedArea({
      latitude: 28.6315,
      longitude: 77.2167,
      selectedLocation: TADONG_WITH_COORDS,
      activeLocations: [TADONG_WITH_COORDS],
      selectedSuggestion: UNSUPPORTED_SUGGESTION,
      configuredRadiusKm: 15,
    });
    expect(res.status).toBe('outside');
    expect(res.message).toMatch(/from Tadong/i);
  });

  it('warns when a manually moved pin is outside configured radius even if location is Tadong', () => {
    // selectedSuggestion is null when pin is manually moved or typed
    const res = assessSupportedArea({
      latitude: 28.6315,
      longitude: 77.2167,
      selectedLocation: TADONG_WITH_COORDS,
      activeLocations: [TADONG_WITH_COORDS],
      selectedSuggestion: null,
      configuredRadiusKm: 15,
    });
    expect(res.status).toBe('outside');
    expect(res.message).toMatch(/straight-line/i);
    expect(res.message).toMatch(/15 km/i);
  });

  it('treats exact boundary distance as inside and just outside as outside', () => {
    const boundary = haversineDistanceKm(27.328, 88.602, 27.318, 88.602);
    const inside = assessSupportedArea({
      latitude: 27.328,
      longitude: 88.602,
      selectedLocation: TADONG_WITH_COORDS,
      activeLocations: [TADONG_WITH_COORDS],
      selectedSuggestion: null,
      configuredRadiusKm: boundary,
    });
    expect(inside.status).toBe('inside');

    // ~1.11 km north of 27.318
    const outside = assessSupportedArea({
      latitude: 27.328,
      longitude: 88.602,
      selectedLocation: TADONG_WITH_COORDS,
      activeLocations: [TADONG_WITH_COORDS],
      selectedSuggestion: null,
      configuredRadiusKm: boundary - 0.000001,
    });
    expect(outside.status).toBe('outside');
  });

  it('reports unverified_boundary when location coordinates or radius configuration are missing', () => {
    const missingCoords = assessSupportedArea({
      latitude: 28.6315,
      longitude: 77.2167,
      selectedLocation: TADONG_NO_COORDS,
      activeLocations: [TADONG_NO_COORDS],
      selectedSuggestion: null,
      configuredRadiusKm: 15,
    });
    expect(missingCoords.status).toBe('unverified_boundary');

    const missingRadius = assessSupportedArea({
      latitude: 28.6315,
      longitude: 77.2167,
      selectedLocation: TADONG_WITH_COORDS,
      activeLocations: [TADONG_WITH_COORDS],
      selectedSuggestion: null,
      configuredRadiusKm: null,
    });
    expect(missingRadius.status).toBe('unverified_boundary');
  });

  it('keeps an explicitly selected area with missing coordinates unverified even near another centre', () => {
    const selected = { ...TADONG_NO_COORDS, id: 'other' };
    const input = {
      latitude: 27.318,
      longitude: 88.602,
      activeLocations: [TADONG_WITH_COORDS, selected],
      selectedLocation: selected,
      selectedSuggestion: SUPPORTED_SUGGESTION,
      configuredRadiusKm: 20,
    };
    expect(assessSupportedArea(input).status).toBe('unverified_boundary');
    expect(assessSupportedArea({ ...input, selectedLocation: null }).status).toBe('inside');
    expect(
      assessSupportedArea({ ...input, selectedLocation: null, configuredRadiusKm: Infinity })
        .status,
    ).toBe('unverified_boundary');
  });

  it('returns unverified_boundary for invalid or out-of-range coordinates', () => {
    expect(
      assessSupportedArea({
        latitude: 95,
        longitude: 88.6,
        selectedLocation: TADONG_WITH_COORDS,
        activeLocations: [TADONG_WITH_COORDS],
        selectedSuggestion: null,
        configuredRadiusKm: 15,
      }).status,
    ).toBe('unverified_boundary');

    expect(
      assessSupportedArea({
        latitude: Number.NaN,
        longitude: -190,
        selectedLocation: TADONG_WITH_COORDS,
        activeLocations: [TADONG_WITH_COORDS],
        selectedSuggestion: null,
        configuredRadiusKm: 15,
      }).status,
    ).toBe('unverified_boundary');
  });

  it('falls back to parent city coordinates and rejects matching city name if coordinates are out of radius', () => {
    const gangtokParent: PublicLocation = {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Gangtok',
      type: 'city',
      parent_id: null,
      latitude: 27.3314,
      longitude: 88.6138,
      aliases: [],
      display_order: 2,
    };
    const tadongUnderGangtok: PublicLocation = {
      ...TADONG_NO_COORDS,
      parent_id: gangtokParent.id,
    };

    const farWithMatchingCity = assessSupportedArea({
      latitude: 28.6315,
      longitude: 77.2167,
      selectedLocation: tadongUnderGangtok,
      activeLocations: [tadongUnderGangtok, gangtokParent],
      selectedSuggestion: SUPPORTED_SUGGESTION,
      configuredRadiusKm: 20,
    });
    expect(farWithMatchingCity.status).toBe('outside');
    expect(farWithMatchingCity.message).toMatch(/Gangtok/);
  });
});
