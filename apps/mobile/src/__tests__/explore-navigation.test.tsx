/**
 * Moving between Home, Explore and the other tabs. The whole app runs on its real routes, guards and
 * session store, as in the T-45 journeys; only the native modules and `fetch` are stand-ins.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { timeoutManager } from '@tanstack/react-query';
import '../test-support/query-notifications';
import { ExpoRoot, router } from 'expo-router';
import { getMockContext } from 'expo-router/testing-library';

// Closing the app leaves the query library's five-minute cache timers; they must not hold up Jest.
timeoutManager.setTimeoutProvider({
  setTimeout: (callback, delay) => {
    const timer = setTimeout(callback, delay);
    (timer as unknown as NodeJS.Timeout).unref();
    return timer;
  },
  clearTimeout: (timer) => clearTimeout(timer as never),
  setInterval: (callback, delay) => setInterval(callback, delay),
  clearInterval: (timer) => clearInterval(timer as never),
});

// Published as untransformed ES modules; expo-router only re-exports it, and no screen uses it.
jest.mock('standard-navigation', () => ({}));
jest.mock('@sentry/react-native', () => ({ init: jest.fn() }));
jest.mock('../components/LaunchIntroOverlay', () => ({
  LaunchIntroOverlay: () => null,
}));
jest.mock('../lib/config', () => ({
  ...jest.requireActual('../lib/config'),
  configuredApiBase: () => 'https://api.dormiostay.test/api/v1',
}));
jest.mock('expo/fetch', () => ({
  fetch: (url: string, init: RequestInit) => mockFetch(url, init),
}));
const mockKeychain = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  isAvailableAsync: async () => true,
  getItemAsync: async (key: string) => mockKeychain.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void mockKeychain.set(key, value),
  deleteItemAsync: async (key: string) => void mockKeychain.delete(key),
}));

const NOW = '2026-12-23T06:00:00.000000Z';
const PASSWORD = 'synthetic-only-Pass#1';
/** The shape of a real session credential: 43 URL-safe characters. */
const TOKEN = `synthetic${'1'.padStart(34, '0')}`;
const STUDENT = {
  id: '00000000-0000-4000-8000-000000000011',
  email: 'tenant-11@example.test',
  role: 'tenant',
  status: 'active',
  email_verified: true,
  created_at: NOW,
};
const card = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Hill View PG',
  slug: 'hill-view',
  category_id: '00000000-0000-4000-8000-000000000003',
  category_name: 'PG',
  gender_policy: 'coed',
  verification_status: 'verified',
  published_at: NOW,
  last_availability_update_at: NOW,
  updated_at: NOW,
  location: null,
  amenities: [],
  distance_km: null,
  distance_is_approximate: null,
  distance_label: null,
  starting_monthly_rent: 6500,
  matching_available_beds: 2,
  total_available_beds: 2,
  sharing_types: ['double'],
  cover_image: null,
};

const answers: Record<string, unknown> = {
  '/properties': { items: [card], total: 1, page: 1, page_size: 12 },
  '/property-categories': { items: [] },
  '/locations': { items: [] },
  '/institutions': { items: [] },
  '/amenities': { items: [] },
  '/homepage': { hero_title: 'Find a stay', hero_subtitle: 'Near campus', budget_threshold: 8000 },
};
const privateAnswers: Record<string, unknown> = {
  '/auth/me': { user: STUDENT, profile: null },
  '/users/me/profile': {
    account: { ...STUDENT, owner_application_status: null },
    profile: { full_name: 'Synthetic', phone: null, avatar_url: null, preferred_areas: [] },
  },
  '/visits': { items: [], total: 0 },
  '/saved': { items: [], total: 0, limit: 200 },
};
async function mockFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const path = new URL(url).pathname.replace('/api/v1', '');
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  if (path === '/auth/login') {
    const sent = JSON.parse(String(init.body)) as { email: string; password: string };
    return sent.email === STUDENT.email && sent.password === PASSWORD
      ? reply(200, { token: TOKEN, user: STUDENT })
      : reply(401, { error: { code: 'INVALID_CREDENTIALS', message: '', fields: {} } });
  }
  if (path in answers) return reply(200, answers[path]);
  const signedIn =
    new Headers(init.headers as Record<string, string>).get('Authorization') === `Bearer ${TOKEN}`;
  if (!signedIn) return reply(401, { error: { code: 'UNAUTHORIZED', message: '', fields: {} } });
  if (path.startsWith('/notifications'))
    return reply(200, { items: [], total: 0, unread_count: 0 });
  if (path in privateAnswers) return reply(200, privateAnswers[path]);
  return reply(404, { error: { code: 'NOT_FOUND', message: '', fields: {} } });
}

/** Lets answers arrive and the router's own short timers after a change of screen end. */
const settle = () =>
  act(async () => {
    for (const ms of [0, 0, 0, 20, 40]) await new Promise((resolve) => setTimeout(resolve, ms));
  });
async function open(path: string) {
  await render(<ExpoRoot context={getMockContext('./app')} location={path} />);
  await settle();
}
async function go(path: string) {
  await act(async () => router.navigate(path as never));
  await settle();
}
async function press(name: string | RegExp, role: 'button' | 'tab' = 'button') {
  await fireEvent.press((await screen.findAllByRole(role, { name })).at(-1)!);
  await settle();
}
async function signIn() {
  for (const [label, text] of [
    ['Email address', STUDENT.email],
    ['Password', PASSWORD],
  ] as const)
    await fireEvent.changeText((await screen.findAllByLabelText(label)).at(-1)!, text);
  await press(/^Sign in/);
}

beforeEach(() => {
  process.env.EXPO_ROUTER_IMPORT_MODE = 'sync';
  mockKeychain.clear();
});
afterEach(settle);

describe('Explore and the tab bar', () => {
  const tab = (name: RegExp) => screen.getAllByRole('tab', { name }).at(-1)!;
  const shown = () =>
    screen
      .getAllByRole('tab')
      .slice(-5)
      .map((one) => one.props.accessibilityLabel);

  it('lets a guest browse Explore, and asks for sign-in only for the private tabs', async () => {
    await open('/');
    await press('Explore Stays'); // leaves Welcome
    await press('Explore tab', 'tab');
    expect(router.canGoBack()).toBe(true);
    expect(screen.getByLabelText('Search areas and campuses')).toBeTruthy();
    expect(await screen.findByText('1 stay')).toBeTruthy();
    expect(tab(/^Explore/)).toBeSelected();
    expect(screen.queryByLabelText(/^(Go )?back/i)).toBeNull();

    for (const name of ['Saved tab', 'Visits tab', 'Alerts tab']) {
      await press(name, 'tab');
      expect(screen.getByLabelText('Email address')).toBeTruthy();
      await act(async () => router.back());
      await settle();
      expect(tab(/^Explore/)).toBeSelected();
    }
    await press('Home tab', 'tab');
    expect(screen.getByText('Hello there')).toBeTruthy();
    expect(screen.queryByLabelText('Search areas and campuses')).toBeNull();
  });

  it('keeps a student’s Explore filters between tabs, and opens Profile from Home', async () => {
    await open('/auth/login');
    await signIn();
    await go('/tenant');
    expect(shown()).toEqual([
      'Tenant Home Tab',
      'Tenant Explore Tab',
      'Tenant Saved Tab',
      'Tenant Visits Tab',
      'Tenant Alerts Tab',
    ]);
    await press('View all stays');
    expect(tab(/Explore/)).toBeSelected();
    await press('Filter: Girls');
    expect(screen.getByRole('button', { name: 'Filters, 1 active' })).toBeTruthy();
    await press('Tenant Saved Tab', 'tab');
    expect(tab(/Saved/)).toBeSelected();
    await press('Tenant Explore Tab', 'tab');
    expect(screen.getByRole('button', { name: 'Filters, 1 active' })).toBeTruthy();

    // A new way in replaces the earlier filters.
    await press('Tenant Home Tab', 'tab');
    await press('Browse stays in Majitar, near SMIT');
    expect(screen.getByRole('button', { name: 'Filters' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Area: Majitar · Sikkim' })).toBeTruthy();

    await press('Tenant Home Tab', 'tab');
    await press('Your profile');
    expect(screen.getByRole('header', { name: 'Profile' })).toBeTruthy();
    expect(screen.queryByRole('tab')).toBeNull();
    await press('Back to Home');
    expect(tab(/Home/)).toBeSelected();
    expect(screen.queryByRole('header', { name: 'Profile' })).toBeNull();
  });

  it('opens a search link for a signed-in student without stacking copies of the tabs', async () => {
    await open('/auth/login');
    await signIn();
    await go('/tenant');
    await go('/search?location_query=Tadong&verified_only=true');
    expect(screen.getByRole('button', { name: 'Area: Tadong · Sikkim' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filters, 1 active' })).toBeTruthy();
    await press('Saved tab', 'tab');
    expect(shown()).toHaveLength(5);
    expect(tab(/^Tenant Saved/)).toBeSelected();
    expect(screen.queryByRole('tab', { name: 'Saved tab' })).toBeNull();
  });
});
