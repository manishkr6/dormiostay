import { renderHook, waitFor } from '@testing-library/react-native';
import type { StyleSpecification } from '@maplibre/maplibre-react-native';
import { buildFixtureStyle } from '../lib/map-config';
import {
  LAYER_TINTS,
  loadTintedStyle,
  TINT_TIMEOUT_MS,
  tintMapStyle,
  useTintedMapStyle,
} from '../lib/map-tint';

const style = {
  version: 8,
  sources: { default: { type: 'vector', url: 'https://tiles.test/data.json' } },
  sprite: 'https://tiles.test/sprite',
  glyphs: 'https://tiles.test/{fontstack}/{range}.pbf',
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#f8f4f0' } },
    {
      id: 'landcover-wood',
      type: 'fill',
      source: 'default',
      'source-layer': 'landcover',
      filter: ['==', 'class', 'wood'],
      paint: { 'fill-color': '#bce6c7', 'fill-opacity': 0.1, 'fill-antialias': false },
    },
    // Same id as a known layer, but no longer the type that the tint is meant for.
    { id: 'water', type: 'line', source: 'default', 'source-layer': 'water' },
    { id: 'highway-trunk', type: 'line', source: 'default', 'source-layer': 'transportation' },
    {
      id: 'place-city',
      type: 'symbol',
      source: 'default',
      'source-layer': 'place',
      paint: { 'text-color': '#333' },
    },
    { id: 'toString', type: 'fill', source: 'default', 'source-layer': 'new' },
  ],
} as unknown as StyleSpecification;

const reply = (body: unknown, ok = true) =>
  jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue({ ok, json: async () => body } as unknown as Response);

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('tintMapStyle', () => {
  it('recolours known layers and keeps their other settings', () => {
    const before = JSON.stringify(style);
    const [background, wood, , trunk] = tintMapStyle(style).layers;
    expect(background).toMatchObject({ paint: { 'background-color': '#EEF4ED' } });
    expect(wood).toEqual({
      ...style.layers[1],
      paint: { 'fill-color': '#B9DEBF', 'fill-opacity': 0.7, 'fill-antialias': false },
    });
    expect(trunk).toMatchObject({ paint: { 'line-color': '#FFFFFF' } });
    expect(JSON.stringify(style)).toBe(before);
  });

  it('skips missing, unknown and changed layers, and leaves labels and credits alone', () => {
    const tinted = tintMapStyle(style);
    expect(tinted.layers).toHaveLength(style.layers.length);
    for (const i of [2, 4, 5]) expect(tinted.layers[i]).toBe(style.layers[i]);
    expect({ ...tinted, layers: [] }).toEqual({ ...style, layers: [] });
    expect(tintMapStyle({ ...style, layers: [] }).layers).toEqual([]);
    // Labels are symbol layers; no tint may target one.
    const types = new Set(Object.values(LAYER_TINTS).map((tint) => tint.type));
    expect([...types].sort()).toEqual(['background', 'fill', 'line']);
  });
});

describe('loadTintedStyle', () => {
  it('fetches once, also for two requests at the same time', async () => {
    const request = reply(style);
    const [a, b] = await Promise.all([
      loadTintedStyle('https://tiles.test/once'),
      loadTintedStyle('https://tiles.test/once'),
    ]);
    expect(a).toEqual(tintMapStyle(style));
    expect(b).toBe(a);
    expect(await loadTintedStyle('https://tiles.test/once')).toBe(a);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an error status', style, false],
    ['no style', { error: 'invalid key' }, true],
    ['no layers', { ...style, layers: [] }, true],
    ['broken layers', { ...style, layers: [null] }, true],
  ])('gives nothing for %s, and tries again next time', async (name, body, ok) => {
    const url = `https://tiles.test/${encodeURIComponent(name)}`;
    reply(body, ok);
    expect(await loadTintedStyle(url)).toBeNull();
    reply(style);
    expect(await loadTintedStyle(url)).not.toBeNull();
  });

  it('gives up on a slow answer, without logging the address', async () => {
    jest.useFakeTimers();
    const logs = (['log', 'warn', 'error'] as const).map((name) =>
      jest.spyOn(console, name).mockImplementation(() => undefined),
    );
    jest.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const result = loadTintedStyle('https://tiles.test/slow');
    jest.advanceTimersByTime(TINT_TIMEOUT_MS);
    expect(await result).toBeNull();
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });
});

describe('useTintedMapStyle', () => {
  it('leaves the fixture map alone and fetches nothing until the map is wanted', async () => {
    const request = reply(style);
    const fixture = buildFixtureStyle();
    const local = await renderHook(() => useTintedMapStyle(fixture, true));
    expect(local.result.current).toBe(fixture);
    const waiting = await renderHook(() => useTintedMapStyle('https://tiles.test/later', false));
    expect(waiting.result.current).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it('falls back to the original address', async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    const url = 'https://tiles.test/offline';
    const { result } = await renderHook(() => useTintedMapStyle(url, true));
    await waitFor(() => expect(result.current).toBe(url));
  });
});
