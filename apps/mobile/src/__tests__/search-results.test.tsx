import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import '../test-support/query-notifications';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '../lib/api-client';
import { FeedbackProvider } from '../providers/feedback';
import { SessionProvider } from '../providers/session-context';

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
      setParams: mockSetParams,
    }),
    useLocalSearchParams: () => useSyncExternalStore(subscribe, () => mockParams),
    Stack: { Screen: () => null },
  };
});

const CAMPUS_A = '11111111-1111-4111-8111-111111111111';
const CAMPUS_B = '22222222-2222-4222-8222-222222222222';
const CAMPUS_NO_COORDS = '33333333-3333-4333-8333-333333333333';
const campus = (id: string, name: string, coords: boolean) => ({
  id,
  name,
  location_id: null,
  aliases: [],
  latitude: coords ? 27.3 : null,
  longitude: coords ? 88.6 : null,
});
// Reactive campus catalog: `data: undefined` models a catalog still loading (or failed).
type MockCatalog = { data: ReturnType<typeof campus>[] | undefined; isError: boolean };
const CAMPUSES = [
  campus(CAMPUS_A, 'Campus A', true),
  campus(CAMPUS_B, 'Campus B', true),
  campus(CAMPUS_NO_COORDS, 'Campus Hill', false),
];
let mockCatalog: MockCatalog = { data: [], isError: false };
const mockCatalogListeners = new Set<() => void>();
const mockCatalogRefetch = jest.fn();
const setCatalog = (next: MockCatalog) => {
  mockCatalog = next;
  mockCatalogListeners.forEach((listener) => listener());
};
const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));
jest.mock('../lib/master-data-api', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useSyncExternalStore } = require('react');
  const subscribe = (listener: () => void) => {
    mockCatalogListeners.add(listener);
    return () => mockCatalogListeners.delete(listener);
  };
  return {
    usePublicMasterData: () => {
      const catalog: MockCatalog = useSyncExternalStore(subscribe, () => mockCatalog);
      return {
        locations: { data: [], isError: false, refetch: jest.fn() },
        institutions: { ...catalog, refetch: mockCatalogRefetch },
        amenities: { data: [], isError: false, refetch: jest.fn() },
      };
    },
  };
});
jest.mock('../hooks/use-reduced-motion', () => ({ useReducedMotion: () => true }));

import { normalizeSearchParams } from '../../../discovery-search';
import {
  searchResultsQueryKey,
  useDiscoveryAvailability,
  usePropertySearchResults,
} from '../lib/public-discovery-api';
import * as ui from '../components/ui';
import SearchResultsScreen from '../../app/search';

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
  distance_km: null,
  distance_is_approximate: null,
  distance_label: null,
  ...extra,
});
const page = (pageNo: number, ids: number[], total: number) => ({
  items: ids.map((n) => item(n)),
  total,
  page: pageNo,
  page_size: 12,
});
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const pageOf = (path: string) => Number(new URLSearchParams(path.split('?')[1]).get('page'));
const searchCalls = () =>
  mockApiClient.mock.calls
    .map(([path]) => path as string)
    .filter((p) => p.startsWith('/properties'));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

/**
 * Waits inside act() until the screen is still: first for replies already on their way, then for the
 * 50 ms timer with which React Native's lists decide how many rows to draw after a change.
 */
const settle = () =>
  act(async () => {
    for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 60));
  });

async function renderResults(params: Params = {}) {
  mockParams = params;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const view = await render(
    <QueryClientProvider client={client}>
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <SessionProvider>
          <FeedbackProvider>
            <SearchResultsScreen />
          </FeedbackProvider>
        </SessionProvider>
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
  await settle();
  return { view, client };
}

const endReached = async () => {
  await fireEvent(screen.getByTestId('search-results-list'), 'endReached', { distanceFromEnd: 0 });
  await settle();
};

describe('Search results screen', () => {
  beforeEach(() => {
    mockApiClient.mockReset();
    mockPush.mockReset();
    mockSetParams.mockClear();
  });

  it('paginates the fixed 12-item pages, de-duplicates overlap and stops at the total', async () => {
    mockApiClient.mockImplementation(async (path: string) =>
      pageOf(path) === 1 ? page(1, range(1, 12), 14) : page(2, [12, 13, 14], 14),
    );
    await renderResults({ max_rent: '8000' });
    expect(await screen.findByText('14 stays · showing 12')).toBeTruthy();
    await endReached();
    expect(await screen.findByText('14 stays')).toBeTruthy();
    expect(await screen.findByText('You have seen all matching stays.')).toBeTruthy();
    await endReached();
    expect(searchCalls()).toEqual([
      '/properties?max_rent=8000&sort=relevance&page=1',
      '/properties?max_rent=8000&sort=relevance&page=2',
    ]);
    expect(searchCalls().some((p) => p.includes('page_size'))).toBe(false);
    for (const call of mockApiClient.mock.calls) expect(call[1]).toMatchObject({ skipAuth: true });
  });

  it('keeps loaded results and offers a retry when the next page fails', async () => {
    let failNext = true;
    mockApiClient.mockImplementation(async (path: string) => {
      if (pageOf(path) === 1) return page(1, range(1, 12), 20);
      if (failNext) throw new ApiError('NETWORK_ERROR', 'offline');
      return page(2, range(13, 20), 20);
    });
    await renderResults();
    await screen.findByText('20 stays · showing 12');
    await endReached();
    expect(await screen.findByText('More stays could not load.')).toBeTruthy();
    expect(screen.getByText('20 stays · showing 12')).toBeTruthy();
    // No automatic re-request loop while the failure is shown.
    await endReached();
    expect(searchCalls()).toHaveLength(2);
    failNext = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Retry loading more stays' }));
    expect(await screen.findByText('20 stays')).toBeTruthy();
  });

  it('refresh trims to page 1 and refetches only page 1', async () => {
    mockApiClient.mockImplementation(async (path: string) =>
      pageOf(path) === 1 ? page(1, range(1, 12), 30) : page(2, range(13, 24), 30),
    );
    await renderResults();
    await screen.findByText('30 stays · showing 12');
    await endReached();
    await screen.findByText('30 stays · showing 24');
    mockApiClient.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Refresh results' }));
    expect(await screen.findByText('30 stays · showing 12')).toBeTruthy();
    expect(searchCalls()).toEqual(['/properties?sort=relevance&page=1']);
  });

  it('never lets an older filter response overwrite newer results', async () => {
    const slow = deferred<unknown>();
    mockApiClient.mockImplementation((path: string) => {
      if (path.includes('gender_policy=girls')) return slow.promise;
      return Promise.resolve(page(1, [7], 1));
    });
    await renderResults({ gender_policy: 'girls' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove filter Girls' }));
    expect(await screen.findByText('1 stay')).toBeTruthy();
    await act(async () => slow.resolve(page(1, range(1, 12), 50)));
    expect(screen.getByText('1 stay')).toBeTruthy();
    expect(screen.queryByText(/50 stays/)).toBeNull();
    expect(mockSetParams).toHaveBeenLastCalledWith(
      expect.objectContaining({ gender_policy: undefined }),
    );
  });

  it('shows a failure, never zero results, and recovers on retry', async () => {
    mockApiClient.mockRejectedValueOnce(new ApiError('SERVER', 'x', 503));
    await renderResults();
    expect(await screen.findByText('Could not load properties')).toBeTruthy();
    expect(screen.queryByText(/0 stays|No stays match/)).toBeNull();
    mockApiClient.mockResolvedValueOnce(page(1, [1], 1));
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('1 stay')).toBeTruthy();
  });

  it('shows the disabled state when public search is not enabled', async () => {
    mockApiClient.mockRejectedValue(new ApiError('NOT_FOUND', 'x', 404));
    await renderResults();
    expect(await screen.findByText('Public search is not enabled yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Return to Explore' })).toBeTruthy();
    expect(screen.queryByText(/0 stays/)).toBeNull();
    await settle();
  });

  it('shows an honest empty state with a way to widen the search', async () => {
    mockApiClient.mockResolvedValue(page(1, [], 0));
    await renderResults({ verified_only: 'true' });
    expect(await screen.findByText('No stays match these filters')).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Clear all filters' })[0]!);
    expect(mockParams).toEqual({});
  });

  it('removes invalid deep-link values and says so', async () => {
    mockApiClient.mockResolvedValue(page(1, [1], 1));
    await renderResults({ location_id: 'not-a-uuid', sort: 'distance' });
    expect(
      await screen.findByText('Some filters in this link were not valid and were removed.'),
    ).toBeTruthy();
    expect(mockParams).toEqual({});
    expect(searchCalls()[0]).toBe('/properties?sort=relevance&page=1');
    await screen.findByText('1 stay');
    await settle();
  });

  it('opens the property placeholder and gates save for guests', async () => {
    mockApiClient.mockResolvedValue(page(1, [1], 1));
    await renderResults();
    await fireEvent.press(await screen.findByRole('button', { name: /^Stay 1\./ }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/properties/[slug]',
      params: { slug: 'stay-1' },
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Save Stay 1' }));
    await waitFor(() => expect(screen.getByText('Create student account')).toBeTruthy());
  });

  describe('distance sort after campus changes', () => {
    beforeEach(() => {
      mockCatalog = { data: CAMPUSES, isError: false };
      mockApiClient.mockResolvedValue(page(1, [1], 1));
    });
    afterEach(() => {
      mockCatalog = { data: [], isError: false };
    });

    const changeCampus = async (name: string) => {
      await fireEvent.press(screen.getByRole('button', { name: /^Filters/ }));
      await fireEvent.press(screen.getByRole('radio', { name }));
      await fireEvent.press(screen.getByRole('button', { name: 'Apply filters' }));
    };

    it('falls back to relevance when the new campus has no coordinates', async () => {
      await renderResults({ institution_id: CAMPUS_A, sort: 'distance' });
      await screen.findByText('1 stay');
      expect(searchCalls()[0]).toContain('sort=distance');
      await changeCampus('Campus Hill');
      expect(mockParams).toEqual({ institution_id: CAMPUS_NO_COORDS });
      await waitFor(() =>
        expect(searchCalls().at(-1)).toBe(
          `/properties?institution_id=${CAMPUS_NO_COORDS}&sort=relevance&page=1`,
        ),
      );
      expect(searchCalls().filter((p) => p.includes('sort=distance'))).toHaveLength(1);
      await settle();
    });

    it('keeps distance when the new campus supports it', async () => {
      await renderResults({ institution_id: CAMPUS_A, sort: 'distance' });
      await screen.findByText('1 stay');
      await changeCampus('Campus B');
      expect(mockParams).toEqual({ institution_id: CAMPUS_B, sort: 'distance' });
      await waitFor(() =>
        expect(searchCalls().at(-1)).toBe(
          `/properties?institution_id=${CAMPUS_B}&sort=distance&page=1`,
        ),
      );
      await settle();
    });

    it('resets distance when the campus is removed in the sheet or by its chip', async () => {
      await renderResults({ institution_id: CAMPUS_A, sort: 'distance' });
      await screen.findByText('1 stay');
      await changeCampus('Any campus');
      expect(mockParams).toEqual({});

      mockParams = { institution_id: CAMPUS_A, sort: 'distance' };
      await act(async () => mockListeners.forEach((listener) => listener()));
      await fireEvent.press(await screen.findByRole('button', { name: 'Remove filter Campus A' }));
      expect(mockParams).toEqual({});
      expect(searchCalls().every((p) => !p.includes('sort=distance') || p.includes(CAMPUS_A))).toBe(
        true,
      );
      await settle();
    });
  });

  describe('disabled discovery overrides cached results', () => {
    const assertDisabledOnly = () => {
      expect(screen.getByText('Public search is not enabled yet')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /^Stay \d+\./ })).toBeNull();
      expect(screen.queryByText(/\d+ stays?( ·|$)/)).toBeNull();
      expect(screen.queryByText('You have seen all matching stays.')).toBeNull();
      expect(screen.queryByText(/Loading more stays|More stays could not load/)).toBeNull();
      expect(screen.queryByText(/Showing earlier results/)).toBeNull();
      expect(screen.queryByText(/beds? left|Currently full/)).toBeNull();
    };

    it('replaces a populated list after a refresh returns 404', async () => {
      let disabled = false;
      mockApiClient.mockImplementation(async (path: string) => {
        if (disabled) throw new ApiError('NOT_FOUND', 'x', 404);
        return pageOf(path) === 1 ? page(1, range(1, 12), 30) : page(2, range(13, 24), 30);
      });
      await renderResults();
      await screen.findByText('30 stays · showing 12');
      expect(screen.getAllByText('2 beds left').length).toBeGreaterThan(0);
      disabled = true;
      await fireEvent.press(screen.getByRole('button', { name: 'Refresh results' }));
      expect(await screen.findByText('Public search is not enabled yet')).toBeTruthy();
      assertDisabledOnly();
      // Pagination is off: reaching the end requests nothing more.
      const before = searchCalls().length;
      await endReached();
      expect(searchCalls()).toHaveLength(before);
      await settle();
    });

    it('replaces a populated list when the next page returns 404', async () => {
      mockApiClient.mockImplementation(async (path: string) => {
        if (pageOf(path) === 2) throw new ApiError('NOT_FOUND', 'x', 404);
        return page(1, range(1, 12), 30);
      });
      await renderResults();
      await screen.findByText('30 stays · showing 12');
      await endReached();
      expect(await screen.findByText('Public search is not enabled yet')).toBeTruthy();
      assertDisabledOnly();
      await settle();
    });

    it('ignores an older in-flight page that resolves after the 404', async () => {
      const slowPage2 = deferred<unknown>();
      let disabled = false;
      mockApiClient.mockImplementation((path: string) => {
        if (disabled) return Promise.reject(new ApiError('NOT_FOUND', 'x', 404));
        return pageOf(path) === 1 ? Promise.resolve(page(1, range(1, 12), 30)) : slowPage2.promise;
      });
      await renderResults();
      await screen.findByText('30 stays · showing 12');
      await endReached();
      await screen.findByText('Loading more stays…');
      disabled = true;
      await fireEvent.press(screen.getByRole('button', { name: 'Refresh results' }));
      expect(await screen.findByText('Public search is not enabled yet')).toBeTruthy();
      await act(async () => slowPage2.resolve(page(2, range(13, 24), 30)));
      await settle();
      assertDisabledOnly();
    });

    it('still keeps earlier results for an ordinary transient refresh failure', async () => {
      let failing = false;
      mockApiClient.mockImplementation(async () => {
        if (failing) throw new ApiError('NETWORK_ERROR', 'offline');
        return page(1, [1, 2], 2);
      });
      await renderResults();
      await screen.findByText('2 stays');
      failing = true;
      await fireEvent.press(screen.getByRole('button', { name: 'Refresh results' }));
      expect(
        await screen.findByText('You appear to be offline. Showing earlier results.'),
      ).toBeTruthy();
      expect(screen.getByRole('button', { name: /^Stay 1\./ })).toBeTruthy();
      expect(screen.queryByText('Public search is not enabled yet')).toBeNull();
    });
  });

  it('returns focus to the surviving Filters trigger after Apply and Cancel', async () => {
    mockApiClient.mockResolvedValue(page(1, [1], 1));
    const focusSpy = jest
      .spyOn(AccessibilityInfo, 'setAccessibilityFocus')
      .mockImplementation(() => {});
    const handleSpy = jest
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      .spyOn(require('react-native') as typeof import('react-native'), 'findNodeHandle')
      .mockImplementation((node) => (node ? 7 : null));
    try {
      await renderResults();
      await screen.findByText('1 stay');
      for (const action of ['Apply filters', 'Cancel']) {
        focusSpy.mockClear();
        handleSpy.mockClear();
        await fireEvent.press(screen.getByRole('button', { name: /^Filters/ }));
        await fireEvent.press(screen.getByRole('button', { name: action }));
        // The handle that received focus belongs to the toolbar Filters button, still mounted.
        expect(focusSpy).toHaveBeenCalledWith(7);
        expect(handleSpy.mock.calls.at(-1)![0]).toBeTruthy();
        expect(screen.getByRole('button', { name: /^Filters/ })).toBeTruthy();
      }
      await settle();
    } finally {
      focusSpy.mockRestore();
      handleSpy.mockRestore();
    }
  });

  describe('effective search state: Distance on every entry path', () => {
    const distanceCalls = () => searchCalls().filter((p) => p.includes('sort=distance'));
    beforeEach(() => {
      mockCatalogRefetch.mockReset();
      mockApiClient.mockResolvedValue(page(1, [1], 1));
    });
    afterEach(() => {
      mockCatalog = { data: [], isError: false };
    });

    it('direct route, campus with coordinates: one Distance request, route kept', async () => {
      mockCatalog = { data: CAMPUSES, isError: false };
      await renderResults({ institution_id: CAMPUS_A, sort: 'distance' });
      await screen.findByText('1 stay');
      expect(searchCalls()).toEqual([
        `/properties?institution_id=${CAMPUS_A}&sort=distance&page=1`,
      ]);
      expect(mockSetParams).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: /^Sort, currently Distance/ })).toBeTruthy();
    });

    it('direct route, campus without coordinates: never sends Distance, route corrected', async () => {
      mockCatalog = { data: CAMPUSES, isError: false };
      await renderResults({ institution_id: CAMPUS_NO_COORDS, sort: 'distance' });
      await screen.findByText('1 stay');
      await settle();
      expect(searchCalls()).toEqual([
        `/properties?institution_id=${CAMPUS_NO_COORDS}&sort=relevance&page=1`,
      ]);
      expect(mockParams).toEqual({ institution_id: CAMPUS_NO_COORDS });
      expect(mockSetParams).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: 'Sort, currently Most Relevant' })).toBeTruthy();
    });

    it('direct route, campus missing from the catalog: relevance', async () => {
      mockCatalog = { data: CAMPUSES, isError: false };
      const unknownCampus = '44444444-4444-4444-8444-444444444444';
      await renderResults({ institution_id: unknownCampus, sort: 'distance' });
      await screen.findByText('1 stay');
      await settle();
      expect(distanceCalls()).toEqual([]);
      expect(searchCalls()).toHaveLength(1);
    });

    it.each([
      ['with coordinates', CAMPUS_A, 'distance'],
      ['without coordinates', CAMPUS_NO_COORDS, 'relevance'],
    ])(
      'direct route while the catalog loads: defers, then sends one request for a campus %s',
      async (_label, id, sort) => {
        mockCatalog = { data: undefined, isError: false };
        await renderResults({ institution_id: id, sort: 'distance' });
        expect(screen.getByLabelText('Loading stays')).toBeTruthy();
        await settle();
        expect(searchCalls()).toEqual([]);
        // Pull-to-refresh while unknown reloads the catalog, never the search (the Refresh
        // button is disabled while nothing has loaded).
        expect(screen.getByRole('button', { name: 'Refresh results' })).toBeDisabled();
        const control = screen.getByTestId('search-results-list').props
          .refreshControl as React.ReactElement<{ onRefresh: () => Promise<void> }>;
        await act(async () => {
          await control.props.onRefresh();
        });
        expect(mockCatalogRefetch).toHaveBeenCalled();
        expect(searchCalls()).toEqual([]);
        await act(async () => setCatalog({ data: CAMPUSES, isError: false }));
        await screen.findByText('1 stay');
        await settle();
        expect(searchCalls()).toEqual([`/properties?institution_id=${id}&sort=${sort}&page=1`]);
      },
    );

    it('catalog failure: no request, explicit retry or relevance fallback', async () => {
      mockCatalog = { data: undefined, isError: true };
      await renderResults({ institution_id: CAMPUS_A, sort: 'distance' });
      expect(await screen.findByText('Campus details could not load')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Retry loading campus' }));
      expect(mockCatalogRefetch).toHaveBeenCalledTimes(1);
      expect(searchCalls()).toEqual([]);
      await fireEvent.press(screen.getByRole('button', { name: 'Sort by relevance instead' }));
      await screen.findByText('1 stay');
      expect(searchCalls()).toEqual([
        `/properties?institution_id=${CAMPUS_A}&sort=relevance&page=1`,
      ]);
      expect(mockParams).toEqual({ institution_id: CAMPUS_A });
    });

    it('restored route on a mounted screen: unsupported Distance is never sent', async () => {
      mockCatalog = { data: CAMPUSES, isError: false };
      await renderResults();
      await screen.findByText('1 stay');
      mockParams = { institution_id: CAMPUS_NO_COORDS, sort: 'distance' };
      await act(async () => mockListeners.forEach((listener) => listener()));
      await settle();
      expect(distanceCalls()).toEqual([]);
      expect(mockParams).toEqual({ institution_id: CAMPUS_NO_COORDS });
    });

    it('catalog refresh that drops coordinates moves Distance to relevance', async () => {
      mockCatalog = { data: CAMPUSES, isError: false };
      await renderResults({ institution_id: CAMPUS_A, sort: 'distance' });
      await screen.findByText('1 stay');
      await act(async () =>
        setCatalog({ data: [campus(CAMPUS_A, 'Campus A', false)], isError: false }),
      );
      await settle();
      expect(searchCalls()).toEqual([
        `/properties?institution_id=${CAMPUS_A}&sort=distance&page=1`,
        `/properties?institution_id=${CAMPUS_A}&sort=relevance&page=1`,
      ]);
      expect(mockParams).toEqual({ institution_id: CAMPUS_A });
    });
  });

  describe('disabled-discovery boundary survives retries and cache writes', () => {
    const refreshBtn = () => screen.getByRole('button', { name: 'Refresh results' });
    const noRows = () => {
      expect(screen.queryByRole('button', { name: /^Stay \d+\./ })).toBeNull();
      expect(screen.queryByText(/\d+ stays?( ·|$)/)).toBeNull();
      expect(screen.queryByText(/Showing earlier results|You have seen all/)).toBeNull();
    };
    // Populated (two pages loaded), then a refresh confirms discovery is disabled.
    async function populatedThenDisabled(next: () => Promise<unknown>) {
      let phase: 'ok' | 'disabled' | 'next' = 'ok';
      mockApiClient.mockImplementation((path: string) => {
        if (phase === 'disabled') return Promise.reject(new ApiError('NOT_FOUND', 'x', 404));
        if (phase === 'next') return next();
        return Promise.resolve(
          pageOf(path) === 1 ? page(1, range(1, 12), 30) : page(2, range(13, 24), 30),
        );
      });
      await renderResults();
      await screen.findByText('30 stays · showing 12');
      await endReached();
      await screen.findByText('30 stays · showing 24');
      phase = 'disabled';
      await fireEvent.press(refreshBtn());
      await screen.findByText('Public search is not enabled yet');
      noRows();
      phase = 'next';
    }

    it('success → 404 → refresh pending: no cached rows', async () => {
      const pending = deferred<unknown>();
      await populatedThenDisabled(() => pending.promise);
      await fireEvent.press(refreshBtn());
      expect(screen.getByText('Public search is not enabled yet')).toBeTruthy();
      noRows();
      await act(async () => pending.reject(new ApiError('NOT_FOUND', 'x', 404)));
      await settle();
      noRows();
    });

    it('success → 404 → offline failure: no cached rows', async () => {
      await populatedThenDisabled(() => Promise.reject(new ApiError('NETWORK_ERROR', 'offline')));
      await fireEvent.press(refreshBtn());
      expect(await screen.findByText('You appear to be offline')).toBeTruthy();
      noRows();
      // Pull-to-refresh / Try again again: still nothing from before the 404.
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      await settle();
      noRows();
    });

    it('success → 404 → recovery: only the recovered results appear', async () => {
      await populatedThenDisabled(() => Promise.resolve(page(1, [90, 91], 2)));
      await fireEvent.press(refreshBtn());
      expect(await screen.findByText('2 stays')).toBeTruthy();
      expect(screen.getByRole('button', { name: /^Stay 90\./ })).toBeTruthy();
      expect(screen.queryByRole('button', { name: /^Stay (1|12|24)\./ })).toBeNull();
      expect(screen.queryByText('Public search is not enabled yet')).toBeNull();
      expect(await screen.findByText('You have seen all matching stays.')).toBeTruthy();
    });

    it('a late page response cannot restore pre-404 content, even after more refreshes', async () => {
      const latePage = deferred<unknown>();
      let phase: 'ok' | 'disabled' | 'pending' = 'ok';
      const pendingRefresh = deferred<unknown>();
      mockApiClient.mockImplementation((path: string) => {
        if (phase === 'disabled') return Promise.reject(new ApiError('NOT_FOUND', 'x', 404));
        if (phase === 'pending') return pendingRefresh.promise;
        return pageOf(path) === 1 ? Promise.resolve(page(1, range(1, 12), 30)) : latePage.promise;
      });
      await renderResults();
      await screen.findByText('30 stays · showing 12');
      await endReached();
      phase = 'disabled';
      await fireEvent.press(refreshBtn());
      await screen.findByText('Public search is not enabled yet');
      await act(async () => latePage.resolve(page(2, range(13, 24), 30)));
      phase = 'pending';
      await fireEvent.press(refreshBtn());
      await settle();
      noRows();
      await act(async () => pendingRefresh.reject(new ApiError('NETWORK_ERROR', 'offline')));
      await settle();
      noRows();
    });

    it('filter changes keep pre-404 cached results of another filter set hidden', async () => {
      const refetchA = deferred<unknown>();
      let phase: 'ok' | 'b404' | 'refetchA' = 'ok';
      mockApiClient.mockImplementation(() => {
        if (phase === 'b404') return Promise.reject(new ApiError('NOT_FOUND', 'x', 404));
        if (phase === 'refetchA') return refetchA.promise;
        return Promise.resolve(page(1, [1, 2], 2));
      });
      await renderResults({ gender_policy: 'girls' });
      await screen.findByText('2 stays');
      phase = 'b404';
      await fireEvent.press(screen.getByRole('button', { name: 'Remove filter Girls' }));
      await screen.findByText('Public search is not enabled yet');
      // Back to the first filter set, whose results are still in the cache from before the 404.
      phase = 'refetchA';
      mockParams = { gender_policy: 'girls' };
      await act(async () => mockListeners.forEach((listener) => listener()));
      await settle();
      noRows();
      // Its cached data is not reused as current: a fresh request is made.
      expect(searchCalls().at(-1)).toBe('/properties?gender_policy=girls&sort=relevance&page=1');
      await act(async () => refetchA.resolve(page(1, [5], 1)));
      expect(await screen.findByText('1 stay')).toBeTruthy();
      expect(screen.queryByRole('button', { name: /^Stay 1\./ })).toBeNull();
    });
  });
});

describe('Distance execution with cached pages', () => {
  afterEach(() => {
    mockCatalog = { data: [], isError: false };
  });

  it.each([true, false])(
    'blocks current and queued events until support resolves (%s)',
    async (supported) => {
      mockApiClient
        .mockReset()
        .mockImplementation(async (path: string) =>
          pageOf(path) === 1 ? page(1, range(1, 12), 30) : page(2, range(13, 24), 30),
        );
      mockCatalog = { data: CAMPUSES, isError: false };
      await renderResults({ institution_id: CAMPUS_A, sort: 'distance' });
      await screen.findByText('30 stays · showing 12');
      const list = screen.getByTestId('search-results-list');
      const queuedEnd = list.props.onEndReached;
      const queuedRefresh = list.props.refreshControl.props.onRefresh;
      await act(async () => setCatalog({ data: undefined, isError: false }));
      await act(async () => {
        queuedEnd();
        await queuedRefresh();
      });
      await endReached();
      expect(searchCalls()).toEqual([
        `/properties?institution_id=${CAMPUS_A}&sort=distance&page=1`,
      ]);
      expect(screen.getByLabelText('Loading stays')).toBeTruthy();
      expect(screen.queryByText(/30 stays/)).toBeNull();
      expect(screen.queryByRole('button', { name: /^Stay 1\./ })).toBeNull();
      await act(async () =>
        setCatalog({ data: [campus(CAMPUS_A, 'A', supported)], isError: false }),
      );
      await screen.findByText('30 stays · showing 12');
      await endReached();
      await screen.findByText('30 stays · showing 24');
      const sort = supported ? 'distance' : 'relevance';
      expect(searchCalls().slice(1)).toEqual([
        ...(supported ? [] : [`/properties?institution_id=${CAMPUS_A}&sort=relevance&page=1`]),
        `/properties?institution_id=${CAMPUS_A}&sort=${sort}&page=2`,
      ]);
    },
  );

  it('detaches from an in-flight multi-page refetch before it can start the next Distance page', async () => {
    mockCatalog = { data: CAMPUSES, isError: false };
    mockApiClient
      .mockReset()
      .mockImplementation(async (path: string) =>
        pageOf(path) === 1 ? page(1, range(1, 12), 30) : page(2, range(13, 24), 30),
      );
    const { client } = await renderResults({ institution_id: CAMPUS_A, sort: 'distance' });
    await screen.findByText('30 stays · showing 12');
    await endReached();
    await screen.findByText('30 stays · showing 24');
    const pending = deferred<unknown>();
    mockApiClient.mockImplementationOnce(() => pending.promise);
    const key = searchResultsQueryKey({ institution_id: CAMPUS_A, sort: 'distance' });
    let completion: Promise<void>;
    await act(async () => {
      completion = client.refetchQueries({ queryKey: key, exact: true });
    });
    expect(searchCalls().map(pageOf)).toEqual([1, 2, 1]);
    await act(async () => setCatalog({ data: undefined, isError: false }));
    expect(mockApiClient.mock.calls[2]?.[1].signal.aborted).toBe(true);
    await act(async () => {
      pending.resolve(page(1, range(1, 12), 30));
      await completion;
    });
    await settle();
    expect(searchCalls().map(pageOf)).toEqual([1, 2, 1]);
    expect(screen.getByLabelText('Loading stays')).toBeTruthy();
  });

  it('a retained search retry cannot run after catalog failure', async () => {
    mockApiClient.mockReset().mockRejectedValue(new ApiError('NETWORK_ERROR', 'offline'));
    mockCatalog = { data: CAMPUSES, isError: false };
    const buttons = jest.spyOn(ui, 'Button');
    await renderResults({ institution_id: CAMPUS_A, sort: 'distance' });
    await screen.findByRole('button', { name: 'Try again' });
    const retry = buttons.mock.calls.find(([props]) => props.label === 'Try again')![0].onPress!;
    buttons.mockRestore();
    await act(async () => setCatalog({ data: undefined, isError: true }));
    await act(async () => {
      retry();
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Retry loading campus' }));
    expect(searchCalls()).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Sort by relevance instead' })).toBeTruthy();
  });
});

describe('concurrent discovery responses on a shared QueryClient', () => {
  const setup = () => {
    const client = new QueryClient({
      defaultOptions: { queries: { gcTime: Infinity, retry: false } },
    });
    const requests: ReturnType<typeof deferred<unknown>>[] = [];
    mockApiClient.mockReset().mockImplementation(() => {
      const request = deferred<unknown>();
      requests.push(request);
      return request.promise;
    });
    const mount = (location: string) =>
      renderHook(
        () => {
          const query = usePropertySearchResults(
            normalizeSearchParams({ location_query: location }),
          );
          const gate = useDiscoveryAvailability();
          return {
            query,
            gate,
            visible: !gate.disabled && !!query.data && gate.pagesAreCurrent(query.data.pages),
          };
        },
        {
          wrapper: ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={client}>{children}</QueryClientProvider>
          ),
        },
      );
    const finish = async (index: number, status: 200 | 404) => {
      await act(async () => {
        const request = requests[index]!;
        if (status === 404) request.reject(new ApiError('NOT_FOUND', 'disabled', 404));
        else request.resolve(page(1, [index + 1], 1));
      });
      await settle();
    };
    return { client, mount, finish, requests };
  };

  it('requires a post-cutoff response across cache writes, remount and recovery', async () => {
    const { client, mount, finish } = setup();
    await mount('A');
    const b = await mount('B');
    await finish(0, 404);
    expect(b.result.current.gate.disabled).toBe(true);
    await finish(1, 200);
    const old = b.result.current.query.data!;
    expect(old.pages[0]?.items[0]?.name).toBe('Stay 2');
    expect(b.result.current.visible).toBe(false);
    await b.unmount();
    const key = searchResultsQueryKey({ location_query: 'B' });
    client.setQueryData(key, { ...old, pages: [...old.pages] });
    const again = await mount('B');
    expect(again.result.current.visible).toBe(false);
    const c = await mount('C');
    expect(searchCalls()).toHaveLength(4);
    await finish(3, 200);
    expect(c.result.current.visible).toBe(true);
    expect(again.result.current.visible).toBe(false);
    await finish(2, 200);
    expect(again.result.current.visible).toBe(true);
    expect(c.result.current.gate.pagesAreCurrent(old.pages)).toBe(false);
  });

  it('a second disabling response advances the cutoff during recovery', async () => {
    const { mount, finish } = setup();
    await mount('A');
    await finish(0, 404);
    const b = await mount('B');
    const c = await mount('C');
    await finish(1, 404);
    await finish(2, 200);
    expect(b.result.current.gate.disabled).toBe(true);
    expect(c.result.current.visible).toBe(false);
    const d = await mount('D');
    await finish(3, 200);
    expect(d.result.current.visible).toBe(true);
    expect(c.result.current.visible).toBe(false);
    expect(searchCalls()).toHaveLength(4);
  });

  it('ignores an obsolete 404 after a newer validated success', async () => {
    const { mount, finish } = setup();
    await mount('A');
    const b = await mount('B');
    await finish(1, 200);
    await finish(0, 404);
    expect(b.result.current.visible).toBe(true);
    expect(searchCalls()).toHaveLength(2);
  });

  it('malformed success cannot clear a confirmed 404', async () => {
    const { mount, finish, requests } = setup();
    await mount('A');
    await finish(0, 404);
    const b = await mount('B');
    await act(async () => requests[1]!.resolve({ items: [] }));
    await settle();
    expect(b.result.current.query.error).toMatchObject({ code: 'INVALID_RESPONSE' });
    expect(b.result.current.gate.disabled).toBe(true);
    const c = await mount('C');
    await finish(2, 200);
    expect(c.result.current.visible).toBe(true);
  });

  it('an aborted recovery cannot release the latch even if the transport resolves', async () => {
    const { mount, finish } = setup();
    const a = await mount('A');
    await finish(0, 404);
    const b = await mount('B');
    await b.unmount();
    expect(mockApiClient.mock.calls[1]?.[1].signal.aborted).toBe(true);
    await finish(1, 200);
    expect(a.result.current.gate.disabled).toBe(true);
    const c = await mount('C');
    await finish(2, 200);
    expect(c.result.current.visible).toBe(true);
  });
});
