// T-27M native property details screen: content, gallery and viewer, map and campus, gated
// actions, view counting and the safe unavailable states.
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import '../test-support/query-notifications';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FeedbackProvider } from '../providers/feedback';
import { SessionProvider } from '../providers/session-context';
import { ApiError } from '../lib/api-client';
import type { MapLibreMockState } from '../../__mocks__/@maplibre/maplibre-react-native';

type Params = Record<string, string | undefined>;
let mockParams: Params = {};
const mockListeners = new Set<() => void>();
const mockPush = jest.fn();
const mockReplace = jest.fn();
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
      replace: mockReplace,
      back: jest.fn(),
      canGoBack: () => true,
      setParams: mockSetParams,
    }),
    useLocalSearchParams: () => useSyncExternalStore(subscribe, () => mockParams),
    useNavigation: () => ({ setParams: mockSetParams }),
    Stack: { Screen: () => null },
  };
});

const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

const CAMPUS = '6b34e2c7-ea08-4b8b-9c09-8086cfea4edd';
const RETIRED_CAMPUS = '0f6c3a52-9d0e-4b0f-8f61-3a1d2c4b5e6f';
jest.mock('../lib/master-data-api', () => ({
  usePublicMasterData: () => ({
    institutions: {
      data: [
        {
          id: '6b34e2c7-ea08-4b8b-9c09-8086cfea4edd',
          name: 'Sikkim Manipal Institute',
          aliases: [],
          location_id: 'l1',
          latitude: 27.3,
          longitude: 88.6,
        },
      ],
      isSuccess: true,
      isPending: false,
      isError: false,
      fetchStatus: 'idle',
      refetch: jest.fn(),
    },
  }),
}));

type MockAuth = {
  status: 'loading' | 'authenticated' | 'guest';
  user: { id: string; role: string; email: string; email_verified: boolean } | null;
  sessionGeneration: number;
};
let mockAuth: MockAuth = { status: 'guest', user: null, sessionGeneration: 0 };
const authValue = () => ({
  ...mockAuth,
  profile: null,
  authDisabled: false,
  sessionNotice: null,
  clearSessionNotice: jest.fn(),
  login: jest.fn(),
  logout: jest.fn(),
  syncProfile: jest.fn(),
  credentialForUser: (id: string) => `session-for-${id}`,
  refreshSession: jest.fn(),
});
jest.mock('../providers/auth-context', () => ({
  useAuth: () => authValue(),
  useOptionalAuth: () => authValue(),
}));

const mockRecordView = jest.fn<Promise<void>, [string, string | null]>(async () => undefined);
jest.mock('../lib/property-view', () => ({
  recordNativePropertyView: (slug: string, bearer: string | null) => mockRecordView(slug, bearer),
}));
const mockShare = jest.fn<Promise<string>, [string, string]>(async () => 'shared');
jest.mock('../lib/property-share', () => ({
  shareProperty: (slug: string, name: string) => mockShare(slug, name),
}));
jest.mock('../hooks/use-reduced-motion', () => ({ useReducedMotion: () => true }));

import PropertyDetailScreen from '../../app/properties/[slug]';

const lib = () =>
  (globalThis as { __maplibreMock?: MapLibreMockState }).__maplibreMock ??
  ({ loads: 0 } as MapLibreMockState);

const room = (id: string, rent: number, available: number, extra: object = {}) => ({
  id,
  sharing_type: 'double',
  description: null,
  monthly_rent: rent,
  security_deposit: rent * 2,
  additional_charges: null,
  total_beds: 4,
  available_beds: available,
  ...extra,
});
const image = (id: string, order: number, cover = false) => ({
  id,
  url: `https://res.cloudinary.com/demo/image/upload/${id}.jpg`,
  alt_text: `Photo ${id}`,
  sort_order: order,
  is_cover: cover,
});
function detail(extra: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    name: 'Hilltop Residency',
    slug: 'hilltop-residency',
    category_id: 'c1',
    category_name: 'Girls PG',
    description: 'Quiet rooms ten minutes from campus.',
    gender_policy: 'girls',
    food_policy: 'included',
    visitor_policy: 'allowed_daytime',
    curfew_time: '22:00:00',
    smoking_policy: null,
    verification_status: 'verified',
    published_at: '2026-11-01T00:00:00Z',
    last_availability_update_at: new Date(Date.now() - 2 * 86_400_000).toISOString(),
    updated_at: '2026-12-01T00:00:00Z',
    location: {
      location_id: 'l1',
      location_name: 'Tadong',
      public_address_text: 'Near Tadong market',
      public_latitude: 27.31,
      public_longitude: 88.61,
      landmark: 'Opposite the post office',
      is_exact_location: false,
    },
    rooms: [room('r1', 6500, 2), room('r2', 9000, 0, { sharing_type: 'single' })],
    images: [image('b', 2), image('a', 1, true), image('c', 3)],
    amenities: [
      { id: 'am1', name: 'Wi-Fi', icon: 'wifi' },
      { id: 'am2', name: 'Power backup', icon: null },
    ],
    distance_km: null,
    distance_is_approximate: null,
    distance_label: null,
    ...extra,
  };
}
const similar = (n: number) => ({
  id: `s${n}`,
  name: `Nearby Stay ${n}`,
  slug: `nearby-stay-${n}`,
  category_id: 'c1',
  category_name: 'PG',
  gender_policy: 'coed',
  verification_status: 'unverified',
  published_at: null,
  updated_at: '2026-12-01T00:00:00Z',
  last_availability_update_at: null,
  starting_monthly_rent: 5000 + n,
  matching_available_beds: null,
  total_available_beds: 1,
  sharing_types: ['double'],
  location: null,
  cover_image: null,
  amenities: [],
  distance_km: null,
  distance_is_approximate: null,
  distance_label: null,
});

type Handler = (path: string) => unknown;
let detailHandler: Handler = () => detail();
const detailCalls = () =>
  mockApiClient.mock.calls
    .map(([p]) => p as string)
    .filter((p) => p.startsWith('/properties/') && !p.includes('/reviews'));
/** Reviews have their own suite (t39m-reviews); here they are only not there yet. */
const noReviews = {
  summary: {
    review_count: 0,
    rating_avg: null,
    distribution: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
    sub_rating_avgs: { cleanliness: null, food: null, wifi_power: null, safety: null },
  },
  items: [],
  total: 0,
  limit: 5,
  offset: 0,
  viewer_state: {
    can_review: false,
    ineligible_reason: null,
    my_reviews: [],
    eligible_visits: [],
    is_owner: false,
  },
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

const clients: QueryClient[] = [];
async function renderScreen(params: Params = { slug: 'hilltop-residency' }) {
  mockParams = params;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const view = await render(tree(client));
  await settle();
  return view;
}
function tree(client: QueryClient) {
  return (
    <QueryClientProvider client={client}>
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 47, left: 0, right: 0, bottom: 34 },
        }}
      >
        <SessionProvider>
          <FeedbackProvider>
            <PropertyDetailScreen />
          </FeedbackProvider>
        </SessionProvider>
      </SafeAreaProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth = { status: 'guest', user: null, sessionGeneration: 0 };
  detailHandler = () => detail();
  mockApiClient.mockImplementation(async (path: string) => {
    if (path.includes('/reviews?')) return noReviews;
    if (path.startsWith('/properties/')) return detailHandler(path);
    if (path.startsWith('/properties?')) {
      return {
        items: [similar(1), { ...similar(9), id: 'p1' }, similar(2)],
        total: 3,
        page: 1,
        page_size: 12,
      };
    }
    throw new Error(`unexpected request ${path}`);
  });
});
afterEach(() => clients.splice(0).forEach((client) => client.clear()));

describe('native property details', () => {
  it('shows the public listing in full, with honest pricing and freshness', async () => {
    await renderScreen();
    expect(await screen.findByRole('header', { name: 'Hilltop Residency' })).toBeTruthy();
    expect(detailCalls()).toEqual(['/properties/hilltop-residency']);
    expect(mockApiClient.mock.calls[0]?.[1]).toMatchObject({ skipAuth: true });

    expect(screen.getByText('Verified')).toBeTruthy();
    expect(screen.getByText('Girls PG')).toBeTruthy();
    expect(screen.getByLabelText('₹6,500 – ₹9,000 per month')).toBeTruthy();
    expect(screen.getByText('2 of 4 beds available')).toBeTruthy();
    expect(screen.getByText('Availability updated 2 days ago')).toBeTruthy();
    expect(screen.getByText('Quiet rooms ten minutes from campus.')).toBeTruthy();
    expect(screen.getAllByTestId('room-card')).toHaveLength(2);
    expect(screen.getByText('Security deposit ₹13,000')).toBeTruthy();
    expect(screen.getByText('All 4 beds taken')).toBeTruthy();
    expect(screen.getByText('Wi-Fi')).toBeTruthy();
    expect(screen.getByText('10:00 PM')).toBeTruthy();
    // Missing policy is stated, never guessed.
    expect(screen.getByLabelText('Smoking: Not specified by the owner')).toBeTruthy();
    expect(screen.getByText('Approximate area')).toBeTruthy();

    const bar = screen.getByTestId('sticky-action-bar');
    expect(within(bar).getByText('From')).toBeTruthy();
    expect(within(bar).getByRole('button', { name: 'Request a visit' })).toBeTruthy();
  });

  it.each([
    [{ rating_avg: 4.26, rating_count: 12 }, 'Rated 4.3 out of 5 from 12 reviews'],
    [{ rating_avg: null, rating_count: 0 }, null],
    [{ rating_avg: 0, rating_count: 0 }, null],
    [{ rating_avg: 'high', rating_count: -1 }, null],
    [{}, null],
  ])('shows the listing with the rating %j', async (rating, label) => {
    detailHandler = () => detail(rating);
    await renderScreen();
    expect(await screen.findByRole('header', { name: 'Hilltop Residency' })).toBeTruthy();
    if (label) expect(screen.getByLabelText(label)).toBeTruthy();
    else expect(screen.queryByTestId('title-rating')).toBeNull();
  });

  it('puts the reviews after the location and before nearby stays', async () => {
    await renderScreen();
    await screen.findByText('More stays in Tadong');
    const headings = screen.getAllByRole('header').map((node) => node.props.children as string);
    const at = headings.indexOf('Reviews');
    expect(headings[at - 1]).toBe('Location');
    expect(headings[at + 1]).toBe('More stays in Tadong');
  });

  it('lists similar stays nearby, never the current listing', async () => {
    await renderScreen();
    await screen.findByText('More stays in Tadong');
    await screen.findByText('Nearby Stay 1');
    expect(screen.getByText('Nearby Stay 2')).toBeTruthy();
    expect(screen.queryByText('Nearby Stay 9')).toBeNull();
    await fireEvent.press(screen.getByLabelText(/^Nearby Stay 1\./));
    expect(mockPush).toHaveBeenCalledWith('/properties/nearby-stay-1');
  });

  it('shows the real photo count and opens the full-screen viewer at the chosen photo', async () => {
    await renderScreen();
    await screen.findByText('1 / 3');
    // Cover photo first, announced with the real position and count.
    expect(screen.getByLabelText('Property photos').props.accessibilityValue).toEqual({
      text: 'Photo 1 of 3: Photo a',
    });
    await fireEvent.press(screen.getByRole('button', { name: 'View all 3 photos full screen' }));
    expect(await screen.findByText('Photo 1 of 3')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Previous photo' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Next photo' }));
    expect(await screen.findByText('Photo 2 of 3')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close photo viewer' }));
    await waitFor(() => expect(screen.queryByText('Photo 2 of 3')).toBeNull());
  });

  it('says so when nearby stays cannot load, instead of claiming there are none', async () => {
    mockApiClient.mockImplementation(async (path: string) => {
      if (path.startsWith('/properties/')) return detail();
      throw new ApiError('INTERNAL', 'boom', 500);
    });
    await renderScreen();
    expect(await screen.findByText('Nearby stays couldn’t load right now.')).toBeTruthy();
    expect(screen.queryByText('No other stays are listed in this area yet.')).toBeNull();
  });

  it('shows an honest empty gallery and a no-location message', async () => {
    detailHandler = () => detail({ images: [], location: null, rooms: [], amenities: [] });
    await renderScreen();
    expect(await screen.findByText('No photos yet')).toBeTruthy();
    expect(
      screen.getByText('The owner hasn’t shared a public location for this stay yet.'),
    ).toBeTruthy();
    expect(screen.getByText('The owner hasn’t listed amenities yet.')).toBeTruthy();
    expect(screen.getAllByText('Rent not listed yet').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('similar-stays')).toBeNull();
  });

  it('shows the missing-key map fallback without loading the map library', async () => {
    const loadsBefore = lib().loads;
    await renderScreen();
    expect(await screen.findByTestId('map-fallback')).toBeTruthy();
    expect(
      screen.getByText('The map is not available in this build. The area is described above.'),
    ).toBeTruthy();
    expect(lib().loads).toBe(loadsBefore);
  });

  it('renders one read-only public pin with attribution on the local fixture map', async () => {
    await renderScreen({ slug: 'hilltop-residency', map_fixture: '1' });
    await screen.findByTestId('property-location-map');
    const props = lib().mapProps as Record<string, unknown>;
    expect(props).toMatchObject({ attribution: true, dragPan: false, touchZoom: false });
    expect(Object.keys(lib().annotations)).toEqual(['property-location']);
    expect(screen.getByLabelText(/^Map data: /)).toBeTruthy();
  });

  it('changes the campus through the route and shows the straight-line distance', async () => {
    await renderScreen();
    await screen.findByText('Choose a campus to see the straight-line distance.');
    detailHandler = (path) =>
      path.includes(CAMPUS)
        ? detail({
            distance_km: 1.4,
            distance_is_approximate: true,
            distance_label: '1.4 km from Sikkim Manipal Institute (straight-line, approximate)',
          })
        : detail();
    await fireEvent.press(screen.getByLabelText('Distance to your campus: Choose an option'));
    await fireEvent.press(screen.getByRole('radio', { name: 'Sikkim Manipal Institute' }));
    expect(mockSetParams).toHaveBeenCalledWith({ institution_id: CAMPUS });
    expect(
      await screen.findByText('1.4 km from Sikkim Manipal Institute (straight-line, approximate)'),
    ).toBeTruthy();
    expect(detailCalls()).toContain(`/properties/hilltop-residency?institution_id=${CAMPUS}`);
  });

  it('drops a campus that is no longer listed, with a notice', async () => {
    await renderScreen({ slug: 'hilltop-residency', institution_id: RETIRED_CAMPUS });
    expect(
      await screen.findByText('That campus is no longer listed, so no distance is shown.'),
    ).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ institution_id: undefined });
    expect(await screen.findByRole('header', { name: 'Hilltop Residency' })).toBeTruthy();
  });

  it('gates guest actions behind sign-in with a validated return to this stay', async () => {
    await renderScreen({ slug: 'hilltop-residency', institution_id: CAMPUS });
    await screen.findByRole('header', { name: 'Hilltop Residency' });
    await fireEvent.press(screen.getByRole('button', { name: 'Request a visit' }));
    expect(await screen.findByText('Sign in to request a visit')).toBeTruthy();
    await fireEvent.press(screen.getByText('Sign in'));
    expect(mockPush).toHaveBeenCalledWith('/auth/login');
    await fireEvent.press(screen.getByRole('button', { name: 'Report this listing' }));
    expect(await screen.findByText('Sign in to report this listing')).toBeTruthy();
  });

  it('opens the visit and report sheets for signed-in users', async () => {
    mockAuth = {
      status: 'authenticated',
      user: { id: 'u1', role: 'tenant', email: 's@example.com', email_verified: true },
      sessionGeneration: 1,
    };
    await renderScreen();
    await screen.findByRole('header', { name: 'Hilltop Residency' });
    await fireEvent.press(screen.getByRole('button', { name: 'Request a visit' }));
    expect(await screen.findByText('Request a visit')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send visit request' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close visit request sheet' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Report this listing' }));
    expect(await screen.findByRole('button', { name: 'Send report' })).toBeTruthy();
    expect(
      mockApiClient.mock.calls.every(([, o]) => (o as { method?: string })?.method !== 'POST'),
    ).toBe(true);
  });

  it('keeps a report draft through a session recheck and shows the refusal of an own listing', async () => {
    mockAuth = {
      status: 'authenticated',
      user: { id: 'u1', role: 'owner', email: 'o@example.com', email_verified: false },
      sessionGeneration: 1,
    };
    await renderScreen();
    await screen.findByRole('header', { name: 'Hilltop Residency' });
    await fireEvent.press(screen.getByRole('button', { name: 'Report this listing' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Something else' }));
    await fireEvent.changeText(screen.getByLabelText('What happened?'), 'This is my own listing');
    for (const status of ['loading', 'authenticated'] as const) {
      mockAuth = { ...mockAuth, status };
      await act(async () => mockSetParams({}));
      await screen.rerender(tree(clients[0]!));
      expect(screen.queryAllByDisplayValue('This is my own listing')).toHaveLength(
        status === 'loading' ? 0 : 1,
      );
    }
    mockApiClient.mockRejectedValueOnce(new ApiError('SELF_REPORT_FORBIDDEN', 'x', 403));
    await fireEvent.press(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText('You can’t report your own listing.')).toBeTruthy();
    expect(mockApiClient).toHaveBeenLastCalledWith(
      '/reports',
      expect.objectContaining({
        method: 'POST',
        body: expect.objectContaining({ target_type: 'listing', property_id: 'p1' }),
      }),
    );
  });

  it.each([1, 2])(
    'offers an Owner no visit request, but keeps rent and Share (text size %s)',
    async (fontScale) => {
      const dimensions = jest
        .spyOn(jest.requireActual('react-native'), 'useWindowDimensions')
        .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });
      mockAuth = {
        status: 'authenticated',
        user: { id: 'u1', role: 'owner', email: 'o@example.com', email_verified: true },
        sessionGeneration: 1,
      };
      await renderScreen();
      await screen.findByRole('header', { name: 'Hilltop Residency' });
      expect(screen.getByTestId('sticky-action-bar')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Share Hilltop Residency' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Request a visit' })).toBeNull();
      dimensions.mockRestore();
    },
  );

  it('tells an Admin that Admins don’t send reports', async () => {
    mockAuth = {
      status: 'authenticated',
      user: { id: 'u1', role: 'admin', email: 'a@example.com', email_verified: true },
      sessionGeneration: 1,
    };
    await renderScreen();
    await screen.findByRole('header', { name: 'Hilltop Residency' });
    await fireEvent.press(screen.getByRole('button', { name: 'Report this listing' }));
    expect(await screen.findByText('Admins don’t send reports.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send report' })).toBeNull();
  });

  it('counts one view per visit from fresh public details, with the Bearer when signed in', async () => {
    mockAuth = {
      status: 'authenticated',
      user: { id: 'u1', role: 'owner', email: 'o@example.com', email_verified: true },
      sessionGeneration: 1,
    };
    await renderScreen();
    await screen.findByRole('header', { name: 'Hilltop Residency' });
    await waitFor(() => expect(mockRecordView).toHaveBeenCalledTimes(1));
    expect(mockRecordView).toHaveBeenCalledWith('hilltop-residency', 'session-for-u1');
    // A refetch of the same visit (here a campus change) never counts again.
    await act(async () => {
      mockSetParams({ institution_id: CAMPUS });
    });
    await waitFor(() =>
      expect(detailCalls()).toContain(`/properties/hilltop-residency?institution_id=${CAMPUS}`),
    );
    expect(mockRecordView).toHaveBeenCalledTimes(1);
  });

  it('shares the canonical listing only when it is visible', async () => {
    await renderScreen();
    await screen.findByRole('header', { name: 'Hilltop Residency' });
    await fireEvent.press(screen.getByRole('button', { name: 'Share Hilltop Residency' }));
    await waitFor(() =>
      expect(mockShare).toHaveBeenCalledWith('hilltop-residency', 'Hilltop Residency'),
    );
  });

  it('shows one safe unavailable state for a denied listing: no content, share or count', async () => {
    detailHandler = () => {
      throw new ApiError('PROPERTY_NOT_FOUND', 'Property not found.', 404);
    };
    await renderScreen();
    expect(await screen.findByTestId('property-unavailable')).toBeTruthy();
    expect(screen.getByText('This stay isn’t available')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Share/ })).toBeNull();
    expect(screen.queryByTestId('sticky-action-bar')).toBeNull();
    expect(mockRecordView).not.toHaveBeenCalled();
  });

  it('answers a malformed slug without any request', async () => {
    await renderScreen({ slug: '../admin' });
    expect(await screen.findByTestId('property-unavailable')).toBeTruthy();
    expect(detailCalls()).toEqual([]);
  });

  it.each([
    ['offline', new ApiError('NETWORK_ERROR', 'offline', 0), 'You’re offline'],
    ['server', new ApiError('INTERNAL', 'boom', 500), 'Something went wrong'],
    [
      'unavailable',
      new ApiError('NOT_FOUND', 'Not Found', 404),
      'Property details aren’t available right now',
    ],
  ])('offers a retry for %s failures and recovers', async (kind, error, title) => {
    let fail = true;
    detailHandler = () => {
      if (fail) throw error;
      return detail();
    };
    await renderScreen();
    expect(await screen.findByTestId(`property-error-${kind}`)).toBeTruthy();
    expect(screen.getByText(title)).toBeTruthy();
    expect(mockRecordView).not.toHaveBeenCalled();
    fail = false;
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    });
    expect(await screen.findByRole('header', { name: 'Hilltop Residency' })).toBeTruthy();
  });

  it('waits for the authorization context before requesting details', async () => {
    mockAuth = { status: 'loading', user: null, sessionGeneration: 0 };
    await renderScreen();
    expect(screen.getByTestId('property-loading')).toBeTruthy();
    expect(detailCalls()).toEqual([]);
  });

  /** React Native's Jest preset reports fontScale 2; layout tests pin the scale explicitly. */
  async function withFontScale(fontScale: number, run: () => Promise<void>) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Dimensions } = require('react-native') as typeof import('react-native');
    const original = Dimensions.get('window');
    await act(async () => {
      Dimensions.set({ window: { ...original, fontScale } });
    });
    try {
      await run();
    } finally {
      await act(async () => {
        Dimensions.set({ window: original });
      });
    }
  }

  it('puts the action bar in the page flow under enlarged text, never over the content', async () => {
    await withFontScale(2, async () => {
      await renderScreen();
      await screen.findByRole('header', { name: 'Hilltop Residency' });
      const bars = screen.getAllByTestId('sticky-action-bar');
      expect(bars).toHaveLength(1);
      const style = StyleSheet.flatten(bars[0]?.props.style);
      expect(style.position).toBeUndefined();
      expect(style.borderRadius).toBeGreaterThan(0); // the inline card form
    });
  });

  it('pins the bar at normal text size and adds a solid header once the gallery scrolls away', async () => {
    await withFontScale(1, async () => {
      await renderScreen();
      await screen.findByRole('header', { name: 'Hilltop Residency' });
      const bar = screen.getByTestId('sticky-action-bar');
      expect(StyleSheet.flatten(bar.props.style).position).toBe('absolute');
      expect(screen.queryByTestId('property-header')).toBeNull();
      await fireEvent.scroll(screen.getByTestId('property-detail-scroll'), {
        nativeEvent: {
          contentOffset: { x: 0, y: 800 },
          contentSize: { width: 390, height: 4000 },
          layoutMeasurement: { width: 390, height: 844 },
        },
      });
      expect(screen.getByTestId('property-header')).toBeTruthy();
    });
  });
});
