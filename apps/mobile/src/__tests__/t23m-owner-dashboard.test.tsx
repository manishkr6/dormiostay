/**
 * T-23M regressions. The real router, Owner layout, AuthProvider, API client and query client run
 * here; only `fetch`, secure storage, the app state and the network state are controlled.
 */
jest.mock('../lib/client', () => {
  const { createApiClient } = jest.requireActual('../lib/api-client');
  return {
    apiClient: createApiClient('https://api.dormiostay.test/api/v1', {
      fetch: (url: string, init: RequestInit) => mockFetch(url, init),
    }),
  };
});

let mockStoredToken: string | null = null;
jest.mock('../lib/secure-auth-store', () => ({
  ...jest.requireActual('../lib/secure-auth-store'),
  secureAuthStore: {
    getSessionToken: jest.fn(async () => mockStoredToken),
    setSessionToken: jest.fn(async (token: string) => {
      mockStoredToken = token;
    }),
    clearSessionToken: jest.fn(async () => {
      mockStoredToken = null;
      return true;
    }),
  },
}));

let mockLocations: unknown[] = [];
jest.mock('../lib/master-data-api', () => {
  const ready = (data: unknown[]) => ({
    data,
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
  });
  return {
    usePublicMasterData: () => ({
      categories: ready([{ id: '11111111-1111-4111-8111-111111111111', name: 'PG / Hostel' }]),
      locations: ready(mockLocations),
      amenities: ready([]),
    }),
  };
});
// Published as untransformed ES modules; expo-router only re-exports it, and no screen uses it.
jest.mock('standard-navigation', () => ({}));
jest.mock('../lib/property-images-api', () => ({
  ...jest.requireActual('../lib/property-images-api'),
  uploadToCloudinary: jest.fn(),
}));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('../components/map/pin-placement-map', () => ({ PinPlacementMap: () => null }));

import React from 'react';
import { AccessibilityInfo, AppState, StyleSheet, Text, type AppStateStatus } from 'react-native';
import { act, fireEvent, render, renderHook, within } from '@testing-library/react-native';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ExpoRoot, router, Stack, usePathname } from 'expo-router';
import { getMockContext } from 'expo-router/testing-library';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import OwnerLayout from '../../app/owner/_layout';
import OverviewScreen from '../../app/owner/index';
import AvailabilityScreen from '../../app/owner/availability';
import AccountScreen from '../../app/owner/account';
import ApplicationScreen from '../../app/owner/application';
import NotificationsScreen from '../../app/owner/notifications';
import ReportsScreen from '../../app/owner/reports';
import VisitsScreen from '../../app/owner/visits';
import PropertiesLayout from '../../app/owner/properties/_layout';
import PropertiesScreen from '../../app/owner/properties/index';
import NewPropertyScreen from '../../app/owner/properties/new';
import EditPropertyScreen from '../../app/owner/properties/[propertyId]/edit';
import {
  endOwnerAvailabilitySession,
  roomKey,
  shownBeds,
  useOwnerAvailabilitySession,
} from '../lib/owner-availability-session';
import { ApiError } from '../lib/api-client';
import { readOwnerData, recheckOwnerAccess } from '../lib/owner-access';
import { getOwnerDashboard, updateRoomAvailability } from '../lib/owner-dashboard-api';
import type {
  OwnerDashboardPropertyItem,
  OwnerDashboardResponse,
  OwnerDashboardRoomItem,
} from '../lib/owner-dashboard-api';
import { checkOwnProperty, type OwnerPropertyDetail } from '../lib/owner-properties-api';
import {
  beginAccessCheck,
  beginCreatePending,
  clearWizardSessionStore,
  finishAccessCheck,
  getWizardSessionState,
  isUncertainWriteError,
  resolveCreateOutcome,
  setPropertyPhotoQueue,
  setRoomUncertain,
  setWizardRefused,
} from '../lib/owner-wizard-session';
import { uploadToCloudinary } from '../lib/property-images-api';
import { Step3RoomsPricing } from '../components/owner/wizard/Step3RoomsPricing';
import { Step6Photos } from '../components/owner/wizard/Step6Photos';
import { AuthProvider, useAuth } from '../providers/auth-context';

// ---------------------------------------------------------------------------------------------
// Transport: every request is recorded; a held route answers only when the test releases it.

interface Call {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string | undefined;
  aborted: () => boolean;
}
type Reply = { status: number; body: unknown } | Error;
type Route = (call: Call) => Reply | Promise<Reply>;

/** Answered after each test, so no request deadline outlives it. */
let unanswered: ((reply: Reply) => void)[] = [];
let calls: Call[] = [];
let routes: Record<string, Route> = {};

async function mockFetch(url: string, init: RequestInit): Promise<Response> {
  const { pathname, search } = new URL(url);
  const path = pathname.replace('/api/v1', '') + search;
  const call: Call = {
    method: init.method ?? 'GET',
    path,
    headers: init.headers as Record<string, string>,
    body: init.body as string | undefined,
    aborted: () => init.signal?.aborted === true,
  };
  calls.push(call);
  const route = routes[`${call.method} ${path}`] ?? routes[`${call.method} ${path.split('?')[0]}`];
  if (!route) throw new Error(`Unexpected request ${call.method} ${path}`);
  const reply = await route(call);
  if (reply instanceof Error) throw reply;
  return {
    ok: reply.status < 300,
    status: reply.status,
    redirected: false,
    url: '',
    headers: new Headers(),
    json: async () => {
      if (reply.body === UNREADABLE) throw new SyntaxError('Unexpected token <');
      return JSON.parse(JSON.stringify(reply.body));
    },
  } as unknown as Response;
}

const UNREADABLE = Symbol('unreadable');
const ok = (body: unknown): Reply => ({ status: 200, body });
const fail = (status: number, code: string, message = code): Reply => ({
  status,
  body: { error: { code, message, fields: {} } },
});
const made = (method: string, path: string | RegExp) =>
  calls.filter(
    (c) => c.method === method && (typeof path === 'string' ? c.path === path : path.test(c.path)),
  );

function hold() {
  const waiting: ((reply: Reply) => void)[] = [];
  return {
    route: () =>
      new Promise<Reply>((resolve) => {
        waiting.push(resolve);
        unanswered.push(resolve);
      }),
    count: () => waiting.length,
    release: async (reply: Reply, index = 0) => {
      await act(async () => {
        waiting[index]!(reply);
        await flush();
      });
      await settle();
    },
  };
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
/** Written by Probe: the route on screen, and whether it changed since the last settle(). */
let shownPath = '';
let pathChanged = false;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 6; i += 1) await flush();
    if (!pathChanged) return;
    pathChanged = false;
    // Expo Router's tabs update once more after a change of tab: React Native's Jest mock ends the
    // animation after 16 ms, and only then does the router start a 32 ms timer. Each wait here
    // starts after the timer it waits for and is longer, so it ends after it, however slow the run.
    for (const ms of [20, 40]) await new Promise((resolve) => setTimeout(resolve, ms));
  });

// ---------------------------------------------------------------------------------------------
// Server state

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OWNER = id(900);
const P1 = id(1);
const photoLeaf = (n: number) => n.toString(16).padStart(32, '0');
const photoPath = (n: number) => `dormiostay/properties/${P1}/${photoLeaf(n)}`;
const R1 = id(101);
const R2 = id(102);
const T0 = '2026-12-18T10:00:00.123456Z';
const T1 = '2026-12-19T10:00:00.654321Z';

const room = (over: Partial<OwnerDashboardRoomItem> = {}): OwnerDashboardRoomItem => ({
  id: R1,
  property_id: P1,
  sharing_type: 'double',
  monthly_rent: 9000,
  total_beds: 4,
  available_beds: 2,
  is_active: true,
  updated_at: T0,
  ...over,
});

const listing = (over: Partial<OwnerDashboardPropertyItem> = {}): OwnerDashboardPropertyItem => {
  const rooms = over.rooms ?? [room({ property_id: over.id ?? P1 })];
  return {
    id: P1,
    name: 'Sunrise PG',
    slug: 'sunrise-pg',
    status: 'approved',
    verification_status: 'verified',
    public_address_text: 'Tadong',
    last_availability_update_at: T0,
    is_availability_stale: false,
    updated_at: T0,
    total_beds: rooms.reduce((sum, r) => sum + r.total_beds, 0),
    available_beds: rooms.reduce((sum, r) => sum + r.available_beds, 0),
    pending_visit_count: 0,
    review_notes: null,
    rejection_reason: null,
    suspension_reason: null,
    rooms,
    ...over,
  };
};

const dashboard = (
  properties = [listing()],
  over: Partial<OwnerDashboardResponse> = {},
): OwnerDashboardResponse => ({
  listing_counts: {
    total: 28,
    approved: 1,
    pending_review: 2,
    changes_requested: 3,
    draft: 4,
    rejected: 5,
    suspended: 6,
    archived: 7,
  },
  pending_visit_requests_count: 0,
  enquiries: { supported: false, count: null, label: 'Enquiries (coming in T-40)' },
  stale_threshold_days: 14,
  needs_attention: { stale_availability: [], pending_visits: [], changes_requested: [] },
  properties,
  total_properties: properties.length,
  limit: 20,
  offset: 0,
  ...over,
});

const detail = (over: Partial<OwnerPropertyDetail> = {}): OwnerPropertyDetail => ({
  id: P1,
  owner_id: OWNER,
  name: 'Sunrise PG',
  slug: 'sunrise-pg',
  category_id: '11111111-1111-4111-8111-111111111111',
  description: null,
  gender_policy: null,
  food_policy: null,
  visitor_policy: null,
  curfew_time: null,
  smoking_policy: null,
  status: 'draft',
  verification_status: 'unverified',
  review_version: 1,
  submitted_at: null,
  reviewed_at: null,
  review_notes: null,
  rejection_reason: null,
  suspension_reason: null,
  published_at: null,
  last_availability_update_at: T0,
  view_count: 0,
  created_at: T0,
  updated_at: T0,
  location: {
    id: 'loc-1',
    property_id: over.id ?? P1,
    location_id: '22222222-2222-4222-8222-222222222222',
    private_full_address: '12 MG Marg',
    public_address_text: 'MG Marg',
    latitude: 27.33,
    longitude: 88.61,
    public_latitude: 27.33,
    public_longitude: 88.61,
    show_exact_location: false,
    landmark: null,
    created_at: T0,
    updated_at: T0,
  },
  rooms: [
    {
      ...room({ property_id: over.id ?? P1 }),
      description: null,
      security_deposit: 5000,
      additional_charges: null,
      created_at: T0,
    },
  ],
  images: [],
  amenity_ids: [],
  ...over,
});

const saved = (beds: number, updatedAt = T1, roomId = R1) =>
  ok({
    room: {
      ...detail().rooms[0],
      id: roomId,
      available_beds: beds,
      updated_at: updatedAt,
    },
    property_id: P1,
    last_availability_update_at: updatedAt,
    is_availability_stale: false,
  });

const profile = (status = 'approved', accountId = OWNER): Reply =>
  ok({
    account: {
      id: accountId,
      email: 'owner@example.com',
      role: 'owner',
      status: 'active',
      email_verified: true,
      created_at: T0,
      owner_application_status: status,
    },
    profile: { full_name: 'Owner One', preferred_areas: [] },
  });
const me = (userId = OWNER): Reply =>
  ok({
    user: {
      id: userId,
      email: 'owner@example.com',
      role: 'owner',
      status: 'active',
      email_verified: true,
      created_at: T0,
    },
    profile: null,
  });

const DASHBOARD = 'GET /owner/dashboard';
const LIST = 'GET /owner/properties';
const DETAIL = `GET /owner/properties/${P1}`;
const PROFILE = 'GET /users/me/profile';
const SAVE = `PATCH /owner/rooms/${R1}/availability`;
const SAVE2 = `PATCH /owner/rooms/${R2}/availability`;

// ---------------------------------------------------------------------------------------------
// App

let auth: ReturnType<typeof useAuth>;
let client: QueryClient;
let appState: (state: AppStateStatus) => void = () => {};
let announce: jest.SpyInstance;

function Probe() {
  const value = useAuth();
  const path = usePathname();
  React.useEffect(() => {
    auth = value;
    if (path !== shownPath) pathChanged = true;
    shownPath = path;
  });
  return null;
}

async function open(initialUrl: string) {
  function Root() {
    return (
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 360, height: 640 },
          insets: { top: 20, left: 0, right: 0, bottom: 30 },
        }}
      >
        <QueryClientProvider client={client}>
          <AuthProvider>
            <Probe />
            <Stack screenOptions={{ headerShown: false }} />
          </AuthProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    );
  }
  const context = getMockContext({
    _layout: Root,
    index: () => <Text>Public home</Text>,
    'auth/login': () => <Text>Sign in</Text>,
    'owner/_layout': OwnerLayout,
    'owner/index': OverviewScreen,
    'owner/availability': AvailabilityScreen,
    'owner/account': AccountScreen,
    'owner/application': ApplicationScreen,
    'owner/visits': VisitsScreen,
    'owner/notifications': NotificationsScreen,
    'owner/reports': ReportsScreen,
    'owner/properties/_layout': PropertiesLayout,
    'owner/properties/index': PropertiesScreen,
    'owner/properties/new': NewPropertyScreen,
    'owner/properties/[propertyId]/edit': EditPropertyScreen,
  });
  const ui = await render(<ExpoRoot context={context} location={initialUrl} />);
  await settle();
  return ui;
}
const go = async (path: string) => {
  await act(async () => {
    router.navigate(path as never);
    await flush();
  });
  await settle();
};
const press = async (element: Parameters<typeof fireEvent.press>[0]) => {
  await fireEvent.press(element);
  await settle();
};

beforeEach(() => {
  process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
  calls = [];
  mockStoredToken = 'a'.repeat(43);
  mockLocations = [];
  jest.mocked(uploadToCloudinary).mockReset();
  routes = {
    'GET /auth/me': () => me(),
    'POST /auth/logout': () => ok({ status: 'ok' }),
    [PROFILE]: () => profile(),
    [DASHBOARD]: () => ok(dashboard()),
    [LIST]: () => ok([detail({ status: 'approved' })]),
    [DETAIL]: () => ok(detail()),
  };
  clearWizardSessionStore();
  endOwnerAvailabilitySession();
  onlineManager.setOnline(true);
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30000, gcTime: Infinity } },
  });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
    if (type === 'change') appState = listener as typeof appState;
    return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>;
  });
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(async () => {
  unanswered.forEach((answer) => answer(new Error('Test ended')));
  unanswered = [];
  await settle();
  client.clear();
  jest.restoreAllMocks();
});

const MINUS = 'Decrease available beds for Sunrise PG, Double room';
const PLUS = 'Increase available beds for Sunrise PG, Double room';
const CONFIRM = 'Confirm still accurate for Sunrise PG, Double room';
const FULL = 'Mark full: Sunrise PG, Double room';
const REFRESH = 'Refresh availability for Sunrise PG, Double room';
const saveLabel = (beds: number) => `Save ${beds} available beds for Sunrise PG, Double room`;

const text = (ui: Awaited<ReturnType<typeof open>>, pattern: string | RegExp) =>
  ui.queryAllByText(pattern).length > 0;
const resume = async () => {
  await act(async () => {
    appState('active');
    await flush();
  });
  await settle();
};
const suspend = async () => {
  await act(async () => {
    appState('background');
    await flush();
  });
};
const signOut = async () => {
  await act(async () => {
    await auth.logout();
  });
  await settle();
};
const signIn = async (userId = OWNER) => {
  routes['POST /auth/login'] = () =>
    ok({ token: 'b'.repeat(43), user: (me(userId) as { body: { user: unknown } }).body.user });
  routes['GET /auth/me'] = () => me(userId);
  await act(async () => {
    await auth.login('owner@example.com', 'StrongPass#2026');
  });
  await settle();
};
const scrollRefresh = async (ui: Awaited<ReturnType<typeof open>>) => {
  const scroll = ui.container.queryAll(
    (node) => typeof node.props.refreshControl?.props?.onRefresh === 'function',
  );
  const controls = ui.container.queryAll((node) => node.type === 'RCTRefreshControl');
  const onRefresh =
    scroll.at(-1)?.props.refreshControl.props.onRefresh ?? controls.at(-1)?.props.onRefresh;
  await act(async () => {
    onRefresh();
    await flush();
  });
  await settle();
};

describe('Overview', () => {
  it('shows every server count, and never a number for enquiries', async () => {
    routes[DASHBOARD] = () => ok(dashboard([listing()], { pending_visit_requests_count: 3 }));
    const ui = await open('/owner');
    for (const label of [
      'Listings: 28',
      'Approved: 1',
      'Pending review: 2',
      'Changes requested: 3',
      'Draft: 4',
      'Rejected: 5',
      'Suspended: 6',
      'Archived: 7',
      'Pending visit requests: 3',
      'Enquiries: Not available yet',
    ])
      expect(ui.getByLabelText(label)).toBeTruthy();
    expect(text(ui, /T-\d|coming in/i)).toBe(false);
    expect(ui.getByText('You’re all caught up')).toBeTruthy();
  });

  it('opens the wizard and the availability editor from attention items; visits have no action', async () => {
    routes[DASHBOARD] = () =>
      ok(
        dashboard([listing()], {
          needs_attention: {
            changes_requested: [
              { property_id: P1, property_name: 'Fix PG', review_notes: 'Photo' },
            ],
            stale_availability: [
              { property_id: P1, property_name: 'Sunrise PG', last_availability_update_at: null },
            ],
            pending_visits: [{ property_id: id(3), property_name: 'Visit PG', pending_count: 2 }],
          },
        }),
      );
    const ui = await open('/owner');
    expect(ui.getByText('2 visit requests waiting')).toBeTruthy();
    expect(ui.getByLabelText('Review visit requests for Visit PG')).toBeTruthy();

    await press(ui.getByLabelText('Update beds for Sunrise PG'));
    expect(ui.getByLabelText('Close selected listing')).toBeTruthy();
    expect(ui.getByLabelText(MINUS)).toBeTruthy();

    await go('/owner');
    await press(ui.getByLabelText('Fix requested changes for Fix PG'));
    expect(made('GET', `/owner/properties/${P1}`)).toHaveLength(1);
    expect(ui.getByLabelText('Step 3: Rooms & Pricing')).toBeTruthy();
  });

  it('says when a capped attention list is incomplete', async () => {
    const many = Array.from({ length: 25 }, (_, n) => ({
      property_id: id(200 + n),
      property_name: `PG ${n}`,
      pending_count: 1,
    }));
    routes[DASHBOARD] = () =>
      ok(
        dashboard([listing()], {
          needs_attention: { changes_requested: [], stale_availability: [], pending_visits: many },
        }),
      );
    const ui = await open('/owner');
    expect(ui.getByText(/Only the first 25 listings of each kind are shown/)).toBeTruthy();
  });
});

describe('Navigation', () => {
  it('offers five tabs including Visits', async () => {
    routes['GET /visits'] = () => ok({ items: [], total: 0 });
    const ui = await open('/owner');
    for (const tab of ['Overview', 'Properties', 'Visits', 'Availability', 'Account'])
      expect(ui.getByLabelText(`Owner ${tab} Tab`)).toBeTruthy();
    await go('/owner/visits');
    expect(ui.getByRole('header', { name: 'Visits' })).toBeTruthy();
  });

  it('loads a selected listing from another page, and reports one that is not found', async () => {
    const other = id(50);
    const otherRoom = room({ id: id(150), property_id: other });
    routes[`${DASHBOARD}?limit=1&property_id=${other}`] = () =>
      ok(dashboard([listing({ id: other, name: 'Far PG', rooms: [otherRoom] })]));
    routes[`${DASHBOARD}?limit=1&property_id=${id(51)}`] = () => ok(dashboard([]));
    const ui = await open(`/owner/availability?property=${other}`);
    expect(ui.getByText('Far PG')).toBeTruthy();
    expect(ui.getByText('Sunrise PG')).toBeTruthy();

    await go(`/owner/availability?property=${id(51)}`);
    expect(ui.getByText('We couldn’t find that listing among yours.')).toBeTruthy();

    const before = calls.length;
    await go('/owner/availability?property=not-an-id');
    expect(ui.getByText('We couldn’t find that listing among yours.')).toBeTruthy();
    expect(calls.slice(before).some((c) => c.path.includes('not-an-id'))).toBe(false);
    await press(ui.getByLabelText('Close selected listing'));
    expect(ui.queryByLabelText('Close selected listing')).toBeNull();
  });

  it('pages through listings', async () => {
    routes[DASHBOARD] = (call) =>
      ok(
        call.path.includes('offset=20')
          ? dashboard(
              [
                listing({
                  id: id(2),
                  name: 'Second page PG',
                  rooms: [room({ id: R2, property_id: id(2) })],
                }),
              ],
              { total_properties: 21 },
            )
          : dashboard([listing()], { total_properties: 21 }),
      );
    const ui = await open('/owner/availability');
    expect(ui.getByText('Page 1 of 2')).toBeTruthy();
    await press(ui.getByLabelText('Next page of listings'));
    expect(ui.getByText('Second page PG')).toBeTruthy();
    expect(ui.getByText('Page 2 of 2')).toBeTruthy();
    expect(made('GET', '/owner/dashboard?limit=20&offset=20')).toHaveLength(1);
    await press(ui.getByLabelText('Previous page of listings'));
    expect(ui.getByText('Sunrise PG')).toBeTruthy();
  });
});

describe('Saving availability', () => {
  it('sends one Bearer-only request with the exact token, then uses the new token', async () => {
    let beds = 2;
    let version = T0;
    routes[DASHBOARD] = () =>
      ok(dashboard([listing({ rooms: [room({ available_beds: beds, updated_at: version })] })]));
    routes[SAVE] = (call) => {
      beds = JSON.parse(call.body!).available_beds;
      version = T1;
      return saved(beds);
    };
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText(PLUS));
    expect(ui.getByText('Not saved yet: 2 → 3')).toBeTruthy();
    await press(ui.getByLabelText(saveLabel(3)));

    const [patch] = made('PATCH', /./);
    expect(JSON.parse(patch!.body!)).toEqual({ available_beds: 3, expected_updated_at: T0 });
    expect(patch!.headers.Authorization).toBe(`Bearer ${'a'.repeat(43)}`);
    const sent = Object.keys(patch!.headers).map((name) => name.toLowerCase());
    expect(sent).not.toEqual(expect.arrayContaining(['cookie']));
    expect(sent).not.toEqual(expect.arrayContaining(['origin']));
    expect(sent).not.toEqual(expect.arrayContaining(['x-csrf-token']));
    expect(ui.getByText('Saved: 3 of 4 beds available')).toBeTruthy();
    expect(announce).toHaveBeenCalledWith('Sunrise PG. Saved: 3 of 4 beds available');

    await press(ui.getByLabelText(CONFIRM));
    expect(JSON.parse(made('PATCH', /./)[1]!.body!)).toEqual({
      available_beds: 3,
      expected_updated_at: T1,
    });
  });

  it('sends one request for a rapid double Save, while another room saves independently', async () => {
    let other = room({ id: R2, sharing_type: 'triple' });
    routes[DASHBOARD] = () => ok(dashboard([listing({ rooms: [room(), other] })]));
    const first = hold();
    routes[SAVE] = first.route;
    routes[SAVE2] = () => {
      other = { ...other, available_beds: 1, updated_at: T1 };
      return saved(1, T1, R2);
    };
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText(PLUS));
    const button = ui.getByLabelText(saveLabel(3));
    await act(async () => {
      // Both taps land before React can disable the button.
      button.props.onClick({ stopPropagation: () => {} });
      button.props.onClick({ stopPropagation: () => {} });
      await flush();
    });
    expect(first.count()).toBe(1);
    expect(ui.getByLabelText(MINUS).props.accessibilityState.disabled).toBe(true);

    await press(ui.getByLabelText('Decrease available beds for Sunrise PG, Triple room'));
    await press(ui.getByLabelText('Save 1 available beds for Sunrise PG, Triple room'));
    expect(made('PATCH', `/owner/rooms/${R2}/availability`)).toHaveLength(1);
    expect(ui.getByText('Saved: 1 of 4 beds available')).toBeTruthy();
    expect(ui.getByLabelText(MINUS).props.accessibilityState.disabled).toBe(true);
    await first.release(saved(3));
    expect(made('PATCH', `/owner/rooms/${R1}/availability`)).toHaveLength(1);
  });

  it('stays within 0 and the total, and reports a full room', async () => {
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText(PLUS));
    await press(ui.getByLabelText(PLUS));
    expect(ui.getByLabelText('4 of 4 beds selected')).toBeTruthy();
    expect(ui.getByLabelText(PLUS).props.accessibilityState.disabled).toBe(true);
    await press(ui.getByLabelText(FULL));
    expect(ui.getByLabelText(MINUS).props.accessibilityState.disabled).toBe(true);
    routes[SAVE] = () => saved(0);
    routes[DASHBOARD] = () =>
      ok(dashboard([listing({ rooms: [room({ available_beds: 0, updated_at: T1 })] })]));
    await press(ui.getByLabelText(saveLabel(0)));
    expect(ui.getByText('Currently full · 0 of 4 beds available')).toBeTruthy();
    expect(ui.getByText('Saved: currently full (0 beds available)')).toBeTruthy();
  });

  it.each(['pending_review', 'rejected', 'suspended', 'archived'] as const)(
    'is read-only for %s listings',
    async (status) => {
      routes[DASHBOARD] = () => ok(dashboard([listing({ status })]));
      const ui = await open('/owner/availability');
      expect(ui.getByText('2 of 4 beds available')).toBeTruthy();
      expect(ui.getByText(/Bed counts can’t be changed while this listing is/)).toBeTruthy();
      expect(ui.queryByLabelText(MINUS)).toBeNull();
      expect(ui.queryByLabelText(CONFIRM)).toBeNull();
    },
  );

  it('sends nothing offline, keeps the count, and does not replay it on reconnect', async () => {
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText(PLUS));
    await act(async () => onlineManager.setOnline(false));
    await press(ui.getByLabelText(saveLabel(3)));
    expect(ui.getByText(/You’re offline, so nothing was sent/)).toBeTruthy();
    expect(made('PATCH', /./)).toHaveLength(0);
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(made('PATCH', /./)).toHaveLength(0);
    routes[SAVE] = () => saved(3);
    await press(ui.getByLabelText(saveLabel(3)));
    expect(made('PATCH', /./)).toHaveLength(1);
  });

  it('keeps a missing credential distinct from an unknown outcome', async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result } = await renderHook(() => useOwnerAvailabilitySession(OWNER, 1, 'active'), {
      wrapper,
    });
    await act(async () => {
      await result.current[0].save('Sunrise PG', room(), () => {
        throw new Error('Session changed before request');
      });
    });
    expect(result.current[1].writes[roomKey(room())]?.problem).toMatchObject({
      locked: false,
      message: 'Your session is being checked. Try again in a moment.',
    });
    expect(calls).toHaveLength(0);
  });

  it.each([
    [422, 'INVALID_BED_COUNT'],
    [429, 'RATE_LIMIT_EXCEEDED'],
    [403, 'SOME_LISTING_RULE'],
  ])('shows a %s rejection and leaves the room editable', async (status, code) => {
    routes[SAVE] = () => fail(status, code, 'Not accepted.');
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText(CONFIRM));
    expect(ui.getByText('Not accepted.')).toBeTruthy();
    expect(ui.queryByLabelText(REFRESH)).toBeNull();
    expect(ui.getByLabelText(CONFIRM).props.accessibilityState.disabled).toBe(false);
  });

  it.each([
    [409, 'STALE_AVAILABILITY_STATE'],
    [409, 'PROPERTY_UNDER_REVIEW'],
    [404, 'ROOM_NOT_FOUND'],
  ])('locks the room after %s %s and explains the replaced count', async (status, code) => {
    routes[SAVE] = () => fail(status, code, 'Changed elsewhere.');
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText(PLUS));
    await press(ui.getByLabelText(saveLabel(3)));
    expect(ui.getByText('Changed elsewhere.')).toBeTruthy();
    expect(ui.getByLabelText(saveLabel(3)).props.accessibilityState.disabled).toBe(true);
    routes[DASHBOARD] = () =>
      ok(dashboard([listing({ rooms: [room({ available_beds: 1, updated_at: T1 })] })]));
    await press(ui.getByLabelText(REFRESH));
    expect(ui.getByText('1 of 4 beds available')).toBeTruthy();
    expect(ui.getByText(/your unsaved count of 3 was not used/)).toBeTruthy();
    expect(ui.getByLabelText(MINUS).props.accessibilityState.disabled).toBe(false);
  });
});

describe('Unknown outcomes and ordering', () => {
  it.each<[string, Reply]>([
    ['network failure', new TypeError('Network request failed')],
    ['server error', fail(500, 'INTERNAL_ERROR')],
    ['unreadable success', { status: 200, body: UNREADABLE }],
    ['malformed success', ok({ room: {} })],
  ])('keeps the room locked after a %s until a fresh read succeeds', async (_, reply) => {
    routes[SAVE] = () => reply;
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText(PLUS));
    await press(ui.getByLabelText(saveLabel(3)));
    expect(ui.getByText(/couldn’t confirm whether this update was saved/)).toBeTruthy();

    routes[DASHBOARD] = () => fail(503, 'UNAVAILABLE', 'Try later.');
    await press(ui.getByLabelText(REFRESH));
    expect(ui.getByText(/latest count could not be loaded/)).toBeTruthy();
    expect(ui.getByLabelText(PLUS).props.accessibilityState.disabled).toBe(true);
    await press(ui.getByLabelText(saveLabel(3)));
    expect(made('PATCH', /./)).toHaveLength(1);

    // Unchanged version: the write never applied, so the entered count is still usable.
    routes[DASHBOARD] = () => ok(dashboard());
    await press(ui.getByLabelText(REFRESH));
    expect(ui.queryByLabelText(REFRESH)).toBeNull();
    expect(ui.getByLabelText(saveLabel(3)).props.accessibilityState.disabled).toBe(false);
    expect(made('PATCH', /./)).toHaveLength(1);
  });

  it('does not let a read that started before the write settled unlock the room', async () => {
    const write = hold();
    const read = hold();
    routes[SAVE] = write.route;
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText(CONFIRM));
    routes[DASHBOARD] = read.route;
    await scrollRefresh(ui);
    expect(read.count()).toBe(1);
    await write.release(fail(500, 'INTERNAL_ERROR'));
    await read.release(ok(dashboard()));
    expect(ui.getByLabelText(REFRESH)).toBeTruthy();
    routes[DASHBOARD] = () => ok(dashboard());
    await press(ui.getByLabelText(REFRESH));
    expect(ui.queryByLabelText(REFRESH)).toBeNull();
  });

  it('does not let an older read overwrite a successful save', async () => {
    const write = hold();
    const read = hold();
    routes[SAVE] = write.route;
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText(PLUS));
    await press(ui.getByLabelText(saveLabel(3)));
    routes[DASHBOARD] = read.route;
    await scrollRefresh(ui);
    await write.release(saved(3));
    expect(ui.getByText('3 of 4 beds available')).toBeTruthy();
    expect(read.count()).toBe(2);
    await read.release(ok(dashboard()), 0);
    expect(ui.getByText('3 of 4 beds available')).toBeTruthy();
    expect(
      client.getQueryData<OwnerDashboardResponse>(['owner-dashboard', OWNER, 1, 'page', 0])
        ?.properties[0]?.rooms[0]?.updated_at,
    ).toBe(T1);
  });
});

describe('Session and lifecycle', () => {
  it('keeps an in-flight save and an unsaved count while tabs change and the Owner area remounts', async () => {
    const other = room({ id: R2, sharing_type: 'triple' });
    routes[DASHBOARD] = () => ok(dashboard([listing({ rooms: [room(), other] })]));
    const write = hold();
    routes[SAVE] = write.route;
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText('Increase available beds for Sunrise PG, Triple room'));
    await press(ui.getByLabelText(CONFIRM));
    await go('/owner');

    await act(async () => {
      router.replace('/');
      await flush();
    });
    await settle();
    expect(ui.getByText('Public home')).toBeTruthy();
    expect(ui.queryByLabelText(CONFIRM)).toBeNull();

    await go('/owner/availability');
    expect(ui.getByLabelText(CONFIRM).props.accessibilityState.disabled).toBe(true);
    expect(ui.getByLabelText('Save 3 available beds for Sunrise PG, Triple room')).toBeTruthy();
    await press(ui.getByLabelText(CONFIRM));
    expect(write.count()).toBe(1);
    await write.release(fail(500, 'INTERNAL_ERROR'));
    expect(ui.getByLabelText(REFRESH)).toBeTruthy();
  });

  it('applies a save that finishes during a session check, and keeps unsaved input', async () => {
    const other = room({ id: R2, sharing_type: 'triple' });
    let current = room();
    routes[DASHBOARD] = () => ok(dashboard([listing({ rooms: [current, other] })]));
    const write = hold();
    routes[SAVE] = write.route;
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText('Increase available beds for Sunrise PG, Triple room'));
    await press(ui.getByLabelText(PLUS));
    await press(ui.getByLabelText(saveLabel(3)));

    const check = hold();
    routes['GET /auth/me'] = check.route;
    await suspend();
    await resume();
    expect(auth.status).toBe('loading');
    expect(ui.getByLabelText('Checking session')).toBeTruthy();
    current = room({ available_beds: 3, updated_at: T1 });
    await write.release(saved(3));
    await check.release(me());
    await settle();
    expect(auth.status).toBe('authenticated');
    expect(auth.sessionGeneration).toBe(1);
    expect(ui.getByText('3 of 4 beds available')).toBeTruthy();
    expect(ui.getByLabelText('Save 3 available beds for Sunrise PG, Triple room')).toBeTruthy();
    expect(made('PATCH', /./)).toHaveLength(1);
  });

  it('starts from fresh data after sign-out, ignores the late answer and never replays', async () => {
    const write = hold();
    routes[SAVE] = write.route;
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText(PLUS));
    await press(ui.getByLabelText(saveLabel(3)));
    await signOut();
    expect(ui.queryByText('Sunrise PG')).toBeNull();

    const read = hold();
    routes[DASHBOARD] = read.route;
    await signIn();
    expect(auth.sessionGeneration).toBe(2);
    await go('/owner/availability');
    expect(ui.queryByLabelText(PLUS)).toBeNull();
    await read.release(ok(dashboard()));
    expect(ui.getByLabelText(CONFIRM).props.accessibilityState.disabled).toBe(false);
    announce.mockClear();
    await write.release(saved(3));
    expect(ui.getByText('2 of 4 beds available')).toBeTruthy();
    expect(announce).not.toHaveBeenCalled();
    expect(made('PATCH', /./)).toHaveLength(1);
  });

  it('stays silent when a save is answered while signed out', async () => {
    const write = hold();
    routes[SAVE] = write.route;
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText(CONFIRM));
    await signOut();
    announce.mockClear();
    await write.release(saved(2));
    expect(announce).not.toHaveBeenCalled();
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it('never shows one account’s data to the next', async () => {
    const ui = await open('/owner/availability');
    await signOut();
    const next = id(901);
    routes[DASHBOARD] = () => ok(dashboard([listing({ id: id(9), name: 'Other PG' })]));
    routes[PROFILE] = () => profile('approved', next);
    await signIn(next);
    await go('/owner/availability');
    expect(ui.getByText('Other PG')).toBeTruthy();
    expect(ui.queryByText('Sunrise PG')).toBeNull();
    expect(
      client
        .getQueryCache()
        .getAll()
        .some((q) => q.queryKey.includes(OWNER)),
    ).toBe(false);
  });

  it('re-reads the visible screen whenever its tab is opened again', async () => {
    const ui = await open('/owner');
    await go('/owner/account');
    routes[DASHBOARD] = () => ok(dashboard([listing()], { pending_visit_requests_count: 9 }));
    await go('/owner');
    expect(ui.getByLabelText('Pending visit requests: 9')).toBeTruthy();
  });
});

describe('Refused access', () => {
  const refusal = (code = 'OWNER_NOT_APPROVED') => fail(403, code, 'Approval was withdrawn.');

  it.each<[string, string, string, (ui: Awaited<ReturnType<typeof open>>) => Promise<void>]>([
    ['dashboard read', DASHBOARD, 'EMAIL_NOT_VERIFIED', scrollRefresh],
    ['save', SAVE, 'OWNER_NOT_APPROVED', (ui) => press(ui.getByLabelText(CONFIRM))],
  ])(
    'a refused %s conceals every Owner screen after one recheck',
    async (_, key, code, trigger) => {
      const ui = await open('/owner/availability');
      await go('/owner/properties');
      await go('/owner/availability');
      const profiles = made('GET', '/users/me/profile').length;
      routes[key] = () => refusal(code);
      routes[LIST] = () => refusal(code);
      await trigger(ui);

      for (const path of ['/owner', '/owner/properties', '/owner/availability']) {
        await go(path);
        expect(text(ui, 'Approval was withdrawn.')).toBe(true);
        expect(ui.queryByText('Sunrise PG')).toBeNull();
      }
      // One automatic recheck, however many screens are mounted or revisited.
      expect(made('GET', '/users/me/profile')).toHaveLength(profiles + 1);
      expect(client.getQueriesData({ queryKey: ['owner-dashboard'] }).every(([, d]) => !d)).toBe(
        true,
      );
      expect(client.getQueriesData({ queryKey: ['owner-properties'] }).every(([, d]) => !d)).toBe(
        true,
      );
    },
  );

  it('recovers by itself when the single recheck reads protected data again', async () => {
    const ui = await open('/owner/availability');
    let refuse = 1;
    routes[DASHBOARD] = () => (refuse-- > 0 ? refusal() : ok(dashboard()));
    await scrollRefresh(ui);
    expect(ui.getByText('Sunrise PG')).toBeTruthy();
    expect(text(ui, 'Approval was withdrawn.')).toBe(false);
  });

  it('stays concealed on approval alone; Retry restores it only with fresh protected reads', async () => {
    const ui = await open('/owner/availability');
    routes[DASHBOARD] = () => refusal();
    await scrollRefresh(ui);
    const list = hold();
    routes[LIST] = list.route;
    routes[DASHBOARD] = () => ok(dashboard([listing({ name: 'Fresh PG' })]));
    await press(ui.getByLabelText('Check access again'));
    expect(ui.getByLabelText('Checking access…')).toBeTruthy();
    expect(ui.queryByText(/ PG$/)).toBeNull();
    await list.release(fail(503, 'UNAVAILABLE', 'Try later.'));
    expect(ui.getByText('Approval was withdrawn.')).toBeTruthy();

    routes[LIST] = () => ok([detail()]);
    await press(ui.getByLabelText('Check access again'));
    await settle();
    expect(ui.getByText('Fresh PG')).toBeTruthy();
    expect(ui.queryByText('Sunrise PG')).toBeNull();
  });

  it('cannot loop when the recheck passes but the screen is refused again', async () => {
    const ui = await open('/owner/availability');
    routes[DASHBOARD] = (call) => (call.path.includes('limit=20') ? refusal() : ok(dashboard()));
    const before = calls.length;
    await scrollRefresh(ui);
    await settle();
    expect(ui.getByText('Approval was withdrawn.')).toBeTruthy();
    expect(calls.length - before).toBeLessThanOrEqual(7);
    const stable = calls.length;
    await settle();
    expect(calls).toHaveLength(stable);
  });

  it('ignores reads and refusals that belong to the authorization before a recovery', async () => {
    const ui = await open('/owner/availability');
    const oldRead = hold();
    routes[DASHBOARD] = oldRead.route;
    await scrollRefresh(ui);
    expect(oldRead.count()).toBe(1);
    let refuse = 1;
    routes[LIST] = () => (refuse-- > 0 ? refusal() : ok([detail({ name: 'Fresh PG' })]));
    routes[DASHBOARD] = () => ok(dashboard([listing({ name: 'Fresh PG' })]));
    await go('/owner/properties');
    expect(refuse).toBeLessThan(0);
    await go('/owner/availability');
    expect(ui.getByText('Fresh PG')).toBeTruthy();
    await oldRead.release(refusal());
    expect(ui.getByText('Fresh PG')).toBeTruthy();
    expect(getWizardSessionState(OWNER, 1).refusedMessage).toBeNull();
  });

  it.each([
    ['result', () => Promise.resolve('old data')],
    ['refusal', () => Promise.reject(new ApiError('OWNER_NOT_APPROVED', 'Old refusal.', 403))],
  ])('rejects a late %s of a shared read once its authorization ended', async (_, answer) => {
    const scope = { client, ownerId: OWNER, sessionGeneration: 1 };
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const read = readOwnerData(
      scope,
      () => 'token',
      () => held.then(answer),
    );
    setWizardRefused(OWNER, 1, 'Refused.');
    const epoch = beginAccessCheck(OWNER, 1, true)!;
    finishAccessCheck(OWNER, 1, epoch, { status: 'restored' });
    release();
    await expect(read).rejects.toThrow();
    expect(getWizardSessionState(OWNER, 1).refusedMessage).toBeNull();
  });

  it('does not trust a save answered after a refusal, and unlocks it by a fresh read', async () => {
    const write = hold();
    routes[SAVE] = write.route;
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText(PLUS));
    await press(ui.getByLabelText(saveLabel(3)));
    let refuse = 1;
    routes[DASHBOARD] = () => (refuse-- > 0 ? refusal() : ok(dashboard()));
    await scrollRefresh(ui);
    // Access is back, but the request is still out: the room must not accept a second one.
    expect(ui.getByLabelText(PLUS).props.accessibilityState.disabled).toBe(true);
    const read = hold();
    routes[DASHBOARD] = read.route;
    await write.release(saved(3));
    expect(text(ui, /^Saved/)).toBe(false);
    expect(ui.getByLabelText(PLUS).props.accessibilityState.disabled).toBe(true);
    await read.release(
      ok(dashboard([listing({ rooms: [room({ available_beds: 3, updated_at: T1 })] })])),
    );
    expect(ui.getByText('3 of 4 beds available')).toBeTruthy();
    expect(ui.getByLabelText(PLUS).props.accessibilityState.disabled).toBe(false);
    expect(made('PATCH', /./)).toHaveLength(1);
  });

  it('hands a repeated 401 to the session provider, which signs out', async () => {
    const ui = await open('/owner/availability');
    const expired = () => fail(401, 'SESSION_REVOKED', 'Session revoked.');
    routes[DASHBOARD] = expired;
    routes[PROFILE] = expired;
    routes['GET /auth/me'] = expired;
    await scrollRefresh(ui);
    expect(auth.status).toBe('guest');
    expect(ui.queryByText('Sunrise PG')).toBeNull();
    expect(mockStoredToken).toBeNull();
  });

  it('hides listings when approval is withdrawn, and reloads them after a new approval', async () => {
    const ui = await open('/owner/availability');
    routes[PROFILE] = () => profile('rejected');
    await act(async () => {
      await client.refetchQueries({ queryKey: ['owner-profile'] });
    });
    await settle();
    expect(ui.getByText(/Once your Owner application is approved/)).toBeTruthy();
    expect(ui.queryByText('Sunrise PG')).toBeNull();
    const read = hold();
    routes[DASHBOARD] = read.route;
    routes[PROFILE] = () => profile();
    await go('/owner');
    expect(ui.queryByText('Sunrise PG')).toBeNull();
    await go('/owner/availability');
    expect(ui.queryByText('Sunrise PG')).toBeNull();
    await read.release(ok(dashboard()));
    expect(ui.getByText('Sunrise PG')).toBeTruthy();
  });

  it('keeps wizard creation and room locks through a recovery, and settles interrupted photos', () => {
    beginCreatePending(OWNER, 1, 'w1');
    resolveCreateOutcome(OWNER, 1, { status: 'uncertain', errorMessage: 'Unknown.' });
    setRoomUncertain(OWNER, 1, P1, 'Unknown room.');
    const photo = {
      asset: { uri: 'file:///a.jpg' } as never,
      fileName: 'a.jpg',
      progress: 10,
      altText: '',
      isCover: false,
    };
    setPropertyPhotoQueue(OWNER, 1, P1, () => [
      { ...photo, localId: 'a', status: 'uploading' },
      { ...photo, localId: 'b', status: 'confirming' },
      { ...photo, localId: 'c', status: 'confirm_failed' },
    ]);
    setWizardRefused(OWNER, 1, 'Refused.', 'OWNER_NOT_APPROVED');
    const epoch = beginAccessCheck(OWNER, 1, true)!;
    expect(beginAccessCheck(OWNER, 1, false)).toBeNull();
    expect(finishAccessCheck(OWNER, 1, epoch - 1, { status: 'restored' })).toBe(false);
    expect(finishAccessCheck(OWNER, 1, epoch, { status: 'restored' })).toBe(true);
    const state = getWizardSessionState(OWNER, 1);
    expect(state.refusedMessage).toBeNull();
    expect(state.opEpoch).toBeGreaterThan(epoch);
    expect(state.createUncertain).toBe(true);
    expect(state.roomUncertainByProperty[P1]).toBe('Unknown room.');
    expect(state.photoQueueByProperty[P1]!.map((q) => q.status)).toEqual([
      'upload_failed',
      'confirm_uncertain',
      'confirm_failed',
    ]);
  });
});

describe('Wizard and property list', () => {
  const openRooms = async () => {
    const ui = await open(`/owner/properties/${P1}/edit`);
    await press(ui.getByLabelText('Step 3: Rooms & Pricing'));
    await press(ui.getByLabelText('Edit'));
    return ui;
  };
  const changedDetail = detail({
    updated_at: T1,
    rooms: [{ ...detail().rooms[0]!, available_beds: 1, updated_at: T1 }],
  });

  it('shows a saved bed count in Properties', async () => {
    const ui = await open('/owner/properties');
    expect(ui.getByText(/2\/4 beds/)).toBeTruthy();
    await press(ui.getByLabelText('Update beds for Sunrise PG'));
    routes[SAVE] = () => saved(1);
    const list = hold();
    routes[LIST] = list.route;
    await press(ui.getByLabelText(MINUS));
    await press(ui.getByLabelText(saveLabel(1)));
    await go('/owner/properties');
    expect(ui.getByText(/1\/4 beds/)).toBeTruthy();
    expect(list.count()).toBe(1);
  });

  it('refreshes Overview after a wizard change', async () => {
    const ui = await open('/owner');
    await go(`/owner/properties/${P1}/edit`);
    await press(ui.getByLabelText('Step 1: Basic Info'));
    const before = made('GET', /dashboard/).length;
    routes[`PATCH /owner/properties/${P1}`] = () => ok(detail({ name: 'Renamed PG' }));
    await fireEvent.changeText(ui.getByLabelText('Property name'), 'Renamed PG');
    await press(ui.getByLabelText(/Save/));
    expect(made('PATCH', `/owner/properties/${P1}`)).toHaveLength(1);
    expect(made('GET', /dashboard/).length).toBeGreaterThan(before);
  });

  it('does not resend a bed count the Owner left unchanged', async () => {
    const ui = await openRooms();
    const key = `PATCH /owner/properties/${P1}/rooms/${R1}`;
    routes[key] = (call) => ok({ ...changedDetail.rooms[0], ...JSON.parse(call.body!) });
    await fireEvent.changeText(ui.getByLabelText('Monthly rent (₹)'), '9500');
    await press(ui.getByLabelText('Save room'));
    const body = JSON.parse(made('PATCH', /rooms/)[0]!.body!);
    expect(body.monthly_rent).toBe(9500);
    expect(body).not.toHaveProperty('available_beds');

    routes[DETAIL] = () => ok(detail());
    await press(ui.getByLabelText('Edit'));
    await fireEvent.changeText(ui.getByLabelText('Available beds'), '3');
    await press(ui.getByLabelText('Save room'));
    expect(JSON.parse(made('PATCH', /rooms/)[1]!.body!).available_beds).toBe(3);
  });

  it('blocks a room form that went out of date while another tab saved beds', async () => {
    const ui = await openRooms();
    await fireEvent.changeText(ui.getByLabelText('Monthly rent (₹)'), '9500');
    await go('/owner/availability');
    routes[DETAIL] = () => ok(changedDetail);
    await go(`/owner/properties/${P1}/edit`);
    expect(ui.getByText(/This room changed since you opened it: 1 of 4 beds/)).toBeTruthy();
    expect(ui.getByLabelText('Monthly rent (₹)').props.value).toBe('9500');
    expect(ui.getByLabelText('Save room').props.accessibilityState.disabled).toBe(true);
    await press(ui.getByLabelText('Load latest details'));
    expect(ui.getByLabelText('Available beds').props.value).toBe('1');
    expect(ui.getByLabelText('Save room').props.accessibilityState.disabled).toBe(false);
  });

  it('does not reset another step that holds unsaved input', async () => {
    const ui = await open(`/owner/properties/${P1}/edit`);
    await press(ui.getByLabelText('Step 1: Basic Info'));
    await fireEvent.changeText(ui.getByLabelText('Property name'), 'Typed name');
    await go('/owner/availability');
    routes[DETAIL] = () => ok(changedDetail);
    await go(`/owner/properties/${P1}/edit`);
    expect(ui.getByLabelText('Property name').props.value).toBe('Typed name');
  });

  it('drops a focus read that a wizard save overtook', async () => {
    const ui = await open(`/owner/properties/${P1}/edit`);
    await press(ui.getByLabelText('Step 1: Basic Info'));
    await go('/owner/availability');
    const read = hold();
    routes[DETAIL] = read.route;
    await go(`/owner/properties/${P1}/edit`);
    expect(read.count()).toBe(1);
    const renamed = detail({ name: 'Renamed PG', updated_at: T1 });
    routes[`PATCH /owner/properties/${P1}`] = () => ok(renamed);
    await fireEvent.changeText(ui.getByLabelText('Property name'), 'Renamed PG');
    await press(ui.getByLabelText(/Save/));
    await read.release(ok(detail()));
    expect(
      client.getQueryData<OwnerPropertyDetail>(['owner-properties', OWNER, 1, 'detail', P1])?.name,
    ).toBe('Renamed PG');
  });

  it('shows rejection and suspension reasons, and offers bed updates only where they can be saved', async () => {
    routes[LIST] = () =>
      ok([
        detail({ status: 'rejected', rejection_reason: 'Incomplete address' }),
        detail({ id: id(2), name: 'Held PG', status: 'suspended', suspension_reason: 'Complaint' }),
      ]);
    const ui = await open('/owner/properties');
    expect(ui.getByText('Rejection reason: Incomplete address')).toBeTruthy();
    expect(ui.getByText('Suspension reason: Complaint')).toBeTruthy();
    expect(ui.queryByLabelText(/Update beds/)).toBeNull();
    routes[LIST] = () => ok([detail({ name: 'Refreshed PG' })]);
    await scrollRefresh(ui);
    expect(ui.getByText('Refreshed PG')).toBeTruthy();
    expect(ui.getByLabelText('Update beds for Refreshed PG')).toBeTruthy();
  });
});

describe('Loading, empty and error states', () => {
  it.each(['/owner', '/owner/availability'])('covers %s', async (path) => {
    const read = hold();
    routes[DASHBOARD] = read.route;
    const ui = await open(path);
    expect(ui.getByLabelText('Loading preview')).toBeTruthy();
    await read.release(fail(503, 'UNAVAILABLE', 'Try later.'));
    expect(ui.getByText('Try later.')).toBeTruthy();
    const counts = { ...dashboard().listing_counts, total: 0 };
    routes[DASHBOARD] = () => ok(dashboard([], { listing_counts: counts }));
    await press(ui.getByLabelText('Try again'));
    expect(ui.getByText('No listings yet')).toBeTruthy();
    expect(ui.getByLabelText('Create property')).toBeTruthy();
    routes[DASHBOARD] = () => fail(503, 'UNAVAILABLE', 'Try later.');
    await scrollRefresh(ui);
    expect(ui.getByText(/Couldn’t refresh/)).toBeTruthy();
    expect(ui.getByText('No listings yet')).toBeTruthy();
  });

  it.each(['/owner', '/owner/properties', '/owner/availability'])(
    'explains missing approval on %s without reading listings',
    async (path) => {
      routes[PROFILE] = () => profile('submitted');
      const ui = await open(path);
      expect(ui.getByText('Owner approval required')).toBeTruthy();
      expect(made('GET', /^\/owner\//)).toHaveLength(0);
      await press(ui.getByLabelText('Open Owner application'));
      expect(router.canGoBack()).toBe(true);
    },
  );

  it('fails visibly when approval cannot be checked offline', async () => {
    routes[PROFILE] = () => new TypeError('Network request failed');
    onlineManager.setOnline(false);
    const ui = await open('/owner/properties');
    expect(ui.getByText('Could not verify owner status')).toBeTruthy();
    expect(ui.queryByText('Owner approval required')).toBeNull();
  });

  it('uses controls large enough to tap that wrap with enlarged text', async () => {
    const ui = await open('/owner/availability');
    const step = StyleSheet.flatten(ui.getByLabelText(MINUS).props.style);
    expect(step.minWidth).toBeGreaterThanOrEqual(48);
    expect(step.minHeight).toBeGreaterThanOrEqual(48);
    const controls = StyleSheet.flatten(ui.getByLabelText(MINUS).parent!.props.style);
    expect(controls.flexWrap).toBe('wrap');
  });
});

describe('Independent review findings (B1–B4)', () => {
  const refusal = () => fail(403, 'OWNER_NOT_APPROVED', 'Approval was withdrawn.');
  const leaveOwnerArea = async () => {
    await act(async () => {
      router.replace('/');
      await flush();
    });
    await settle();
  };
  const changed = detail({ rooms: [{ ...detail().rooms[0]!, available_beds: 1, updated_at: T1 }] });
  const cachedDetail = () =>
    client.getQueryData<OwnerPropertyDetail>(['owner-properties', OWNER, 1, 'detail', P1]);
  /** Presses without waiting for the handler, which waits for a held request. */
  const start = async (element: ReturnType<Awaited<ReturnType<typeof open>>['getByLabelText']>) => {
    await act(async () => {
      element.props.onClick({ stopPropagation: () => {} });
      await flush();
    });
    await settle();
  };
  const ownerReads = () => made('GET', /^\/owner\//).length;

  it('B1: an obsolete wizard read cannot undo a saved bed count or unblock a stale room form', async () => {
    const ui = await open(`/owner/properties/${P1}/edit`);
    await go('/owner/properties');
    // Reopening shows the loaded copy while this read is out.
    const oldRead = hold();
    routes[DETAIL] = oldRead.route;
    await go(`/owner/properties/${P1}/edit`);
    expect(oldRead.count()).toBe(1);
    await press(ui.getByLabelText('Step 3: Rooms & Pricing'));
    await press(ui.getByLabelText('Edit'));
    await fireEvent.changeText(ui.getByLabelText('Available beds'), '3');

    await go('/owner/availability');
    routes[SAVE] = () => saved(1);
    await press(ui.getByLabelText(MINUS));
    await press(ui.getByLabelText(saveLabel(1)));
    await oldRead.release(ok(detail()));
    const cached = client.getQueryData<OwnerPropertyDetail>([
      'owner-properties',
      OWNER,
      1,
      'detail',
      P1,
    ]);
    expect(cached?.rooms[0]).toMatchObject({ available_beds: 1, updated_at: T1 });

    routes[DETAIL] = () => fail(503, 'UNAVAILABLE', 'Try later.');
    routes[`PATCH /owner/properties/${P1}/rooms/${R1}`] = () => ok(detail().rooms[0]);
    await go(`/owner/properties/${P1}/edit`);
    await press(ui.getByLabelText('Save room'));
    expect(made('PATCH', `/owner/properties/${P1}/rooms/${R1}`)).toHaveLength(0);
    expect(ui.getByLabelText('Available beds').props.value).toBe('3');
    expect(ui.getByLabelText('Load latest details')).toBeTruthy();
  });

  it('B2a: a save answered after the Owner area closed and the Owner signed out changes nothing', async () => {
    const write = hold();
    routes[SAVE] = write.route;
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText(CONFIRM));
    await leaveOwnerArea();
    await signOut();
    announce.mockClear();
    const before = calls.length;
    const sync = jest.spyOn(client, 'setQueriesData');
    await write.release(saved(2));
    expect(announce).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    expect(calls).toHaveLength(before);
  });

  it('B2b: an access check sends no protected request after sign-out', async () => {
    const ui = await open('/owner/availability');
    const check = hold();
    routes[DASHBOARD] = () => refusal();
    routes[PROFILE] = check.route;
    await scrollRefresh(ui);
    expect(check.count()).toBe(1);
    await signOut();
    const before = ownerReads();
    await check.release(profile());
    expect(ownerReads()).toBe(before);
  });

  it('B3: a success without a usable room version leaves the room locked', async () => {
    routes[SAVE] = () => saved(3, '');
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText(PLUS));
    routes[DASHBOARD] = () => fail(503, 'UNAVAILABLE', 'Try later.');
    await press(ui.getByLabelText(saveLabel(3)));
    expect(ui.getByText(/couldn’t confirm whether this update was saved/)).toBeTruthy();
    await press(ui.getByLabelText(REFRESH));
    expect(ui.getByLabelText(REFRESH)).toBeTruthy();
    expect(ui.getByLabelText(PLUS).props.accessibilityState.disabled).toBe(true);

    routes[DASHBOARD] = () =>
      ok(dashboard([listing({ rooms: [room({ available_beds: 3, updated_at: T1 })] })]));
    await press(ui.getByLabelText(REFRESH));
    expect(ui.getByText('3 of 4 beds available')).toBeTruthy();
    expect(ui.getByLabelText(PLUS).props.accessibilityState.disabled).toBe(false);
    expect(made('PATCH', /./)).toHaveLength(1);
  });

  it('B3: a refresh with an unusable room version does not unlock the room', async () => {
    routes[SAVE] = () => fail(503, 'UNAVAILABLE', 'Try later.');
    const ui = await open('/owner/availability');
    await press(ui.getByLabelText(PLUS));
    await press(ui.getByLabelText(saveLabel(3)));
    routes[DASHBOARD] = () => ok(dashboard([listing({ rooms: [room({ updated_at: '' })] })]));
    await press(ui.getByLabelText(REFRESH));
    expect(ui.getByLabelText(REFRESH)).toBeTruthy();
    expect(ui.getByLabelText(PLUS).props.accessibilityState.disabled).toBe(true);
    expect(
      client.getQueryData<OwnerDashboardResponse>(['owner-dashboard', OWNER, 1, 'page', 0])
        ?.properties[0]?.rooms[0]?.updated_at,
    ).toBe(T0);

    routes[DASHBOARD] = () => ok(dashboard());
    await press(ui.getByLabelText(REFRESH));
    expect(ui.queryByLabelText(REFRESH)).toBeNull();
    expect(ui.getByLabelText(saveLabel(3)).props.accessibilityState.disabled).toBe(false);
    expect(made('PATCH', /./)).toHaveLength(1);
  });

  it('B4: a malformed property list does not restore refused access', async () => {
    const ui = await open('/owner/availability');
    let refuse = 1;
    routes[DASHBOARD] = () => (refuse-- > 0 ? refusal() : ok(dashboard()));
    routes[LIST] = () => ok({ items: [] });
    await scrollRefresh(ui);
    expect(ui.getByText('Approval was withdrawn.')).toBeTruthy();
    expect(ui.queryByText('Sunrise PG')).toBeNull();
    expect(getWizardSessionState(OWNER, 1).refusedMessage).toBe('Approval was withdrawn.');
    const stable = calls.length;
    await settle();
    expect(calls).toHaveLength(stable);

    // An Owner without listings is legitimate.
    routes[LIST] = () => ok([]);
    await press(ui.getByLabelText('Check access again'));
    await settle();
    expect(ui.getByText('Sunrise PG')).toBeTruthy();
    expect(made('GET', '/owner/properties')).toHaveLength(2);
  });

  it('B1: discards a read that a save overtook, and finishes loading the wizard that waited for it', async () => {
    const first = hold();
    routes[DETAIL] = first.route;
    const ui = await open(`/owner/properties/${P1}/edit`);
    await go('/owner/availability');
    routes[DETAIL] = () => ok(changed);
    routes[SAVE] = () => saved(1);
    await press(ui.getByLabelText(MINUS));
    await press(ui.getByLabelText(saveLabel(1)));
    expect(made('GET', `/owner/properties/${P1}`)[0]!.aborted()).toBe(true);
    await first.release(ok(detail()));
    await go(`/owner/properties/${P1}/edit`);
    await press(ui.getByLabelText('Step 3: Rooms & Pricing'));
    await press(ui.getByLabelText('Edit'));
    expect(ui.getByLabelText('Available beds').props.value).toBe('1');
  });

  it('B1: a wizard answer that a save overtook keeps the saved rooms', async () => {
    const ui = await open(`/owner/properties/${P1}/edit`);
    await press(ui.getByLabelText('Step 1: Basic Info'));
    const write = hold();
    routes[`PATCH /owner/properties/${P1}`] = write.route;
    await fireEvent.changeText(ui.getByLabelText('Property name'), 'Renamed PG');
    await start(ui.getByLabelText(/Save/));
    await go('/owner/availability');
    routes[SAVE] = () => saved(1);
    await press(ui.getByLabelText(MINUS));
    await press(ui.getByLabelText(saveLabel(1)));
    await write.release(ok(detail({ name: 'Renamed PG' })));
    expect(cachedDetail()).toMatchObject({
      name: 'Renamed PG',
      last_availability_update_at: T1,
      rooms: [{ available_beds: 1, updated_at: T1 }],
    });
  });

  it('B1: a room refresh that a save overtook does not unlock the wizard with old rooms', async () => {
    setRoomUncertain(OWNER, 1, P1, 'Unknown room.');
    const ui = await open(`/owner/properties/${P1}/edit`);
    await press(ui.getByLabelText('Step 3: Rooms & Pricing'));
    const read = hold();
    routes[DETAIL] = read.route;
    await start(ui.getByLabelText(/Refresh rooms/));
    expect(read.count()).toBe(1);
    await act(async () => {
      client.setQueryData(['owner-properties', OWNER, 1, 'detail', P1], changed);
    });
    await read.release(ok(detail()));
    expect(cachedDetail()?.rooms[0]?.updated_at).toBe(T1);
    expect(getWizardSessionState(OWNER, 1).roomUncertainByProperty[P1]).toBe('Unknown room.');
    expect(text(ui, 'This listing changed while it was loading. Refresh it again.')).toBe(true);
    routes[DETAIL] = () => ok(changed);
    await press(ui.getByLabelText(/Refresh rooms/));
    expect(getWizardSessionState(OWNER, 1).roomUncertainByProperty[P1]).toBeUndefined();
  });

  it('B1: a photo check that a save overtook uses the read that replaces it', async () => {
    setPropertyPhotoQueue(OWNER, 1, P1, () => [
      {
        localId: 'a',
        asset: { uri: 'file:///a.jpg' } as never,
        fileName: 'a.jpg',
        status: 'confirm_uncertain',
        progress: 100,
        altText: 'Room',
        isCover: false,
        confirmPayload: {
          upload_token: 't',
          public_id: photoPath(1),
          secure_url: 'https://x.test/a',
        },
      },
    ]);
    const ui = await open(`/owner/properties/${P1}/edit`);
    await press(ui.getByLabelText('Step 6: Photos'));
    const read = hold();
    routes[DETAIL] = read.route;
    await start(ui.getByLabelText('Refresh listing to verify'));
    expect(read.count()).toBe(1);
    await go('/owner/availability');
    const image = {
      id: id(300),
      property_id: P1,
      cloudinary_public_id: photoPath(1),
      url: 'https://x.test/a',
      alt_text: 'Room',
      sort_order: 0,
      is_cover: true,
      is_active: true,
    };
    routes[DETAIL] = () => ok({ ...changed, images: [image] });
    routes[SAVE] = () => saved(1);
    await press(ui.getByLabelText(MINUS));
    await press(ui.getByLabelText(saveLabel(1)));
    await settle();
    expect(getWizardSessionState(OWNER, 1).photoQueueByProperty[P1]).toHaveLength(0);
  });

  it('B1: a new room still appears when a save discards the read that follows it', async () => {
    const ui = await open(`/owner/properties/${P1}/edit`);
    await press(ui.getByLabelText('Step 3: Rooms & Pricing'));
    const added = { ...detail().rooms[0]!, id: R2, total_beds: 2 };
    const read = hold();
    routes[`POST /owner/properties/${P1}/rooms`] = (call) =>
      ok({ ...added, ...JSON.parse(call.body!) });
    routes[DETAIL] = read.route;
    await fireEvent.changeText(ui.getByLabelText('Monthly rent (₹)'), '9000');
    await start(ui.getByLabelText('Add room'));
    expect(read.count()).toBe(1);
    await go('/owner/availability');
    routes[DETAIL] = () => ok({ ...changed, rooms: [...changed.rooms, added] });
    routes[SAVE] = () => saved(1);
    await press(ui.getByLabelText(MINUS));
    await press(ui.getByLabelText(saveLabel(1)));
    await read.release(ok(detail()));
    expect(cachedDetail()?.rooms.map((r) => [r.id, r.available_beds])).toEqual([
      [R1, 1],
      [R2, 2],
    ]);
  });

  it.each([
    ['refusal', refusal()],
    ['failure', fail(503, 'UNAVAILABLE')],
  ])(
    'B2: a late %s of a save is ignored after sign-out, and the next session starts fresh',
    async (_, reply) => {
      const write = hold();
      routes[SAVE] = write.route;
      const ui = await open('/owner/availability');
      await press(ui.getByLabelText(PLUS));
      await press(ui.getByLabelText(saveLabel(3)));
      await leaveOwnerArea();
      await signOut();
      announce.mockClear();
      await signIn();
      await write.release(reply);
      expect(announce).not.toHaveBeenCalled();
      await go('/owner/availability');
      expect(ui.getByLabelText(CONFIRM).props.accessibilityState.disabled).toBe(false);
      expect(getWizardSessionState(OWNER, 2).refusedMessage).toBeNull();
      expect(made('PATCH', /./)).toHaveLength(1);
    },
  );

  it('B2: an access check interrupted by a session check sends nothing, then runs again by itself', async () => {
    const ui = await open('/owner/availability');
    const check = hold();
    const session = hold();
    let refuse = 1;
    routes[DASHBOARD] = () => (refuse-- > 0 ? refusal() : ok(dashboard()));
    routes[PROFILE] = check.route;
    await scrollRefresh(ui);
    routes['GET /auth/me'] = session.route;
    await suspend();
    await resume();
    const before = ownerReads();
    await check.release(profile());
    expect(ownerReads()).toBe(before);
    expect(getWizardSessionState(OWNER, 1).refusedMessage).not.toBeNull();
    routes[PROFILE] = () => profile();
    await session.release(me());
    await settle();
    expect(auth.sessionGeneration).toBe(1);
    expect(ui.getByText('Sunrise PG')).toBeTruthy();
  });

  it('B2: protected answers that arrive after sign-out do not restore access', async () => {
    const ui = await open('/owner/availability');
    const list = hold();
    let refuse = 1;
    routes[DASHBOARD] = () => (refuse-- > 0 ? refusal() : ok(dashboard()));
    routes[LIST] = list.route;
    await scrollRefresh(ui);
    expect(list.count()).toBe(1);
    await signOut();
    await list.release(ok([]));
    expect(getWizardSessionState(OWNER, 1).refusedMessage).not.toBeNull();
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  describe('B3/B4: response shapes', () => {
    const CHANGE = { available_beds: 2, expected_updated_at: T0 };
    const ROOM = { id: R1, property_id: P1, total_beds: 4 };
    const success = (over: object = {}, roomOver: object = {}) => ({
      room: { ...detail().rooms[0], updated_at: T1, ...roomOver },
      property_id: P1,
      last_availability_update_at: T1,
      is_availability_stale: false,
      ...over,
    });
    const badTimes = [
      ['empty', ''],
      ['blank', ' '],
      ['without a timezone', '2026-12-19T10:00:00.654321'],
      ['an impossible date', '2026-02-30T10:00:00Z'],
      ['null', null],
      ['a number', 1766138400],
    ] as const;
    const badBeds = [
      ['beds over capacity', { available_beds: 5 }],
      ['negative beds', { available_beds: -1 }],
      ['fractional beds', { available_beds: 1.5 }],
      ['text beds', { available_beds: '2' }],
      ['no capacity', { total_beds: 0, available_beds: 0 }],
      ['a missing capacity', { total_beds: undefined }],
    ] as const;

    it.each<[string, unknown]>([
      ...badTimes.map(([name, updated_at]): [string, unknown] => [
        `${name} as its version`,
        success({}, { updated_at }),
      ]),
      ...badBeds.map(([name, over]): [string, unknown] => [name, success({}, over)]),
      ['another room', success({}, { id: R2 })],
      ['a room of another listing', success({}, { property_id: id(2) })],
      ['another listing', success({ property_id: id(2) }, { property_id: id(2) })],
      ['a bad listing time', success({ last_availability_update_at: '' })],
      ['an array', []],
      ['null as the whole answer', null],
    ])('rejects a saved room with %s as unconfirmed', async (_, body) => {
      routes[SAVE] = () => ok(body);
      const error = await updateRoomAvailability('token', ROOM, CHANGE).catch((e: unknown) => e);
      expect(error).toMatchObject({ code: 'INVALID_RESPONSE' });
      expect(isUncertainWriteError(error)).toBe(true);
    });

    it.each<[string, unknown]>([
      ...badTimes.map(([name, updated_at]): [string, unknown] => [
        name,
        dashboard([listing({ rooms: [{ ...room(), updated_at } as never] })]),
      ]),
      ...badBeds.map(([name, over]): [string, unknown] => [
        name,
        { ...dashboard(), properties: [{ ...listing(), rooms: [{ ...room(), ...over }] }] },
      ]),
      [
        'a room of another listing',
        dashboard([listing({ rooms: [room({ property_id: id(2) })] })]),
      ],
      ['an invalid room id', dashboard([listing({ rooms: [room({ id: '' })] })])],
      ['no listings field', { ...dashboard(), properties: undefined }],
      ['an unknown status', dashboard([listing({ status: 'unknown' as never })])],
      ['an array', []],
    ])('rejects a dashboard with %s', async (_, body) => {
      routes[DASHBOARD] = () => ok(body);
      await expect(getOwnerDashboard('token', { limit: 20 })).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    });

    it.each(['2026-12-19T10:00:00Z', '2026-12-19T15:30:00.000001+05:30', T1])(
      'keeps the version %s exactly as sent',
      async (version) => {
        routes[SAVE] = () =>
          ok(success({ last_availability_update_at: version }, { updated_at: version }));
        routes[DASHBOARD] = () =>
          ok({ ...dashboard([listing({ rooms: [room({ updated_at: version })] })]), added: 1 });
        const update = await updateRoomAvailability('token', ROOM, CHANGE);
        expect(update.room.updated_at).toBe(version);
        const board = await getOwnerDashboard('token', { limit: 20 });
        expect(board.properties[0]!.rooms[0]!.updated_at).toBe(version);
      },
    );

    it.each<[string, unknown]>([
      ['null', null],
      ['a listing without rooms', [{ ...detail(), rooms: undefined }]],
      ['an empty listing id', [detail({ id: '' })]],
      [
        'a room without a version',
        [detail({ rooms: [{ ...detail().rooms[0]!, updated_at: '' }] })],
      ],
      ['a null entry', [null]],
      ['an invalid listing id', [detail({ id: 'x' })]],
      ['a listing of another Owner', [detail({ owner_id: id(901) })]],
      [
        'a room of another listing',
        [detail({ rooms: [{ ...detail().rooms[0]!, property_id: id(2) }] })],
      ],
    ])('keeps access refused when the property list is %s', async (_, body) => {
      routes[LIST] = () => ok(body);
      setWizardRefused(OWNER, 1, 'Refused.', 'OWNER_NOT_APPROVED');
      const scope = { client, ownerId: OWNER, sessionGeneration: 1 };
      const access = { bearer: () => 'token', refreshSession: jest.fn() };
      await recheckOwnerAccess(scope, access, { automatic: true });
      expect(getWizardSessionState(OWNER, 1)).toMatchObject({
        refusedMessage: 'Refused.',
        accessCheckPending: false,
      });
      await recheckOwnerAccess(scope, access, { automatic: true });
      expect(made('GET', '/owner/properties')).toHaveLength(1);
      routes[LIST] = () => ok([detail()]);
      await recheckOwnerAccess(scope, access, { automatic: false });
      expect(getWizardSessionState(OWNER, 1).refusedMessage).toBeNull();
    });
  });
});

describe('Independent review findings (M1–M3)', () => {
  const OTHER = id(901);
  const refusal = () => fail(403, 'OWNER_NOT_APPROVED', 'Approval was withdrawn.');
  const refuseOnce = () => {
    let refuse = 1;
    routes[DASHBOARD] = () => (refuse-- > 0 ? refusal() : ok(dashboard()));
  };
  const ownerReads = () => made('GET', /^\/owner\//).length;
  const cachedRoom = () =>
    client.getQueryData<OwnerDashboardResponse>(['owner-dashboard', OWNER, 1, 'page', 0])
      ?.properties[0]?.rooms[0];
  const cachedList = () => client.getQueryData(['owner-properties', OWNER, 1, 'list']);
  const cachedDetail = () =>
    client.getQueryData<OwnerPropertyDetail>(['owner-properties', OWNER, 1, 'detail', P1]);
  const foreign = (over: Partial<OwnerPropertyDetail> = {}) =>
    detail({ owner_id: OTHER, name: 'Foreign PG', ...over });
  const misplacedRoom = [{ ...detail().rooms[0]!, property_id: id(2) }];
  const isLocked = (ui: Awaited<ReturnType<typeof open>>) =>
    ui.queryByLabelText(REFRESH) !== null &&
    ui.getByLabelText(PLUS).props.accessibilityState.disabled === true;

  describe('M1: approval belongs to the signed-in Owner', () => {
    it('M1: recovery does not accept the approved profile of another account', async () => {
      const ui = await open('/owner/availability');
      refuseOnce();
      routes[PROFILE] = () => profile('approved', OTHER);
      // A legitimate empty list must not stand in for the missing identity.
      routes[LIST] = () => ok([]);
      const before = ownerReads();
      await scrollRefresh(ui);
      expect(text(ui, 'Approval was withdrawn.')).toBe(true);
      expect(ui.queryByText('Sunrise PG')).toBeNull();
      expect(getWizardSessionState(OWNER, 1)).toMatchObject({
        refusedMessage: 'Approval was withdrawn.',
        refusedCode: 'OWNER_NOT_APPROVED',
        accessCheckPending: false,
      });
      // Only the refused read itself: the check went no further than the profile.
      expect(ownerReads()).toBe(before + 1);

      // Nor does an explicit recheck accept it.
      await press(ui.getByLabelText('Check access again'));
      expect(text(ui, 'Approval was withdrawn.')).toBe(true);
      expect(ownerReads()).toBe(before + 1);

      // The same account without any listing recovers.
      routes[PROFILE] = () => profile();
      await press(ui.getByLabelText('Check access again'));
      await settle();
      expect(getWizardSessionState(OWNER, 1).refusedMessage).toBeNull();
      expect(ui.getByText('Sunrise PG')).toBeTruthy();
    });

    it.each(['/owner', '/owner/properties', '/owner/availability', `/owner/properties/${P1}/edit`])(
      'M1: the approval check on %s rejects another account, then accepts the Owner',
      async (path) => {
        routes[PROFILE] = () => profile('approved', OTHER);
        const ui = await open(path);
        expect(ui.getByText('Could not verify owner status')).toBeTruthy();
        expect(ownerReads()).toBe(0);
        expect(client.getQueryData(['owner-profile', OWNER, 1])).toBeUndefined();
        routes[PROFILE] = () => profile();
        await press(ui.getByLabelText('Retry'));
        await settle();
        expect(ownerReads()).toBeGreaterThan(0);
        expect(text(ui, 'Could not verify owner status')).toBe(false);
      },
    );

    it.each<[string, unknown]>([
      ['no account', { profile: null }],
      ['no account identity', { account: { owner_application_status: 'approved' } }],
      ['nothing', null],
    ])('M1: a profile with %s approves nobody', async (_, body) => {
      routes[PROFILE] = () => ok(body);
      const ui = await open('/owner/properties');
      expect(ui.getByText('Could not verify owner status')).toBeTruthy();
      expect(ownerReads()).toBe(0);
    });
  });

  describe('M2: contradictory availability answers', () => {
    it.each<[string, Reply]>([
      ['the original unchanged version', saved(3, T0)],
      ['a different bed count', saved(1, T1)],
    ])('M2: a save answered with %s stays unconfirmed', async (_, reply) => {
      routes[SAVE] = () => reply;
      const ui = await open('/owner/availability');
      await go('/owner/properties');
      await go('/owner/availability');
      const listed = cachedList();
      await press(ui.getByLabelText(PLUS));
      routes[DASHBOARD] = () => fail(503, 'UNAVAILABLE', 'Try later.');
      announce.mockClear();
      await press(ui.getByLabelText(saveLabel(3)));

      expect(ui.getByText(/couldn’t confirm whether this update was saved/)).toBeTruthy();
      expect(text(ui, /^Saved/)).toBe(false);
      expect(announce).not.toHaveBeenCalledWith(expect.stringContaining('Saved'));
      expect(cachedRoom()).toMatchObject({ available_beds: 2, updated_at: T0 });
      expect(cachedList()).toEqual(listed);
      await press(ui.getByLabelText(REFRESH));
      expect(isLocked(ui)).toBe(true);

      routes[DASHBOARD] = () =>
        ok(dashboard([listing({ rooms: [room({ available_beds: 3, updated_at: T1 })] })]));
      await press(ui.getByLabelText(REFRESH));
      expect(ui.getByText('3 of 4 beds available')).toBeTruthy();
      expect(isLocked(ui)).toBe(false);
      expect(made('PATCH', /./)).toHaveLength(1);
    });

    it('M2: an inactive room does not settle an uncertain save', async () => {
      routes[SAVE] = () => fail(503, 'UNAVAILABLE', 'Try later.');
      const ui = await open('/owner/availability');
      await press(ui.getByLabelText(PLUS));
      await press(ui.getByLabelText(saveLabel(3)));
      routes[DASHBOARD] = () =>
        ok(
          dashboard([
            listing({ rooms: [room({ available_beds: 3, updated_at: T1, is_active: false })] }),
          ]),
        );
      await press(ui.getByLabelText(REFRESH));
      expect(isLocked(ui)).toBe(true);
      expect(cachedRoom()).toMatchObject({ is_active: true, updated_at: T0 });

      routes[DASHBOARD] = () =>
        ok(dashboard([listing({ rooms: [room({ available_beds: 3, updated_at: T1 })] })]));
      await press(ui.getByLabelText(REFRESH));
      expect(isLocked(ui)).toBe(false);
      expect(made('PATCH', /./)).toHaveLength(1);
    });

    const ROOM = { id: R1, property_id: P1, total_beds: 4 };
    const update = (expected: string, returned: string, over: object = {}) => {
      const body = (saved(2, returned) as { body: { room: object } }).body;
      routes[SAVE] = () => ok({ ...body, room: { ...body.room, ...over } });
      return updateRoomAvailability('token', ROOM, {
        available_beds: 2,
        expected_updated_at: expected,
      });
    };

    it.each([
      ['the same instant in another timezone', T0, '2026-12-18T15:30:00.123456+05:30'],
      [
        'the same instant with trailing zeros',
        '2026-12-18T10:00:00.12Z',
        '2026-12-18T10:00:00.120000Z',
      ],
      ['one microsecond earlier', T0, '2026-12-18T10:00:00.123455Z'],
      ['a later clock time but an earlier instant', T0, '2026-12-18T15:30:00.123455+05:30'],
      ['an instant without its fraction', T0, '2026-12-18T10:00:00Z'],
    ])('M2: rejects a version that is %s', async (_, expected, returned) => {
      await expect(update(expected, returned)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    });

    it.each([
      ['one microsecond later', T0, '2026-12-18T10:00:00.123457Z'],
      ['one microsecond later in another timezone', T0, '2026-12-18T04:00:00.123457-06:00'],
      ['later with a shorter fraction', T0, '2026-12-18T10:00:00.2Z'],
      ['in the next second', '2026-12-18T10:00:00.999999Z', '2026-12-18T10:00:01Z'],
      ['in the next year', '2026-12-31T23:59:59.999999Z', '2027-01-01T00:00:00.000000Z'],
    ])('M2: accepts a version that is %s', async (_, expected, returned) => {
      const { room: next } = await update(expected, returned);
      expect(next.updated_at).toBe(returned);
      expect(JSON.parse(made('PATCH', /./)[0]!.body!).expected_updated_at).toBe(expected);
    });

    it('M2: rejects a saved room that is inactive as unconfirmed', async () => {
      const error = await update(T0, T1, { is_active: false }).catch((e: unknown) => e);
      expect(error).toMatchObject({ code: 'INVALID_RESPONSE' });
      expect(isUncertainWriteError(error)).toBe(true);
    });

    it('M2: a save that advances the version by one microsecond is confirmed', async () => {
      const next = '2026-12-18T10:00:00.123457Z';
      routes[SAVE] = () => saved(3, next);
      const ui = await open('/owner/availability');
      await press(ui.getByLabelText(PLUS));
      routes[DASHBOARD] = () =>
        ok(dashboard([listing({ rooms: [room({ available_beds: 3, updated_at: next })] })]));
      await press(ui.getByLabelText(saveLabel(3)));
      expect(ui.getByText('Saved: 3 of 4 beds available')).toBeTruthy();
      expect(cachedRoom()).toMatchObject({ available_beds: 3, updated_at: next });
    });
  });

  describe('M3: listings belong to the signed-in Owner', () => {
    it.each<[string, OwnerPropertyDetail]>([
      ['a listing of another Owner', foreign({ status: 'approved' })],
      [
        'a room of another listing',
        detail({ name: 'Foreign PG', status: 'approved', rooms: misplacedRoom }),
      ],
    ])('M3: Properties shows nothing when the list holds %s', async (_, bad) => {
      routes[LIST] = () => ok([detail({ id: id(2), status: 'approved' }), bad]);
      const ui = await open('/owner/properties');
      expect(ui.queryByText(/ PG$/)).toBeNull();
      expect(ui.queryByLabelText(/Update beds/)).toBeNull();
      expect(ui.getByText('The server returned an unreadable response.')).toBeTruthy();
      expect(text(ui, 'No listings yet')).toBe(false);
      expect(cachedList()).toBeUndefined();

      routes[LIST] = () => ok([detail({ status: 'approved' })]);
      await press(ui.getByLabelText('Retry'));
      expect(ui.getByText('Sunrise PG')).toBeTruthy();
      expect(ui.getByLabelText('Update beds for Sunrise PG')).toBeTruthy();

      // A later bad refresh leaves the Owner's own listings in place.
      routes[LIST] = () => ok([bad]);
      await scrollRefresh(ui);
      expect(ui.getByText('Sunrise PG')).toBeTruthy();
      expect(ui.queryByText('Foreign PG')).toBeNull();
    });

    it('M3: Properties accepts an Owner without listings', async () => {
      routes[LIST] = () => ok([]);
      const ui = await open('/owner/properties');
      expect(ui.getByText('No listings yet')).toBeTruthy();
      expect(cachedList()).toEqual([]);
    });

    it.each<[string, unknown]>([
      ['a listing of another Owner', foreign()],
      ['a different listing', detail({ id: id(2), name: 'Foreign PG' })],
      ['a room of another listing', detail({ name: 'Foreign PG', rooms: misplacedRoom })],
      ['no Owner', { ...foreign(), owner_id: undefined }],
      ['no rooms field', { ...foreign(), owner_id: OWNER, rooms: undefined }],
    ])('M3: the wizard opens nothing when the server returns %s', async (_, bad) => {
      routes[DETAIL] = () => ok(bad);
      const ui = await open(`/owner/properties/${P1}/edit`);
      expect(ui.getByText('Could not load listing')).toBeTruthy();
      expect(ui.queryByText('Foreign PG')).toBeNull();
      expect(ui.queryByLabelText(/^Step \d/)).toBeNull();
      expect(ui.queryByLabelText('Edit')).toBeNull();
      expect(client.getQueriesData({ queryKey: ['owner-properties'] }).every(([, d]) => !d)).toBe(
        true,
      );

      routes[DETAIL] = () => ok(detail());
      await press(ui.getByLabelText('Retry'));
      await press(ui.getByLabelText('Step 3: Rooms & Pricing'));
      await press(ui.getByLabelText('Edit'));
      expect(ui.getByLabelText('Available beds').props.value).toBe('2');
      routes[`PATCH /owner/properties/${P1}/rooms/${R1}`] = () => ok(detail().rooms[0]);
      await fireEvent.changeText(ui.getByLabelText('Monthly rent (₹)'), '9500');
      await press(ui.getByLabelText('Save room'));
      expect(made('PATCH', `/owner/properties/${P1}/rooms/${R1}`)).toHaveLength(1);
    });

    it('M3: a later foreign read replaces neither the open listing nor an uncertain room', async () => {
      setRoomUncertain(OWNER, 1, P1, 'Unknown room.');
      const ui = await open(`/owner/properties/${P1}/edit`);
      await press(ui.getByLabelText('Step 3: Rooms & Pricing'));
      routes[DETAIL] = () => ok(foreign());
      await press(ui.getByLabelText(/Refresh rooms/));
      expect(getWizardSessionState(OWNER, 1).roomUncertainByProperty[P1]).toBe('Unknown room.');
      await go('/owner/availability');
      await go(`/owner/properties/${P1}/edit`);
      expect(cachedDetail()).toMatchObject({ owner_id: OWNER, name: 'Sunrise PG' });
      expect(ui.queryByText('Foreign PG')).toBeNull();

      routes[DETAIL] = () => ok(detail());
      await press(ui.getByLabelText(/Refresh rooms/));
      expect(getWizardSessionState(OWNER, 1).roomUncertainByProperty[P1]).toBeUndefined();
    });

    it.each([
      ['Basic Info', 'PATCH', '', 'Step 1: Basic Info'],
      ['Amenities', 'PUT', '/amenities', 'Step 4: Amenities'],
      ['House Rules', 'PUT', '/rules', 'Step 5: House Rules'],
    ])(
      'M3: a foreign listing that answers the %s save is not shown or cached',
      async (_, method, path, step) => {
        const own = detail({
          gender_policy: 'coed',
          food_policy: 'included',
          visitor_policy: 'restricted',
          smoking_policy: 'not_allowed',
        });
        routes[DETAIL] = () => ok(own);
        const ui = await open(`/owner/properties/${P1}/edit`);
        await press(ui.getByLabelText(step));
        routes[`${method} /owner/properties/${P1}${path}`] = () => ok(foreign());
        await press(ui.getByLabelText(/^Save/));
        expect(made(method, `/owner/properties/${P1}${path}`)).toHaveLength(1);
        expect(cachedDetail()).toEqual(own);
        expect(ui.queryByText('Foreign PG')).toBeNull();
        expect(text(ui, 'The server returned an unreadable response.')).toBe(true);
        expect(ui.getByLabelText(step).props.accessibilityState.selected).toBe(true);

        routes[`${method} /owner/properties/${P1}${path}`] = () => ok(own);
        await press(ui.getByLabelText(/^Save/));
        expect(ui.getByLabelText(step).props.accessibilityState.selected).toBe(false);
      },
    );

    it('M3: checking an uncertain draft lists no foreign listing', async () => {
      resolveCreateOutcome(OWNER, 1, { status: 'uncertain', errorMessage: 'Unknown draft.' });
      const ui = await open('/owner/properties/new');
      routes[LIST] = () => ok([foreign()]);
      await press(ui.getByLabelText('Reconcile listings'));
      expect(ui.queryByLabelText(/Foreign PG/)).toBeNull();
      expect(cachedList()).toBeUndefined();
      expect(getWizardSessionState(OWNER, 1).createUncertain).toBe(true);
      routes[LIST] = () => ok([detail()]);
      await press(ui.getByLabelText('Reconcile listings'));
      expect(ui.getByLabelText('Open "Sunrise PG" (Draft)')).toBeTruthy();
    });
  });

  describe('Accepted race behaviour', () => {
    it('a confirmed photo stays unverified when its listing reads are discarded twice in a row', async () => {
      const item = {
        localId: 'a',
        asset: { uri: 'file:///a.jpg' } as never,
        fileName: 'a.jpg',
        status: 'confirm_failed' as const,
        progress: 100,
        altText: 'Room',
        isCover: false,
        confirmPayload: {
          upload_token: 't',
          public_id: photoPath(1),
          secure_url: 'https://x.test/a',
        },
      };
      setPropertyPhotoQueue(OWNER, 1, P1, () => [item]);
      const ui = await open(`/owner/properties/${P1}/edit`);
      await press(ui.getByLabelText('Step 6: Photos'));
      const read = hold();
      routes[DETAIL] = read.route;
      routes[`POST /owner/properties/${P1}/images`] = () =>
        ok({
          id: id(300),
          property_id: P1,
          cloudinary_public_id: photoPath(1),
          url: 'https://x.test/a',
          alt_text: 'Room',
          sort_order: 0,
          is_cover: true,
          is_active: true,
        });
      await act(async () => {
        ui.getByLabelText('Retry confirm').props.onClick({ stopPropagation: () => {} });
        await flush();
      });
      await settle();
      await go('/owner/availability');
      const T2 = '2026-12-19T10:00:00.654322Z';
      for (const [beds, version] of [
        [1, T1],
        [0, T2],
      ] as const) {
        routes[SAVE] = () => saved(beds, version);
        routes[DASHBOARD] = () =>
          ok(
            dashboard([listing({ rooms: [room({ available_beds: beds, updated_at: version })] })]),
          );
        await press(ui.getByLabelText(MINUS));
        await press(ui.getByLabelText(saveLabel(beds)));
      }
      const reads = made('GET', `/owner/properties/${P1}`).slice(1);
      expect(reads.map((r) => r.aborted())).toEqual([true, true, false]);
      await read.release(ok(detail()), 0);
      await read.release(ok(detail()), 1);
      expect(getWizardSessionState(OWNER, 1).photoQueueByProperty[P1]).toMatchObject([
        { localId: 'a', status: 'confirm_uncertain' },
      ]);
      expect(cachedDetail()?.rooms[0]).toMatchObject({ available_beds: 0, updated_at: T2 });
    });

    it.each(['protected read', 'session check'])(
      'recovery completes during a session check when the first answer is the %s',
      async (first) => {
        const ui = await open('/owner/availability');
        const list = hold();
        const session = hold();
        refuseOnce();
        routes[LIST] = list.route;
        await scrollRefresh(ui);
        expect(list.count()).toBe(1);
        routes['GET /auth/me'] = session.route;
        await suspend();
        await resume();
        expect(session.count()).toBe(1);
        if (first === 'protected read') {
          await list.release(ok([detail()]));
          // Nothing is restored on a session that is still being checked.
          expect(getWizardSessionState(OWNER, 1).refusedMessage).toBe('Approval was withdrawn.');
          routes[LIST] = () => ok([detail()]);
          await session.release(me());
        } else {
          await session.release(me());
          expect(getWizardSessionState(OWNER, 1).refusedMessage).toBe('Approval was withdrawn.');
          await list.release(ok([detail()]));
        }
        await settle();
        expect(auth.sessionGeneration).toBe(1);
        expect(getWizardSessionState(OWNER, 1).refusedMessage).toBeNull();
        expect(ui.getByText('Sunrise PG')).toBeTruthy();
      },
    );
  });

  describe('M3.1/M3.2: rooms and locations belong to their listing', () => {
    const OTHER_ADDRESS = '99 Foreign Road';
    const misplaced = {
      ...detail().location!,
      property_id: id(2),
      private_full_address: OTHER_ADDRESS,
      public_address_text: OTHER_ADDRESS,
    };
    const CREATE = 'POST /owner/properties';
    const createDraft = async (ui: Awaited<ReturnType<typeof open>>) => {
      await fireEvent.changeText(ui.getByLabelText('Property name'), 'Sunrise PG');
      await press(ui.getByLabelText('Create draft & continue'));
    };
    const showsOtherAddress = (ui: Awaited<ReturnType<typeof open>>) =>
      text(ui, new RegExp(OTHER_ADDRESS)) || ui.queryByDisplayValue(OTHER_ADDRESS) !== null;
    const noListingCached = () =>
      client.getQueriesData({ queryKey: ['owner-properties'] }).every(([, d]) => !d);

    it.each<[string, OwnerPropertyDetail]>([
      ['M3.1: a room of another listing', detail({ rooms: misplacedRoom })],
      ['M3.2: the location of another listing', detail({ location: misplaced })],
    ])('a draft created with %s stays unconfirmed', async (_, bad) => {
      routes[CREATE] = () => ok(bad);
      const ui = await open('/owner/properties/new');
      await createDraft(ui);
      expect(getWizardSessionState(OWNER, 1)).toMatchObject({
        createUncertain: true,
        createPending: false,
      });
      expect(ui.getByLabelText('Reconcile listings')).toBeTruthy();
      expect(noListingCached()).toBe(true);
      expect(made('GET', `/owner/properties/${P1}`)).toHaveLength(0);
      expect(showsOtherAddress(ui)).toBe(false);
      const rooms = ui.getByLabelText('Step 3: Rooms & Pricing');
      expect(rooms.props.accessibilityState.disabled).toBe(true);
      await press(rooms);
      expect(ui.queryByLabelText('Edit')).toBeNull();
      expect(made('POST', '/owner/properties')).toHaveLength(1);

      // The existing recovery still works, and nothing was sent again.
      routes[LIST] = () => ok([detail()]);
      await press(ui.getByLabelText('Reconcile listings'));
      await press(ui.getByLabelText('Open "Sunrise PG" (Draft)'));
      expect(getWizardSessionState(OWNER, 1).createUncertain).toBe(false);
      expect(made('POST', '/owner/properties')).toHaveLength(1);
    });

    it.each<[string, Partial<OwnerPropertyDetail>, number]>([
      ['its own room and location', {}, 1],
      ['no rooms and no location', { rooms: [], location: null }, 0],
    ])('M3.1: a draft created with %s opens for editing', async (_, over, rooms) => {
      const created = detail(over);
      routes[CREATE] = () => ok(created);
      routes[DETAIL] = () => ok(created);
      const ui = await open('/owner/properties/new');
      await createDraft(ui);
      expect(getWizardSessionState(OWNER, 1)).toMatchObject({
        createUncertain: false,
        createPending: false,
      });
      expect(cachedDetail()).toEqual(created);
      expect(text(ui, /Step 2 of 7/)).toBe(true);
      await press(ui.getByLabelText('Step 3: Rooms & Pricing'));
      expect(ui.queryAllByLabelText('Edit')).toHaveLength(rooms);
      expect(ui.getByLabelText('Add room')).toBeTruthy();
      expect(made('POST', '/owner/properties')).toHaveLength(1);
    });

    it('M3.2: the wizard does not open a listing with the location of another one', async () => {
      routes[DETAIL] = () => ok(detail({ location: misplaced }));
      const ui = await open(`/owner/properties/${P1}/edit`);
      expect(ui.getByText('Could not load listing')).toBeTruthy();
      expect(ui.queryByLabelText(/^Step \d/)).toBeNull();
      expect(showsOtherAddress(ui)).toBe(false);
      expect(noListingCached()).toBe(true);

      routes[DETAIL] = () => ok(detail());
      await press(ui.getByLabelText('Retry'));
      await press(ui.getByLabelText('Step 2: Address & Map'));
      expect(ui.getByLabelText('Private full address').props.value).toBe('12 MG Marg');
    });

    it('M3.2: Properties does not show the location of another listing', async () => {
      routes[LIST] = () => ok([detail({ location: misplaced })]);
      const ui = await open('/owner/properties');
      expect(showsOtherAddress(ui)).toBe(false);
      expect(ui.queryByText('Sunrise PG')).toBeNull();
      expect(cachedList()).toBeUndefined();

      routes[LIST] = () => ok([detail(), detail({ id: id(2), name: 'New PG', location: null })]);
      await press(ui.getByLabelText('Retry'));
      expect(text(ui, /^MG Marg/)).toBe(true);
      expect(text(ui, /^Location not set/)).toBe(true);
    });

    it('M3.2: a listing without a location opens the empty address form', async () => {
      routes[DETAIL] = () => ok(detail({ location: null }));
      const ui = await open(`/owner/properties/${P1}/edit`);
      expect(text(ui, /Step 2 of 7/)).toBe(true);
      expect(ui.getByLabelText('Private full address').props.value).toBe('');
    });

    it.each([
      ['Basic Info', 'PATCH', '', 'Step 1: Basic Info', /^Save/],
      ['address', 'PUT', '/location', 'Step 2: Address & Map', /^Save/],
      ['Amenities', 'PUT', '/amenities', 'Step 4: Amenities', /^Save/],
      ['House Rules', 'PUT', '/rules', 'Step 5: House Rules', /^Save/],
      ['submission', 'POST', '/submit', 'Step 7: Review & Submit', 'Submit for review'],
    ] as const)(
      'M3.2: the location of another listing in the %s answer is not shown or cached',
      async (_, method, path, step, button) => {
        mockLocations = [
          {
            id: '22222222-2222-4222-8222-222222222222',
            name: 'Gangtok',
            slug: 'gangtok',
            type: 'city',
            parent_id: null,
            latitude: 27.33,
            longitude: 88.61,
          },
        ];
        const own = detail({
          gender_policy: 'coed',
          food_policy: 'included',
          visitor_policy: 'restricted',
          smoking_policy: 'not_allowed',
          images: [
            {
              id: id(300),
              property_id: P1,
              cloudinary_public_id: photoPath(1),
              url: 'https://x.test/a',
              alt_text: 'Room',
              sort_order: 0,
              is_cover: true,
              is_active: true,
            },
          ],
        });
        routes[DETAIL] = () => ok(own);
        const ui = await open(`/owner/properties/${P1}/edit`);
        await press(ui.getByLabelText(step));
        const url = `/owner/properties/${P1}${path}`;
        routes[`${method} ${url}`] = () => ok({ ...own, location: misplaced });
        await press(ui.getByLabelText(button));
        expect(made(method, url)).toHaveLength(1);
        expect(cachedDetail()).toEqual(own);
        expect(showsOtherAddress(ui)).toBe(false);
        expect(text(ui, 'The server returned an unreadable response.')).toBe(true);
        expect(ui.getByLabelText(step).props.accessibilityState.selected).toBe(true);
        await press(ui.getByLabelText('Step 2: Address & Map'));
        expect(ui.getByLabelText('Private full address').props.value).toBe('12 MG Marg');

        // The same answer with the listing's own location is accepted.
        await press(ui.getByLabelText(step));
        const updated = { ...own, updated_at: T1 };
        routes[`${method} ${url}`] = () => ok(updated);
        await press(ui.getByLabelText(button));
        expect(cachedDetail()).toEqual(updated);
      },
    );
  });

  describe('M3.3: photos belong to their listing', () => {
    const photo = (over: Partial<OwnerPropertyDetail['images'][number]> = {}) => ({
      id: id(300),
      property_id: P1,
      cloudinary_public_id: photoPath(1),
      url: 'https://x.test/own',
      alt_text: 'Own room',
      sort_order: 0,
      is_cover: true,
      is_active: true,
      ...over,
    });
    const foreignPhoto = photo({
      id: id(301),
      property_id: id(2),
      cloudinary_public_id: photoPath(2),
      url: 'https://x.test/foreign',
      alt_text: 'Foreign room',
      sort_order: 1,
      is_cover: false,
    });
    // One foreign photo among the listing's own is enough to reject the answer.
    const mixed = [photo(), foreignPhoto];
    const complete = (over: Partial<OwnerPropertyDetail> = {}) =>
      detail({
        gender_policy: 'coed',
        food_policy: 'included',
        visitor_policy: 'restricted',
        smoking_policy: 'not_allowed',
        images: [photo()],
        ...over,
      });
    const cacheHoldsForeignPhoto = () =>
      JSON.stringify(client.getQueriesData({ queryKey: ['owner-properties'] })).includes(
        foreignPhoto.url,
      );
    const photoTexts = (ui: Awaited<ReturnType<typeof open>>) =>
      ui
        .queryAllByLabelText('Photo description (alt text)')
        .map((input) => input.props.value as string);

    it('M3.3: the wizard does not open a listing with a photo of another one', async () => {
      routes[DETAIL] = () => ok(complete({ images: mixed }));
      const ui = await open(`/owner/properties/${P1}/edit`);
      expect(ui.getByText('Could not load listing')).toBeTruthy();
      expect(ui.queryByLabelText(/^Step \d/)).toBeNull();
      expect(cachedDetail()).toBeUndefined();

      routes[DETAIL] = () => ok(complete());
      await press(ui.getByLabelText('Retry'));
      await press(ui.getByLabelText('Step 6: Photos'));
      expect(photoTexts(ui)).toEqual(['Own room']);
    });

    it('M3.3: Properties rejects a list with a photo of another listing', async () => {
      routes[LIST] = () => ok([complete({ images: mixed })]);
      const ui = await open('/owner/properties');
      expect(ui.queryByText('Sunrise PG')).toBeNull();
      expect(ui.getByText('The server returned an unreadable response.')).toBeTruthy();
      expect(cachedList()).toBeUndefined();

      routes[LIST] = () => ok([complete()]);
      await press(ui.getByLabelText('Retry'));
      expect(text(ui, /1 photo\(s\)/)).toBe(true);
    });

    it('M3.3: a draft created with a photo of another listing stays unconfirmed', async () => {
      routes['POST /owner/properties'] = () => ok(detail({ images: [foreignPhoto] }));
      const ui = await open('/owner/properties/new');
      await fireEvent.changeText(ui.getByLabelText('Property name'), 'Sunrise PG');
      await press(ui.getByLabelText('Create draft & continue'));
      expect(getWizardSessionState(OWNER, 1)).toMatchObject({
        createUncertain: true,
        createPending: false,
      });
      expect(ui.getByLabelText('Reconcile listings')).toBeTruthy();
      expect(ui.getByLabelText('Step 6: Photos').props.accessibilityState.disabled).toBe(true);
      expect(cachedDetail()).toBeUndefined();
      expect(made('POST', '/owner/properties')).toHaveLength(1);
    });

    it.each([
      ['its own photo', [photo()]],
      ['no photos', []],
    ])('M3.3: a draft created with %s opens for editing', async (_, images) => {
      const created = complete({ images });
      routes['POST /owner/properties'] = () => ok(created);
      routes[DETAIL] = () => ok(created);
      const ui = await open('/owner/properties/new');
      await fireEvent.changeText(ui.getByLabelText('Property name'), 'Sunrise PG');
      await press(ui.getByLabelText('Create draft & continue'));
      expect(getWizardSessionState(OWNER, 1).createUncertain).toBe(false);
      expect(cachedDetail()).toEqual(created);
      await press(ui.getByLabelText('Step 6: Photos'));
      expect(photoTexts(ui)).toEqual(images.map((image) => image.alt_text));
    });

    it.each([
      ['Basic Info', 'PATCH', '', 'Step 1: Basic Info', /^Save/],
      ['address', 'PUT', '/location', 'Step 2: Address & Map', /^Save/],
      ['Amenities', 'PUT', '/amenities', 'Step 4: Amenities', /^Save/],
      ['House Rules', 'PUT', '/rules', 'Step 5: House Rules', /^Save/],
      ['submission', 'POST', '/submit', 'Step 7: Review & Submit', 'Submit for review'],
    ] as const)(
      'M3.3: a photo of another listing in the %s answer is not shown or cached',
      async (_, method, path, step, button) => {
        mockLocations = [
          {
            id: '22222222-2222-4222-8222-222222222222',
            name: 'Gangtok',
            slug: 'gangtok',
            type: 'city',
            parent_id: null,
            latitude: 27.33,
            longitude: 88.61,
          },
        ];
        const own = complete();
        routes[DETAIL] = () => ok(own);
        const ui = await open(`/owner/properties/${P1}/edit`);
        await press(ui.getByLabelText(step));
        const url = `/owner/properties/${P1}${path}`;
        routes[`${method} ${url}`] = () => ok({ ...own, images: mixed });
        await press(ui.getByLabelText(button));
        expect(made(method, url)).toHaveLength(1);
        expect(cachedDetail()).toEqual(own);
        expect(text(ui, 'The server returned an unreadable response.')).toBe(true);
        expect(ui.getByLabelText(step).props.accessibilityState.selected).toBe(true);
        await press(ui.getByLabelText('Step 6: Photos'));
        expect(photoTexts(ui)).toEqual(['Own room']);

        // The same answer with only the listing's own photo is accepted.
        await press(ui.getByLabelText(step));
        const updated = { ...own, updated_at: T1 };
        routes[`${method} ${url}`] = () => ok(updated);
        await press(ui.getByLabelText(button));
        expect(cachedDetail()).toEqual(updated);
        expect(made(method, url)).toHaveLength(2);
      },
    );

    it('M3.3: a photo of another listing does not settle an uncertain upload', async () => {
      setPropertyPhotoQueue(OWNER, 1, P1, () => [
        {
          localId: 'a',
          asset: { uri: 'file:///a.jpg' } as never,
          fileName: 'a.jpg',
          status: 'confirm_uncertain',
          progress: 100,
          altText: 'Room',
          isCover: false,
          confirmPayload: {
            upload_token: 't',
            public_id: photoPath(2),
            secure_url: 'https://x.test/a',
          },
        },
      ]);
      routes[DETAIL] = () => ok(complete());
      const ui = await open(`/owner/properties/${P1}/edit`);
      await press(ui.getByLabelText('Step 6: Photos'));
      routes[DETAIL] = () => ok(complete({ images: mixed }));
      await press(ui.getByLabelText('Refresh listing to verify'));
      expect(getWizardSessionState(OWNER, 1).photoQueueByProperty[P1]).toHaveLength(1);
      expect(cacheHoldsForeignPhoto()).toBe(false);
      expect(photoTexts(ui)).not.toContain('Foreign room');

      const confirmed = photo({
        id: id(301),
        cloudinary_public_id: photoPath(2),
        is_cover: false,
      });
      routes[DETAIL] = () => ok(complete({ images: [photo(), confirmed] }));
      await press(ui.getByLabelText('Refresh listing to verify'));
      expect(getWizardSessionState(OWNER, 1).photoQueueByProperty[P1]).toHaveLength(0);
      expect(made('POST', /./)).toHaveLength(0);
    });
  });

  describe('Photo confirmation', () => {
    const UPLOAD = photoPath(3);
    const photo = (over: Partial<OwnerPropertyDetail['images'][number]> = {}) => ({
      id: id(310),
      property_id: P1,
      cloudinary_public_id: UPLOAD,
      url: 'https://res.cloudinary.com/demo/image/upload/v1/new.jpg',
      alt_text: 'New room',
      sort_order: 0,
      is_cover: true,
      is_active: true,
      ...over,
    });
    const CONFIRM_PHOTO = `POST /owner/properties/${P1}/images`;
    const VERIFY = 'Refresh listing to verify';
    const queue = () => getWizardSessionState(OWNER, 1).photoQueueByProperty[P1] ?? [];
    const confirmations = () => made('POST', `/owner/properties/${P1}/images`).length;

    const openPhotos = async () => {
      const ui = await open(`/owner/properties/${P1}/edit`);
      await press(ui.getByLabelText('Step 6: Photos'));
      return ui;
    };
    /** Each flow ends with one confirmation request, answered by `routes[CONFIRM_PHOTO]`. */
    const initial = async () => {
      jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
        canceled: false,
        assets: [
          {
            uri: 'file:///new.jpg',
            fileName: 'new.jpg',
            mimeType: 'image/jpeg',
            fileSize: 200000,
            width: 1200,
            height: 900,
          },
        ],
      });
      routes[`${CONFIRM_PHOTO}/sign`] = () => ok({ upload_token: 'upload-token' });
      jest.mocked(uploadToCloudinary).mockResolvedValue({
        public_id: UPLOAD,
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/new.jpg',
      });
      const ui = await openPhotos();
      await press(ui.getByLabelText(/Select photos/));
      await settle();
      return ui;
    };
    const retry = async () => {
      setPropertyPhotoQueue(OWNER, 1, P1, () => [
        {
          localId: 'a',
          asset: { uri: 'file:///new.jpg' } as never,
          fileName: 'new.jpg',
          status: 'confirm_failed',
          progress: 100,
          altText: 'New room',
          isCover: true,
          confirmPayload: {
            upload_token: 'upload-token',
            public_id: UPLOAD,
            secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/new.jpg',
          },
        },
      ]);
      const ui = await openPhotos();
      await press(ui.getByLabelText('Retry confirm'));
      return ui;
    };
    const flows = [
      ['initial confirmation', initial],
      ['confirmation-only retry', retry],
    ] as const;
    const bad: [string, unknown][] = [
      ['the photo of another listing', photo({ property_id: id(2) })],
      ['a different photo', photo({ cloudinary_public_id: photoPath(4) })],
      ['an inactive photo', photo({ is_active: false })],
      ['no listing', { ...photo(), property_id: undefined }],
      ['no upload identity', { ...photo(), cloudinary_public_id: undefined }],
      ['nothing', null],
      ['an empty object', {}],
    ];

    it.each(
      flows.flatMap(([flow, run]) => bad.map(([name, body]) => [flow, name, run, body] as const)),
    )(
      'Photo: %s answered with %s stays unconfirmed until the listing shows the photo',
      async (_flow, _name, run, body) => {
        routes[CONFIRM_PHOTO] = () => ok(body);
        const ui = await run();
        expect(confirmations()).toBe(1);
        expect(queue()).toMatchObject([
          { status: 'confirm_uncertain', confirmPayload: { public_id: UPLOAD } },
        ]);

        // The right listing without the photo proves nothing.
        await press(ui.getByLabelText(VERIFY));
        expect(queue()).toMatchObject([{ status: 'confirm_uncertain' }]);
        expect(cachedDetail()?.images).toEqual([]);
        expect(ui.queryByLabelText('Photo description (alt text)')).toBeNull();

        routes[DETAIL] = () => ok(detail({ images: [photo()] }));
        await press(ui.getByLabelText(VERIFY));
        expect(queue()).toEqual([]);
        expect(ui.getByLabelText('Photo description (alt text)').props.value).toBe('New room');
        expect(confirmations()).toBe(1);
        expect(uploadToCloudinary).toHaveBeenCalledTimes(run === initial ? 1 : 0);
      },
    );

    it.each(flows)(
      'Photo: a matching %s clears the queue once the listing shows the photo',
      async (_, run) => {
        routes[CONFIRM_PHOTO] = () => {
          routes[DETAIL] = () => ok(detail({ images: [photo()] }));
          return ok(photo());
        };
        const ui = await run();
        expect(queue()).toEqual([]);
        expect(ui.getByLabelText('Photo description (alt text)').props.value).toBe('New room');
        expect(ui.queryByLabelText(VERIFY)).toBeNull();
        expect(confirmations()).toBe(1);
      },
    );

    it.each(flows)(
      'Photo: a matching %s is kept while the listing does not show the photo',
      async (_, run) => {
        routes[CONFIRM_PHOTO] = () => ok(photo());
        const ui = await run();
        expect(queue()).toMatchObject([{ status: 'confirm_uncertain' }]);
        expect(text(ui, /does not show this photo yet/)).toBe(true);

        // An inactive copy is not evidence either.
        routes[DETAIL] = () => ok(detail({ images: [photo({ is_active: false })] }));
        await press(ui.getByLabelText(VERIFY));
        expect(queue()).toHaveLength(1);

        routes[DETAIL] = () => ok(detail({ images: [photo()] }));
        await press(ui.getByLabelText(VERIFY));
        expect(queue()).toEqual([]);
        expect(confirmations()).toBe(1);
      },
    );

    it.each(flows)(
      'Photo: a foreign answer to the %s reads and settles nothing, even if the listing has the photo',
      async (_, run) => {
        let reads = 0;
        routes[CONFIRM_PHOTO] = () => {
          reads = made('GET', `/owner/properties/${P1}`).length;
          routes[DETAIL] = () => ok(detail({ images: [photo()] }));
          return ok(photo({ property_id: id(2) }));
        };
        const ui = await run();
        expect(queue()).toMatchObject([{ status: 'confirm_uncertain' }]);
        expect(made('GET', `/owner/properties/${P1}`)).toHaveLength(reads);
        await press(ui.getByLabelText(VERIFY));
        expect(queue()).toEqual([]);
        expect(confirmations()).toBe(1);
      },
    );

    it('Photo: of two uploads, only the one with a matching confirmation leaves the queue', async () => {
      const asset = (name: string) => ({
        uri: `file:///${name}.jpg`,
        fileName: `${name}.jpg`,
        mimeType: 'image/jpeg',
        fileSize: 200000,
        width: 1200,
        height: 900,
      });
      jest
        .mocked(ImagePicker.launchImageLibraryAsync)
        .mockResolvedValue({ canceled: false, assets: [asset('one'), asset('two')] });
      routes[`${CONFIRM_PHOTO}/sign`] = () => ok({ upload_token: 'upload-token' });
      jest.mocked(uploadToCloudinary).mockImplementation(async (_, file) => ({
        public_id: photoPath(file.name === 'one.jpg' ? 5 : 6),
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/x.jpg',
      }));
      const one = photo({ cloudinary_public_id: photoPath(5) });
      const two = photo({
        id: id(311),
        cloudinary_public_id: photoPath(6),
        alt_text: 'Second room',
        is_cover: false,
        sort_order: 1,
      });
      routes[CONFIRM_PHOTO] = (call) => {
        if (JSON.parse(call.body!).public_id !== one.cloudinary_public_id)
          return ok({ ...two, property_id: id(2) });
        routes[DETAIL] = () => ok(detail({ images: [one] }));
        return ok(one);
      };
      const ui = await openPhotos();
      await press(ui.getByLabelText(/Select photos/));
      await settle();
      expect(confirmations()).toBe(2);
      expect(queue()).toMatchObject([{ fileName: 'two.jpg', status: 'confirm_uncertain' }]);
      expect(cachedDetail()?.images).toEqual([one]);

      routes[DETAIL] = () => ok(detail({ images: [one, two] }));
      await press(ui.getByLabelText(VERIFY));
      expect(queue()).toEqual([]);
      expect(ui.getAllByLabelText('Photo description (alt text)')).toHaveLength(2);
      expect(confirmations()).toBe(2);
    });

    it.each(
      flows.flatMap(([flow, run]) =>
        (
          [
            ['foreign parent', photo({ property_id: id(2) })],
            ['prefixed upload path', photo({ cloudinary_public_id: `another/${UPLOAD}` })],
            ['missing sort order', { ...photo(), sort_order: undefined }],
            ['missing alt text', { ...photo(), alt_text: undefined }],
            ['blank URL', photo({ url: ' ' })],
          ] as const
        ).map(([reason, answer]) => [flow, reason, run, answer] as const),
      ),
    )('Photo: %s rejects %s even if a read would match', async (_, _reason, run, answer) => {
      routes[CONFIRM_PHOTO] = () => {
        routes[DETAIL] = () => ok(detail({ images: [photo()] }));
        return ok(answer);
      };
      const ui = await run();
      expect(confirmations()).toBe(1);
      expect(queue()).toMatchObject([{ status: 'confirm_uncertain' }]);
      expect(cachedDetail()?.images).toEqual([]);
      await press(ui.getByLabelText(VERIFY));
      expect(queue()).toEqual([]);
      expect(confirmations()).toBe(1);
    });

    it('Photo: an upload submitted by the last part of its identity is recognised', async () => {
      routes[CONFIRM_PHOTO] = () => {
        routes[DETAIL] = () => ok(detail({ images: [photo()] }));
        return ok(photo());
      };
      setPropertyPhotoQueue(OWNER, 1, P1, () => [
        {
          localId: 'a',
          asset: { uri: 'file:///new.jpg' } as never,
          fileName: 'new.jpg',
          status: 'confirm_failed',
          progress: 100,
          altText: 'New room',
          isCover: true,
          confirmPayload: {
            upload_token: 't',
            public_id: photoLeaf(3),
            secure_url: 'https://x.test/a',
          },
        },
      ]);
      const ui = await openPhotos();
      await press(ui.getByLabelText('Retry confirm'));
      expect(queue()).toEqual([]);
    });
  });

  describe('Photo identity', () => {
    const LEAF = '0123456789abcdef0123456789abcdef';
    const OWN_PATH = `dormiostay/properties/${P1}/${LEAF}`;
    const FOREIGN_PATH = `dormiostay/properties/${id(2)}/${LEAF}`;
    const CONFIRM_PHOTO = `POST /owner/properties/${P1}/images`;
    const VERIFY = 'Refresh listing to verify';
    const photo = (over: object = {}) => ({
      id: id(320),
      property_id: P1,
      cloudinary_public_id: OWN_PATH,
      url: 'https://res.cloudinary.com/demo/image/upload/v1/new.jpg',
      alt_text: 'New room',
      sort_order: 0,
      is_cover: true,
      is_active: true,
      ...over,
    });
    const showing = (...images: object[]) => ok(detail({ images: images as never }));
    const queue = () => getWizardSessionState(OWNER, 1).photoQueueByProperty[P1] ?? [];
    const confirmations = () => made('POST', `/owner/properties/${P1}/images`).length;
    const queued = (
      localId: string,
      publicId: string,
      status: 'confirm_failed' | 'confirm_uncertain',
    ) => ({
      localId,
      asset: { uri: 'file:///new.jpg' } as never,
      fileName: `${localId}.jpg`,
      status,
      progress: 100,
      altText: 'New room',
      isCover: true,
      confirmPayload: {
        upload_token: 'upload-token',
        public_id: publicId,
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/new.jpg',
      },
    });
    const openPhotos = async () => {
      const ui = await open(`/owner/properties/${P1}/edit`);
      await press(ui.getByLabelText('Step 6: Photos'));
      return ui;
    };
    const asset = (name: string) => ({
      uri: `file:///${name}.jpg`,
      fileName: `${name}.jpg`,
      mimeType: 'image/jpeg',
      fileSize: 200000,
      width: 1200,
      height: 900,
    });
    const upload = async (publicIds: string[]) => {
      jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
        canceled: false,
        assets: publicIds.map((_, index) => asset(String(index))),
      });
      routes[`${CONFIRM_PHOTO}/sign`] = () => ok({ upload_token: 'upload-token' });
      jest.mocked(uploadToCloudinary).mockImplementation(async (_, file) => ({
        public_id: publicIds[parseInt(file.name, 10)]!,
        secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/new.jpg',
      }));
      const ui = await openPhotos();
      await press(ui.getByLabelText(/Select photos/));
      await settle();
      return ui;
    };
    const retry = async ([publicId]: string[]) => {
      setPropertyPhotoQueue(OWNER, 1, P1, () => [queued('a', publicId!, 'confirm_failed')]);
      const ui = await openPhotos();
      await press(ui.getByLabelText('Retry confirm'));
      return ui;
    };
    const flows = [
      ['initial confirmation', upload],
      ['confirmation-only retry', retry],
    ] as const;

    const NESTED_PATH = `dormiostay/properties/${P1}/x/${LEAF}`;
    const badAnswers: [string, string, object][] = [
      [
        'a nested path that was itself submitted',
        NESTED_PATH,
        { cloudinary_public_id: NESTED_PATH },
      ],
      [
        'a foreign path for an upload named by its last part',
        LEAF,
        { cloudinary_public_id: FOREIGN_PATH },
      ],
      [
        'a foreign path that was itself submitted',
        FOREIGN_PATH,
        { cloudinary_public_id: FOREIGN_PATH },
      ],
      ['a bare last part', LEAF, { cloudinary_public_id: LEAF }],
      ['a path outside the listing folder', LEAF, { cloudinary_public_id: `other/${P1}/${LEAF}` }],
      ['a deeper path', LEAF, { cloudinary_public_id: NESTED_PATH }],
      ['a whitespace-only photo id', OWN_PATH, { id: ' ' }],
      ['a photo id that is not a UUID', OWN_PATH, { id: 'img-1' }],
      ['a padded photo id', OWN_PATH, { id: ` ${id(320)} ` }],
    ];
    it.each(
      flows.flatMap(([flow, run]) =>
        badAnswers.map(([name, submitted, over]) => [flow, name, run, submitted, over] as const),
      ),
    )('Identity: %s rejects %s', async (_flow, _name, run, submitted, over) => {
      let reads = 0;
      routes[CONFIRM_PHOTO] = () => {
        reads = made('GET', `/owner/properties/${P1}`).length;
        routes[DETAIL] = () => showing(photo());
        return ok(photo(over));
      };
      const ui = await run([submitted]);
      expect(queue()).toMatchObject([
        { status: 'confirm_uncertain', confirmPayload: { public_id: submitted } },
      ]);
      expect(made('GET', `/owner/properties/${P1}`)).toHaveLength(reads);
      expect(cachedDetail()?.images).toEqual([]);
      expect(ui.queryByLabelText('Photo description (alt text)')).toBeNull();
      expect(confirmations()).toBe(1);

      // The listing's own photo recovers the upload, unless the upload was never one of its own.
      await press(ui.getByLabelText(VERIFY));
      expect(queue()).toHaveLength([OWN_PATH, LEAF].includes(submitted) ? 0 : 1);
      expect(confirmations()).toBe(1);
    });

    it.each([
      ['named by its last part', LEAF],
      ['submitted with the foreign path', FOREIGN_PATH],
    ])(
      'Identity: a refreshed listing with a foreign path does not settle an upload %s',
      async (_, submitted) => {
        setPropertyPhotoQueue(OWNER, 1, P1, () => [queued('a', submitted, 'confirm_uncertain')]);
        const ui = await openPhotos();
        routes[DETAIL] = () => showing(photo({ cloudinary_public_id: FOREIGN_PATH }));
        await press(ui.getByLabelText(VERIFY));
        expect(queue()).toMatchObject([{ status: 'confirm_uncertain' }]);
        expect(made('POST', /./)).toHaveLength(0);
      },
    );

    it.each([
      ['a whitespace-only', ' '],
      ['a malformed', 'img-1'],
      ['a missing', undefined],
    ])(
      'Identity: a refreshed listing with %s photo id settles and shows nothing',
      async (_, badId) => {
        setPropertyPhotoQueue(OWNER, 1, P1, () => [queued('a', OWN_PATH, 'confirm_uncertain')]);
        const ui = await openPhotos();
        routes[DETAIL] = () => showing(photo({ id: badId }));
        await press(ui.getByLabelText(VERIFY));
        expect(queue()).toMatchObject([{ status: 'confirm_uncertain' }]);
        expect(cachedDetail()?.images).toEqual([]);
        expect(ui.queryByLabelText('Photo description (alt text)')).toBeNull();

        routes[DETAIL] = () => showing(photo());
        await press(ui.getByLabelText(VERIFY));
        expect(queue()).toEqual([]);
        expect(made('POST', /./)).toHaveLength(0);
      },
    );

    it.each(
      flows.flatMap(([flow, run]) => [
        [flow, 'its full path', run, OWN_PATH] as const,
        [flow, 'its last part', run, LEAF] as const,
      ]),
    )('Identity: %s settles an upload named by %s', async (_flow, _name, run, submitted) => {
      routes[CONFIRM_PHOTO] = () => {
        routes[DETAIL] = () => showing(photo());
        return ok(photo());
      };
      const ui = await run([submitted]);
      expect(queue()).toEqual([]);
      expect(cachedDetail()?.images).toEqual([photo()]);
      expect(ui.getByLabelText('Photo description (alt text)').props.value).toBe('New room');
      expect(confirmations()).toBe(1);
    });

    it('Identity: several uploads settle independently, each by its own path', async () => {
      const leaves = ['a', 'b', 'c'].map((letter) => letter.repeat(32));
      const path = (leaf: string, owner = P1) => `dormiostay/properties/${owner}/${leaf}`;
      const photos = leaves.map((leaf, index) =>
        photo({
          id: id(330 + index),
          cloudinary_public_id: path(leaf),
          sort_order: index,
          is_cover: index === 0,
        }),
      );
      routes[DETAIL] = () => showing();
      routes[CONFIRM_PHOTO] = (call) => {
        const index = leaves.indexOf(JSON.parse(call.body!).public_id);
        const misplaced = { ...photos[1], cloudinary_public_id: path(leaves[1]!, id(2)) };
        routes[DETAIL] = () => showing(photos[0]!, photos[2]!);
        return ok(index === 1 ? misplaced : photos[index]);
      };
      const ui = await upload(leaves);
      expect(confirmations()).toBe(3);
      expect(queue()).toMatchObject([{ fileName: '1.jpg', status: 'confirm_uncertain' }]);

      routes[DETAIL] = () => showing(...photos);
      await press(ui.getByLabelText(VERIFY));
      expect(queue()).toEqual([]);
      expect(ui.getAllByLabelText('Photo description (alt text)')).toHaveLength(3);
      expect(confirmations()).toBe(3);
    });

    it('Identity: an old listing copy that shows the photo settles nothing when its reads are discarded twice', async () => {
      routes[DETAIL] = () => showing(photo());
      routes[CONFIRM_PHOTO] = () => ok(photo());
      setPropertyPhotoQueue(OWNER, 1, P1, () => [queued('a', OWN_PATH, 'confirm_failed')]);
      const ui = await openPhotos();
      const read = hold();
      routes[DETAIL] = read.route;
      await act(async () => {
        ui.getByLabelText('Retry confirm').props.onClick({ stopPropagation: () => {} });
        await flush();
      });
      await settle();
      await go('/owner/availability');
      for (const [beds, version] of [
        [1, T1],
        [0, '2026-12-19T10:00:00.654322Z'],
      ] as const) {
        routes[SAVE] = () => saved(beds, version);
        routes[DASHBOARD] = () =>
          ok(
            dashboard([listing({ rooms: [room({ available_beds: beds, updated_at: version })] })]),
          );
        await press(ui.getByLabelText(MINUS));
        await press(ui.getByLabelText(saveLabel(beds)));
      }
      const reads = made('GET', `/owner/properties/${P1}`).slice(1);
      expect(reads.map((r) => r.aborted())).toEqual([true, true, false]);
      expect(queue()).toMatchObject([{ localId: 'a', status: 'confirm_uncertain' }]);
      expect(confirmations()).toBe(1);
    });

    const badLeaves: [string, string][] = [
      ['a 31-character leaf', LEAF.slice(1)],
      ['a 33-character leaf', `${LEAF}0`],
      ['an uppercase leaf', LEAF.toUpperCase()],
      ['a non-hexadecimal leaf', 'pub-new'],
      ['a leaf with a trailing line break', `${LEAF}\n`],
    ];
    const ownPath = (leaf: string) => `dormiostay/properties/${P1}/${leaf}`;
    const submissions = badLeaves.flatMap(([name, leaf]) => [
      ['full path', name, ownPath(leaf), ownPath(leaf)] as const,
      ['basename', name, leaf, ownPath(leaf)] as const,
    ]);

    it.each(
      flows.flatMap(([flow, run]) =>
        submissions.map(
          ([form, name, submitted, stored]) => [flow, form, name, run, submitted, stored] as const,
        ),
      ),
    )(
      'Contract: %s by %s with %s stays unconfirmed, even if the listing has it',
      async (_flow, _form, _name, run, submitted, stored) => {
        let reads = 0;
        routes[CONFIRM_PHOTO] = () => {
          reads = made('GET', `/owner/properties/${P1}`).length;
          routes[DETAIL] = () => showing(photo({ cloudinary_public_id: stored }));
          return ok(photo({ cloudinary_public_id: stored }));
        };
        const ui = await run([submitted]);
        expect(queue()).toMatchObject([{ status: 'confirm_uncertain' }]);
        expect(made('GET', `/owner/properties/${P1}`)).toHaveLength(reads);
        expect(cachedDetail()?.images).toEqual([]);
        expect(ui.queryByLabelText('Photo description (alt text)')).toBeNull();
        expect(confirmations()).toBe(1);
      },
    );

    it.each(submissions)(
      'Contract: a refreshed listing does not settle an upload by %s with %s',
      async (_form, _name, submitted, stored) => {
        setPropertyPhotoQueue(OWNER, 1, P1, () => [queued('a', submitted, 'confirm_uncertain')]);
        const ui = await openPhotos();
        routes[DETAIL] = () => showing(photo({ cloudinary_public_id: stored }));
        await press(ui.getByLabelText(VERIFY));
        expect(queue()).toMatchObject([{ status: 'confirm_uncertain' }]);
        expect(cachedDetail()?.images).toEqual([]);
        expect(ui.queryByLabelText('Photo description (alt text)')).toBeNull();
        expect(made('POST', /./)).toHaveLength(0);
      },
    );

    const badPaths: [string, string][] = [
      ['a foreign folder', `other/properties/${P1}/${LEAF}`],
      ['a foreign listing path', FOREIGN_PATH],
      ['a bare leaf', LEAF],
      ['a nested path', NESTED_PATH],
      ...badLeaves.map(([name, leaf]): [string, string] => [name, ownPath(leaf)]),
    ];
    const ready = (path: string) =>
      detail({
        gender_policy: 'coed',
        food_policy: 'included',
        visitor_policy: 'restricted',
        smoking_policy: 'not_allowed',
        // One invalid photo among valid ones is enough to reject the answer.
        images: [
          photo({ id: id(321), cloudinary_public_id: photoPath(1) }),
          photo({ cloudinary_public_id: path, is_cover: false, sort_order: 1 }),
        ],
      });

    it.each(badPaths)('Contract: the wizard does not open a listing with %s', async (_, path) => {
      routes[DETAIL] = () => ok(ready(path));
      const ui = await open(`/owner/properties/${P1}/edit`);
      expect(ui.getByText('Could not load listing')).toBeTruthy();
      expect(cachedDetail()).toBeUndefined();

      routes[DETAIL] = () => ok(ready(OWN_PATH));
      await press(ui.getByLabelText('Retry'));
      await press(ui.getByLabelText('Step 6: Photos'));
      expect(ui.getAllByLabelText('Photo description (alt text)')).toHaveLength(2);
    });

    it.each(badPaths)('Contract: Properties rejects a list with %s', async (_, path) => {
      routes[LIST] = () => ok([ready(path)]);
      const ui = await open('/owner/properties');
      expect(ui.queryByText('Sunrise PG')).toBeNull();
      expect(ui.getByText('The server returned an unreadable response.')).toBeTruthy();
      expect(cachedList()).toBeUndefined();

      routes[LIST] = () => ok([ready(OWN_PATH)]);
      await press(ui.getByLabelText('Retry'));
      expect(text(ui, /2 photo\(s\)/)).toBe(true);
    });

    it.each(badPaths)('Contract: a draft created with %s stays unconfirmed', async (_, path) => {
      routes['POST /owner/properties'] = () => ok(ready(path));
      const ui = await open('/owner/properties/new');
      await fireEvent.changeText(ui.getByLabelText('Property name'), 'Sunrise PG');
      await press(ui.getByLabelText('Create draft & continue'));
      expect(getWizardSessionState(OWNER, 1).createUncertain).toBe(true);
      expect(cachedDetail()).toBeUndefined();

      // Recovery reads the list, which must pass the same check before a draft is offered.
      routes[LIST] = () => ok([ready(path)]);
      await press(ui.getByLabelText('Reconcile listings'));
      expect(ui.queryByLabelText(/^Open "Sunrise PG"/)).toBeNull();
      expect(cachedList()).toBeUndefined();
      routes[LIST] = () => ok([ready(OWN_PATH)]);
      await press(ui.getByLabelText('Reconcile listings'));
      expect(ui.getByLabelText(/^Open "Sunrise PG"/)).toBeTruthy();
      expect(made('POST', '/owner/properties')).toHaveLength(1);
    });

    it.each(badPaths)(
      'Contract: draft recovery does not offer a listing with %s',
      async (_, path) => {
        routes['POST /owner/properties'] = () => ok({});
        const ui = await open('/owner/properties/new');
        await fireEvent.changeText(ui.getByLabelText('Property name'), 'Sunrise PG');
        await press(ui.getByLabelText('Create draft & continue'));
        routes[LIST] = () => ok([ready(path)]);
        await press(ui.getByLabelText('Reconcile listings'));
        expect(ui.queryByLabelText(/^Open "Sunrise PG"/)).toBeNull();
        expect(cachedList()).toBeUndefined();
      },
    );

    it.each(
      (
        [
          ['Basic Info', 'PATCH', '', 'Step 1: Basic Info', /^Save/],
          ['address', 'PUT', '/location', 'Step 2: Address & Map', /^Save/],
          ['Amenities', 'PUT', '/amenities', 'Step 4: Amenities', /^Save/],
          ['House Rules', 'PUT', '/rules', 'Step 5: House Rules', /^Save/],
          ['submission', 'POST', '/submit', 'Step 7: Review & Submit', 'Submit for review'],
        ] as const
      ).flatMap((save) => badPaths.map(([name, bad]) => [save[0], name, save, bad] as const)),
    )(
      'Contract: the %s answer with %s is not shown or cached',
      async (_answer, _name, save, bad) => {
        const [, method, path, step, button] = save;
        mockLocations = [
          {
            id: '22222222-2222-4222-8222-222222222222',
            name: 'Gangtok',
            slug: 'gangtok',
            type: 'city',
            parent_id: null,
            latitude: 27.33,
            longitude: 88.61,
          },
        ];
        const own = ready(OWN_PATH);
        routes[DETAIL] = () => ok(own);
        const ui = await open(`/owner/properties/${P1}/edit`);
        await press(ui.getByLabelText(step));
        const url = `/owner/properties/${P1}${path}`;
        routes[`${method} ${url}`] = () => ok(ready(bad));
        await press(ui.getByLabelText(button));
        expect(made(method, url)).toHaveLength(1);
        expect(cachedDetail()).toEqual(own);
        expect(text(ui, 'The server returned an unreadable response.')).toBe(true);
      },
    );

    it('Contract: several valid uploads, by full path and by basename, all settle', async () => {
      const photos = [1, 2, 3].map((n) =>
        photo({
          id: id(340 + n),
          cloudinary_public_id: photoPath(n),
          sort_order: n - 1,
          is_cover: n === 1,
        }),
      );
      let stored = 0;
      routes[CONFIRM_PHOTO] = () => {
        stored += 1;
        routes[DETAIL] = () => showing(...photos.slice(0, stored));
        return ok(photos[stored - 1]);
      };
      const ui = await upload([photoPath(1), photoLeaf(2), photoPath(3)]);
      expect(confirmations()).toBe(3);
      expect(queue()).toEqual([]);
      expect(cachedDetail()?.images).toEqual(photos);
      expect(ui.getAllByLabelText('Photo description (alt text)')).toHaveLength(3);
    });

    describe('Listing identity', () => {
      const badIds: [string, string][] = [
        ['prop-1', 'prop-1'],
        ['prop-array-1', 'prop-array-1'],
        ['a nested identifier', `${P1}/${id(2)}`],
        ['a blank identifier', ' '],
        ['a UUID that is too short', P1.slice(1)],
        ['a UUID with a letter outside a–f', P1.replace('4000', '400g')],
        ['a padded UUID', ` ${P1}`],
      ];
      // The API client refuses a path with a space, so those ids never reach a confirmation.
      const sendableIds = badIds.filter(([, badId]) => !badId.includes(' '));
      // Every parent and path agrees with the listing id, so only the id itself can be wrong.
      const photoOf = (listingId: string) =>
        photo({
          property_id: listingId,
          cloudinary_public_id: `dormiostay/properties/${listingId}/${LEAF}`,
        });
      const listingOf = (listingId: string, withPhoto = true) => {
        const own = detail();
        return detail({
          id: listingId,
          rooms: own.rooms.map((item) => ({ ...item, property_id: listingId })),
          location: own.location && { ...own.location, property_id: listingId },
          images: (withPhoto ? [photoOf(listingId)] : []) as never,
        });
      };
      const queueOf = (listingId: string) =>
        getWizardSessionState(OWNER, 1).photoQueueByProperty[listingId] ?? [];
      const photosStep = async (listingId: string) => {
        const refresh = jest.fn().mockResolvedValue(listingOf(listingId));
        const ui = await render(
          <Step6Photos
            property={listingOf(listingId, false)}
            ownerId={OWNER}
            sessionGeneration={1}
            isLiveAuthorized={() => true}
            getBearer={() => 'bearer'}
            disabled={false}
            onRefreshPhotos={refresh}
            onAuthRefused={jest.fn()}
            onDirtyChange={jest.fn()}
            onContinue={jest.fn()}
          />,
        );
        return { ui, refresh };
      };
      const imagesPath = (listingId: string) => `/owner/properties/${listingId}/images`;
      const confirmationsOf = (listingId: string) => made('POST', imagesPath(listingId)).length;
      const initialConfirmation = async (listingId: string, submitted: string) => {
        jest
          .mocked(ImagePicker.launchImageLibraryAsync)
          .mockResolvedValue({ canceled: false, assets: [asset('0')] });
        routes[`POST ${imagesPath(listingId)}/sign`] = () => ok({ upload_token: 'upload-token' });
        jest.mocked(uploadToCloudinary).mockResolvedValue({
          public_id: submitted,
          secure_url: 'https://res.cloudinary.com/demo/image/upload/v1/new.jpg',
        });
        const step = await photosStep(listingId);
        await press(step.ui.getByLabelText(/Select photos/));
        await settle();
        return step;
      };
      const confirmationRetry = async (listingId: string, submitted: string) => {
        setPropertyPhotoQueue(OWNER, 1, listingId, () => [
          queued('a', submitted, 'confirm_failed'),
        ]);
        const step = await photosStep(listingId);
        await press(step.ui.getByLabelText('Retry confirm'));
        return step;
      };
      const confirmFlows = [
        ['initial confirmation', initialConfirmation],
        ['confirmation-only retry', confirmationRetry],
      ] as const;
      const forms = [
        ['full path', (listingId: string) => `dormiostay/properties/${listingId}/${LEAF}`],
        ['basename', () => LEAF],
      ] as const;

      it.each(
        badIds.flatMap(([name, badId]) => [
          [name, 'a photo', badId, true] as const,
          [name, 'no photos', badId, false] as const,
        ]),
      )(
        'Listing id: Properties rejects %s on a listing with %s',
        async (_, _photos, badId, withPhoto) => {
          routes[LIST] = () => ok([detail(), listingOf(badId, withPhoto)]);
          const ui = await open('/owner/properties');
          expect(ui.queryByText('Sunrise PG')).toBeNull();
          expect(ui.getByText('The server returned an unreadable response.')).toBeTruthy();
          expect(cachedList()).toBeUndefined();
        },
      );

      it.each(badIds)('Listing id: draft recovery does not offer %s', async (_, badId) => {
        routes['POST /owner/properties'] = () => ok({});
        const ui = await open('/owner/properties/new');
        await fireEvent.changeText(ui.getByLabelText('Property name'), 'Sunrise PG');
        await press(ui.getByLabelText('Create draft & continue'));
        routes[LIST] = () => ok([listingOf(badId, false)]);
        await press(ui.getByLabelText('Reconcile listings'));
        expect(ui.queryByLabelText(/^Open "Sunrise PG"/)).toBeNull();
        expect(cachedList()).toBeUndefined();
        expect(made('POST', '/owner/properties')).toHaveLength(1);
      });

      it.each([
        ['prop-1', true],
        ['prop-1', false],
        ['prop-array-1', true],
        [P1.slice(1), true],
      ])('Listing id: the wizard does not open %s (photo: %s)', async (badId, withPhoto) => {
        routes[`GET /owner/properties/${badId}`] = () => ok(listingOf(badId, withPhoto));
        const ui = await open(`/owner/properties/${badId}/edit`);
        expect(ui.getByText('Could not load listing')).toBeTruthy();
        expect(ui.queryByLabelText(/^Step \d/)).toBeNull();
        expect(
          client.getQueryData(['owner-properties', OWNER, 1, 'detail', badId]),
        ).toBeUndefined();
      });

      it.each(badIds)(
        'Listing id: the check on detail, save and submission answers rejects %s',
        (_, badId) => {
          for (const withPhoto of [true, false])
            expect(() => checkOwnProperty(listingOf(badId, withPhoto), OWNER, badId)).toThrow(
              'The server returned an unreadable response.',
            );
        },
      );

      it.each(
        confirmFlows.flatMap(([flow, run]) =>
          forms.flatMap(([form, named]) =>
            sendableIds.map(([name, badId]) => [flow, form, name, run, named, badId] as const),
          ),
        ),
      )(
        'Listing id: %s by %s stays unconfirmed for %s',
        async (_flow, _form, _name, run, named, badId) => {
          routes[`POST ${imagesPath(badId)}`] = () => ok(photoOf(badId));
          const { refresh } = await run(badId, named(badId));
          expect(queueOf(badId)).toMatchObject([{ status: 'confirm_uncertain' }]);
          expect(refresh).not.toHaveBeenCalled();
          expect(confirmationsOf(badId)).toBe(1);
        },
      );

      it.each(
        forms.flatMap(([form, named]) =>
          badIds.map(([name, badId]) => [form, name, named, badId] as const),
        ),
      )(
        'Listing id: a refreshed listing does not settle an upload by %s for %s',
        async (_form, _name, named, badId) => {
          setPropertyPhotoQueue(OWNER, 1, badId, () => [
            queued('a', named(badId), 'confirm_uncertain'),
          ]);
          const { ui, refresh } = await photosStep(badId);
          await press(ui.getByLabelText(VERIFY));
          expect(refresh).toHaveBeenCalledTimes(1);
          expect(queueOf(badId)).toMatchObject([{ status: 'confirm_uncertain' }]);
          expect(made('POST', /./)).toHaveLength(0);
        },
      );

      it('Listing id: a valid UUID is accepted in the list, the wizard and a save', async () => {
        const own = listingOf(P1);
        expect(checkOwnProperty(own, OWNER, P1)).toBe(own);
        routes[LIST] = () => ok([own]);
        routes[DETAIL] = () => ok(own);
        const list = await open('/owner/properties');
        expect(list.getByText('Sunrise PG')).toBeTruthy();
        expect(cachedList()).toEqual([own]);
        await go(`/owner/properties/${P1}/edit`);
        expect(cachedDetail()).toEqual(own);
        const updated = { ...own, updated_at: T1 };
        routes[`PATCH /owner/properties/${P1}`] = () => ok(updated);
        await press(list.getByLabelText('Step 1: Basic Info'));
        await press(list.getByLabelText(/^Save/));
        expect(cachedDetail()).toEqual(updated);
      });

      it.each(
        confirmFlows.flatMap(([flow, run]) =>
          forms.map(([form, named]) => [flow, form, run, named] as const),
        ),
      )('Listing id: %s by %s settles for a valid UUID', async (_flow, _form, run, named) => {
        routes[CONFIRM_PHOTO] = () => ok(photoOf(P1));
        const { refresh } = await run(P1, named(P1));
        expect(refresh).toHaveBeenCalledTimes(1);
        expect(queueOf(P1)).toEqual([]);
        expect(confirmationsOf(P1)).toBe(1);
      });
    });
  });
});

describe('Independent re-verification findings (R1–R3)', () => {
  type Ui = Awaited<ReturnType<typeof open>>;
  const P2 = id(50);
  const P3 = id(60);
  const T2 = '2026-12-20T10:00:00.000001Z';
  const OLDER = '2026-12-18T10:00:00.123455Z';
  const UNCONFIRMED = /couldn’t confirm whether this update was saved/;
  const cachedRoom = () =>
    client.getQueryData<OwnerDashboardResponse>(['owner-dashboard', OWNER, 1, 'page', 0])
      ?.properties[0]?.rooms[0];
  const cachedSelection = (propertyId: string) =>
    client.getQueryData<OwnerDashboardResponse>([
      'owner-dashboard',
      OWNER,
      1,
      'property',
      propertyId,
    ]);
  const isLocked = (ui: Ui) =>
    ui.queryByLabelText(REFRESH) !== null &&
    ui.getByLabelText(PLUS).props.accessibilityState.disabled === true;
  const openSession = async () => {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return renderHook(() => useOwnerAvailabilitySession(OWNER, 1, 'active'), { wrapper });
  };

  describe('R1: contradictory dashboards', () => {
    /** An unconfirmed save of 3 beds, entered against version T0 with 2 of 4 beds. */
    const uncertainSave = async () => {
      routes[SAVE] = () => fail(503, 'UNAVAILABLE', 'Try later.');
      const ui = await open('/owner/availability');
      await press(ui.getByLabelText(PLUS));
      await press(ui.getByLabelText(saveLabel(3)));
      expect(isLocked(ui)).toBe(true);
      return ui;
    };
    const withRooms = (...rooms: OwnerDashboardRoomItem[]) => dashboard([listing({ rooms })]);

    it.each<[string, OwnerDashboardResponse]>([
      ['a listing total of 99 for a room of 4 beds', dashboard([listing({ total_beds: 99 })])],
      [
        'an available total that its rooms do not add up to',
        dashboard([listing({ available_beds: 3 })]),
      ],
      ['totals on a listing without rooms', dashboard([listing({ rooms: [], total_beds: 4 })])],
      ['the same room twice', withRooms(room(), room())],
      ['the same room twice with different counts', withRooms(room(), room({ available_beds: 1 }))],
      ['the same listing twice', dashboard([listing(), listing()])],
      ['the same listing again without rooms', dashboard([listing(), listing({ rooms: [] })])],
      [
        'the room also in another listing',
        dashboard([listing(), listing({ id: P2, name: 'Other PG' })]),
      ],
      [
        'the room moved to another listing',
        dashboard([listing({ rooms: [] }), listing({ id: P2, name: 'Other PG' })]),
      ],
      ['an older version', withRooms(room({ available_beds: 3, updated_at: OLDER }))],
      ['a contradictory bed count for the same version', withRooms(room({ available_beds: 1 }))],
      ['a contradictory room total for the same version', withRooms(room({ total_beds: 6 }))],
      [
        'a contradictory bed count for the same version in another timezone',
        withRooms(room({ available_beds: 1, updated_at: '2026-12-18T15:30:00.123456+05:30' })),
      ],
    ])('R1: a refresh with %s does not settle an uncertain save', async (_, bad) => {
      const ui = await uncertainSave();
      routes[DASHBOARD] = () => ok(bad);
      await press(ui.getByLabelText(REFRESH));
      expect(isLocked(ui)).toBe(true);
      expect(ui.getByText(UNCONFIRMED)).toBeTruthy();
      expect(ui.getByText(/latest count could not be loaded/)).toBeTruthy();
      expect(cachedRoom()).toMatchObject({ available_beds: 2, total_beds: 4, updated_at: T0 });
      expect(ui.getByLabelText('3 of 4 beds selected')).toBeTruthy();
      await press(ui.getByLabelText(saveLabel(3)));
      expect(made('PATCH', /./)).toHaveLength(1);

      routes[DASHBOARD] = () => ok(dashboard());
      await press(ui.getByLabelText(REFRESH));
      expect(isLocked(ui)).toBe(false);
      expect(ui.getByLabelText(saveLabel(3)).props.accessibilityState.disabled).toBe(false);
      expect(made('PATCH', /./)).toHaveLength(1);
    });

    it('R1: a consistent refresh with the unchanged version settles an uncertain save', async () => {
      const ui = await uncertainSave();
      await press(ui.getByLabelText(REFRESH));
      expect(isLocked(ui)).toBe(false);
      expect(ui.queryByText(UNCONFIRMED)).toBeNull();
      expect(cachedRoom()).toMatchObject({ available_beds: 2, updated_at: T0 });
      expect(ui.getByLabelText(saveLabel(3)).props.accessibilityState.disabled).toBe(false);
    });

    it('R1: a consistent refresh with a newer version settles an uncertain save', async () => {
      const ui = await uncertainSave();
      routes[DASHBOARD] = () =>
        ok(
          dashboard([
            listing({ rooms: [room({ total_beds: 6, available_beds: 5, updated_at: T1 })] }),
            listing({ id: P2, name: 'Other PG', rooms: [room({ id: R2, property_id: P2 })] }),
          ]),
        );
      await press(ui.getByLabelText(REFRESH));
      expect(isLocked(ui)).toBe(false);
      expect(ui.getByText('5 of 6 beds available')).toBeTruthy();
    });

    it('R1: an older read does not replace a confirmed save', async () => {
      routes[SAVE] = () => saved(3);
      const ui = await open('/owner/availability');
      await press(ui.getByLabelText(PLUS));
      // The default route still answers with the count from before the save.
      await press(ui.getByLabelText(saveLabel(3)));
      await scrollRefresh(ui);
      expect(ui.getByText('3 of 4 beds available')).toBeTruthy();
      expect(cachedRoom()).toMatchObject({ available_beds: 3, updated_at: T1 });
      expect(ui.getByText(/Showing the last loaded bed counts/)).toBeTruthy();
      routes[DASHBOARD] = () => ok(withRooms(room({ available_beds: 0, updated_at: T2 })));
      await scrollRefresh(ui);
      expect(ui.getByText('Currently full · 0 of 4 beds available')).toBeTruthy();
    });

    it('R1: a save answered with an older version than one already loaded stays unconfirmed', async () => {
      const write = hold();
      routes[SAVE] = write.route;
      const ui = await open('/owner/availability');
      await press(ui.getByLabelText(PLUS));
      await press(ui.getByLabelText(saveLabel(3)));
      const newer = withRooms(room({ available_beds: 0, updated_at: T2 }));
      routes[DASHBOARD] = () => ok(newer);
      await scrollRefresh(ui);
      await write.release(saved(3, T1));
      expect(text(ui, /^Saved/)).toBe(false);
      expect(isLocked(ui)).toBe(true);
      expect(cachedRoom()).toMatchObject({ available_beds: 0, updated_at: T2 });
      await press(ui.getByLabelText(REFRESH));
      expect(isLocked(ui)).toBe(false);
    });
  });

  describe('R2: the selected listing', () => {
    const selection = (propertyId: string) =>
      `${DASHBOARD}?limit=1&property_id=${propertyId}` as const;
    const named = (propertyId: string, name: string, roomId: string, over = {}) =>
      listing({
        id: propertyId,
        name,
        rooms: [room({ id: roomId, property_id: propertyId, ...over })],
      });
    const RB = id(150);
    const RC = id(160);
    const far = (over = {}) => named(P2, 'Far PG', RB, over);
    const near = (over = {}) => named(P3, 'Near PG', RC, over);
    const url = (propertyId: string) => `/owner/availability?property=${propertyId}`;
    const refreshFar = 'Refresh availability for Far PG, Double room';
    const confirmFar = 'Confirm still accurate for Far PG, Double room';
    const confirmNear = 'Confirm still accurate for Near PG, Double room';
    const SAVE_FAR = `PATCH /owner/rooms/${RB}/availability`;
    const disabled = (ui: Ui, label: string) =>
      ui.getByLabelText(label).props.accessibilityState.disabled;

    it.each<[string, OwnerDashboardPropertyItem[]]>([
      ['another listing', [near()]],
      ['the listing and another one', [far(), near()]],
      ['another listing before the requested one', [near(), far()]],
    ])('R2: a selection answered with %s shows and caches nothing', async (_, properties) => {
      routes[selection(P2)] = () => ok(dashboard(properties));
      const ui = await open(url(P2));
      expect(ui.queryByText('Near PG')).toBeNull();
      expect(ui.queryByText('Far PG')).toBeNull();
      expect(ui.getByText('Couldn’t load the selected listing.')).toBeTruthy();
      expect(cachedSelection(P2)).toBeUndefined();

      routes[selection(P2)] = () => ok(dashboard([far()]));
      await press(ui.getByLabelText('Try again'));
      expect(ui.getByText('Far PG')).toBeTruthy();
      expect(cachedSelection(P2)?.properties.map((p) => p.id)).toEqual([P2]);

      // A later wrong answer leaves the listing that was loaded in place.
      routes[selection(P2)] = () => ok(dashboard(properties));
      await scrollRefresh(ui);
      expect(ui.getByText('Far PG')).toBeTruthy();
      expect(ui.queryByText('Near PG')).toBeNull();
      expect(cachedSelection(P2)?.properties.map((p) => p.id)).toEqual([P2]);
    });

    it('R2: a selection accepts the requested listing, however its id is written, or none', async () => {
      const upper = 'abcdef00-0000-4000-8000-00000000000a';
      const own = named(upper, 'Upper PG', RB);
      routes[DASHBOARD] = () => ok(dashboard([own]));
      const read = (propertyId: string) => getOwnerDashboard('token', { limit: 1, propertyId });
      expect((await read(upper)).properties).toHaveLength(1);
      expect((await read(upper.toUpperCase())).properties).toHaveLength(1);
      await expect(read(P2)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
      routes[DASHBOARD] = () => ok(dashboard([]));
      expect((await read(upper)).properties).toEqual([]);
    });

    it('R2: a link with an upper-case id opens its listing once', async () => {
      const lower = 'abcdef00-0000-4000-8000-00000000000a';
      routes[DASHBOARD] = () => ok(dashboard([named(lower, 'Upper PG', RB)]));
      const ui = await open(url(lower.toUpperCase()));
      expect(ui.getAllByText('Upper PG')).toHaveLength(1);
      expect(ui.queryByText(/couldn’t find that listing/)).toBeNull();
    });

    const uncertainFar = async () => {
      routes[selection(P2)] = () => ok(dashboard([far()]));
      routes[selection(P3)] = () => ok(dashboard([near()]));
      routes[SAVE_FAR] = () => fail(503, 'UNAVAILABLE', 'Try later.');
      const ui = await open(url(P2));
      await press(ui.getByLabelText(confirmFar));
      expect(ui.getByLabelText(refreshFar)).toBeTruthy();
      return ui;
    };

    it('R2: a wrong listing does not settle an uncertain save of the selected one', async () => {
      const ui = await uncertainFar();
      // Even one that names the same room.
      routes[selection(P2)] = () => ok(dashboard([named(P3, 'Near PG', RB)]));
      await press(ui.getByLabelText(refreshFar));
      expect(ui.getByText('Far PG')).toBeTruthy();
      expect(ui.queryByText('Near PG')).toBeNull();
      expect(disabled(ui, confirmFar)).toBe(true);
      routes[selection(P2)] = () => ok(dashboard([far()]));
      await press(ui.getByLabelText(refreshFar));
      expect(disabled(ui, confirmFar)).toBe(false);
      expect(made('PATCH', /./)).toHaveLength(1);
    });

    it('R2: switching listings and remounting keep each listing’s own lock and unsaved count', async () => {
      const ui = await uncertainFar();
      const readFar = hold();
      routes[selection(P2)] = readFar.route;
      await go(url(P3));
      expect(ui.getByText('Near PG')).toBeTruthy();
      expect(disabled(ui, confirmNear)).toBe(false);
      await press(ui.getByLabelText('Increase available beds for Near PG, Double room'));
      expect(ui.getByText('Not saved yet: 2 → 3')).toBeTruthy();

      await act(async () => {
        router.replace('/');
        await flush();
      });
      await settle();
      await go(url(P2));
      expect(disabled(ui, confirmFar)).toBe(true);
      expect(ui.queryByText(/Not saved yet/)).toBeNull();
      await readFar.release(ok(dashboard([far()])), readFar.count() - 1);
      expect(disabled(ui, confirmFar)).toBe(false);

      await go(url(P3));
      expect(ui.getByText('Not saved yet: 2 → 3')).toBeTruthy();
    });

    it.each<[string, OwnerDashboardPropertyItem]>([
      ['its own listing', far()],
      ['the listing selected now', near()],
    ])('R2: a late answer for the previous selection with %s changes nothing', async (_, late) => {
      const read = hold();
      routes[selection(P2)] = read.route;
      routes[selection(P3)] = () => ok(dashboard([near()]));
      routes[`PATCH /owner/rooms/${RC}/availability`] = () => fail(503, 'UNAVAILABLE');
      const ui = await open(url(P2));
      expect(read.count()).toBe(1);
      await go(url(P3));
      await press(ui.getByLabelText(confirmNear));
      expect(disabled(ui, confirmNear)).toBe(true);
      await read.release(ok(dashboard([late])));
      expect(ui.getByText('Near PG')).toBeTruthy();
      expect(ui.queryByText('Far PG')).toBeNull();
      expect(disabled(ui, confirmNear)).toBe(true);
      expect(cachedSelection(P2)).toBeUndefined();
    });

    it('R2: unsaved counts and writes belong to one room of one listing', async () => {
      const write = hold();
      routes[SAVE] = write.route;
      const { result } = await openSession();
      const [session] = result.current;
      const same = room({ property_id: P2 });
      await act(async () => {
        session.adjust(room(), 1);
      });
      expect(shownBeds(result.current[1].drafts, room())).toBe(3);
      expect(shownBeds(result.current[1].drafts, same)).toBe(2);
      await act(async () => {
        void session.save('Sunrise PG', room(), () => 'token');
        await flush();
        void session.save('Sunrise PG', room(), () => 'token');
        void session.save('Other PG', same, () => 'token');
        await flush();
      });
      expect(write.count()).toBe(2);
      expect(Object.keys(result.current[1].writes)).toHaveLength(2);
      await write.release(fail(503, 'UNAVAILABLE'), 0);
      await write.release(fail(503, 'UNAVAILABLE'), 1);
      expect(Object.values(result.current[1].writes).map((w) => w.problem?.locked)).toEqual([
        true,
        true,
      ]);
    });
  });

  describe('R3: contradictory saved answers', () => {
    const answer = (over: object = {}, roomOver: object = {}) => {
      const body = (saved(3) as { body: { room: object } }).body;
      return ok({ ...body, ...over, room: { ...body.room, ...roomOver } });
    };

    it.each<[string, Reply]>([
      ['still outdated', answer({ is_availability_stale: true })],
      ['last updated before its own room version', answer({ last_availability_update_at: T0 })],
      ['last updated after its own room version', answer({ last_availability_update_at: T2 })],
      ['a different room total', answer({}, { total_beds: 6 })],
    ])('R3: a save answered with a listing that has %s stays unconfirmed', async (_, reply) => {
      routes[SAVE] = () => reply;
      const ui = await open('/owner/availability');
      await press(ui.getByLabelText(PLUS));
      routes[DASHBOARD] = () => fail(503, 'UNAVAILABLE', 'Try later.');
      announce.mockClear();
      await press(ui.getByLabelText(saveLabel(3)));
      expect(ui.getByText(UNCONFIRMED)).toBeTruthy();
      expect(text(ui, /^Saved/)).toBe(false);
      expect(announce).not.toHaveBeenCalledWith(expect.stringContaining('Saved'));
      expect(cachedRoom()).toMatchObject({ available_beds: 2, updated_at: T0 });
      expect(ui.getByLabelText('3 of 4 beds selected')).toBeTruthy();
      await press(ui.getByLabelText(REFRESH));
      expect(isLocked(ui)).toBe(true);
      routes[DASHBOARD] = () =>
        ok(dashboard([listing({ rooms: [room({ available_beds: 3, updated_at: T1 })] })]));
      await press(ui.getByLabelText(REFRESH));
      expect(isLocked(ui)).toBe(false);
      expect(made('PATCH', /./)).toHaveLength(1);
    });

    it('R3: a save accepts the same instant written in another timezone', async () => {
      routes[SAVE] = () =>
        answer({ last_availability_update_at: '2026-12-19T15:30:00.654321+05:30' });
      const ui = await open('/owner/availability');
      await press(ui.getByLabelText(PLUS));
      routes[DASHBOARD] = () =>
        ok(dashboard([listing({ rooms: [room({ available_beds: 3, updated_at: T1 })] })]));
      await press(ui.getByLabelText(saveLabel(3)));
      expect(ui.getByText('Saved: 3 of 4 beds available')).toBeTruthy();
    });
  });

  describe('R3: room changes in the wizard', () => {
    const ROOMS = `/owner/properties/${P1}/rooms`;
    const stored = { ...detail().rooms[0]!, updated_at: T1 };
    const uncertain = () => getWizardSessionState(OWNER, 1).roomUncertainByProperty[P1];
    const isDisabled = (ui: Ui, label: string) =>
      ui.getByLabelText(label).props.accessibilityState.disabled === true;
    const RENT = 'Monthly rent (₹)';
    const REFRESH_ROOMS = 'Refresh rooms from server';

    const operations = {
      creation: {
        method: 'POST',
        path: ROOMS,
        valid: {
          ...stored,
          id: R2,
          monthly_rent: 9500,
          security_deposit: 0,
          total_beds: 2,
          available_beds: 2,
        },
        button: 'Add room',
        typed: '9500',
        fill: async (ui: Ui) => {
          await fireEvent.changeText(ui.getByLabelText(RENT), '9500');
        },
      },
      update: {
        method: 'PATCH',
        path: `${ROOMS}/${R1}`,
        valid: { ...stored, monthly_rent: 9500 },
        button: 'Save room',
        typed: '9500',
        fill: async (ui: Ui) => {
          await press(ui.getByLabelText('Edit'));
          await fireEvent.changeText(ui.getByLabelText(RENT), '9500');
        },
      },
      deactivation: {
        method: 'DELETE',
        path: `${ROOMS}/${R1}`,
        valid: { ...stored, is_active: false, available_beds: 0 },
        button: 'Deactivate',
        typed: '7777',
        // Input for another room, which the failed deactivation must not lose.
        fill: async (ui: Ui) => {
          await fireEvent.changeText(ui.getByLabelText(RENT), '7777');
        },
      },
    };
    type Operation = keyof typeof operations;
    const names = Object.keys(operations) as Operation[];

    const run = async (name: Operation, body: unknown) => {
      const operation = operations[name];
      routes[`${operation.method} ${operation.path}`] = () => ok(body);
      const ui = await open(`/owner/properties/${P1}/edit`);
      await press(ui.getByLabelText('Step 3: Rooms & Pricing'));
      await operation.fill(ui);
      await press(ui.getByLabelText(operation.button));
      return { ui, sent: () => made(operation.method, operation.path).length, ...operation };
    };

    const badAnswers = names.flatMap((name): [Operation, string, unknown][] => {
      const { valid } = operations[name];
      return [
        [name, 'nothing', null],
        [name, 'an empty object', {}],
        [name, 'an empty list', []],
        [name, 'a room of another listing', { ...valid, property_id: P2 }],
        [name, 'an invalid room id', { ...valid, id: 'room-1' }],
        [name, 'no version', { ...valid, updated_at: undefined }],
        [name, 'more beds available than exist', { ...valid, available_beds: 9 }],
      ];
    });
    it.each<[Operation, string, unknown]>([
      ...badAnswers,
      ['creation', 'a room that already existed', { ...operations.creation.valid, id: R1 }],
      ['creation', 'an inactive room', { ...operations.creation.valid, is_active: false }],
      ['creation', 'another rent', { ...operations.creation.valid, monthly_rent: 9000 }],
      ['creation', 'another deposit', { ...operations.creation.valid, security_deposit: 1 }],
      [
        'creation',
        'another sharing type',
        { ...operations.creation.valid, sharing_type: 'single' },
      ],
      ['creation', 'another bed total', { ...operations.creation.valid, total_beds: 3 }],
      ['creation', 'another bed count', { ...operations.creation.valid, available_beds: 1 }],
      [
        'creation',
        'a description that was not sent',
        { ...operations.creation.valid, description: 'x' },
      ],
      [
        'creation',
        'charges that were not sent',
        { ...operations.creation.valid, additional_charges: 'x' },
      ],
      ['update', 'another room', { ...operations.update.valid, id: R2 }],
      ['update', 'the rent from before', { ...operations.update.valid, monthly_rent: 9000 }],
      ['deactivation', 'another room', { ...operations.deactivation.valid, id: R2 }],
      [
        'deactivation',
        'a room that is still active',
        { ...operations.deactivation.valid, is_active: true },
      ],
      [
        'deactivation',
        'beds still available',
        { ...operations.deactivation.valid, available_beds: 1 },
      ],
    ])('R3: a room %s answered with %s stays unconfirmed', async (name, _, body) => {
      const { ui, sent, button, typed } = await run(name, body);
      const kept = () => ui.getByLabelText(RENT).props.value;
      expect(uncertain()).toMatch(/outcome is uncertain/);
      expect(sent()).toBe(1);
      expect(kept()).toBe(typed);
      expect(cachedRooms()).toEqual(detail().rooms);
      expect(isDisabled(ui, button)).toBe(true);
      await press(ui.getByLabelText(button));
      expect(sent()).toBe(1);

      // A failed refresh, or one with an unusable room, does not permit a retry either.
      for (const reply of [
        fail(503, 'UNAVAILABLE', 'Try later.'),
        ok(detail({ rooms: [{ ...detail().rooms[0]!, id: 'room-1' }] })),
        ok(detail({ rooms: [detail().rooms[0]!, detail().rooms[0]!] })),
      ]) {
        routes[DETAIL] = () => reply;
        await press(ui.getByLabelText(REFRESH_ROOMS));
        expect(uncertain()).toBeTruthy();
        expect(kept()).toBe(typed);
        expect(cachedRooms()).toEqual(detail().rooms);
        expect(isDisabled(ui, button)).toBe(true);
      }

      routes[DETAIL] = () => ok(detail());
      await press(ui.getByLabelText(REFRESH_ROOMS));
      expect(uncertain()).toBeUndefined();
      expect(kept()).toBe(typed);
      expect(isDisabled(ui, button)).toBe(false);
      expect(sent()).toBe(1);
    });
    const cachedRooms = () =>
      client.getQueryData<OwnerPropertyDetail>(['owner-properties', OWNER, 1, 'detail', P1])?.rooms;

    it.each(names)('R3: a room %s answered with the matching room is confirmed', async (name) => {
      const { valid, method, path } = operations[name];
      const answered = run(name, valid);
      // From then on the server lists the changed room.
      const answer = routes[`${method} ${path}`]!;
      routes[`${method} ${path}`] = (call) => {
        const others = detail().rooms.filter((item) => item.id !== valid.id);
        routes[DETAIL] = () => ok(detail({ rooms: [...others, valid] }));
        return answer(call);
      };
      const { ui, sent } = await answered;
      expect(uncertain()).toBeUndefined();
      expect(getWizardSessionState(OWNER, 1).roomPendingByProperty[P1]).toBe(false);
      expect(sent()).toBe(1);
      expect(ui.queryByLabelText(REFRESH_ROOMS)).toBeNull();
      if (name !== 'deactivation') expect(ui.getByLabelText(RENT).props.value).toBe('');
    });

    it('R3: an update accepts the server’s own bed count when none was sent', async () => {
      const { sent } = await run('update', { ...operations.update.valid, available_beds: 0 });
      expect(uncertain()).toBeUndefined();
      expect(sent()).toBe(1);
    });

    it.each(['room-1', R1.slice(1), ` ${R1}`])(
      'R3: neither the list nor the wizard accepts the room id "%s"',
      async (badId) => {
        const bad = detail({ rooms: [{ ...detail().rooms[0]!, id: badId }] });
        routes[LIST] = () => ok([bad]);
        routes[DETAIL] = () => ok(bad);
        const ui = await open('/owner/properties');
        expect(ui.getByText('The server returned an unreadable response.')).toBeTruthy();
        expect(ui.queryByText('Sunrise PG')).toBeNull();
        await go(`/owner/properties/${P1}/edit`);
        expect(ui.getByText('Could not load listing')).toBeTruthy();
        expect(cachedRooms()).toBeUndefined();
      },
    );
  });
});

describe('Independent review findings (F2–F4)', () => {
  type Ui = Awaited<ReturnType<typeof open>>;
  const P2 = id(50);
  const T2 = '2026-12-20T10:00:00.000001Z';
  const OLDER = '2026-12-19T10:00:00.654320Z';
  const RENT = 'Monthly rent (₹)';
  const REFRESH_ROOMS = 'Refresh rooms from server';
  const UPDATE = `PATCH /owner/properties/${P1}/rooms/${R1}`;
  const LATEST_FAILED = /latest count could not be loaded/;
  const uncertain = (propertyId = P1) =>
    getWizardSessionState(OWNER, 1).roomUncertainByProperty[propertyId];
  const isDisabled = (ui: Ui, label: string) =>
    ui.getByLabelText(label).props.accessibilityState.disabled === true;
  const cachedDetail = () =>
    client.getQueryData<OwnerPropertyDetail>(['owner-properties', OWNER, 1, 'detail', P1]);
  const cachedBoard = () =>
    client.getQueryData<OwnerDashboardResponse>(['owner-dashboard', OWNER, 1, 'page', 0])
      ?.properties[0]?.rooms[0];
  const detailWith = (over: Partial<OwnerPropertyDetail['rooms'][number]>) =>
    detail({ rooms: [{ ...detail().rooms[0]!, ...over }] });
  const boardWith = (over: Partial<OwnerDashboardRoomItem>) =>
    dashboard([listing({ rooms: [room(over)] })]);
  /** The state both screens have loaded: version T1 with 1 of 4 beds. */
  const LOADED = { available_beds: 1, updated_at: T1 };
  const loadedServer = () => {
    routes[DETAIL] = () => ok(detailWith(LOADED));
    routes[DASHBOARD] = () => ok(boardWith(LOADED));
  };

  describe('F2: wizard reads follow the known rooms', () => {
    const editRent = async () => {
      const ui = await open(`/owner/properties/${P1}/edit`);
      await press(ui.getByLabelText('Step 3: Rooms & Pricing'));
      await press(ui.getByLabelText('Edit'));
      await fireEvent.changeText(ui.getByLabelText(RENT), '9500');
      return ui;
    };
    const contradictions: [string, Partial<OwnerPropertyDetail['rooms'][number]>][] = [
      ['an older version', { available_beds: 3, updated_at: T0 }],
      ['a version one microsecond older', { available_beds: 1, updated_at: OLDER }],
      ['another bed count for the same version', { available_beds: 2, updated_at: T1 }],
      ['another total for the same version', { ...LOADED, total_beds: 6 }],
    ];

    it.each(contradictions)(
      'F2: a refresh with %s keeps the room lock, the newer copy and the input',
      async (_, over) => {
        loadedServer();
        routes[UPDATE] = () => fail(503, 'UNAVAILABLE', 'Try later.');
        const ui = await editRent();
        await press(ui.getByLabelText('Save room'));
        expect(uncertain()).toBeTruthy();

        routes[DETAIL] = () => ok(detailWith(over));
        await press(ui.getByLabelText(REFRESH_ROOMS));
        expect(uncertain()).toBeTruthy();
        expect(cachedDetail()?.rooms).toEqual(detailWith(LOADED).rooms);
        expect(ui.getByLabelText(RENT).props.value).toBe('9500');
        expect(isDisabled(ui, 'Save room')).toBe(true);
        expect(text(ui, 'The server returned an unreadable response.')).toBe(true);

        // Nor does it replace the copy when the wizard is shown again.
        await go('/owner/properties');
        await go(`/owner/properties/${P1}/edit`);
        expect(uncertain()).toBeTruthy();
        expect(cachedDetail()?.rooms).toEqual(detailWith(LOADED).rooms);

        // The consistent unchanged version still settles it.
        loadedServer();
        await press(ui.getByLabelText('Step 3: Rooms & Pricing'));
        await press(ui.getByLabelText(REFRESH_ROOMS));
        expect(uncertain()).toBeUndefined();
        expect(made('PATCH', /rooms/)).toHaveLength(1);
      },
    );

    it.each(contradictions)(
      'F2: a focus refresh with %s changes neither the copy nor the form',
      async (_, over) => {
        loadedServer();
        const ui = await editRent();
        await go('/owner/availability');
        const read = hold();
        routes[DETAIL] = read.route;
        await go(`/owner/properties/${P1}/edit`);
        expect(read.count()).toBe(1);
        await read.release(ok(detailWith(over)));
        expect(cachedDetail()?.rooms).toEqual(detailWith(LOADED).rooms);
        expect(ui.getByLabelText(RENT).props.value).toBe('9500');
        expect(ui.queryByLabelText('Load latest details')).toBeNull();
        expect(isDisabled(ui, 'Save room')).toBe(false);
      },
    );

    it('F2: the wizard does not open a room older than the one Availability showed', async () => {
      routes[DASHBOARD] = () => ok(boardWith(LOADED));
      const ui = await open('/owner/availability');
      await go(`/owner/properties/${P1}/edit`);
      expect(ui.getByText('Could not load listing')).toBeTruthy();
      expect(cachedDetail()).toBeUndefined();
      loadedServer();
      await press(ui.getByLabelText('Retry'));
      expect(cachedDetail()?.rooms[0]).toMatchObject(LOADED);
    });

    it('F2: a dashboard older than the wizard’s copy does not settle an uncertain save', async () => {
      routes[SAVE] = () => fail(503, 'UNAVAILABLE', 'Try later.');
      const ui = await open('/owner/availability');
      await press(ui.getByLabelText(PLUS));
      await press(ui.getByLabelText(saveLabel(3)));
      routes[DETAIL] = () => ok(detailWith({ available_beds: 3, updated_at: T1 }));
      await go(`/owner/properties/${P1}/edit`);
      expect(cachedDetail()?.rooms[0]).toMatchObject({ available_beds: 3, updated_at: T1 });
      await go('/owner/availability');
      await press(ui.getByLabelText(REFRESH));
      expect(isDisabled(ui, PLUS)).toBe(true);
      routes[DASHBOARD] = () => ok(boardWith({ available_beds: 3, updated_at: T1 }));
      await press(ui.getByLabelText(REFRESH));
      expect(isDisabled(ui, PLUS)).toBe(false);
      expect(made('PATCH', /./)).toHaveLength(1);
    });

    it('F2: a step saved with an older copy of the rooms keeps the newer ones', async () => {
      loadedServer();
      const ui = await open(`/owner/properties/${P1}/edit`);
      await press(ui.getByLabelText('Step 1: Basic Info'));
      routes[`PATCH /owner/properties/${P1}`] = () =>
        ok({ ...detail(), name: 'Renamed PG', updated_at: T2 });
      await fireEvent.changeText(ui.getByLabelText('Property name'), 'Renamed PG');
      await press(ui.getByLabelText(/^Save/));
      expect(cachedDetail()?.name).toBe('Renamed PG');
      expect(cachedDetail()?.rooms).toEqual(detailWith(LOADED).rooms);
    });

    it('F2: a room update answered with an older version stays unconfirmed', async () => {
      loadedServer();
      routes[UPDATE] = () => ok({ ...detail().rooms[0], monthly_rent: 9500 });
      const ui = await editRent();
      await press(ui.getByLabelText('Save room'));
      expect(uncertain()).toBeTruthy();
      expect(ui.getByLabelText(RENT).props.value).toBe('9500');
      await press(ui.getByLabelText(REFRESH_ROOMS));
      expect(uncertain()).toBeUndefined();
    });

    it('F2: a newer version is accepted and shown as a change', async () => {
      loadedServer();
      routes[UPDATE] = () => fail(503, 'UNAVAILABLE', 'Try later.');
      const ui = await editRent();
      await press(ui.getByLabelText('Save room'));
      routes[DETAIL] = () => ok(detailWith({ available_beds: 0, updated_at: T2 }));
      await press(ui.getByLabelText(REFRESH_ROOMS));
      expect(uncertain()).toBeUndefined();
      expect(cachedDetail()?.rooms[0]).toMatchObject({ available_beds: 0, updated_at: T2 });
      expect(ui.getByLabelText(RENT).props.value).toBe('9500');
      expect(ui.getByLabelText('Load latest details')).toBeTruthy();
    });

    it('F2: a later session starts without the rooms the earlier one knew', async () => {
      loadedServer();
      await open('/owner/availability');
      await signOut();
      routes[DASHBOARD] = () => ok(dashboard());
      await signIn();
      await go('/owner/availability');
      expect(
        client.getQueryData<OwnerDashboardResponse>(['owner-dashboard', OWNER, 2, 'page', 0])
          ?.properties[0]?.rooms[0],
      ).toMatchObject({ available_beds: 2, updated_at: T0 });
    });
  });

  describe('F3: one form of every UUID', () => {
    const LP = 'abcdef00-0000-4000-8000-00000000000a';
    const LR = 'abcdef00-0000-4000-8000-0000000000bb';
    const board = (propertyId: string, roomId: string, over = {}) =>
      dashboard([
        listing({
          id: propertyId,
          rooms: [room({ id: roomId, property_id: propertyId, ...over })],
        }),
      ]);
    const ownListing = (propertyId: string, roomId: string) =>
      detail({
        id: propertyId,
        rooms: [{ ...detail().rooms[0]!, id: roomId, property_id: propertyId }],
      });
    const upper = (value: string) => value.toUpperCase();

    it('F3: an upper-case room with an older version does not settle an uncertain save', async () => {
      routes[DASHBOARD] = () => ok(board(LP, LR, LOADED));
      routes[`PATCH /owner/rooms/${LR}/availability`] = () => fail(503, 'UNAVAILABLE');
      const ui = await open('/owner/availability');
      await press(ui.getByLabelText(PLUS));
      await press(ui.getByLabelText(saveLabel(2)));
      for (const stale of [
        { available_beds: 3, updated_at: T0 },
        { available_beds: 3, updated_at: T1 },
      ]) {
        routes[DASHBOARD] = () => ok(board(upper(LP), upper(LR), stale));
        await press(ui.getByLabelText(REFRESH));
        expect(isDisabled(ui, PLUS)).toBe(true);
        expect(ui.getByText(LATEST_FAILED)).toBeTruthy();
        expect(cachedBoard()).toMatchObject({ id: LR, ...LOADED });
      }
      // The same room, unchanged, settles it however its id is written.
      routes[DASHBOARD] = () => ok(board(upper(LP), upper(LR), LOADED));
      await press(ui.getByLabelText(REFRESH));
      expect(isDisabled(ui, PLUS)).toBe(false);
      expect(ui.getByLabelText(saveLabel(2))).toBeTruthy();
      expect(made('PATCH', /./)).toHaveLength(1);
    });

    it('F3: an upper-case alias of a room shares its lock and unsaved count', async () => {
      const write = hold();
      routes[`PATCH /owner/rooms/${LR}/availability`] = write.route;
      routes[`PATCH /owner/rooms/${upper(LR)}/availability`] = write.route;
      const { result } = await renderHook(() => useOwnerAvailabilitySession(OWNER, 1, 'active'), {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      });
      const [session] = result.current;
      const own = room({ id: LR, property_id: LP });
      const alias = room({ id: upper(LR), property_id: upper(LP) });
      await act(async () => {
        session.adjust(own, 1);
      });
      expect(shownBeds(result.current[1].drafts, alias)).toBe(3);
      await act(async () => {
        void session.save('Sunrise PG', own, () => 'token');
        void session.save('Sunrise PG', alias, () => 'token');
        session.adjust(alias, 1);
        await flush();
      });
      expect(write.count()).toBe(1);
      expect(shownBeds(result.current[1].drafts, own)).toBe(3);
      await write.release(fail(503, 'UNAVAILABLE'));
    });

    it.each([
      ['an upper-case link to a listing locked in lower case', LP, upper(LP)],
      ['a lower-case link to a listing locked in upper case', upper(LP), LP],
    ])('F3: %s stays locked', async (_, locked, linked) => {
      routes[`GET /owner/properties/${LP}`] = () => ok(ownListing(LP, LR));
      setRoomUncertain(OWNER, 1, locked, 'Unknown room.');
      const ui = await open(`/owner/properties/${linked}/edit`);
      await press(ui.getByLabelText('Step 3: Rooms & Pricing'));
      expect(ui.getByText('Unknown room.')).toBeTruthy();
      expect(isDisabled(ui, 'Add room')).toBe(true);
      expect(isDisabled(ui, 'Deactivate')).toBe(true);
      await press(ui.getByLabelText(REFRESH_ROOMS));
      expect(ui.queryByText('Unknown room.')).toBeNull();
      expect(isDisabled(ui, 'Add room')).toBe(false);
      expect(uncertain(LP)).toBeUndefined();
    });

    it('F3: a room creation answered with an existing room in other casing stays unconfirmed', async () => {
      const path = `/owner/properties/${LP}/rooms`;
      routes[`GET /owner/properties/${LP}`] = () => ok(ownListing(LP, LR));
      routes[`POST ${path}`] = (call) =>
        ok({ ...ownListing(LP, upper(LR)).rooms[0], ...JSON.parse(call.body!), updated_at: T1 });
      const ui = await open(`/owner/properties/${LP}/edit`);
      await press(ui.getByLabelText('Step 3: Rooms & Pricing'));
      await fireEvent.changeText(ui.getByLabelText(RENT), '9500');
      await press(ui.getByLabelText('Add room'));
      expect(uncertain(LP)).toBeTruthy();
      expect(ui.getByLabelText(RENT).props.value).toBe('9500');
      expect(isDisabled(ui, 'Add room')).toBe(true);
      expect(made('POST', path)).toHaveLength(1);
    });

    it('F3: matching answers are accepted in either casing', async () => {
      const own = ownListing(LP, LR);
      const aliased = {
        ...ownListing(upper(LP), upper(LR)),
        owner_id: OWNER,
        location: { ...detail().location!, property_id: LP },
      };
      expect(checkOwnProperty(aliased, OWNER, LP)).toBe(aliased);
      expect(checkOwnProperty(own, OWNER, upper(LP))).toBe(own);
      expect(() => checkOwnProperty(own, OWNER, P1)).toThrow();
      const update = (saved(3) as { body: { room: object } }).body;
      routes[`PATCH /owner/rooms/${LR}/availability`] = () =>
        ok({
          ...update,
          property_id: upper(LP),
          room: { ...update.room, id: upper(LR), property_id: LP },
        });
      const answer = await updateRoomAvailability(
        'token',
        { id: LR, property_id: LP, total_beds: 4 },
        { available_beds: 3, expected_updated_at: T0 },
      );
      expect(answer.room.available_beds).toBe(3);
    });
  });

  describe('F4: a failed refresh concerns only its own listings', () => {
    const RB = id(150);
    const far = () =>
      listing({ id: P2, name: 'Far PG', rooms: [room({ id: RB, property_id: P2 })] });
    const SELECTED = `${DASHBOARD}?limit=1&property_id=${P2}`;
    const REFRESH_FAR = 'Refresh availability for Far PG, Double room';
    const unavailable = () => fail(503, 'UNAVAILABLE', 'Try later.');
    const saysFailed = (ui: Ui, roomId: string) =>
      within(ui.getByTestId(`room-availability-${roomId}`)).queryByText(LATEST_FAILED) !== null;

    /** Both listings are shown, and a save of each is unconfirmed. */
    const twoUncertain = async () => {
      routes[SELECTED] = () => ok(dashboard([far()]));
      routes[SAVE] = unavailable;
      routes[`PATCH /owner/rooms/${RB}/availability`] = unavailable;
      const ui = await open(`/owner/availability?property=${P2}`);
      await press(ui.getByLabelText(CONFIRM));
      await press(ui.getByLabelText('Confirm still accurate for Far PG, Double room'));
      expect(ui.getByLabelText(REFRESH)).toBeTruthy();
      expect(ui.getByLabelText(REFRESH_FAR)).toBeTruthy();
      return ui;
    };
    const startRefresh = async (ui: Ui, label: string) => {
      await act(async () => {
        ui.getByLabelText(label).props.onClick({ stopPropagation: () => {} });
        await flush();
      });
      await settle();
    };

    it.each<[string, () => Reply]>([
      ['fails', unavailable],
      ['is contradictory', () => ok(dashboard([listing({ id: P2, name: 'Far PG' })]))],
      ['names another listing', () => ok(dashboard([listing()]))],
    ])('F4: a selected listing whose refresh %s marks no other listing', async (_, reply) => {
      const ui = await twoUncertain();
      const page = hold();
      routes[DASHBOARD] = page.route;
      routes[SELECTED] = reply;
      await startRefresh(ui, REFRESH_FAR);
      expect(saysFailed(ui, RB)).toBe(true);
      expect(saysFailed(ui, R1)).toBe(false);
      expect(ui.getByLabelText(REFRESH)).toBeTruthy();
      await page.release(ok(dashboard()));
      expect(ui.queryByLabelText(REFRESH)).toBeNull();
      expect(ui.getByLabelText(REFRESH_FAR)).toBeTruthy();
      expect(saysFailed(ui, RB)).toBe(true);
    });

    it('F4: a failed page marks its own listings, not the selected one', async () => {
      const ui = await twoUncertain();
      const selection = hold();
      routes[DASHBOARD] = unavailable;
      routes[SELECTED] = selection.route;
      await startRefresh(ui, REFRESH);
      expect(saysFailed(ui, R1)).toBe(true);
      expect(saysFailed(ui, RB)).toBe(false);
      await selection.release(ok(dashboard([far()])));
      expect(ui.queryByLabelText(REFRESH_FAR)).toBeNull();
      expect(ui.getByLabelText(REFRESH)).toBeTruthy();
    });

    it('F4: a page that never loaded marks no listing of another page', async () => {
      routes[DASHBOARD] = () => ok(dashboard([listing()], { total_properties: 21 }));
      routes[`${DASHBOARD}?limit=20&offset=20`] = unavailable;
      routes[SAVE] = unavailable;
      const ui = await open('/owner/availability');
      await press(ui.getByLabelText(CONFIRM));
      await press(ui.getByLabelText('Next page of listings'));
      expect(made('GET', '/owner/dashboard?limit=20&offset=20')).toHaveLength(1);
      const { result } = await renderHook(() => useOwnerAvailabilitySession(OWNER, 1, 'active'), {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      });
      expect(Object.values(result.current[1].writes)).toMatchObject([
        { problem: { locked: true }, refreshFailed: false },
      ]);
    });

    it.each(['abcdef00-0000-4000-8000-00000000000a', 'ABCDEF00-0000-4000-8000-00000000000A'])(
      'F4: the first load of a selected listing marks only that listing when it fails (%s)',
      async (propertyId) => {
        routes[SAVE] = unavailable;
        routes[`PATCH /owner/rooms/${RB}/availability`] = unavailable;
        const other = room({ id: RB, property_id: propertyId.toLowerCase() });
        const { result } = await renderHook(() => useOwnerAvailabilitySession(OWNER, 1, 'active'), {
          wrapper: ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={client}>{children}</QueryClientProvider>
          ),
        });
        const [session] = result.current;
        await act(async () => {
          await session.save('Sunrise PG', room(), () => 'token');
          await session.save('Far PG', other, () => 'token');
          await session
            .read(
              () => 'token',
              async () => Promise.reject(new ApiError('UNAVAILABLE', 'Try later.', 503)),
              new AbortController().signal,
              { queryKey: ['never loaded'], propertyId },
            )
            .catch(() => {});
        });
        const failed = (item: OwnerDashboardRoomItem) =>
          result.current[1].writes[roomKey(item)]?.refreshFailed;
        expect([failed(room()), failed(other)]).toEqual([false, true]);
      },
    );

    it('F4: a read that started before the save settled marks nothing', async () => {
      const write = hold();
      const read = hold();
      routes[SAVE] = write.route;
      const ui = await open('/owner/availability');
      await press(ui.getByLabelText(CONFIRM));
      routes[DASHBOARD] = read.route;
      await scrollRefresh(ui);
      await write.release(unavailable());
      await read.release(unavailable());
      expect(ui.getByLabelText(REFRESH)).toBeTruthy();
      expect(saysFailed(ui, R1)).toBe(false);
      routes[DASHBOARD] = unavailable;
      await press(ui.getByLabelText(REFRESH));
      expect(saysFailed(ui, R1)).toBe(true);
    });
  });
});

describe('Independent review findings (F2-A, F2-B)', () => {
  type Ui = Awaited<ReturnType<typeof open>>;
  type Rooms = OwnerPropertyDetail['rooms'];
  const T2 = '2026-12-20T10:00:00.000001Z';
  const RENT = 'Monthly rent (₹)';
  const REFRESH_ROOMS = 'Refresh rooms from server';
  const MISSING = /latest listing from the server is missing a room/;
  const UNREADABLE_ANSWER = 'The server returned an unreadable response.';
  const ROOMS = `/owner/properties/${P1}/rooms`;
  const SUBMIT = `POST /owner/properties/${P1}/submit`;
  const first = detail().rooms[0]!;
  const second = { ...first, id: R2, monthly_rent: 7000 };
  const both = [first, second];
  const uncertain = () => getWizardSessionState(OWNER, 1).roomUncertainByProperty[P1];
  const isDisabled = (ui: Ui, label: string) =>
    ui.getByLabelText(label).props.accessibilityState.disabled === true;
  const cachedDetail = () =>
    client.getQueryData<OwnerPropertyDetail>(['owner-properties', OWNER, 1, 'detail', P1]);
  const rent = (ui: Ui) => ui.getByLabelText(RENT).props.value;
  const serve = (rooms: Rooms) => {
    routes[DETAIL] = () => ok(detail({ rooms }));
  };
  const roomsStep = async (ui: Ui) => press(ui.getByLabelText('Step 3: Rooms & Pricing'));
  /** The wizard with the first of `rooms` in the form and a changed, unsaved rent. */
  const editing = async (rooms: Rooms) => {
    serve(rooms);
    const ui = await open(`/owner/properties/${P1}/edit`);
    await roomsStep(ui);
    await press(ui.getAllByLabelText('Edit')[0]!);
    await fireEvent.changeText(ui.getByLabelText(RENT), '9500');
    return ui;
  };
  const showAgain = async () => {
    await go('/owner/availability');
    await go(`/owner/properties/${P1}/edit`);
  };

  describe('F2-A: complete listing details', () => {
    const omissions: [string, Rooms, Rooms][] = [
      ['with no rooms', [first], []],
      ['without the room being edited', both, [second]],
      ['without another known room', both, [first]],
      ['without a known inactive room', [first, { ...second, is_active: false }], [first]],
      ['with a newer room in place of a known one', both, [{ ...first, updated_at: T2 }]],
    ];

    it.each(omissions)(
      'F2-A: a refresh %s keeps the lock, copy and input',
      async (_, all, some) => {
        routes[`PATCH ${ROOMS}/${R1}`] = () => fail(503, 'UNAVAILABLE', 'Try later.');
        const ui = await editing(all);
        await press(ui.getByLabelText('Save room'));
        const lock = uncertain();
        expect(lock).toBeTruthy();

        serve(some);
        await press(ui.getByLabelText(REFRESH_ROOMS));
        expect(uncertain()).toBe(lock);
        expect(cachedDetail()?.rooms).toEqual(all);
        expect(rent(ui)).toBe('9500');
        expect(isDisabled(ui, 'Save room')).toBe(true);
        expect(text(ui, UNREADABLE_ANSWER)).toBe(true);

        serve(all);
        await press(ui.getByLabelText(REFRESH_ROOMS));
        expect(uncertain()).toBeUndefined();
        expect(rent(ui)).toBe('9500');
        expect(isDisabled(ui, 'Save room')).toBe(false);
        expect(made('PATCH', /rooms/)).toHaveLength(1);
      },
    );

    it.each(omissions)(
      'F2-A: a draft cannot be saved after a detail %s, until a complete one arrives',
      async (_, all, some) => {
        routes[`PATCH ${ROOMS}/${R1}`] = () => ok({ ...first, monthly_rent: 9500, updated_at: T2 });
        const ui = await editing(all);
        serve(some);
        await showAgain();
        expect(cachedDetail()?.rooms).toEqual(all);
        expect(rent(ui)).toBe('9500');
        expect(ui.getByText(MISSING)).toBeTruthy();
        for (const label of ['Save room', RENT])
          expect(
            label === RENT
              ? ui.getByLabelText(RENT).props.editable === false
              : isDisabled(ui, label),
          ).toBe(true);
        expect(ui.getAllByLabelText('Edit')[0]!.props.accessibilityState.disabled).toBe(true);
        expect(ui.getAllByLabelText('Deactivate')[0]!.props.accessibilityState.disabled).toBe(true);
        await press(ui.getByLabelText('Save room'));
        expect(made('PATCH', /rooms/)).toHaveLength(0);

        // Another incomplete answer changes nothing; a complete one restores the form as it was.
        await press(ui.getByLabelText(REFRESH_ROOMS));
        expect(isDisabled(ui, 'Save room')).toBe(true);
        serve(all);
        await press(ui.getByLabelText(REFRESH_ROOMS));
        expect(ui.queryByText(MISSING)).toBeNull();
        expect(rent(ui)).toBe('9500');
        serve([{ ...first, monthly_rent: 9500, updated_at: T2 }, ...all.slice(1)]);
        await press(ui.getByLabelText('Save room'));
        expect(made('PATCH', /rooms/)).toHaveLength(1);
        expect(cachedDetail()?.rooms[0]).toMatchObject({ monthly_rent: 9500, updated_at: T2 });
        expect(rent(ui)).toBe('');
      },
    );

    it('F2-A: a complete detail read when the wizard is shown again lifts the block', async () => {
      const ui = await editing(both);
      serve([second]);
      await showAgain();
      expect(ui.getByText(MISSING)).toBeTruthy();
      serve([second, first]);
      await showAgain();
      expect(ui.queryByText(MISSING)).toBeNull();
      expect(isDisabled(ui, 'Save room')).toBe(false);
      expect(rent(ui)).toBe('9500');
    });

    it('F2-A: the listing cannot be submitted while its latest detail is incomplete', async () => {
      mockLocations = [{ id: detail().location!.location_id, name: 'Gangtok' }];
      const photos = [1, 2, 3].map((n) => ({
        id: id(700 + n),
        property_id: P1,
        cloudinary_public_id: photoPath(n),
        url: 'https://res.cloudinary.com/demo/image/upload/a.jpg',
        thumbnail_url: 'https://res.cloudinary.com/demo/image/upload/a.jpg',
        alt_text: 'Front view',
        sort_order: n,
        is_cover: n === 1,
        is_active: true,
        created_at: T0,
        updated_at: T0,
      })) as unknown as OwnerPropertyDetail['images'];
      const ready = (rooms: Rooms, over: Partial<OwnerPropertyDetail> = {}) =>
        detail({
          rooms,
          images: photos,
          gender_policy: 'any',
          food_policy: 'optional',
          visitor_policy: 'allowed',
          smoking_policy: 'not_allowed',
          ...over,
        } as Partial<OwnerPropertyDetail>);
      const full = (rooms: Rooms) => {
        routes[DETAIL] = () => ok(ready(rooms));
      };
      routes[SUBMIT] = () => ok(ready(both, { status: 'pending_review', updated_at: T2 }));
      full(both);
      const ui = await open(`/owner/properties/${P1}/edit`);
      await press(ui.getByLabelText('Step 7: Review & Submit'));
      full([first]);
      await showAgain();
      const submit = () => ui.getByLabelText(/^Submit/);
      expect(submit().props.accessibilityState.disabled).toBe(false);
      await press(submit());
      expect(made('POST', /submit/)).toHaveLength(0);
      expect(text(ui, MISSING)).toBe(true);

      full(both);
      await roomsStep(ui);
      await press(ui.getByLabelText(REFRESH_ROOMS));
      await press(ui.getByLabelText('Step 7: Review & Submit'));
      await press(submit());
      expect(made('POST', /submit/)).toHaveLength(1);
      expect(cachedDetail()).toMatchObject({ status: 'pending_review', rooms: both });
    });

    it.each([
      ['no rooms', []],
      ['one room missing', [second]],
    ])('F2-A: a step answered with %s is saved and keeps the rooms', async (_, some) => {
      serve(both);
      routes[`PATCH /owner/properties/${P1}`] = () =>
        ok(detail({ name: 'Renamed PG', rooms: some, updated_at: T2 }));
      const ui = await open(`/owner/properties/${P1}/edit`);
      await press(ui.getByLabelText('Step 1: Basic Info'));
      await fireEvent.changeText(ui.getByLabelText('Property name'), 'Renamed PG');
      await press(ui.getByLabelText(/^Save/));
      expect(cachedDetail()).toMatchObject({ name: 'Renamed PG', rooms: both });
      await roomsStep(ui);
      expect(ui.getByText(MISSING)).toBeTruthy();
      expect(isDisabled(ui, 'Add room')).toBe(true);
      routes[DETAIL] = () => ok(detail({ name: 'Renamed PG', rooms: both, updated_at: T2 }));
      await press(ui.getByLabelText(REFRESH_ROOMS));
      expect(isDisabled(ui, 'Add room')).toBe(false);
    });

    it('F2-A: the wizard does not open without a room that Availability showed', async () => {
      const ui = await open('/owner/availability');
      serve([]);
      await go(`/owner/properties/${P1}/edit`);
      expect(ui.getByText('Could not load listing')).toBeTruthy();
      expect(cachedDetail()).toBeUndefined();
      serve([first, second]);
      await press(ui.getByLabelText('Retry'));
      expect(cachedDetail()?.rooms).toEqual(both);
      await roomsStep(ui);
      expect(ui.queryByText(MISSING)).toBeNull();
    });

    it('F2-A: a complete detail with a further room is accepted', async () => {
      const ui = await editing([first]);
      serve([second, first]);
      await showAgain();
      expect(cachedDetail()?.rooms).toEqual([second, first]);
      expect(ui.queryByText(MISSING)).toBeNull();
      expect(rent(ui)).toBe('9500');
      expect(isDisabled(ui, 'Save room')).toBe(false);
    });

    it('F2-A: a room of another listing is not expected in this one', async () => {
      const far = listing({
        id: id(50),
        name: 'Far PG',
        rooms: [room({ id: id(150), property_id: id(50) })],
      });
      routes[DASHBOARD] = () => ok(dashboard([listing(), far]));
      const ui = await open('/owner/availability');
      await go(`/owner/properties/${P1}/edit`);
      expect(cachedDetail()?.rooms).toEqual([first]);
      await roomsStep(ui);
      expect(ui.queryByText(MISSING)).toBeNull();
    });

    it('F2-A: the dashboard may leave out a room the wizard deactivated', async () => {
      const inactive = { ...first, is_active: false, available_beds: 0, updated_at: T1 };
      serve([first, second]);
      routes[`DELETE ${ROOMS}/${R1}`] = () => {
        serve([inactive, second]);
        routes[DASHBOARD] = () =>
          ok(dashboard([listing({ rooms: [room({ id: R2, monthly_rent: 7000 })] })]));
        return ok(inactive);
      };
      const ui = await open(`/owner/properties/${P1}/edit`);
      await roomsStep(ui);
      await press(ui.getAllByLabelText('Deactivate')[0]!);
      expect(uncertain()).toBeUndefined();
      expect(cachedDetail()?.rooms).toEqual([inactive, second]);
      await go('/owner/availability');
      expect(ui.getByTestId(`room-availability-${R2}`)).toBeTruthy();
      expect(ui.queryByTestId(`room-availability-${R1}`)).toBeNull();
      expect(ui.queryByText(UNREADABLE_ANSWER)).toBeNull();
      await go(`/owner/properties/${P1}/edit`);
      expect(ui.queryByText(MISSING)).toBeNull();
      expect(isDisabled(ui, 'Add room')).toBe(false);
    });

    it('F2-A: the Properties list neither blocks nor unblocks a room', async () => {
      const ui = await editing(both);
      routes[LIST] = () => ok([detail({ rooms: [] })]);
      await go('/owner/properties');
      await go(`/owner/properties/${P1}/edit`);
      expect(ui.queryByText(MISSING)).toBeNull();
      serve([second]);
      await showAgain();
      routes[LIST] = () => ok([detail({ rooms: both })]);
      serve([second]);
      await go('/owner/properties');
      await go(`/owner/properties/${P1}/edit`);
      await roomsStep(ui);
      expect(ui.getByText(MISSING)).toBeTruthy();
    });

    it('F2-A: the form does not save a room its listing no longer shows', async () => {
      const onUpdateRoom = jest.fn(async () => true);
      const step = (rooms: Rooms) => (
        <Step3RoomsPricing
          property={detail({ rooms })}
          saving={false}
          disabled={false}
          roomPending={false}
          roomUncertainMessage={null}
          serverError={null}
          onDirtyChange={() => {}}
          onCreateRoom={async () => true}
          onUpdateRoom={onUpdateRoom}
          onDeactivateRoom={async () => true}
          onRefreshProperty={async () => {}}
          onContinue={() => {}}
        />
      );
      const ui = await render(step(both));
      await press(ui.getAllByLabelText('Edit')[0]!);
      await fireEvent.changeText(ui.getByLabelText(RENT), '9500');
      await ui.rerender(step([second]));
      expect(isDisabled(ui as Ui, 'Save room')).toBe(true);
      await press(ui.getByLabelText('Save room'));
      expect(onUpdateRoom).not.toHaveBeenCalled();
      expect(rent(ui as Ui)).toBe('9500');
      await ui.rerender(step(both));
      await press(ui.getByLabelText('Save room'));
      expect(onUpdateRoom).toHaveBeenCalledTimes(1);
    });
  });

  describe('F2-B: activation and version', () => {
    const changes: [string, boolean, boolean][] = [
      ['active to inactive', true, false],
      ['inactive to active', false, true],
    ];

    it.each(changes)(
      'F2-B: %s at the same version is rejected and keeps the lock',
      async (_, before, after) => {
        const known = { ...first, is_active: before };
        routes[`PATCH ${ROOMS}/${R1}`] = () => fail(503, 'UNAVAILABLE', 'Try later.');
        const ui = await editing([known]);
        await press(ui.getByLabelText('Save room'));
        const lock = uncertain();
        expect(lock).toBeTruthy();

        serve([{ ...known, is_active: after }]);
        await press(ui.getByLabelText(REFRESH_ROOMS));
        await showAgain();
        expect(uncertain()).toBe(lock);
        expect(cachedDetail()?.rooms).toEqual([known]);
        expect(rent(ui)).toBe('9500');
        expect(isDisabled(ui, 'Save room')).toBe(true);

        // The same state at the same version settles the write.
        serve([known]);
        await press(ui.getByLabelText(REFRESH_ROOMS));
        expect(uncertain()).toBeUndefined();
        expect(isDisabled(ui, 'Save room')).toBe(false);
        expect(made('PATCH', /rooms/)).toHaveLength(1);
      },
    );

    it.each(changes)('F2-B: %s is accepted with a newer version', async (_, before, after) => {
      const known = { ...first, is_active: before };
      const ui = await editing([known]);
      const next = { ...known, is_active: after, updated_at: T2 };
      serve([next]);
      await showAgain();
      expect(cachedDetail()?.rooms).toEqual([next]);
      expect(rent(ui)).toBe('9500');
      expect(ui.getByLabelText('Load latest details')).toBeTruthy();
    });

    it.each(changes)('F2-B: a step answered with %s at the same version', async (_, was, after) => {
      const known = { ...first, is_active: was };
      serve([known]);
      routes[`PATCH /owner/properties/${P1}`] = () =>
        ok(
          detail({
            name: 'Renamed PG',
            rooms: [{ ...known, is_active: after }],
            updated_at: T2,
          }),
        );
      const ui = await open(`/owner/properties/${P1}/edit`);
      await press(ui.getByLabelText('Step 1: Basic Info'));
      await fireEvent.changeText(ui.getByLabelText('Property name'), 'Renamed PG');
      await press(ui.getByLabelText(/^Save/));
      expect(cachedDetail()).toMatchObject({ name: 'Renamed PG', rooms: [known] });
    });

    it('F2-B: a dashboard that lists a deactivated room at the same version is rejected', async () => {
      serve([{ ...first, is_active: false }]);
      const ui = await open(`/owner/properties/${P1}/edit`);
      await go('/owner/availability');
      expect(ui.getByText(UNREADABLE_ANSWER)).toBeTruthy();
      expect(ui.queryByTestId(`room-availability-${R1}`)).toBeNull();
      routes[DASHBOARD] = () => ok(dashboard([listing({ rooms: [room({ updated_at: T1 })] })]));
      await press(ui.getByLabelText('Try again'));
      expect(ui.getByTestId(`room-availability-${R1}`)).toBeTruthy();
    });

    it('F2-B: a deactivation answered without a newer version stays unconfirmed', async () => {
      const full = { ...first, available_beds: 0 };
      serve([full]);
      routes[`DELETE ${ROOMS}/${R1}`] = () => ok({ ...full, is_active: false });
      const ui = await open(`/owner/properties/${P1}/edit`);
      await roomsStep(ui);
      await press(ui.getByLabelText('Deactivate'));
      expect(uncertain()).toBeTruthy();
      expect(cachedDetail()?.rooms).toEqual([full]);
    });
  });
});
