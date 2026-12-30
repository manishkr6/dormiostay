import { expect, it } from 'vitest';
import { containsPhoneNumber } from './reviews-api';

it.each([
  '98765-43210',
  '98765–43210',
  '98765—43210',
  '98765\u201143210',
  '98765−43210',
  '98765\u200b43210',
  '98765\u034f43210',
  '98765\ufe0f43210',
  '98765\u20dd43210',
  '98765\u200d\u202e43210',
  '98765\u200943210',
  '98765/43210',
  '98765_43210',
  '98765.43210',
  '९८७६५४३२१०',
])('detects a phone number in %s', (value) => {
  expect(containsPhoneNumber(value)).toBe(true);
});

it.each(['12000.00', '2025-2026', '2025–2026', '२०२५–२०२६', 'Room 204', '₹8500', '2.5 km'])(
  'allows ordinary numbers in %s',
  (value) => {
    expect(containsPhoneNumber(value)).toBe(false);
  },
);
