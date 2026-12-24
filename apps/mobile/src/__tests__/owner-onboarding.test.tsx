/**
 * The onboarding lock: an Owner stays on the host application until it is approved. The real router, Owner layout,
 * AuthProvider, API client and query client run here; only `fetch` and secure storage are fakes.
 */
jest.mock('../lib/client', () => {
  const { createApiClient } = jest.requireActual('../lib/api-client');
  return {
    apiClient: createApiClient('https://api.dormiostay.test/api/v1', {
      fetch: (url: string, init: RequestInit) => mockFetch(url, init),
    }),
  };
});
jest.mock('../lib/secure-auth-store', () => ({
  ...jest.requireActual('../lib/secure-auth-store'),
  secureAuthStore: {
    getSessionToken: jest.fn(async () => 'a'.repeat(43)),
    setSessionToken: jest.fn(async () => undefined),
    clearSessionToken: jest.fn(async () => true),
  },
}));
jest.mock('../lib/master-data-api', () => {
  const ready = { data: [], isLoading: false, isError: false, refetch: jest.fn() };
  return {
    usePublicMasterData: () => ({ categories: ready, locations: ready, amenities: ready }),
  };
});
jest.mock('standard-navigation', () => ({}));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('../components/map/pin-placement-map', () => ({ PinPlacementMap: () => null }));

import React from 'react';
import { BackHandler, Text } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ExpoRoot, router, Stack, usePathname } from 'expo-router';
import { getMockContext } from 'expo-router/testing-library';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import LegalScreen from '../../app/legal/[id]';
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
import TenantLayout from '../../app/tenant/_layout';
import { BottomTabBar } from '../components/bottom-tab-bar';
import { HomeHero } from '../components/home-hero';
import { clearWizardSessionStore } from '../lib/owner-wizard-session';
import { OwnerOnboardingGate } from '../components/owner/OwnerOnboardingGate';
import { AuthProvider } from '../providers/auth-context';
import { NotificationsProvider } from '../providers/notifications-context';

const ID = '00000000-0000-4000-8000-000000000900';
const T0 = '2026-12-18T10:00:00.123456Z';
type Status = 'draft' | 'submitted' | 'needs_info' | 'rejected' | 'approved' | 'not_available';

const server = {
  role: 'owner' as 'owner' | 'tenant',
  status: 'not_available' as Status | null,
  verified: true,
  reviewNotes: null as string | null,
  profileFails: false,
  holdProfile: null as Promise<void> | null,
};
let calls: string[] = [];

const application = () => ({
  id: ID,
  owner_id: ID,
  legal_name: 'Karma Bhutia',
  business_name: null,
  contact_phone: '+91 98000 00045',
  property_address: '5th Mile, Tadong',
  city_location_id: null,
  notes: null,
  review_notes: server.reviewNotes,
  status: server.status,
  submitted_at: null,
  reviewed_at: null,
  created_at: T0,
  updated_at: T0,
  documents: [],
});

async function mockFetch(url: string, init: RequestInit): Promise<Response> {
  const path = new URL(url).pathname.replace('/api/v1', '');
  const method = init.method ?? 'GET';
  calls.push(`${method} ${path}`);
  const account = {
    id: ID,
    email: 'account@example.com',
    role: server.role,
    status: 'active',
    email_verified: server.verified,
    created_at: T0,
  };
  const reply = (body: unknown, status = 200) =>
    ({
      ok: status < 300,
      status,
      redirected: false,
      url: '',
      headers: new Headers(),
      json: async () => body,
    }) as unknown as Response;
  if (path === '/auth/logout') return reply({ status: 'ok' });
  if (path === '/auth/me') return reply({ user: account, profile: null });
  if (path === '/users/me/profile') {
    await server.holdProfile;
    if (server.profileFails)
      return reply({ error: { code: 'SERVER_ERROR', message: 'Try later', fields: {} } }, 500);
    return reply({
      account: { ...account, owner_application_status: server.status },
      profile: { full_name: 'Karma', preferred_areas: [] },
    });
  }
  if (path === '/owner/application') {
    if (method !== 'GET') server.status = 'draft';
    const started = server.status !== null && server.status !== 'not_available';
    const current = started ? application() : null;
    return reply(method === 'GET' ? { application: current } : current);
  }
  if (path === '/owner/dashboard')
    return reply({ error: { code: 'SERVER_ERROR', message: 'Try later', fields: {} } }, 500);
  return reply({ items: [], total: 0, unread_count: 0 });
}

let shownPath = '';
function Probe() {
  const path = usePathname();
  React.useEffect(() => {
    shownPath = path;
  });
  return null;
}
const settle = () =>
  act(async () => {
    for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    // Expo Router's tabs finish a change of tab after an animation and a 32 ms timer.
    for (const ms of [20, 40]) await new Promise((resolve) => setTimeout(resolve, ms));
  });
const press = async (element: Parameters<typeof fireEvent.press>[0]) => {
  await fireEvent.press(element);
  await settle();
};

let client: QueryClient;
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
            <NotificationsProvider>
              <OwnerOnboardingGate>
                <Stack screenOptions={{ headerShown: false }} />
              </OwnerOnboardingGate>
            </NotificationsProvider>
          </AuthProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    );
  }
  const Page = (name: string) =>
    function NamedPage() {
      return <Text>{name}</Text>;
    };
  const context = getMockContext({
    _layout: Root,
    index: () => (
      <>
        <Text>Public home</Text>
        <HomeHero onOpenSearch={() => {}} />
        <BottomTabBar activeTab="explore" />
      </>
    ),
    search: Page('Public search'),
    'properties/[slug]': Page('Property details'),
    help: Page('Help page'),
    'legal/[id]': LegalScreen,
    'auth/login': Page('Sign in'),
    'auth/verify-email': Page('Verify email'),
    'tenant/_layout': TenantLayout,
    'tenant/index': Page('Tenant explore'),
    'tenant/saved': Page('Tenant saved'),
    'tenant/visits': Page('Tenant visits'),
    'tenant/notifications': Page('Tenant notifications'),
    'tenant/reports': Page('Tenant reports'),
    'tenant/profile': Page('Tenant profile'),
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
  });
  const ui = await render(<ExpoRoot context={context} location={initialUrl} />);
  await settle();
  return ui;
}

let back: Parameters<typeof BackHandler.addEventListener>[1][] = [];
beforeEach(() => {
  process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
  Object.assign(server, {
    role: 'owner',
    status: 'not_available',
    verified: true,
    reviewNotes: null,
    profileFails: false,
    holdProfile: null,
  });
  calls = [];
  back = [];
  clearWizardSessionStore();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30000, gcTime: Infinity } },
  });
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_, handler) => {
    back.push(handler);
    return { remove: () => void (back = back.filter((h) => h !== handler)) };
  });
});
afterEach(async () => {
  await settle();
  client.clear();
  jest.restoreAllMocks();
});
/** Android calls the newest handler first and stops at the first that returns true. */
const pressBack = async () => {
  await act(async () => {
    for (const handler of [...back].reverse())
      if (handler({} as Parameters<typeof handler>[0])) break;
  });
  await settle();
};

type Ui = Awaited<ReturnType<typeof open>>;
const go = async (path: string) => {
  await act(async () => router.push(path as never));
  await settle();
};
const tabs = (ui: Ui) => ui.queryAllByLabelText(/^Owner .* Tab$/).length;
const LOCKED = [null, 'not_available', 'draft', 'submitted', 'needs_info', 'rejected'] as const;
const LABELS = {
  not_available: 'Not started',
  draft: 'Draft',
  submitted: 'Submitted for review',
  needs_info: 'More information requested',
  rejected: 'Rejected',
};
const PATHS = [
  '/',
  '/search',
  '/help',
  '/properties/hill-view',
  '/tenant',
  '/owner',
  '/owner/account',
  '/owner/notifications',
  '/owner/reports',
  '/owner/properties',
  '/owner/properties/new',
  '/owner/visits',
  '/owner/availability',
];

function expectLocked(ui: Ui) {
  expect(shownPath).toBe('/owner/application');
  expect(ui.queryByTestId('owner-lock-cover')).toBeNull();
  expect(ui.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  expect(ui.getByRole('button', { name: 'Check approval status' })).toBeTruthy();
  expect(tabs(ui)).toBe(0);
  for (const name of ['Explore stays', 'Search stays'])
    expect(ui.queryByRole('button', { name })).toBeNull();
}

describe('an Owner who is not approved', () => {
  it.each(LOCKED)(
    'with status %s sees only the application, wherever they go',
    async (status) => {
      server.status = status;
      server.reviewNotes = 'Please upload a clearer bill.';
      const ui = await open('/owner');
      expectLocked(ui);
      expect(ui.getAllByText(LABELS[status ?? 'not_available']).length).toBeGreaterThan(0);
      if (status === 'needs_info' || status === 'rejected')
        expect(ui.getByText(/Please upload a clearer bill/)).toBeTruthy();
      for (const path of PATHS) {
        await go(path);
        expectLocked(ui);
        expect(router.canDismiss()).toBe(false);
      }
      expect(calls.filter((c) => /\/(visits|owner\/(properties|dashboard))/.test(c))).toEqual([]);
    },
    30_000,
  );

  it.each(PATHS)('is brought back from a cold start at %s', async (path) => {
    server.status = 'submitted';
    expectLocked(await open(path));
  });

  it('can read a policy and come back, and Android Back then leaves the app', async () => {
    server.status = 'submitted';
    const exit = jest.spyOn(BackHandler, 'exitApp').mockImplementation(() => true);
    const ui = await open('/owner/application');
    await press(ui.getByRole('link', { name: 'Terms of Use' }));
    expect(shownPath).toBe('/legal/terms');
    await act(async () => router.back());
    await settle();
    expectLocked(ui);
    await pressBack();
    expect(exit).toHaveBeenCalledTimes(1);
    expect(shownPath).toBe('/owner/application');
  });

  it('can sign out', async () => {
    const ui = await open('/owner');
    await press(ui.getByRole('button', { name: 'Sign out' }));
    expect(shownPath).toBe('/auth/login');
    expect(calls).toContain('POST /auth/logout');
    await go('/search');
    expect(shownPath).toBe('/search');
  });

  it('is let in by "Check approval status" once approved', async () => {
    server.status = 'submitted';
    const ui = await open('/owner');
    await press(ui.getByRole('button', { name: 'Check approval status' }));
    expect(ui.getByText(/Not approved yet/)).toBeTruthy();
    server.profileFails = true;
    await press(ui.getByRole('button', { name: 'Check approval status' }));
    expect(ui.getByText(/couldn’t check your status/)).toBeTruthy();
    expectLocked(ui);
    server.profileFails = false;
    server.status = 'approved';
    await press(ui.getByRole('button', { name: 'Check approval status' }));
    expect(ui.queryByRole('button', { name: 'Check approval status' })).toBeNull();
    expect(tabs(ui)).toBe(5);
    await go('/search');
    expect(shownPath).toBe('/search');
  });
});

describe('while approval is not known', () => {
  it('an approved Owner never sees the application', async () => {
    let release!: () => void;
    server.holdProfile = new Promise((resolve) => (release = resolve));
    server.status = 'approved';
    const ui = await open('/owner');
    expect(shownPath).toBe('/owner');
    expect(ui.getByLabelText('Checking your host approval')).toBeTruthy();
    await act(async () => release());
    await settle();
    expect(shownPath).toBe('/owner');
    expect(ui.queryByTestId('owner-lock-cover')).toBeNull();
    expect(calls).not.toContain('GET /owner/application');
  });

  it.each(['/', '/owner', '/owner/application'])(
    'a failed check at %s opens nothing and can be retried',
    async (path) => {
      server.status = 'draft';
      server.profileFails = true;
      const ui = await open(path);
      expect(shownPath).toBe(path);
      expect(ui.getByText(/couldn’t check your host approval/)).toBeTruthy();
      expect(ui.queryByText('Public home')).toBeNull();
      expect(ui.getAllByRole('button', { name: 'Sign out' })).toHaveLength(1);
      server.profileFails = false;
      await press(ui.getByRole('button', { name: /retry|try again/i }));
      expectLocked(ui);
    },
  );
});

it('leaves an approved Owner the whole app', async () => {
  server.status = 'approved';
  const ui = await open('/owner');
  expect(tabs(ui)).toBe(5);
  expect(calls).toContain('GET /owner/dashboard');
  for (const path of PATHS.filter((p) => p !== '/tenant')) {
    await go(path);
    expect(shownPath).toBe(path);
  }
});

it('sends an unverified Owner to email verification, not to the application', async () => {
  server.verified = false;
  await open('/owner');
  expect(shownPath).toBe('/auth/verify-email');
  expect(calls).not.toContain('GET /owner/application');
});

it('leaves a tenant alone, without asking about approval', async () => {
  server.role = 'tenant';
  const ui = await open('/');
  expect(ui.getByRole('tab', { name: 'Saved tab' })).toBeTruthy();
  for (const path of ['/search', '/tenant/saved', '/tenant/visits', '/tenant/profile']) {
    await go(path);
    expect(shownPath).toBe(path);
  }
  expect(calls).not.toContain('GET /users/me/profile');
});
