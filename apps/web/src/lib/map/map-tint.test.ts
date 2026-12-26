import type { StyleSpecification } from 'maplibre-gl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import mobileSource from '../../../../mobile/src/lib/map-tint.ts?raw';
import webSource from './map-tint.ts?raw';
import { loadTintedStyle, tintMapStyle, TINT_TIMEOUT_MS } from './map-tint';

const style = {
  version: 8,
  sources: { openmaptiles: { type: 'vector', attribution: '© OpenMapTiles' } },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#fff' } },
    { id: 'park', type: 'fill', source: 'openmaptiles', paint: { 'fill-antialias': true } },
    { id: 'water', type: 'line', source: 'openmaptiles', paint: { 'line-color': '#00f' } },
    { id: 'place-city', type: 'symbol', source: 'openmaptiles', paint: { 'text-color': '#333' } },
  ],
} as unknown as StyleSpecification;
const fetchMock = vi.fn<typeof fetch>();
let n = 0;
const url = () => `https://maps.example/style-${(n += 1)}.json`;

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('uses the palette of the mobile app', () => {
  // Compared as text: importing the mobile module would bring in React Native.
  const palette = (source: string) => /const LAND = [\s\S]*?\n};\n/.exec(source)?.[0];
  expect(palette(webSource)).toContain('LAYER_TINTS');
  expect(palette(webSource)).toBe(palette(mobileSource));
});

it('recolours known layers and skips missing or changed ones, leaving the rest alone', () => {
  const tinted = tintMapStyle(style);
  const paint = (id: string) => tinted.layers.find((layer) => layer.id === id)?.paint;
  expect(paint('background')).toEqual({ 'background-color': '#EEF4ED' });
  expect(paint('park')).toMatchObject({ 'fill-color': '#CFE9D2', 'fill-antialias': true });
  expect(paint('water')).toEqual({ 'line-color': '#00f' }); // no longer a fill
  expect(paint('place-city')).toEqual({ 'text-color': '#333' });
  expect(tinted.layers).toHaveLength(4);
  expect(tinted.sources).toBe(style.sources); // credits included
  expect(style.layers[0]).toMatchObject({ paint: { 'background-color': '#fff' } });
});

it('fetches a style once and keeps it', async () => {
  fetchMock.mockImplementation(async () => new Response(JSON.stringify(style)));
  const address = url();
  const [first, second] = await Promise.all([loadTintedStyle(address), loadTintedStyle(address)]);
  expect(first).toBe(second);
  expect(await loadTintedStyle(address)).toBe(first);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it.each([
  ['a refusal', () => Promise.resolve(new Response('{}', { status: 403 }))],
  ['something that is not a style', () => Promise.resolve(new Response('{"version":8}'))],
  ['a network failure', () => Promise.reject(new TypeError('failed'))],
])('answers null after %s and tries again next time', async (_name, answer) => {
  fetchMock.mockImplementation(answer);
  const address = url();
  expect(await loadTintedStyle(address)).toBeNull();
  expect(await loadTintedStyle(address)).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('gives up after five seconds', async () => {
  vi.useFakeTimers();
  fetchMock.mockImplementation(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      }),
  );
  const result = loadTintedStyle(url());
  await vi.advanceTimersByTimeAsync(TINT_TIMEOUT_MS);
  expect(TINT_TIMEOUT_MS).toBe(5_000);
  expect(await result).toBeNull();
});
