import React from 'react';
import { AccessibilityInfo, FlatList } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FeedbackProvider } from '../providers/feedback';
import { SessionProvider } from '../providers/session-context';
import type { MapLibreMockState } from '../../__mocks__/@maplibre/maplibre-react-native';

type Params = Record<string, string | undefined>;
let mockParams: Params = {};
const mockListeners = new Set<() => void>();
const mockPush = jest.fn();
const mockSetParams = jest.fn((next: Params) => {
  const merged: Params = { ...mockParams, ...next };
  mockParams = Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== undefined));
  mockListeners.forEach((listener) => listener());
});

jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useSyncExternalStore } = require('react');
  const subscribe = (listener: () => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  };
  return {
    useRouter: () => ({
      push: mockPush,
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: () => true,
      dismissTo: jest.fn(),
      setParams: mockSetParams,
    }),
    useLocalSearchParams: () => useSyncExternalStore(subscribe, () => mockParams),
    Stack: { Screen: () => null },
  };
});
const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));
jest.mock('../lib/master-data-api', () => ({
  usePublicMasterData: () => ({
    locations: { data: [], isError: false, refetch: jest.fn() },
    institutions: { data: [], isError: false, refetch: jest.fn() },
    amenities: { data: [], isError: false, refetch: jest.fn() },
  }),
}));
jest.mock('../hooks/use-reduced-motion', () => ({ useReducedMotion: () => true }));

import * as mapConfig from '../lib/map-config';
import { VIEW_SETTLE_MS } from '../components/map/property-map-view';
import { sheetHeights } from '../components/map/results-sheet';
import SearchResultsScreen from '../../app/search';

/**
 * The map-library record; reading it never loads the (mocked) library. Until the library first
 * loads, this returns a throwaway placeholder, so writes made before then do not persist.
 */
const lib = () =>
  (globalThis as { __maplibreMock?: MapLibreMockState }).__maplibreMock ??
  ({ loads: 0 } as MapLibreMockState);

const located = (latitude: number, longitude: number, exact = false) => ({
  location: {
    location_id: 'l1',
    location_name: 'Tadong',
    public_address_text: 'Near Tadong market',
    public_latitude: latitude,
    public_longitude: longitude,
    landmark: null,
    is_exact_location: exact,
  },
});
const item = (n: number, extra: object = {}) => ({
  id: `p${n}`,
  name: `Stay ${n}`,
  slug: `stay-${n}`,
  category_id: 'c1',
  category_name: 'PG',
  gender_policy: 'girls',
  verification_status: 'verified',
  published_at: null,
  updated_at: '2026-12-01T00:00:00Z',
  last_availability_update_at: null,
  starting_monthly_rent: 6000 + n,
  matching_available_beds: null,
  total_available_beds: 2,
  sharing_types: ['double'],
  location: null,
  cover_image: null,
  amenities: [],
  distance_km: 1.4,
  distance_is_approximate: true,
  distance_label: null,
  ...extra,
});
// Two listings with public coordinates and one without (listed only, never a marker).
const results = [item(1, located(27.31, 88.61, true)), item(2, located(27.32, 88.62)), item(3)];
const AREA_EVENT = [88.60012345, 27.30012345, 88.65098765, 27.35098765];
const AREA_WIRE = '88.60012,27.30012,88.65099,27.35099';

const paramsOf = (path: string) => new URLSearchParams(path.split('?')[1]);
const searchCalls = () =>
  mockApiClient.mock.calls
    .map(([path]) => path as string)
    .filter((p) => p.startsWith('/properties'));

/** Default API: echoes the requested area as `applied_bbox`, as the T-26 API does. */
function respond(items = results, total = items.length) {
  return async (path: string) => {
    const params = paramsOf(path);
    const bbox = params.get('bbox');
    return {
      items,
      total,
      page: Number(params.get('page')),
      page_size: 12,
      ...(bbox ? { applied_bbox: bbox } : {}),
    };
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function renderResults(params: Params = { map_fixture: '1' }, total?: number) {
  mockParams = params;
  if (total !== undefined) mockApiClient.mockImplementation(respond(results, total));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  await render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 47, left: 0, right: 0, bottom: 34 },
        }}
      >
        <SessionProvider>
          <FeedbackProvider>
            <SearchResultsScreen />
          </FeedbackProvider>
        </SessionProvider>
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
}

/** Map area 700 dp tall under the compact header; the 390 x 844 frame has a 34 dp bottom inset. */
const MAP_AREA_HEIGHT = 700;

async function showMap() {
  await fireEvent.press(screen.getByLabelText('Show map'));
  await screen.findByTestId('maplibre-map');
  // The map library has now loaded, so its record exists. When this test is the first to load it
  // (for example when run alone), the record was created after beforeEach, without the live
  // projection: install it on the record itself rather than relying on an earlier test.
  if (!lib().unproject) lib().unproject = liveUnproject;
  // Jest has no layout pass: report the map area's size so the results sheet can mount.
  await fireEvent(screen.getByTestId('map-area'), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: 390, height: MAP_AREA_HEIGHT } },
  });
  // The map view measures the same area (a device always reports it before any gesture).
  const map = screen.queryByTestId('property-map');
  if (map)
    await fireEvent(map, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 390, height: MAP_AREA_HEIGHT } },
    });
  await act(async () => {
    (lib().mapProps?.onDidFinishLoadingMap as () => void)();
  });
}

/** What the tab bar covers at the bottom: a 64 dp pill, 26 dp under it and 8 dp above it. */
const BAR_COVER = 98;
/** Collapsed results sheet over the map: 76 dp of its own above the tab bar. */
const COLLAPSED_COVER = 174;

/**
 * A live projection like the native map's: a screen point converts through the current camera
 * (the latest region event) and the map's current size. A resize keeps the centre, as MapLibre
 * does, and raises no camera event.
 */
const live: { bounds: number[] | null; width: number; height: number } = {
  bounds: null,
  width: 390,
  height: MAP_AREA_HEIGHT,
};
function liveUnproject([x, y]: [number, number]): [number, number] {
  if (!live.bounds) throw new Error('no camera yet');
  const [west, south, east, north] = live.bounds as [number, number, number, number];
  return [west + (x / live.width) * (east - west), north - (y / live.height) * (north - south)];
}
/** The live usable viewport above a sheet of `cover` dp, as [west, south, east, north]. */
function usableViewport(cover: number) {
  const [west, north] = liveUnproject([0, 0]);
  const [east, south] = liveUnproject([live.width, live.height - cover]);
  return [west, south, east, north];
}
/** Camera bounds whose usable viewport above the collapsed sheet is exactly `area`. */
function cameraShowing(area: number[]) {
  const [west, south, east, north] = area as [number, number, number, number];
  const fullSouth =
    north - ((north - south) * MAP_AREA_HEIGHT) / (MAP_AREA_HEIGHT - COLLAPSED_COVER);
  return [west, fullSouth, east, north];
}
function installLiveMap() {
  live.bounds = null;
  live.width = 390;
  live.height = MAP_AREA_HEIGHT;
  lib().unproject = liveUnproject;
}

async function moveMap(bounds: number[], userInteraction = true) {
  live.bounds = bounds;
  await act(async () => {
    (lib().mapProps?.onRegionDidChange as (e: unknown) => void)({
      nativeEvent: { userInteraction, bounds },
    });
  });
}

/**
 * The map area and map view are resized (for example when the Map area chip row appears or goes)
 * with no camera event: the camera keeps its centre and scale, and the native map reports a layout.
 */
async function resizeMap(height: number) {
  if (live.bounds) {
    const [west, south, east, north] = live.bounds as [number, number, number, number];
    const centre = (south + north) / 2;
    const half = ((north - south) * height) / live.height / 2;
    live.bounds = [west, centre - half, east, centre + half];
  }
  live.height = height;
  const layout = { nativeEvent: { layout: { x: 0, y: 0, width: live.width, height } } };
  await fireEvent(screen.getByTestId('map-area'), 'layout', layout);
  await fireEvent(screen.getByTestId('property-map'), 'layout', layout);
}

/** The submitted area of a search request, as numbers [west, south, east, north]. */
const bboxOf = (path: string) => (paramsOf(path).get('bbox') ?? '').split(',').map(Number);

/**
 * Every submitted edge is the expected live edge, rounded outward to the 0.00001° wire grid:
 * never inside the usable viewport and never more than one grid step beyond it.
 */
function expectEdges(path: string, expected: number[]) {
  const submitted = bboxOf(path);
  const edges = ['west', 'south', 'east', 'north'] as const;
  const result = Object.fromEntries(
    edges.map((name, i) => {
      const s = submitted[i] as number;
      const e = expected[i] as number;
      const outward = i < 2 ? e - s : s - e;
      return [name, outward >= -1e-9 && outward < 1e-5 + 1e-9 ? 'ok' : { submitted: s, live: e }];
    }),
  );
  expect(result).toEqual({ west: 'ok', south: 'ok', east: 'ok', north: 'ok' });
}

describe('T-26M native search map', () => {
  beforeEach(() => {
    mockApiClient.mockReset();
    mockApiClient.mockImplementation(respond());
    mockPush.mockReset();
    mockSetParams.mockClear();
    lib().reset?.();
    installLiveMap();
  });
  afterEach(async () => {
    // Let pending query, marker-projection and VirtualizedList batch updates (about 50 ms) settle
    // inside act before the screen unmounts.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    jest.restoreAllMocks();
  });

  it('loads list-first: no map library and no area until Show map', async () => {
    const loadsBefore = lib().loads;
    await renderResults();
    expect(await screen.findByText('Stay 1')).toBeTruthy();
    expect(screen.getByLabelText('Show map')).toBeTruthy();
    expect(screen.getByText('Map')).toBeTruthy(); // compact floating button
    expect(lib().loads).toBe(loadsBefore);
    expect(searchCalls()).toEqual(['/properties?sort=relevance&page=1']);
  });

  it('shows markers only for public coordinates, with price pills and honest coverage', async () => {
    await renderResults();
    await screen.findByText('Stay 1');
    await showMap();
    expect(await screen.findByTestId('map-marker-p1')).toBeTruthy();
    expect(screen.getByTestId('map-marker-p2')).toBeTruthy();
    expect(screen.queryByTestId('map-marker-p3')).toBeNull();
    expect(screen.getByText('₹6,001')).toBeTruthy();
    expect(screen.getByLabelText('Stay 1, from ₹6,001 per month, exact location')).toBeTruthy();
    expect(
      screen.getByLabelText('Stay 2, from ₹6,002 per month, approximate location'),
    ).toBeTruthy();
    expect(screen.getByText('2 stays in this area')).toBeTruthy();
    expect(screen.getByText('3 in total')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Expand results'));
    // The stay without a pin is not passed over: the sheet leads to it in the list.
    await fireEvent.press(screen.getByLabelText('1 more stay has no map pin. View all in List'));
    expect(await screen.findByLabelText('Show map')).toBeTruthy();
    expect(screen.getByText('Stay 3')).toBeTruthy();
  });

  it('groups nearby markers with real counts and zooms into a cluster', async () => {
    await renderResults();
    await screen.findByText('Stay 1');
    lib().project = () => [100, 100]; // every marker projects to one spot at this zoom
    await showMap();
    expect(await screen.findByLabelText('2 stays nearby. Zoom in to see them.')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('2 stays nearby. Zoom in to see them.'));
    expect(lib().cameraCalls.at(-1)?.method).toBe('fitBounds');
  });

  it('opens a preview from a marker, syncs selection and opens the property', async () => {
    await renderResults();
    await screen.findByText('Stay 1');
    await showMap();
    await fireEvent.press(await screen.findByTestId('map-marker-p2'));
    const preview = await screen.findByTestId('map-preview');
    expect(preview).toBeTruthy();
    expect(screen.getByText('Near Tadong market · approximate location')).toBeTruthy();
    expect(screen.getByText('From ₹6,002 / month')).toBeTruthy();
    expect(screen.getByTestId('map-marker-p2').props.accessibilityState).toEqual({
      selected: true,
    });
    await fireEvent.press(screen.getByText('View details'));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/properties/[slug]',
      params: { slug: 'stay-2' },
    });
    await fireEvent.press(screen.getByLabelText('Close preview'));
    expect(screen.queryByTestId('map-preview')).toBeNull();
  });

  it('keeps a native marker press selected instead of letting it clear on the map', async () => {
    await renderResults();
    await screen.findByText('Stay 1');
    await showMap();
    await screen.findByTestId('map-marker-p2');
    const { pressNativeMarker } = jest.requireMock<
      typeof import('../../__mocks__/@maplibre/maplibre-react-native')
    >('@maplibre/maplibre-react-native');
    // Android: MapLibre hit-tests the marker and emits Marker onPress, which bubbles to the map.
    await act(async () => pressNativeMarker(lib(), 'property:p2'));
    expect(await screen.findByTestId('map-preview')).toBeTruthy();
    expect(screen.getByTestId('map-marker-p2').props.accessibilityState).toEqual({
      selected: true,
    });
    // A press on the map itself still clears the selection.
    await act(async () =>
      (lib().mapProps?.onPress as (event: unknown) => void)({ nativeEvent: {} }),
    );
    expect(screen.queryByTestId('map-preview')).toBeNull();
  });

  it('lists stays sharing one location and every stay on the map without gestures', async () => {
    mockApiClient.mockImplementation(
      respond([
        item(1, located(27.31, 88.61, true)),
        item(2, located(27.31, 88.61)),
        item(4, located(27.33, 88.63)),
        item(3),
      ]),
    );
    await renderResults();
    await screen.findByText('Stay 1');
    await showMap();
    // Coincident listings form a stack with a chooser instead of an unreachable cluster.
    await fireEvent.press(await screen.findByLabelText('2 stays at this location. Show them.'));
    expect(screen.getByText('2 stays at this location')).toBeTruthy();
    await fireEvent.press(
      screen.getByLabelText('Stay 2, from ₹6,002 per month, approximate location'),
    );
    expect(await screen.findByTestId('map-preview')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Close preview'));
    // The full list reaches every mapped stay (never the one without a public location).
    await fireEvent.press(screen.getByLabelText('List the 3 stays on this map'));
    const chooser = screen.getByTestId('map-chooser');
    expect(screen.getByText('Stays on this map')).toBeTruthy();
    expect(chooser).toHaveTextContent(/Stay 1.*Stay 2.*Stay 4/);
    expect(screen.queryByLabelText(/^Stay 3,/)).toBeNull();
    await fireEvent.press(
      within(chooser).getByLabelText('Stay 4, from ₹6,004 per month, approximate location'),
    );
    expect(await screen.findByTestId('map-preview')).toBeTruthy();
    expect(screen.queryByTestId('map-chooser')).toBeNull();
  });

  it('returns to the list with focus on the toggle, keeping the list state', async () => {
    const focus = jest
      .spyOn(AccessibilityInfo, 'setAccessibilityFocus')
      .mockImplementation(() => {});
    jest
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      .spyOn(require('react-native') as typeof import('react-native'), 'findNodeHandle')
      .mockImplementation((node) => (node ? 7 : null));
    await renderResults();
    await screen.findByText('Stay 1');
    await showMap();
    expect(focus).toHaveBeenCalledWith(7);
    expect(focus).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByLabelText('Show list'));
    expect(await screen.findByLabelText('Show map')).toBeTruthy();
    expect(screen.queryByTestId('maplibre-map')).toBeNull();
    expect(focus).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Stay 1')).toBeTruthy();
    expect(searchCalls()).toHaveLength(1);
  });

  it('never searches on a gesture; Search this area sends the canonical bbox at page 1', async () => {
    await renderResults({ map_fixture: '1', max_rent: '8000' });
    await screen.findByText('Stay 1');
    await showMap();
    await moveMap(AREA_EVENT, false); // a programmatic camera move offers nothing
    expect(screen.queryByText('Search this area')).toBeNull();
    // The camera shows AREA_EVENT above the collapsed sheet (more of the map lies beneath it).
    await moveMap(cameraShowing(AREA_EVENT));
    expect(await screen.findByText('Search this area')).toBeTruthy();
    expect(searchCalls()).toHaveLength(1);

    await fireEvent.press(screen.getByText('Search this area'));
    expect(mockSetParams).toHaveBeenLastCalledWith(
      expect.objectContaining({ bbox: AREA_WIRE, max_rent: '8000', page: undefined }),
    );
    await waitFor(() => expect(searchCalls()).toHaveLength(2));
    const area = paramsOf(searchCalls()[1] as string);
    expect(area.get('bbox')).toBe(AREA_WIRE);
    expect(area.get('page')).toBe('1');
    expect(area.get('max_rent')).toBe('8000');
    expect(await screen.findByLabelText('Remove map area')).toBeTruthy();
    // The confirmed area is committed, so the action is no longer offered for it.
    await waitFor(() => expect(screen.queryByText('Search this area')).toBeNull());
  });

  it('asks to zoom in instead of offering an area over the span limit', async () => {
    await renderResults();
    await screen.findByText('Stay 1');
    await showMap();
    await moveMap([80, 20, 90, 30]);
    expect(screen.getByText('Zoom in to search this area')).toBeTruthy();
    expect(screen.queryByText('Search this area')).toBeNull();
  });

  it('keeps the area through filter changes and removes it with Remove map area', async () => {
    await renderResults({ map_fixture: '1', bbox: AREA_WIRE, max_rent: '8000' });
    await screen.findByText('Stay 1');
    expect(paramsOf(searchCalls()[0] as string).get('bbox')).toBe(AREA_WIRE);

    await fireEvent.press(screen.getByLabelText('Filter: Verified'));
    expect(mockSetParams).toHaveBeenLastCalledWith(
      expect.objectContaining({ bbox: AREA_WIRE, max_rent: '8000', verified_only: 'true' }),
    );
    await waitFor(() => expect(searchCalls()).toHaveLength(2));
    expect(paramsOf(searchCalls()[1] as string).get('bbox')).toBe(AREA_WIRE);

    await fireEvent.press(screen.getByLabelText('Remove map area'));
    expect(mockSetParams).toHaveBeenLastCalledWith(expect.objectContaining({ bbox: undefined }));
    await waitFor(() => expect(searchCalls()).toHaveLength(3));
    expect(searchCalls()[2]).toBe(
      '/properties?max_rent=8000&verified_only=true&sort=relevance&page=1',
    );
  });

  it('clears an empty area with View all PGs, keeping the filters', async () => {
    mockApiClient.mockImplementation(respond([]));
    await renderResults({ map_fixture: '1', bbox: AREA_WIRE, verified_only: 'true' });
    expect(await screen.findByText('No PGs in this area')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('View all PGs'));
    expect(mockSetParams).toHaveBeenLastCalledWith(
      expect.objectContaining({ bbox: undefined, verified_only: 'true' }),
    );
  });

  it('rejects a response that does not confirm the requested area', async () => {
    mockApiClient.mockImplementation(async (path: string) => ({
      items: results,
      total: 3,
      page: Number(paramsOf(path).get('page')),
      page_size: 12,
    }));
    await renderResults({ map_fixture: '1', bbox: AREA_WIRE });
    expect(await screen.findByText('Map area search could not be confirmed')).toBeTruthy();
    expect(screen.queryByText('Stay 1')).toBeNull();
  });

  it('requires every loaded page of an area search to confirm the area', async () => {
    const pageItems = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => item(from + i, located(27.31, 88.61 + i / 100)));
    mockApiClient.mockImplementation(async (path: string) => {
      const pageNo = Number(paramsOf(path).get('page'));
      return {
        items: pageNo === 1 ? pageItems(1, 12) : pageItems(13, 2),
        total: 14,
        page: pageNo,
        page_size: 12,
        applied_bbox: pageNo === 1 ? AREA_WIRE : '88.6,27.3,88.7,27.4',
      };
    });
    await renderResults({ map_fixture: '1', bbox: AREA_WIRE });
    expect(await screen.findByText('14 stays · showing 12')).toBeTruthy();
    await fireEvent(screen.getByTestId('search-results-list'), 'endReached', {
      distanceFromEnd: 0,
    });
    expect(await screen.findByText('More stays could not load.')).toBeTruthy();
    expect(screen.queryByText('Stay 13')).toBeNull();
    expect(screen.getByText('14 stays · showing 12')).toBeTruthy();
  });

  it('never lets a late response for an earlier area replace the current area', async () => {
    const first = deferred<unknown>();
    mockApiClient.mockImplementation((path: string) =>
      paramsOf(path).get('bbox') === AREA_WIRE
        ? first.promise
        : respond([item(9, located(27.5, 88.5))])(path),
    );
    await renderResults({ map_fixture: '1', bbox: AREA_WIRE });
    await waitFor(() => expect(searchCalls()).toHaveLength(1));
    await act(async () => {
      mockSetParams({ bbox: '88.4,27.4,88.6,27.6' });
    });
    expect(await screen.findByText('Stay 9')).toBeTruthy();
    await act(async () => {
      first.resolve({ items: results, total: 3, page: 1, page_size: 12, applied_bbox: AREA_WIRE });
    });
    expect(screen.queryByText('Stay 1')).toBeNull();
    expect(screen.getByText('Stay 9')).toBeTruthy();
  });

  it('removes an invalid route area with a notice and never sends it', async () => {
    await renderResults({ map_fixture: '1', bbox: '90,10,80,20' });
    expect(
      await screen.findByText('Some filters in this link were not valid and were removed.'),
    ).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith(expect.objectContaining({ bbox: undefined }));
    expect(searchCalls().every((p) => !p.includes('bbox'))).toBe(true);
  });

  it('keeps the list usable when no native map key is configured', async () => {
    jest
      .spyOn(mapConfig, 'resolveNativeMapConfiguration')
      .mockReturnValue({ ok: false, reason: 'missing-key' });
    const loadsBefore = lib().loads;
    await renderResults({});
    await screen.findByText('Stay 1');
    await fireEvent.press(screen.getByLabelText('Show map'));
    expect(await screen.findByText('The map is not available here')).toBeTruthy();
    expect(screen.queryByText('Retry map')).toBeNull();
    expect(lib().loads).toBe(loadsBefore);
    await fireEvent.press(screen.getByText('Show list'));
    expect(await screen.findByLabelText('Show map')).toBeTruthy();
    expect(screen.getByText('Stay 1')).toBeTruthy();
  });

  it('recovers from a provider or style failure with Retry map', async () => {
    await renderResults();
    await screen.findByText('Stay 1');
    await showMap();
    await act(async () => {
      (lib().mapProps?.onDidFailLoadingMap as () => void)();
    });
    expect(await screen.findByText('The map could not be loaded')).toBeTruthy();
    expect(screen.getByText('The property list, filters and more stays still work.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Retry map'));
    expect(await screen.findByTestId('maplibre-map')).toBeTruthy();
    expect(searchCalls()).toHaveLength(1);
  });

  it('treats a style that never loads as a failure', async () => {
    await renderResults();
    await screen.findByText('Stay 1');
    jest.useFakeTimers();
    try {
      await fireEvent.press(screen.getByLabelText('Show map'));
      await screen.findByTestId('maplibre-map');
      await act(async () => {
        jest.advanceTimersByTime(mapConfig.STYLE_LOAD_TIMEOUT_MS);
      });
      expect(screen.getByText('The map could not be loaded')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps attribution enabled and the credit line visible', async () => {
    await renderResults();
    await screen.findByText('Stay 1');
    await showMap();
    expect(lib().mapProps?.attribution).toBe(true);
    expect(screen.getByTestId('map-credit').props.children).toBe(mapConfig.FIXTURE_MAP_CREDIT);
  });

  it('opens with the recoloured style, and with the original if that one fails to draw', async () => {
    const url = mapConfig.buildGeoapifyStyleUrl('tint-key');
    jest.spyOn(mapConfig, 'resolveNativeMapConfiguration').mockReturnValue({
      ok: true,
      mapStyle: url,
      source: 'geoapify',
      credit: mapConfig.GEOAPIFY_MAP_CREDIT,
    });
    const request = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        version: 8,
        sources: {},
        layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#fff' } }],
      }),
    } as Response);
    await renderResults({});
    await screen.findByText('Stay 1');
    expect(request).not.toHaveBeenCalled();
    await showMap();
    expect(lib().mapProps?.mapStyle).toMatchObject({
      layers: [{ id: 'background', paint: { 'background-color': '#EEF4ED' } }],
    });
    expect(screen.getByTestId('map-credit').props.children).toBe(mapConfig.GEOAPIFY_MAP_CREDIT);
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => (lib().mapProps?.onDidFailLoadingMap as () => void)());
    expect(lib().mapProps?.mapStyle).toBe(url);
    expect(screen.queryByText('The map could not be loaded')).toBeNull();
    await act(async () => (lib().mapProps?.onDidFailLoadingMap as () => void)());
    expect(screen.getByText('The map could not be loaded')).toBeTruthy();
  });

  it('falls back to the OSM Bright Smooth style URL, with the Geoapify credit', async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    jest.spyOn(mapConfig, 'resolveNativeMapConfiguration').mockReturnValue({
      ok: true,
      mapStyle: mapConfig.buildGeoapifyStyleUrl('native-test-key'),
      source: 'geoapify',
      credit: mapConfig.GEOAPIFY_MAP_CREDIT,
    });
    await renderResults({});
    await screen.findByText('Stay 1');
    await showMap();
    expect(lib().mapProps?.mapStyle).toBe(
      'https://maps.geoapify.com/v1/styles/osm-bright-smooth/style.json?apiKey=native-test-key',
    );
    expect(
      screen.getByText('Powered by Geoapify · © OpenMapTiles · © OpenStreetMap contributors'),
    ).toBeTruthy();
    // The map style is the only provider URL; searches still go only to the DormioStay API.
    expect(searchCalls().every((p) => !p.includes('geoapify'))).toBe(true);
  });
});

describe('T-26M map mode: full-screen map and results sheet', () => {
  beforeEach(() => {
    mockApiClient.mockReset();
    mockApiClient.mockImplementation(respond());
    mockPush.mockReset();
    mockSetParams.mockClear();
    lib().reset?.();
    installLiveMap();
  });
  afterEach(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
    });
    jest.restoreAllMocks();
  });

  const sheet = () => screen.getByTestId('results-sheet');
  /** From partly expanded: up once more, then folded away. */
  const fold = async () => {
    await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
    await fireEvent.press(within(sheet()).getByLabelText('Collapse results'));
  };

  it('opens a full-screen map with a collapsed sheet showing the actual result count', async () => {
    await renderResults({ map_fixture: '1' }, 7);
    await screen.findByText('Stay 1');
    await showMap();
    expect(sheet().props.accessibilityLabel).toBe('Results, collapsed');
    expect(within(sheet()).getByText('2 stays in this area')).toBeTruthy();
    expect(within(sheet()).getByText('7 in total')).toBeTruthy();
    // Collapsed: the cards below the screen are hidden from screen readers too.
    expect(screen.queryByTestId('sheet-results-list')).toBeNull();
    expect(screen.getByTestId('sheet-results-list', { includeHiddenElements: true })).toBeTruthy();
    // No fixed-height card: the map fills the map area and the sheet overlays it.
    expect(screen.getByTestId('property-map')).toBeTruthy();
    expect(screen.queryByLabelText('Show map')).toBeNull();
  });

  it('moves between the three states by pressing the handle, as an alternative to dragging', async () => {
    await renderResults();
    await screen.findByText('Stay 1');
    await showMap();
    const expand = () => within(sheet()).getByLabelText('Expand results');
    expect(within(sheet()).queryByLabelText('Collapse results')).toBeNull();
    await fireEvent.press(expand());
    expect(sheet().props.accessibilityLabel).toBe('Results, partly expanded');
    await fireEvent.press(expand());
    expect(sheet().props.accessibilityLabel).toBe('Results, expanded');
    expect(within(sheet()).queryByLabelText('Expand results')).toBeNull();
    await fireEvent.press(within(sheet()).getByLabelText('Collapse results'));
    expect(sheet().props.accessibilityLabel).toBe('Results, collapsed');
  });

  it('lists each stay on the map in a compact row', async () => {
    await renderResults();
    await screen.findByText('Stay 1');
    await showMap();
    await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
    const list = within(screen.getByTestId('sheet-results-list'));
    expect(list.getByText('Stay 1')).toBeTruthy();
    expect(list.getByLabelText('Show Stay 1 on the map')).toBeTruthy();
    expect(list.queryByText('Stay 3')).toBeNull();
    // A card still opens the property.
    await fireEvent.press(list.getAllByLabelText(/Stay 1/)[0] as never);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/properties/[slug]',
      params: { slug: 'stay-1' },
    });
  });

  it('selecting a marker highlights its card, collapses the sheet and shows the preview', async () => {
    await renderResults();
    await screen.findByText('Stay 1');
    await showMap();
    await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
    await fireEvent.press(await screen.findByTestId('map-marker-p2'));
    expect(await screen.findByTestId('map-preview')).toBeTruthy();
    expect(sheet().props.accessibilityLabel).toBe('Results, collapsed');
    await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
    const list = within(screen.getByTestId('sheet-results-list'));
    expect(list.getByLabelText('Show Stay 2 on the map').props.accessibilityState).toEqual({
      selected: true,
    });
    expect(list.getByText('Selected on map')).toBeTruthy();
    // With the sheet open the preview never covers the map; the marker stays selected.
    expect(screen.queryByTestId('map-preview')).toBeNull();
    expect(screen.getByTestId('map-marker-p2').props.accessibilityState).toEqual({
      selected: true,
    });
    await fold();
    expect(await screen.findByTestId('map-preview')).toBeTruthy();
  });

  it('selecting a card on the map highlights its marker and centres the map on it', async () => {
    await renderResults();
    await screen.findByText('Stay 1');
    await showMap();
    await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
    await fireEvent.press(screen.getByLabelText('Show Stay 1 on the map'));
    expect(screen.getByTestId('map-marker-p1').props.accessibilityState).toEqual({
      selected: true,
    });
    expect(await screen.findByTestId('map-preview')).toBeTruthy();
    expect(lib().cameraCalls.at(-1)).toEqual({
      method: 'easeTo',
      args: [
        {
          center: [88.61, 27.31],
          padding: { top: 0, right: 0, bottom: COLLAPSED_COVER + 180, left: 0 },
          duration: 300,
        },
      ],
    });
    // Centring is a programmatic move: it never offers or runs an area search.
    await moveMap(AREA_EVENT, false);
    expect(screen.queryByText('Search this area')).toBeNull();
    expect(searchCalls()).toHaveLength(1);
  });

  it('loads more stays from the sheet without misrepresenting unloaded stays as markers', async () => {
    const pageItems = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => item(from + i, located(27.31, 88.61 + i / 100)));
    mockApiClient.mockImplementation(async (path: string) => {
      const pageNo = Number(paramsOf(path).get('page'));
      return {
        items: pageNo === 1 ? pageItems(1, 12) : pageItems(13, 2),
        total: 14,
        page: pageNo,
        page_size: 12,
      };
    });
    await renderResults();
    await screen.findByText('14 stays · showing 12');
    await showMap();
    expect(within(sheet()).getByText('12 stays in this area')).toBeTruthy();
    await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
    expect(screen.getByText('The map has 12 of 14 stays so far.')).toBeTruthy();
    expect(screen.queryByTestId('map-marker-p13')).toBeNull();
    // Only the button loads more: a short list of stays in view always shows its end.
    expect(screen.getByTestId('sheet-results-list').props.onEndReached).toBeUndefined();
    await fireEvent.press(screen.getByLabelText('Load more stays'));
    expect(await within(sheet()).findByText('14 stays in this area')).toBeTruthy();
    expect(screen.queryByLabelText('Load more stays')).toBeNull();
    expect(searchCalls().map((p) => paramsOf(p).get('page'))).toEqual(['1', '2']);
    // The list keeps the loaded pages when the map closes.
    await fireEvent.press(screen.getByLabelText('Show list'));
    expect(await screen.findByText('14 stays')).toBeTruthy();
    expect(searchCalls()).toHaveLength(2);
  });

  it('searches only the part of the map visible above the sheet', async () => {
    await renderResults();
    await screen.findByText('Stay 1');
    await showMap();
    const seen: number[][] = [];
    lib().unproject = (point) => {
      seen.push(point);
      return liveUnproject(point);
    };
    await moveMap(AREA_EVENT);
    // Both corners come from the live map: the top-left, and the right end of the collapsed
    // sheet's top edge (76 dp above the tab bar).
    expect(seen).toEqual([
      [0, 0],
      [390, MAP_AREA_HEIGHT - COLLAPSED_COVER],
    ]);
    await fireEvent.press(await screen.findByText('Search this area'));
    await waitFor(() => expect(searchCalls()).toHaveLength(2));
    expectEdges(searchCalls()[1] as string, usableViewport(COLLAPSED_COVER));
  });

  describe('the searched area is the live usable viewport at press time', () => {
    // Map area 700 dp wide 390 dp. The camera shows 88.6-88.66 by 27.3-27.4, so the sheet's top
    // edge is at 27.324857 collapsed (174 dp) and 27.35 partly expanded (350 dp).
    const EVENT = [88.6, 27.3, 88.66, 27.4];
    const PARTLY_EXPANDED = sheetHeights(MAP_AREA_HEIGHT, BAR_COVER).half;
    const settle = () =>
      act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });

    async function pannedMap() {
      await renderResults();
      await screen.findByText('Stay 1');
      await showMap();
    }

    /** Pan, then search: commits the first area, which shows the Map area chip. */
    async function firstAreaSearch() {
      await pannedMap();
      await moveMap(EVENT);
      await fireEvent.press(await screen.findByText('Search this area'));
      await waitFor(() => expect(searchCalls()).toHaveLength(2));
      expectEdges(searchCalls()[1] as string, usableViewport(COLLAPSED_COVER));
      expect(await screen.findByLabelText('Remove map area')).toBeTruthy();
    }

    it('pan, then expand, then search uses the area above the partly expanded sheet', async () => {
      await pannedMap();
      await moveMap(EVENT);
      await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
      await fireEvent.press(await screen.findByText('Search this area'));
      await waitFor(() => expect(searchCalls()).toHaveLength(2));
      expect(PARTLY_EXPANDED).toBe(350);
      expectEdges(searchCalls()[1] as string, usableViewport(PARTLY_EXPANDED));
    });

    it('pan, then collapse, then search uses the area above the collapsed sheet', async () => {
      await pannedMap();
      await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
      await moveMap(EVENT);
      await fold();
      await fireEvent.press(await screen.findByText('Search this area'));
      await waitFor(() => expect(searchCalls()).toHaveLength(2));
      expectEdges(searchCalls()[1] as string, usableViewport(COLLAPSED_COVER));
    });

    it('a search pressed during an unresolved sheet change uses the new sheet height', async () => {
      await pannedMap();
      await moveMap(EVENT);
      expect(await screen.findByText('Search this area')).toBeTruthy();
      // From now on the map answers only when released, so the recomputation started by the
      // sheet change is still pending when Search this area is pressed.
      const pending: (() => void)[] = [];
      (lib() as unknown as { unproject: unknown }).unproject = (point: [number, number]) => {
        const value = liveUnproject(point);
        return new Promise<[number, number]>((resolve) => pending.push(() => resolve(value)));
      };
      await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
      await fireEvent.press(screen.getByText('Search this area'));
      expect(searchCalls()).toHaveLength(1);
      expect(pending.length).toBeGreaterThan(0);
      await act(async () => {
        pending.splice(0).forEach((release) => release());
      });
      await waitFor(() => expect(searchCalls()).toHaveLength(2));
      expectEdges(searchCalls()[1] as string, usableViewport(PARTLY_EXPANDED));
    });

    it('moving the sheet alone never searches, and an ordinary pan still searches correctly', async () => {
      await pannedMap();
      await moveMap(EVENT);
      await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
      await fold();
      await settle();
      expect(searchCalls()).toHaveLength(1);
      await moveMap([88.61, 27.31, 88.67, 27.4]);
      await fireEvent.press(await screen.findByText('Search this area'));
      await waitFor(() => expect(searchCalls()).toHaveLength(2));
      expectEdges(searchCalls()[1] as string, usableViewport(COLLAPSED_COVER));
    });

    it('after the area chip resizes the map, a sheet move then a search uses all four live edges', async () => {
      await firstAreaSearch();
      const committedNorth = bboxOf(searchCalls()[1] as string)[3] as number;
      // The Map area chip row takes 64 dp from the map; no camera event follows.
      await resizeMap(MAP_AREA_HEIGHT - 64);
      await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
      await settle();
      expect(searchCalls()).toHaveLength(2);
      // Still inside the searched area, so there is nothing new to fetch until the map moves on.
      expect(screen.queryByText('Search this area')).toBeNull();
      const [west, south, east, north] = live.bounds as [number, number, number, number];
      await moveMap([west + 0.02, south, east + 0.02, north]);
      await fireEvent.press(await screen.findByText('Search this area'));
      await waitFor(() => expect(searchCalls()).toHaveLength(3));
      const partly = sheetHeights(MAP_AREA_HEIGHT - 64, BAR_COVER).half;
      expectEdges(searchCalls()[2] as string, usableViewport(partly));
      // The map's top edge moved down by 32 dp: the stale camera north is not reused.
      expect(bboxOf(searchCalls()[2] as string)[3]).toBeLessThan(committedNorth - 0.004);
    });

    it('a resize alone never searches and does not re-offer the committed area', async () => {
      await firstAreaSearch();
      await waitFor(() => expect(screen.queryByText('Search this area')).toBeNull());
      await resizeMap(MAP_AREA_HEIGHT - 64);
      await settle();
      expect(searchCalls()).toHaveLength(2);
      expect(screen.queryByText('Search this area')).toBeNull();
      // The next search after a sheet move reads the resized map, not the size at the last pan.
      await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
      await fold();
      await settle();
      expect(searchCalls()).toHaveLength(2);
      const [west, south, east, north] = live.bounds as [number, number, number, number];
      await moveMap([west + 0.02, south, east + 0.02, north]);
      await fireEvent.press(await screen.findByText('Search this area'));
      await waitFor(() => expect(searchCalls()).toHaveLength(3));
      expectEdges(searchCalls()[2] as string, usableViewport(COLLAPSED_COVER));
    });

    it('after Remove map area resizes the map back, an explicit search uses the live viewport', async () => {
      await firstAreaSearch();
      await resizeMap(MAP_AREA_HEIGHT - 64);
      // A pan on the smaller map records camera bounds for that size.
      await moveMap([88.605, 27.302, 88.665, 27.39]);
      await fireEvent.press(screen.getByLabelText('Remove map area'));
      expect(mockSetParams).toHaveBeenLastCalledWith(expect.objectContaining({ bbox: undefined }));
      await waitFor(() => expect(screen.queryByLabelText('Remove map area')).toBeNull());
      // The unfiltered first page is already cached, so removing the area sends nothing.
      expect(searchCalls()).toHaveLength(2);
      // The chip row goes and the map grows back with no camera event.
      await resizeMap(MAP_AREA_HEIGHT);
      await settle();
      expect(searchCalls()).toHaveLength(2);
      // The map went back to every stay, so the offer for the earlier place is gone.
      expect(lib().cameraCalls.at(-1)?.method).toBe('fitBounds');
      expect(screen.queryByText('Search this area')).toBeNull();
      await moveMap([88.61, 27.31, 88.67, 27.4]);
      await fireEvent.press(await screen.findByText('Search this area'));
      await waitFor(() => expect(searchCalls()).toHaveLength(3));
      expectEdges(searchCalls()[2] as string, usableViewport(COLLAPSED_COVER));
    });

    it('a resize while the conversion is pending restarts it with the new size', async () => {
      await pannedMap();
      await moveMap(EVENT);
      expect(await screen.findByText('Search this area')).toBeTruthy();
      const pending: (() => void)[] = [];
      (lib() as unknown as { unproject: unknown }).unproject = (point: [number, number]) => {
        const value = liveUnproject(point);
        return new Promise<[number, number]>((resolve) => pending.push(() => resolve(value)));
      };
      await fireEvent.press(screen.getByText('Search this area'));
      await resizeMap(MAP_AREA_HEIGHT - 64);
      for (let round = 0; round < 4 && searchCalls().length < 2; round += 1) {
        await act(async () => {
          pending.splice(0).forEach((release) => release());
        });
      }
      await waitFor(() => expect(searchCalls()).toHaveLength(2));
      expectEdges(searchCalls()[1] as string, usableViewport(COLLAPSED_COVER));
    });

    it('never submits stale bounds when the live map cannot convert coordinates', async () => {
      await pannedMap();
      await moveMap(EVENT);
      expect(await screen.findByText('Search this area')).toBeTruthy();
      lib().unproject = () => {
        throw new Error('map not ready');
      };
      await fireEvent.press(screen.getByText('Search this area'));
      await settle();
      expect(searchCalls()).toHaveLength(1);
    });
  });

  describe('the sheet follows the part of the map in view', () => {
    // Stay 1 is at 88.61, 27.31 and Stay 2 at 88.62, 27.32.
    const BOTH = [88.6, 27.28, 88.63, 27.33];
    const ONLY_2 = [88.615, 27.3, 88.645, 27.33];
    const NEITHER = [88.7, 27.3, 88.73, 27.33];
    const rest = (ms = 380) =>
      act(async () => {
        await new Promise((r) => setTimeout(r, ms));
      });
    const cards = () =>
      within(screen.getByTestId('sheet-results-list', { includeHiddenElements: true }))
        .queryAllByText(/^Stay \d$/, { includeHiddenElements: true })
        .map((node) => node.props.children as string);
    async function openMap(rows = results) {
      mockApiClient.mockImplementation(respond(rows));
      await renderResults();
      await screen.findByText(rows[0]!.name);
      await showMap();
      live.bounds = BOTH;
      lib().project = ([lng, lat]) => {
        const [west, south, east, north] = live.bounds as [number, number, number, number];
        return [
          ((lng - west) / (east - west)) * live.width,
          ((north - lat) / (north - south)) * live.height,
        ];
      };
      await rest();
    }

    it('lists only the stays in view once the map rests, and asks the API for nothing', async () => {
      await openMap();
      expect(cards()).toEqual(['Stay 1', 'Stay 2']);
      await moveMap(ONLY_2);
      // Not before the map has been still for a moment.
      await rest(120);
      expect(cards()).toEqual(['Stay 1', 'Stay 2']);
      await act(async () => (lib().mapProps?.onRegionWillChange as () => void)());
      await rest();
      expect(cards()).toEqual(['Stay 1', 'Stay 2']); // moving again
      await moveMap(ONLY_2);
      await rest();
      expect(cards()).toEqual(['Stay 2']);
      expect(within(sheet()).getByText('1 stay in this area')).toBeTruthy();
      expect(within(sheet()).getByText('3 in total')).toBeTruthy();
      expect(screen.getByLabelText('List the 1 stay on this map')).toBeTruthy();
      expect(searchCalls()).toHaveLength(1);
    });

    it('keeps its stays when it opens over them', async () => {
      await openMap();
      // Stay 1 lies in the strip that the half-open sheet covers and the folded one does not.
      await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
      await rest();
      expect(cards()).toEqual(['Stay 1', 'Stay 2']);
    });

    it('drops a selection that leaves the view, and keeps one that stays', async () => {
      await openMap();
      await fireEvent.press(await screen.findByTestId('map-marker-p2'));
      await moveMap(ONLY_2);
      await rest();
      expect(screen.getByTestId('map-preview')).toBeTruthy();
      await moveMap(NEITHER);
      await rest();
      expect(screen.queryByTestId('map-preview')).toBeNull();
      expect(screen.getByTestId('map-marker-p2').props.accessibilityState).toEqual({
        selected: false,
      });
    });

    describe('when the list shrinks before a failed scroll is tried again', () => {
      const LIST = 'sheet-results-list';
      const list = () => screen.getByTestId(LIST, { includeHiddenElements: true });
      const wait = (ms: number) =>
        act(async () => {
          jest.advanceTimersByTime(ms);
        });
      afterEach(() => jest.useRealTimers());

      /** Row 2 (Stay 2) cannot be reached yet; the list changes 50 ms later, before the retry. */
      async function shrinkDuringRetry(bounds: number[]) {
        await openMap();
        jest.useFakeTimers();
        const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex');
        await moveMap(bounds);
        await wait(VIEW_SETTLE_MS - 50);
        expect(cards()).toEqual(['Stay 1', 'Stay 2']);
        await act(async () => {
          list().props.onScrollToIndexFailed({
            index: 1,
            highestMeasuredFrameIndex: 0,
            averageItemLength: 100,
          });
        });
        await wait(60);
        return scroll;
      }

      it('scrolls to the same stay in its new row', async () => {
        const scroll = await shrinkDuringRetry(ONLY_2);
        expect(cards()).toEqual(['Stay 2']);
        expect(scroll).not.toHaveBeenCalled();
        await wait(200);
        expect(scroll.mock.calls.map(([target]) => target.index)).toEqual([0]);
      });

      it('does not scroll to a stay that has gone', async () => {
        const scroll = await shrinkDuringRetry(NEITHER);
        expect(cards()).toEqual([]);
        await wait(200);
        expect(scroll).not.toHaveBeenCalled();
      });
    });

    it('says when an area is empty, and leads back to every stay', async () => {
      await openMap();
      await moveMap(NEITHER);
      await rest();
      expect(within(sheet()).getByText('No PGs in this area')).toBeTruthy();
      await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
      const note = within(screen.getByTestId('nothing-in-view'));
      expect(note.getByText(/1 stay has no map pin\./)).toBeTruthy();
      lib().cameraCalls.length = 0;
      await fireEvent.press(note.getByLabelText('View all PGs'));
      expect(lib().cameraCalls).toEqual([
        { method: 'fitBounds', args: [[88.61, 27.31, 88.62, 27.32], expect.anything()] },
      ]);
      expect(screen.queryByText('Search this area')).toBeNull();
      await moveMap(BOTH, false);
      await rest();
      expect(cards()).toEqual(['Stay 1', 'Stay 2']);
      expect(searchCalls()).toHaveLength(1);
    });

    it('offers the way back on the map while the sheet is folded', async () => {
      await openMap();
      await moveMap(NEITHER);
      await rest();
      lib().cameraCalls.length = 0;
      await fireEvent.press(screen.getByTestId('map-view-all'));
      expect(lib().cameraCalls.map(({ method }) => method)).toEqual(['fitBounds']);
    });

    it('goes to the list when no stay has a pin', async () => {
      await openMap([item(3)]);
      expect(within(sheet()).getByText('No PGs in this area')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('map-view-all'));
      expect(await screen.findByLabelText('Show map')).toBeTruthy();
      expect(screen.getByText('Stay 3')).toBeTruthy();
    });

    it('keeps the usual empty message when nothing matches anywhere', async () => {
      mockApiClient.mockImplementation(respond([]));
      await renderResults();
      await screen.findByText('No stays live yet');
      await showMap();
      await rest();
      expect(within(sheet()).getByText('0 stays')).toBeTruthy();
      await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
      expect(screen.getAllByText('No stays live yet').length).toBeGreaterThan(0);
      expect(screen.queryByText('No PGs in this area')).toBeNull();
      expect(screen.queryByLabelText('View all PGs')).toBeNull();
    });
  });

  it('keeps the attribution credit above the sheet', async () => {
    await renderResults();
    await screen.findByText('Stay 1');
    await showMap();
    const style = (id: string) =>
      [screen.getByTestId(id).props.style].flat(3).reduce((a, b) => ({ ...a, ...b }), {});
    // Collapsed sheet: the credit sits just above it.
    expect(style('map-overlay').bottom).toBe(COLLAPSED_COVER + 8);
    expect(screen.getByTestId('map-credit')).toBeTruthy();
    // Partly expanded: the overlay moves up with the sheet (half of the 700 dp area).
    await fireEvent.press(within(sheet()).getByLabelText('Expand results'));
    expect(style('map-overlay').bottom).toBe(350 + 8);
    expect(lib().mapProps?.attribution).toBe(true);
  });
});

describe('T-26M native map configuration', () => {
  it('reads only the native public key and refuses to run without one', () => {
    expect(mapConfig.resolveNativeMapConfiguration({ key: '', dev: false })).toEqual({
      ok: false,
      reason: 'missing-key',
    });
    expect(mapConfig.resolveNativeMapConfiguration({ key: '  k1  ', dev: false })).toMatchObject({
      ok: true,
      source: 'geoapify',
      mapStyle: 'https://maps.geoapify.com/v1/styles/osm-bright-smooth/style.json?apiKey=k1',
    });
  });

  it('honours the fixture map only in development builds', () => {
    expect(mapConfig.resolveNativeMapConfiguration({ fixture: true, key: '', dev: false })).toEqual(
      { ok: false, reason: 'missing-key' },
    );
    const dev = mapConfig.resolveNativeMapConfiguration({ fixture: true, key: '', dev: true });
    expect(dev).toMatchObject({ ok: true, source: 'fixture' });
  });

  it('builds a fixture style that requests nothing from the network', () => {
    const style = JSON.stringify(mapConfig.buildFixtureStyle());
    expect(style).not.toMatch(/https?:|"url"|"tiles"|"glyphs"|"sprite"/);
  });
});
