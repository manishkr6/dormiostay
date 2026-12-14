import { describe, expect, it } from 'vitest';
import {
  buildPropertySearchQueryString as buildNativeQuery,
  normalizeSearchParams as normalizeNative,
  type PublicPropertySearchParams as NativeParams,
} from '../../../discovery-search';
import {
  buildPropertySearchQueryString as buildWebQuery,
  normalizeSearchParams as normalizeWeb,
  type PublicPropertySearchParams,
} from './public-discovery-api';

const LOC = '11111111-1111-4111-8111-111111111111';
const INST = '22222222-2222-4222-8222-222222222222';
const AM1 = '33333333-3333-4333-8333-333333333333';
const AM2 = '44444444-4444-4444-8444-444444444444';

// T-25M: the native app shares one search contract with the accepted Web T-25 client.
const MATRIX: PublicPropertySearchParams[] = [
  {},
  { page: 0 },
  { page: 2 },
  { page: 9999 },
  { location_id: LOC },
  { location_query: '  Tadong   Road  ' },
  { location_query: "M.G. Marg (5th mile) & 'Deorali'!~*" },
  { location_query: 'x'.repeat(200) },
  { location_query: '   ' },
  { institution_id: INST, sort: 'distance' },
  { sort: 'distance' },
  { min_rent: 0 },
  { max_rent: 8000 },
  { min_rent: 4000, max_rent: 9500 },
  { min_rent: -1 },
  { sharing_type: 'four' },
  { gender_policy: 'coed' },
  { amenities: [AM1, AM2, AM1] },
  {
    amenities: Array.from(
      { length: 25 },
      (_, i) => `${AM1.slice(0, -2)}${String(i).padStart(2, '0')}`,
    ),
  },
  { available_only: true },
  { verified_only: true, sort: 'recent' },
  { sort: 'price_asc' },
  { sort: 'price_desc' },
  {
    location_id: LOC,
    location_query: 'Tadong',
    institution_id: INST,
    min_rent: 1,
    max_rent: 2147483647,
    sharing_type: 'double',
    gender_policy: 'girls',
    amenities: [AM1, AM2],
    available_only: true,
    verified_only: true,
    sort: 'distance',
    page: 3,
  },
];

describe('native/Web discovery query parity', () => {
  it.each(MATRIX.map((params) => [JSON.stringify(params), params] as const))(
    'serialises %s identically',
    (_label, params) => {
      const web = buildWebQuery(params);
      expect(buildNativeQuery(params as NativeParams)).toBe(web);
      expect(normalizeNative(params as NativeParams)).toEqual(normalizeWeb(params));
      expect(web).not.toContain('page_size');
    },
  );
});

// Astra T-25M finding: the 120-unit truncation can split a surrogate pair. Web URLSearchParams
// converts lone surrogates to U+FFFD; native must match instead of throwing URIError.
const PIN = '\u{1F4CD}'; // 📍, a surrogate pair
const FAMILY = '\u{1F468}‍\u{1F469}‍\u{1F467}'; // ZWJ sequence, 8 UTF-16 units
const UNICODE_CASES: [string, string, string][] = [
  // [label, raw location_query, expected decoded location_query]
  ['119 ASCII + pin (Astra reproduction)', `${'a'.repeat(119)}${PIN}`, `${'a'.repeat(119)}�`],
  [
    '118 ASCII + pin (complete at boundary)',
    `${'a'.repeat(118)}${PIN}`,
    `${'a'.repeat(118)}${PIN}`,
  ],
  [
    '112 ASCII + ZWJ family (complete at boundary)',
    `${'b'.repeat(112)}${FAMILY}`,
    `${'b'.repeat(112)}${FAMILY}`,
  ],
  ['unpaired high surrogate', 'Tadong \uD83D road', 'Tadong � road'],
  ['unpaired low surrogate', 'Tadong \uDCCD road', 'Tadong � road'],
  ['reversed pair', '\uDCCD\uD83D', '��'],
  ['two lone lows', 'x\uDCCD\uDCCDy', 'x��y'],
  ['ASCII', 'MG Marg', 'MG Marg'],
  ['supported Unicode names', 'São Tadong · गंगटोक 📍', 'São Tadong · गंगटोक 📍'],
];

describe('native/Web Unicode location_query parity', () => {
  it.each(UNICODE_CASES)('%s: neither throws and both send the same query', (_l, raw, expected) => {
    const params: PublicPropertySearchParams = { location_query: raw, sort: 'recent' };
    let web = '';
    let native = '';
    expect(() => (web = buildWebQuery(params))).not.toThrow();
    expect(() => (native = buildNativeQuery(params as NativeParams))).not.toThrow();
    expect(native).toBe(web);
    expect(normalizeNative(params as NativeParams)).toEqual(normalizeWeb(params));
    const sent = new URLSearchParams(native).get('location_query');
    expect(sent).toBe(expected);
    expect(sent!.length).toBeLessThanOrEqual(120);
  });
});
