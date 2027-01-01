import React from 'react';
import { BackHandler, Share, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import '../test-support/query-notifications';
import { ExploreScreen } from '../components/explore/explore-screen';
import { resolvePlace } from '../components/place-results';

type Params = Record<string, string | undefined>;
let mockParams: Params = {};
const mockListeners = new Set<() => void>();
const mockSetParams = jest.fn((next: Params) => {
  mockParams = Object.fromEntries(
    Object.entries({ ...mockParams, ...next }).filter(([, value]) => value !== undefined),
  );
  mockListeners.forEach((listener) => listener());
});
jest.mock('expo-router', () => {
  const { useSyncExternalStore } = jest.requireActual<typeof React>('react');
  const subscribe = (listener: () => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  };
  const router = { push: jest.fn(), setParams: (next: Params) => mockSetParams(next) };
  return {
    useRouter: () => router,
    useLocalSearchParams: () => useSyncExternalStore(subscribe, () => mockParams),
  };
});
const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));
jest.mock('expo-constants', () => ({ expoConfig: { scheme: 'dormiostay' } }));
jest.mock('../hooks/use-reduced-motion', () => ({ useReducedMotion: () => true }));
jest.mock('../hooks/use-save-attempt', () => ({
  useSaveAttempt: () => ({
    canSave: true,
    ready: true,
    isSaved: () => false,
    isPending: () => false,
    onSaveAttempt: jest.fn(),
    gate: null,
  }),
}));

const mockFocus = jest.fn();
jest.mock('../components/explore/explore-header', () => {
  const { useLayoutEffect } = jest.requireActual<typeof React>('react');
  const actual = jest.requireActual<typeof import('../components/explore/explore-header')>(
    '../components/explore/explore-header',
  );
  return {
    ExploreHeader: (props: import('../components/explore/explore-header').ExploreHeaderProps) => {
      useLayoutEffect(() => {
        if (props.inputRef.current) props.inputRef.current.focus = mockFocus;
      });
      return actual.ExploreHeader(props);
    },
  };
});

const TADONG = 'b138d8f0-e5bc-46a8-a46a-37529daba78d';
const CAMPUS = '0d7f3a52-0f5e-4c1b-9a43-5a1c2d3e4f50';
const locations = [
  {
    id: TADONG,
    name: 'Tadong',
    type: 'neighbourhood' as const,
    parent_id: null,
    latitude: null,
    longitude: null,
    aliases: ['Tadong Bazaar'],
    display_order: 1,
  },
];
const institutions = [
  {
    id: CAMPUS,
    name: 'ICFAI University',
    aliases: ['IUS'],
    location_id: TADONG,
    latitude: null,
    longitude: null,
  },
];
const stay = (n: number) => ({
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
  starting_monthly_rent: 6000,
  matching_available_beds: null,
  total_available_beds: 2,
  sharing_types: ['double'],
  location: null,
  cover_image: null,
  amenities: [],
  distance_km: null,
  distance_is_approximate: null,
  distance_label: null,
});
let stays: ReturnType<typeof stay>[] = [];
const searches = () =>
  mockApiClient.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('/prop'));

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 70));
  });
let BOTTOM = 34;
async function show(params: Params = {}, onGoHome = jest.fn()) {
  mockParams = params;
  await render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })}
    >
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 47, left: 0, right: 0, bottom: BOTTOM },
        }}
      >
        <ExploreScreen onGoHome={onGoHome} />
      </SafeAreaProvider>
    </QueryClientProvider>,
  );
  await settle();
}
const press = async (name: string | RegExp) => {
  await fireEvent.press(screen.getByRole('button', { name }));
  await settle();
};
const field = () => screen.getByLabelText('Search areas and campuses');
const styleOf = (node: { props: { style?: unknown } } | null | undefined) =>
  StyleSheet.flatten(node?.props.style as never) as Record<string, number>;

beforeEach(() => {
  jest.clearAllMocks();
  stays = [];
  BOTTOM = 34;
  mockApiClient.mockImplementation(async (url: string) => {
    if (url.startsWith('/properties'))
      return { items: stays, total: stays.length, page: 1, page_size: 12 };
    if (url === '/locations') return { items: locations };
    if (url === '/institutions') return { items: institutions };
    return { items: [] };
  });
});
afterEach(async () => {
  await settle();
  jest.restoreAllMocks();
});

describe('Explore search field', () => {
  it('opens the keyboard only when Home asked for it, and only once', async () => {
    await show({ location_id: TADONG });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 120)));
    expect(mockFocus).not.toHaveBeenCalled();
    expect(mockSetParams).not.toHaveBeenCalled();
    await screen.unmount();

    await show({ focus: '1' });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 120)));
    expect(mockSetParams).toHaveBeenCalledWith({ focus: undefined });
    expect(mockParams).toEqual({});
    expect(mockFocus).toHaveBeenCalledTimes(1);
  });

  it('searches an area by id, a campus by id, and anything else as text', async () => {
    await show({ gender_policy: 'girls' });
    await fireEvent(field(), 'focus');
    expect(screen.getByRole('button', { name: 'Stays in Tadong' })).toBeTruthy();
    await fireEvent.changeText(field(), 'tadong bazaar');
    await fireEvent(field(), 'submitEditing');
    expect(mockParams).toEqual({ location_id: TADONG, gender_policy: 'girls' });
    expect(field().props.value).toBe('Tadong');
    expect(screen.getByRole('button', { name: 'Area: Tadong · Sikkim' })).toBeTruthy();

    // The API cannot match a campus by text, so it is recognised from the catalog.
    await fireEvent(field(), 'focus');
    await fireEvent.changeText(field(), 'icfai');
    await fireEvent(field(), 'submitEditing');
    expect(mockParams).toEqual({ institution_id: CAMPUS, gender_policy: 'girls' });

    await fireEvent(field(), 'focus');
    await fireEvent.changeText(field(), '  Upper   Town ');
    await fireEvent(field(), 'submitEditing');
    expect(mockParams).toEqual({ location_query: 'Upper Town', gender_policy: 'girls' });
    await settle();
  });

  it('clears the place, and leaves it alone when the search is cancelled', async () => {
    await show({ location_id: TADONG, verified_only: 'true' });
    await fireEvent(field(), 'focus');
    await fireEvent.changeText(field(), 'x');
    await press('Clear search');
    expect(field().props.value).toBe('');
    await press('Cancel search');
    expect(field().props.value).toBe('Tadong');
    expect(mockParams.location_id).toBe(TADONG);
    await press('Clear search');
    expect(mockParams).toEqual({ verified_only: 'true' });
    expect(field().props.value).toBe('');
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
  });

  it('closes the suggestions with Android Back', async () => {
    let back: (() => unknown) | undefined;
    const remove = jest.fn();
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      back = handler as () => unknown;
      return { remove };
    });
    await show();
    await fireEvent(field(), 'focus');
    expect(screen.getByTestId('place-results')).toBeTruthy();
    await act(async () => expect(back?.()).toBe(true));
    expect(screen.queryByTestId('place-results')).toBeNull();
    expect(remove).toHaveBeenCalled();
  });

  it('never claims to search property names', () => {
    expect(resolvePlace('Hill View PG', locations, institutions)).toEqual({
      kind: 'query',
      location_query: 'Hill View PG',
      label: 'Hill View PG',
    });
    expect(resolvePlace('   ', locations, institutions)).toBeNull();
  });
});

describe('Explore filters', () => {
  it('switches the quick pills, and counts filters but not the place', async () => {
    stays = [stay(1)];
    await show({ location_id: TADONG });
    expect(screen.queryByTestId('filter-count')).toBeNull();
    expect(screen.getByRole('button', { name: 'Filter: All' })).toBeSelected();
    await press('Filter: Girls');
    await press('Filter: Verified');
    expect(screen.getByRole('button', { name: 'Filter: All' })).not.toBeSelected();
    expect(screen.getByTestId('filter-count')).toHaveTextContent('2');
    expect(searches().at(-1)).toBe(
      `/properties?location_id=${TADONG}&gender_policy=girls&verified_only=true&sort=relevance&page=1`,
    );
    await press('Filter: Boys');
    expect(mockParams).toMatchObject({ gender_policy: 'boys', verified_only: 'true' });
    await press('Filter: All');
    expect(mockParams).toEqual({ location_id: TADONG });
    expect(screen.queryByTestId('filter-count')).toBeNull();
  });

  it('applies the sheet only on Apply Filters, and opens it from the area label', async () => {
    await show();
    await press('Area: All Sikkim');
    await fireEvent.press(screen.getByRole('radio', { name: 'Tadong' }));
    await press('Close filters');
    expect(mockSetParams).not.toHaveBeenCalled();
    await press('Filters');
    expect(screen.getByRole('radio', { name: 'All Sikkim' })).toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: 'Under ₹6,000' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Recently Updated' }));
    await press('Apply Filters');
    expect(mockParams).toEqual({ max_rent: '5999', sort: 'recent' });
    expect(screen.getByRole('button', { name: 'Sort, currently Recently Updated' })).toBeTruthy();
  });
});

describe('Explore without stays', () => {
  it('tells an empty platform from an empty area and from filters that match nothing', async () => {
    await show();
    expect(screen.getByText('No stays live yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Browse all|Reset filters/ })).toBeNull();

    await act(async () => mockSetParams({ location_id: TADONG }));
    await settle();
    expect(screen.getByText('No stays in Tadong yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reset filters' })).toBeNull();

    await press('Filter: Girls');
    expect(screen.getByText('No stays match these filters')).toBeTruthy();
    await press('Reset filters');
    expect(mockParams).toEqual({ location_id: TADONG });
    await press('Browse all Sikkim');
    expect(mockParams).toEqual({});
    expect(screen.getByText('No stays live yet')).toBeTruthy();
  });

  it('shares DormioStay for the chosen area', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    await show({ location_id: TADONG });
    await press('Know a PG in Tadong? Share DormioStay');
    expect(share).toHaveBeenCalledTimes(1);
    expect(share.mock.calls[0]![0]).toMatchObject({ url: 'https://dormiostay.com' });
  });
});

describe('Room for the floating tab bar', () => {
  // A 64 dp pill, 26 dp above the bottom edge with a 34 dp inset.
  const BAR_TOP = 90;

  it('floats the Map pill above the bar, and scrolls the last stay clear of both', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const RN = require('react-native') as typeof import('react-native');
    jest
      .spyOn(RN, 'useWindowDimensions')
      .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
    stays = [stay(1), stay(2), stay(3)];
    await show();
    const pill = screen.getByTestId('view-toggle');
    expect(styleOf(pill.parent).bottom).toBe(BAR_TOP + 16);
    const list = screen.getByTestId('search-results-list');
    const padding = StyleSheet.flatten(list.props.contentContainerStyle).paddingBottom;
    expect(padding).toBeGreaterThanOrEqual(BAR_TOP + 16 + (styleOf(pill).minHeight ?? 0));
    // Single full-width column: 390 less the 16 dp margins on each side.
    const card = screen.getByRole('button', { name: /^Stay 1\./ }).parent;
    expect(styleOf(card).width).toBe(358);
  });

  it('rests the map sheet above the bar, and switches back to the list', async () => {
    await show({ map_fixture: '1' });
    await press('Show map');
    await fireEvent(screen.getByTestId('map-area'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 600 } },
    });
    await settle();
    expect(screen.getByText('0 stays')).toBeTruthy();
    // The credit sits on the sheet's top edge, so its offset is the height of the closed sheet.
    expect(styleOf(screen.getByTestId('map-overlay')).bottom).toBe(BAR_TOP + 8 + 76 + 8);
    await press('Expand results');
    expect(screen.getByText('No stays live yet')).toBeTruthy();
    await press('Show list');
    expect(screen.queryByTestId('map-area')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show map' })).toBeTruthy();
  });

  it.each([
    ['an iPhone home indicator', 34, 90],
    ['Android gesture navigation', 24, 80],
    ['Android buttons or no inset', 0, 76],
  ])('covers everything behind and under the bar with %s', async (_name, inset, barTop) => {
    BOTTOM = inset;
    stays = [stay(1), stay(2), stay(3)];
    await show({ map_fixture: '1' });
    const solid = () => screen.getByTestId('tab-bar-backdrop-solid');
    const covered = () => {
      expect(styleOf(solid()).height).toBe(barTop);
      expect(styleOf(screen.getByTestId('tab-bar-backdrop')).bottom).toBe(0);
      // What it hides cannot be pressed either.
      expect(solid().props.onStartShouldSetResponder()).toBe(true);
      return styleOf(solid()).backgroundColor;
    };
    expect(covered()).toBe('#f8f7fc');
    await press('Show map');
    expect(covered()).toBe('#ffffff');
  });
});
