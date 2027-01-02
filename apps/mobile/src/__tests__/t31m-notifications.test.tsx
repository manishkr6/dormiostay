import React from 'react';
import { Text, AppState, type AppStateStatus } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError, createApiClient } from '../lib/api-client';
import {
  getUnreadCountApi,
  listNotificationsApi,
  mapNotificationLinkForRole,
  markAllNotificationsReadApi,
  markNotificationReadApi,
  sanitizeNotificationLink,
  type NotificationItem,
} from '../lib/notifications-api';
import {
  NOTIFICATION_POLL_INTERVAL_MS,
  NotificationsProvider,
  useNotifications,
} from '../providers/notifications-context';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockRedirect = jest.fn();
const mockNavigationAddListener = jest.fn(() => jest.fn());
let mockPathname = '/tenant/notifications';

let mockTabBar: ((props: unknown) => React.ReactElement | null) | undefined;
const capturedTabScreens: Record<string, Record<string, unknown>> = {};

jest.mock('expo-router', () => {
  const TabsComp = ({ children, tabBar }: { children: React.ReactNode; tabBar?: unknown }) => {
    mockTabBar = tabBar as typeof mockTabBar;
    return children;
  };
  TabsComp.Screen = (props: { name: string; options?: Record<string, unknown> }) => {
    capturedTabScreens[props.name] = props.options ?? {};
    return null;
  };
  return {
    useRouter: () => ({
      push: mockPush,
      replace: mockReplace,
      back: jest.fn(),
      canGoBack: () => true,
    }),
    usePathname: () => mockPathname,
    useNavigation: () => ({
      addListener: mockNavigationAddListener,
    }),
    useFocusEffect: () => undefined,
    Redirect: ({ href }: { href: unknown }) => {
      mockRedirect(href);
      return null;
    },
    Tabs: TabsComp,
  };
});

const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

interface MockAuthState {
  status: 'loading' | 'authenticated' | 'guest';
  sessionGeneration: number;
  user: {
    id: string;
    role: 'tenant' | 'owner' | 'admin';
    status: string;
    email_verified: boolean;
  } | null;
  credentialForUser: (id: string) => string;
}

let mockAuthState: MockAuthState = {
  status: 'guest',
  sessionGeneration: 1,
  user: null,
  credentialForUser: (id: string) => `bearer-${id}`,
};

jest.mock('../providers/auth-context', () => ({
  useAuth: () => mockAuthState,
  useOptionalAuth: () => mockAuthState,
}));

jest.mock('../providers/session-context', () => ({
  useSession: () => ({
    isGuest: mockAuthState.status !== 'authenticated',
    isAuthenticated: mockAuthState.status === 'authenticated',
    user: null,
    intendedDestination: null,
    setIntendedDestination: jest.fn(),
    logout: jest.fn(),
    hasSeenWelcome: true,
    isWelcomeReady: true,
    setHasSeenWelcome: jest.fn(),
  }),
}));

const mockOwnerAccessState = {
  approved: true,
  canRead: true,
  authActive: true,
  refused: false,
  session: {
    refusedMessage: null,
    refusedCode: null,
    accessCheckPending: false,
  },
  retryAccess: jest.fn(),
  profileQuery: {
    data: { application: { status: 'pending_review' }, profile: { full_name: 'Test Owner' } },
    isError: false,
    isFetching: false,
    error: null,
    refetch: jest.fn(async () => undefined),
  },
};

const mockOwnerDashboardState: {
  data: unknown;
  isError: boolean;
  error: Error | null;
  refetch: jest.Mock;
} = {
  data: {
    listing_counts: {
      total: 1,
      approved: 1,
      pending_review: 0,
      changes_requested: 0,
      draft: 0,
      rejected: 0,
      suspended: 0,
      archived: 0,
    },
    pending_visit_requests_count: 1,
    stale_threshold_days: 7,
    needs_attention: {
      changes_requested: [],
      stale_availability: [],
      pending_visits: [],
    },
  },
  isError: false,
  error: null,
  refetch: jest.fn(async () => undefined),
};

let mockUseRealOwnerAccess = false;
jest.mock('../hooks/use-owner-access', () => ({
  useOwnerAccess: () =>
    mockUseRealOwnerAccess
      ? jest.requireActual('../hooks/use-owner-access').useOwnerAccess()
      : mockOwnerAccessState,
  useOwnerDashboard: () => mockOwnerDashboardState,
  useOwnerAnalytics: () => ({
    data: null,
    isLoading: false,
    isError: false,
    error: null,
    refetch: jest.fn(async () => undefined),
  }),
}));

import TenantLayout from '../../app/tenant/_layout';
import TenantNotificationsScreen from '../../app/tenant/notifications';
import OwnerAccountScreen from '../../app/owner/account';
import OwnerNotificationsScreen from '../../app/owner/notifications';
import OwnerOverviewScreen from '../../app/owner/index';
import OwnerLayout from '../../app/owner/_layout';
import { tokens as t } from '../theme';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';
const PROP_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function makeNotification(overrides: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: UUID_1,
    type: 'visit_accepted',
    title: 'Visit request accepted',
    body: 'The owner accepted your visit request.',
    link: '/tenant/visits',
    property_id: PROP_UUID,
    property_name: 'Kanchenjunga Residency',
    read_at: null,
    created_at: '2026-12-22T06:00:00Z',
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const page = { items: [makeNotification()], total: 1, unread_count: 1 };
type Inbox = ReturnType<typeof useNotifications>;
const latest = () => history[history.length - 1]!;
const history: Inbox[] = [];
function ContextProbe() {
  const current = useNotifications();
  React.useLayoutEffect(() => {
    history.push(current);
  });
  return <Text testID="unread-count">{String(current.unreadCount)}</Text>;
}

function asTenant() {
  mockAuthState = {
    ...mockAuthState,
    status: 'authenticated',
    user: { id: 'tenant-a', role: 'tenant', status: 'active', email_verified: true },
  };
}

async function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  return await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <QueryClientProvider client={queryClient}>
        <NotificationsProvider>{ui}</NotificationsProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
}

describe('T-31M Native notification inbox', () => {
  let appStateListener: ((state: AppStateStatus) => void) | null = null;
  let onlineSpy: jest.SpyInstance;
  let appStateSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockApiClient.mockReset();
    history.length = 0;
    Object.keys(capturedTabScreens).forEach((k) => delete capturedTabScreens[k]);
    mockPathname = '/tenant/notifications';
    mockUseRealOwnerAccess = false;
    mockOwnerAccessState.approved = true;
    mockOwnerAccessState.canRead = true;
    mockOwnerDashboardState.isError = false;
    mockOwnerDashboardState.error = null;
    mockOwnerDashboardState.data = {
      listing_counts: {
        total: 1,
        approved: 1,
        pending_review: 0,
        changes_requested: 0,
        draft: 0,
        rejected: 0,
        suspended: 0,
        archived: 0,
      },
      pending_visit_requests_count: 1,
      stale_threshold_days: 7,
      needs_attention: {
        changes_requested: [],
        stale_availability: [],
        pending_visits: [],
      },
    };
    mockAuthState = {
      status: 'guest',
      sessionGeneration: 1,
      user: null,
      credentialForUser: (id: string) => `bearer-${id}`,
    };
    onlineSpy = jest.spyOn(onlineManager, 'isOnline').mockReturnValue(true);
    appStateListener = null;
    appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      appStateListener = listener;
      return { remove: jest.fn() };
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    onlineSpy.mockRestore();
    appStateSpy.mockRestore();
  });

  it('sends both native and Bearer headers through the real API client to fetch', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => page } as Response);
    try {
      mockApiClient.mockImplementationOnce(
        createApiClient('https://example.test/api/v1', { fetch: global.fetch }),
      );
      await listNotificationsApi('test-token');
      expect(fetchSpy).toHaveBeenCalledWith(
        'https://example.test/api/v1/notifications',
        expect.objectContaining({
          headers: expect.objectContaining({
            'X-Client-Type': 'native',
            Authorization: 'Bearer test-token',
          }),
        }),
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it.each([
    '2026-02-30T12:00:00Z',
    '2025-02-29T00:00:00Z',
    '2026-04-31T10:00:00Z',
    '2026-13-01T00:00:00Z',
    '2026-01-01T24:00:00Z',
    '2026-01-01T00:60:00Z',
    '2026-01-01T00:00:60Z',
    '2026-01-01T00:00:00+25:00',
    '2026-01-01T00:00:00+05:60',
  ])('rejects invalid notification timestamp %s', async (created_at) => {
    mockApiClient.mockResolvedValueOnce({ ...page, items: [makeNotification({ created_at })] });
    await expect(listNotificationsApi('test')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it.each([
    '2024-02-29T12:00:00Z',
    '2026-01-01T12:00:00+05:30',
    '2026-01-01T12:00:00.123456-04:00',
  ])('accepts valid notification timestamp %s', async (created_at) => {
    const data = { ...page, items: [makeNotification({ created_at })] };
    mockApiClient.mockResolvedValueOnce(data);
    await expect(listNotificationsApi('test')).resolves.toEqual(data);
  });

  it('accepts a notification that has no property', async () => {
    const data = {
      ...page,
      items: [makeNotification({ property_id: null, property_name: null, link: null })],
    };
    mockApiClient.mockResolvedValueOnce(data);
    await expect(listNotificationsApi('test')).resolves.toEqual(data);
  });

  it('validates strict UUIDs, ISO datetimes, X-Client-Type header, and rejects malformed payloads', async () => {
    mockApiClient.mockResolvedValueOnce({
      items: [makeNotification({ property_name: null })],
      total: 1,
      unread_count: 1,
    });
    const valid = await listNotificationsApi('bearer-1', { limit: 20, offset: 0 });
    expect(valid.items).toHaveLength(1);
    expect(valid.items[0]?.property_name).toBeNull();
    expect(mockApiClient).toHaveBeenCalledWith(
      '/notifications?limit=20&offset=0',
      expect.objectContaining({
        bearer: 'bearer-1',
        headers: { 'X-Client-Type': 'native' },
      }),
    );

    // Malformed UUIDs rejected
    mockApiClient.mockResolvedValueOnce({
      items: [makeNotification({ id: 'not-a-uuid' })],
      total: 1,
      unread_count: 1,
    });
    await expect(listNotificationsApi('bearer-1')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    mockApiClient.mockResolvedValueOnce({
      items: [makeNotification({ property_id: 'invalid-property' })],
      total: 1,
      unread_count: 1,
    });
    await expect(listNotificationsApi('bearer-1')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    // Malformed ISO datetimes rejected
    mockApiClient.mockResolvedValueOnce({
      items: [makeNotification({ created_at: 'invalid-date' })],
      total: 1,
      unread_count: 1,
    });
    await expect(listNotificationsApi('bearer-1')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    mockApiClient.mockResolvedValueOnce({
      items: [makeNotification({ read_at: 'not-a-date' })],
      total: 1,
      unread_count: 1,
    });
    await expect(listNotificationsApi('bearer-1')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    // Non-integer unread_count rejected
    mockApiClient.mockResolvedValueOnce({ items: [], total: 0, unread_count: 1.5 });
    await expect(listNotificationsApi('bearer-1')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    // Duplicate IDs rejected
    mockApiClient.mockResolvedValueOnce({
      items: [makeNotification({ id: UUID_1 }), makeNotification({ id: UUID_1 })],
      total: 2,
      unread_count: 2,
    });
    await expect(listNotificationsApi('bearer-1')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    // Unread-count endpoint validation
    mockApiClient.mockResolvedValueOnce({ unread_count: 4 });
    await expect(getUnreadCountApi('bearer-1')).resolves.toEqual({ unread_count: 4 });
    mockApiClient.mockResolvedValueOnce({ unread_count: -1 });
    await expect(getUnreadCountApi('bearer-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    mockApiClient.mockResolvedValue(undefined);
    await markNotificationReadApi('bearer-1', UUID_1);
    expect(mockApiClient).toHaveBeenCalledWith(`/notifications/${UUID_1}/read`, {
      bearer: 'bearer-1',
      headers: { 'X-Client-Type': 'native' },
      method: 'POST',
    });
    await markAllNotificationsReadApi('bearer-1');
    expect(mockApiClient).toHaveBeenCalledWith('/notifications/read-all', {
      bearer: 'bearer-1',
      headers: { 'X-Client-Type': 'native' },
      method: 'POST',
    });
  });

  it('sanitizes relative links strictly and maps role-aware native destinations', () => {
    expect(sanitizeNotificationLink('/tenant/visits')).toBe('/tenant/visits');
    expect(sanitizeNotificationLink('//evil.example/path')).toBeNull();
    expect(sanitizeNotificationLink('https://dormiostay.com/tenant/visits')).toBeNull();
    expect(sanitizeNotificationLink('javascript:alert(1)')).toBeNull();
    expect(sanitizeNotificationLink('/tenant\\visits')).toBeNull();
    expect(sanitizeNotificationLink('/tenant/visits\r\n')).toBeNull();

    expect(mapNotificationLinkForRole('/tenant/visits', 'tenant')).toBe('/tenant/visits');
    expect(mapNotificationLinkForRole('/owner/visits', 'owner')).toBe('/owner/visits');
    expect(mapNotificationLinkForRole('/owner/properties', 'owner')).toBe('/owner/properties');
    expect(mapNotificationLinkForRole('/owner/application', 'owner')).toBe('/owner/application');
    expect(mapNotificationLinkForRole('/property/green-stay?tab=info', 'tenant')).toBe(
      '/properties/green-stay',
    );
    expect(mapNotificationLinkForRole('/properties/green-stay', 'owner')).toBe(
      '/properties/green-stay',
    );

    expect(mapNotificationLinkForRole('/tenant/reports', 'tenant')).toBe('/tenant/reports');
    expect(mapNotificationLinkForRole('/owner/reports', 'owner')).toBe('/owner/reports');
    expect(mapNotificationLinkForRole('/owner/reports', 'tenant')).toBeNull();
    expect(mapNotificationLinkForRole('/tenant/reports', 'owner')).toBeNull();

    expect(mapNotificationLinkForRole('/owner/visits', 'tenant')).toBeNull();
    expect(mapNotificationLinkForRole('/tenant/visits', 'owner')).toBeNull();
    expect(mapNotificationLinkForRole('/admin/email-status', 'owner')).toBeNull();
    expect(mapNotificationLinkForRole('/unknown/route', 'tenant')).toBeNull();
  });

  it('fires zero requests for guests and admins', async () => {
    mockAuthState = {
      status: 'guest',
      sessionGeneration: 1,
      user: null,
      credentialForUser: (id) => `bearer-${id}`,
    };
    const guestView = await renderWithProviders(<TenantNotificationsScreen />);
    expect(guestView.getByText('Sign In to View Alerts')).toBeTruthy();
    expect(mockApiClient).not.toHaveBeenCalled();
    await guestView.unmount();

    mockAuthState = {
      status: 'authenticated',
      sessionGeneration: 2,
      user: { id: 'admin-1', role: 'admin', status: 'active', email_verified: true },
      credentialForUser: (id) => `bearer-${id}`,
    };
    const adminView = await renderWithProviders(<TenantNotificationsScreen />);
    expect(mockApiClient).not.toHaveBeenCalled();
    await adminView.unmount();
  });

  it('allows unverified active tenants on /tenant/notifications and toggles Tenant tab badge for unknown, positive and zero counts', async () => {
    mockAuthState = {
      status: 'authenticated',
      sessionGeneration: 1,
      user: { id: 'tenant-1', role: 'tenant', status: 'active', email_verified: false },
      credentialForUser: (id) => `bearer-${id}`,
    };
    const initial = deferred<unknown>();
    mockApiClient.mockReturnValueOnce(initial.promise);
    const view = await renderWithProviders(
      <>
        <TenantLayout />
        <ContextProbe />
      </>,
    );
    expect(latest().isLoading).toBe(true);
    expect(latest().unreadCount).toBeNull();
    expect(capturedTabScreens.notifications?.tabBarBadge).toBeUndefined();
    await act(async () =>
      initial.resolve({
        items: [
          makeNotification(),
          makeNotification({ id: UUID_2 }),
          makeNotification({ id: UUID_3 }),
        ],
        total: 3,
        unread_count: 3,
      }),
    );
    await waitFor(() => {
      expect(capturedTabScreens.notifications?.tabBarBadge).toBe(3);
    });
    expect(capturedTabScreens.notifications?.tabBarAccessibilityLabel).toBe(
      'Tenant Alerts Tab, 3 unread',
    );
    expect(mockRedirect).not.toHaveBeenCalled();
    await view.unmount();

    // Direct 0-count badge hidden assertion
    Object.keys(capturedTabScreens).forEach((k) => delete capturedTabScreens[k]);
    mockApiClient.mockResolvedValueOnce({
      items: [],
      total: 0,
      unread_count: 0,
    });
    const zeroView = await renderWithProviders(
      <>
        <TenantLayout />
        <ContextProbe />
      </>,
    );
    await waitFor(() => expect(latest().unreadCount).toBe(0));
    expect(capturedTabScreens.notifications?.tabBarBadge).toBeUndefined();
    expect(capturedTabScreens.notifications?.tabBarAccessibilityLabel).toBe('Tenant Alerts Tab');
    await zeroView.unmount();

    // The signed-in tab bar: five tabs, the unread dot, and navigation that a screen may veto.
    const names = ['index', 'explore', 'saved', 'visits', 'notifications', 'reports', 'profile'];
    const emit = jest.fn(() => ({ defaultPrevented: false }));
    const navigate = jest.fn();
    const bar = (active: string) =>
      mockTabBar!({
        state: { index: names.indexOf(active), routes: names.map((name) => ({ key: name, name })) },
        descriptors: Object.fromEntries(
          names.map((name) => [
            name,
            { options: { tabBarBadge: name === 'notifications' ? 3 : undefined } },
          ]),
        ),
        navigation: { emit, navigate },
      });
    const tabs = await renderWithProviders(bar('index')!);
    expect(tabs.getAllByRole('tab').map((tab) => tab.props.accessibilityLabel)).toEqual([
      'Home',
      'Explore',
      'Saved',
      'Visits',
      'Alerts',
    ]);
    expect(tabs.getByTestId('tab-dot-notifications')).toBeTruthy();
    await fireEvent.press(tabs.getByRole('tab', { name: 'Home', selected: true }));
    expect(navigate).not.toHaveBeenCalled();
    await fireEvent.press(tabs.getByRole('tab', { name: 'Visits' }));
    expect(navigate).toHaveBeenCalledWith('visits', undefined);
    emit.mockReturnValueOnce({ defaultPrevented: true });
    await fireEvent.press(tabs.getByRole('tab', { name: 'Saved' }));
    expect(navigate).toHaveBeenCalledTimes(1);
    await tabs.unmount();
    // Profile brings its own bar.
    expect(bar('profile')).toBeNull();
  });

  it('exposes Owner Notifications on Overview (including unapproved/error) & Account with honest unavailable copy', async () => {
    mockAuthState = {
      status: 'authenticated',
      sessionGeneration: 1,
      user: { id: 'owner-1', role: 'owner', status: 'active', email_verified: true },
      credentialForUser: (id) => `bearer-${id}`,
    };

    // Unapproved owner still sees Notifications shortcut, and unavailable count does NOT claim "No unread notifications right now."
    mockOwnerAccessState.approved = false;
    const ownerGet = deferred<unknown>();
    mockApiClient.mockReturnValueOnce(ownerGet.promise);
    const unapprovedView = await renderWithProviders(<OwnerOverviewScreen />);
    expect(unapprovedView.getByText('Checking for unread notifications…')).toBeTruthy();
    expect(unapprovedView.getByText('—')).toBeTruthy();
    await act(async () =>
      ownerGet.reject(new ApiError('SERVER_ERROR', 'Service unavailable', 503)),
    );
    expect(unapprovedView.getByText('—')).toBeTruthy();
    await waitFor(() =>
      expect(unapprovedView.getByText('Notifications could not be loaded right now.')).toBeTruthy(),
    );
    expect(unapprovedView.queryByText('No unread notifications right now.')).toBeNull();
    expect(unapprovedView.getByRole('button', { name: 'Notifications' })).toBeTruthy();
    await fireEvent.press(unapprovedView.getByRole('button', { name: 'Notifications' }));
    expect(mockPush).toHaveBeenCalledWith('/owner/notifications');
    await unapprovedView.unmount();

    // Approved owner with dashboard error still sees Notifications shortcut
    mockOwnerAccessState.approved = true;
    mockOwnerDashboardState.data = null;
    mockOwnerDashboardState.isError = true;
    mockOwnerDashboardState.error = new Error('Dashboard failed');
    mockApiClient.mockResolvedValueOnce({
      items: [
        makeNotification({ id: UUID_1, link: '/owner/visits', read_at: null }),
        makeNotification({
          id: UUID_2,
          link: '/owner/properties',
          read_at: '2026-12-22T05:00:00Z',
        }),
      ],
      total: 2,
      unread_count: 1,
    });
    const errorDashView = await renderWithProviders(<OwnerOverviewScreen />);
    await waitFor(() => expect(errorDashView.getByText('Notifications (1)')).toBeTruthy());
    await errorDashView.unmount();

    // OwnerAccountScreen with 0 unread
    mockApiClient.mockResolvedValueOnce({ items: [], total: 0, unread_count: 0 });
    const accountView = await renderWithProviders(<OwnerAccountScreen />);
    await waitFor(() => expect(accountView.getByText('Notifications')).toBeTruthy());
    expect(accountView.queryByText('Notifications (0)')).toBeNull();
    await accountView.unmount();

    // OwnerLayout allowlists /owner/notifications
    mockPathname = '/owner/notifications';
    mockApiClient.mockResolvedValueOnce({ items: [], total: 0, unread_count: 0 });
    const layoutView = await renderWithProviders(<OwnerLayout />);
    await waitFor(() => expect(capturedTabScreens.notifications?.href).toBeNull());
    expect(mockRedirect).not.toHaveBeenCalled();
    await layoutView.unmount();
  });

  it('shows the Notifications shortcut to an Owner whose application needs info', async () => {
    const ownerId = '44444444-4444-4444-8444-444444444444';
    mockUseRealOwnerAccess = true;
    mockAuthState = {
      ...mockAuthState,
      status: 'authenticated',
      user: { id: ownerId, role: 'owner', status: 'active', email_verified: true },
    };
    const profile = deferred<unknown>();
    mockApiClient.mockImplementation((path: string) =>
      path.startsWith('/notifications?') ? Promise.resolve(page) : profile.promise,
    );
    const view = await renderWithProviders(<OwnerOverviewScreen />);
    expect(view.getByText('Checking owner approval')).toBeTruthy();
    await act(async () =>
      profile.resolve({
        account: {
          id: ownerId,
          email: 'owner@example.test',
          role: 'owner',
          status: 'active',
          email_verified: true,
          created_at: '2026-12-01T06:00:00Z',
          owner_application_status: 'needs_info',
        },
        profile: {
          full_name: 'Test Owner',
          phone: null,
          avatar_url: null,
          gender: null,
          preferred_budget_min: null,
          preferred_budget_max: null,
          preferred_areas: [],
          institution_id: null,
        },
      }),
    );
    await waitFor(() => expect(view.getByText('Owner approval required')).toBeTruthy());
    expect(view.getByRole('button', { name: 'Open Owner application' })).toBeTruthy();
    await fireEvent.press(view.getByRole('button', { name: 'Notifications (1)' }));
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/owner/notifications');
    await fireEvent.press(view.getByRole('button', { name: 'My reports' }));
    expect(mockPush).toHaveBeenLastCalledWith('/owner/reports');
    await view.unmount();
  });

  it('supports All/Unread filters, first-50 cap caption, bulk read badge and button updates, and hidden-listing generic copy', async () => {
    mockAuthState = {
      status: 'authenticated',
      sessionGeneration: 1,
      user: { id: 'tenant-1', role: 'tenant', status: 'active', email_verified: true },
      credentialForUser: (id) => `bearer-${id}`,
    };

    const hiddenItem = makeNotification({
      id: UUID_1,
      title: 'Visit update',
      body: 'Your visit request was updated.',
      property_id: PROP_UUID,
      property_name: null,
      link: '/tenant/visits',
      read_at: null,
    });
    const secondUnread = makeNotification({
      id: UUID_2,
      title: 'Second unread',
      body: 'Another update.',
      property_name: 'Visible Stay',
      link: '/unknown/not-allowed',
      read_at: null,
    });
    const readItem = makeNotification({
      id: UUID_3,
      title: 'Earlier update',
      body: 'Previous update.',
      property_name: 'Old Stay',
      link: '/tenant/saved',
      read_at: '2026-12-22T04:00:00Z',
    });

    const extra = Array.from({ length: 48 }, (_, i) =>
      makeNotification({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-' + String(i).padStart(12, '0'),
        title: 'Extra ' + i,
        link: null,
        property_name: null,
      }),
    );
    mockApiClient.mockImplementation(async (path: string) => {
      if (path.startsWith('/notifications?unread_only=true')) {
        return { items: [hiddenItem, secondUnread, ...extra], total: 52, unread_count: 52 };
      }
      if (path.startsWith('/notifications?')) {
        return {
          items: [hiddenItem, secondUnread, readItem, ...extra.slice(0, 47)],
          total: 60,
          unread_count: 52,
        };
      }
      if (path.endsWith('/read') || path === '/notifications/read-all') {
        return undefined;
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    const view = await renderWithProviders(
      <>
        <TenantLayout />
        <TenantNotificationsScreen />
        <ContextProbe />
      </>,
    );
    await waitFor(() => expect(view.getByText('Visit update')).toBeTruthy());
    expect(view.getByText('Showing latest 50 of 60 notifications')).toBeTruthy();
    expect(view.getByText('Your visit request was updated.')).toBeTruthy();
    expect(view.getByText('Visible Stay')).toBeTruthy();
    // /tenant/visits and /tenant/saved map to destination-specific labels; /unknown/not-allowed does not
    expect(view.getByText('View visit')).toBeTruthy();
    expect(view.getByText('View saved')).toBeTruthy();
    expect(view.queryByText('Open')).toBeNull();

    // Filter to Unread
    await fireEvent.press(view.getByRole('tab', { name: 'Unread' }));
    await waitFor(() => expect(view.queryByText('Earlier update')).toBeNull());

    expect(view.getByText('Showing latest 50 of 52 notifications')).toBeTruthy();
    expect(capturedTabScreens.notifications?.tabBarBadge).toBe(52);
    expect(view.getByRole('button', { name: 'Mark all as read' })).toBeEnabled();
    await fireEvent.press(view.getByText('Mark all as read'));
    await waitFor(() => expect(view.getByText('No unread notifications')).toBeTruthy());
    expect(view.getByRole('button', { name: 'Mark all as read' })).toBeDisabled();
    expect(view.getByTestId('unread-count')).toHaveTextContent('0');
    expect(capturedTabScreens.notifications?.tabBarBadge).toBeUndefined();
    expect(latest().total).toBe(0);
    await view.unmount();
  });

  it.each(['tenant', 'owner'] as const)(
    'accents only unread notifications for %s',
    async (role) => {
      asTenant();
      mockAuthState.user = { ...mockAuthState.user!, role };
      mockApiClient.mockResolvedValue({
        items: [
          makeNotification(),
          makeNotification({ id: UUID_2, title: 'Older', read_at: '2026-12-22T07:00:00Z' }),
        ],
        total: 2,
        unread_count: 1,
      });
      const view = await renderWithProviders(
        role === 'tenant' ? <TenantNotificationsScreen /> : <OwnerNotificationsScreen />,
      );
      expect(await view.findByText('Older')).toBeTruthy();
      expect(view.queryAllByTestId('unread-accent')).toHaveLength(1);
      expect(view.getByText('Older')).toHaveStyle({ color: t.colors.navy });
      expect(view.getByRole('tab', { name: 'All' })).toBeSelected();
      expect(view.queryByText('✓ All')).toBeNull();
      await view.unmount();
    },
  );

  it('prevents double-decrement on duplicate markRead calls and blocks stale pre-mutation GETs for markRead and markAllRead', async () => {
    mockAuthState = {
      status: 'authenticated',
      sessionGeneration: 1,
      user: { id: 'tenant-1', role: 'tenant', status: 'active', email_verified: true },
      credentialForUser: (id) => `bearer-${id}`,
    };

    let resolveStaleGet!: (val: unknown) => void;
    let resolveMarkOne!: () => void;
    let resolveMarkAll!: () => void;
    let getCount = 0;

    mockApiClient.mockImplementation((path: string) => {
      if (path.startsWith('/notifications?')) {
        getCount += 1;
        if (getCount === 1) {
          return Promise.resolve({
            items: [
              makeNotification({ id: UUID_1, read_at: null }),
              makeNotification({ id: UUID_2, title: 'Second', read_at: null }),
            ],
            total: 2,
            unread_count: 2,
          });
        }
        return new Promise((resolve) => {
          resolveStaleGet = resolve;
        });
      }
      if (path === `/notifications/${UUID_1}/read`) {
        return new Promise<void>((resolve) => {
          resolveMarkOne = resolve;
        });
      }
      if (path === '/notifications/read-all') {
        return new Promise<void>((resolve) => {
          resolveMarkAll = resolve;
        });
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    const view = await renderWithProviders(<ContextProbe />);
    await waitFor(() => expect(latest().unreadCount).toBe(2));

    // Start overlapping GET #2, then start markRead(UUID_1) while GET #2 is still in flight
    await act(async () => {
      void latest().refresh();
    });
    let markOnePromise!: Promise<boolean>;
    await act(async () => {
      markOnePromise = latest().markRead(UUID_1);
    });
    await act(async () => {
      resolveMarkOne();
      await markOnePromise;
    });
    expect(latest().unreadCount).toBe(1);

    // Pre-mutation GET #2 resolves late with stale unread_count: 2 -> must be ignored
    await act(async () => {
      resolveStaleGet({
        items: [
          makeNotification({ id: UUID_1, read_at: null }),
          makeNotification({ id: UUID_2, title: 'Second', read_at: null }),
        ],
        total: 2,
        unread_count: 2,
      });
    });
    expect(latest().unreadCount).toBe(1);

    // Duplicate markRead(UUID_1) must NOT double-decrement unreadCount
    await act(async () => {
      const p = latest().markRead(UUID_1);
      resolveMarkOne();
      await p;
    });
    expect(latest().unreadCount).toBe(1);

    // Start overlapping GET #3, then start markAllRead() while GET #3 is still in flight
    await act(async () => {
      void latest().refresh();
    });
    let markAllPromise!: Promise<boolean>;
    await act(async () => {
      markAllPromise = latest().markAllRead();
    });
    await act(async () => {
      resolveMarkAll();
      await markAllPromise;
    });
    expect(latest().unreadCount).toBe(0);

    // Stale GET #3 resolves late with unread_count: 1 -> must NOT overwrite read-all 0
    await act(async () => {
      resolveStaleGet({
        items: [makeNotification({ id: UUID_2, title: 'Second', read_at: null })],
        total: 2,
        unread_count: 1,
      });
    });
    expect(latest().unreadCount).toBe(0);

    await view.unmount();
  });

  it('does not fake read state on failure and retries cleanly when offline error resolves', async () => {
    mockAuthState = {
      status: 'authenticated',
      sessionGeneration: 1,
      user: { id: 'tenant-1', role: 'tenant', status: 'active', email_verified: true },
      credentialForUser: (id) => `bearer-${id}`,
    };

    onlineSpy.mockReturnValue(false);
    const offlineView = await renderWithProviders(<TenantNotificationsScreen />);
    await waitFor(() =>
      expect(
        offlineView.getByText('You appear to be offline. Connect to the internet and try again.'),
      ).toBeTruthy(),
    );

    onlineSpy.mockReturnValue(true);
    mockApiClient.mockResolvedValueOnce({
      items: [makeNotification({ id: UUID_1 })],
      total: 1,
      unread_count: 1,
    });
    await fireEvent.press(offlineView.getByText('Try again'));
    await waitFor(() => expect(offlineView.getByText('Visit request accepted')).toBeTruthy());

    mockApiClient.mockRejectedValueOnce(
      new ApiError('SERVER_ERROR', 'Could not update notification.', 500),
    );
    await fireEvent.press(offlineView.getByLabelText('Mark Visit request accepted as read'));
    await waitFor(() =>
      expect(offlineView.getByText('Could not update notification.')).toBeTruthy(),
    );
    expect(offlineView.getByLabelText('Mark Visit request accepted as read')).toBeTruthy();

    mockApiClient.mockRejectedValueOnce(new ApiError('SERVER_ERROR', 'Bulk update failed.', 500));
    await fireEvent.press(offlineView.getByText('Mark all as read'));
    await waitFor(() => expect(offlineView.getByText('Bulk update failed.')).toBeTruthy());
    expect(offlineView.getByLabelText('Mark Visit request accepted as read')).toBeTruthy();
    await offlineView.unmount();
  });

  it('hides All rows and total during a pending and failed Unread fetch but retains the badge', async () => {
    asTenant();
    const get = deferred<unknown>();
    mockApiClient
      .mockResolvedValueOnce({
        ...page,
        items: [
          makeNotification(),
          makeNotification({ id: UUID_2, title: 'Old read', read_at: '2026-01-01T10:00:00Z' }),
        ],
        total: 2,
      })
      .mockReturnValueOnce(get.promise);
    const view = await renderWithProviders(
      <>
        <TenantNotificationsScreen />
        <ContextProbe />
      </>,
    );
    expect(view.getByText('Old read')).toBeTruthy();
    await fireEvent.press(view.getByRole('tab', { name: 'Unread' }));
    expect(latest()).toMatchObject({
      unreadOnly: true,
      isLoading: true,
      items: [],
      total: 0,
      unreadCount: 1,
    });
    expect(view.queryByText('Old read')).toBeNull();
    await act(async () => get.reject(new Error('Filter unavailable')));
    expect(view.getByText('Filter unavailable')).toBeTruthy();
    expect(view.queryByText('Old read')).toBeNull();
    expect(latest()).toMatchObject({
      unreadOnly: true,
      isLoading: false,
      items: [],
      total: 0,
      unreadCount: 1,
    });
    await view.unmount();
  });

  it.each(['markRead', 'markAllRead'] as const)(
    '%s aborts a pull refresh and rejects a stale GET started during the POST',
    async (method) => {
      asTenant();
      const pull = deferred<unknown>(),
        post = deferred<void>(),
        overlap = deferred<unknown>();
      mockApiClient
        .mockResolvedValueOnce(page)
        .mockReturnValueOnce(pull.promise)
        .mockReturnValueOnce(post.promise)
        .mockReturnValueOnce(overlap.promise);
      const view = await renderWithProviders(<ContextProbe />);
      await act(async () => {
        void latest().refresh();
      });
      expect(latest().isRefreshing).toBe(true);
      let write!: Promise<boolean>;
      await act(async () => {
        write = method === 'markRead' ? latest().markRead(UUID_1) : latest().markAllRead();
      });
      expect(mockApiClient.mock.calls[2][1].method).toBe('POST');
      expect(mockApiClient.mock.calls[1][1].signal.aborted).toBe(true);
      expect(latest().isRefreshing).toBe(false);
      await act(async () => {
        void latest().refresh();
      });
      expect(latest().isRefreshing).toBe(true);
      expect(mockApiClient.mock.calls[3][0]).toContain('/notifications?');
      await act(async () => {
        post.resolve();
        expect(await write).toBe(true);
      });
      expect(mockApiClient.mock.calls[3][1].signal.aborted).toBe(true);
      expect(latest()).toMatchObject({ isLoading: false, isRefreshing: false, unreadCount: 0 });
      expect(latest().items[0]?.read_at).toEqual(expect.any(String));
      await act(async () => {
        overlap.resolve(page);
        pull.resolve(page);
      });
      expect(latest().items[0]?.read_at).toEqual(expect.any(String));
      expect(latest().unreadCount).toBe(0);
      await view.unmount();
    },
  );

  it('reconciles an off-page markRead with a new GET', async () => {
    asTenant();
    const get = deferred<unknown>();
    const visible = Array.from({ length: 50 }, (_, index) =>
      makeNotification({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-' + String(index).padStart(12, '0'),
        read_at: index === 0 ? null : '2026-01-01T10:00:00Z',
      }),
    );
    const snapshot = { items: visible, total: 51, unread_count: 2 };
    mockApiClient
      .mockResolvedValueOnce(snapshot)
      .mockResolvedValueOnce(undefined)
      .mockReturnValueOnce(get.promise);
    const view = await renderWithProviders(<ContextProbe />);
    await act(async () => {
      expect(await latest().markRead(UUID_2)).toBe(true);
    });
    expect(mockApiClient.mock.calls[1][0]).toBe('/notifications/' + UUID_2 + '/read');
    expect(mockApiClient.mock.calls[2][0]).toBe('/notifications?limit=50&offset=0');
    expect(latest().unreadCount).toBe(2);
    await act(async () => get.resolve({ ...snapshot, unread_count: 1 }));
    expect(latest().unreadCount).toBe(1);
    expect(latest().items).toEqual(visible);
    await view.unmount();
  });

  const listCalls = () =>
    mockApiClient.mock.calls.filter(([path]) => String(path).startsWith('/notifications?'));

  /** Two unread, one of them off the loaded page, with the reconciliation GET still pending. */
  async function offPageReadAwaitingReconcile() {
    asTenant();
    const reconcile = deferred<unknown>();
    mockApiClient
      .mockResolvedValueOnce({ ...page, total: 51, unread_count: 2 })
      .mockResolvedValueOnce(undefined)
      .mockReturnValueOnce(reconcile.promise);
    const view = await renderWithProviders(<ContextProbe />);
    expect(latest().unreadCount).toBe(2);
    await act(async () => {
      expect(await latest().markRead(UUID_2)).toBe(true);
    });
    expect(listCalls()).toHaveLength(2);
    expect(latest()).toMatchObject({ unreadCount: 2, isRefreshing: true });
    return { view, reconcile };
  }
  const allRead = {
    items: [makeNotification({ read_at: '2026-12-22T07:00:00Z' })],
    total: 51,
    unread_count: 0,
  };

  it('reconciles again after a visible markRead aborts an off-page reconciliation GET', async () => {
    const { view, reconcile } = await offPageReadAwaitingReconcile();
    const post = deferred<void>();
    const followUp = deferred<unknown>();
    mockApiClient.mockReturnValueOnce(post.promise).mockReturnValueOnce(followUp.promise);
    let write!: Promise<boolean>;
    await act(async () => {
      write = latest().markRead(UUID_1);
    });
    expect(listCalls()[1]![1].signal.aborted).toBe(true);
    expect(latest()).toMatchObject({ isLoading: false, isRefreshing: false });
    await act(async () => {
      post.resolve();
      expect(await write).toBe(true);
    });
    expect(latest()).toMatchObject({ unreadCount: 1, isRefreshing: true });
    expect(listCalls()).toHaveLength(3);
    // The aborted GET answers late and must not commit or satisfy the reconciliation.
    await act(async () => reconcile.resolve({ ...page, total: 51, unread_count: 2 }));
    expect(latest().unreadCount).toBe(1);
    await act(async () => followUp.resolve(allRead));
    expect(latest()).toMatchObject({ unreadCount: 0, isLoading: false, isRefreshing: false });
    expect(listCalls()).toHaveLength(3);
    await view.unmount();
  });

  it('markAllRead settles a pending reconciliation at zero without another GET', async () => {
    const { view, reconcile } = await offPageReadAwaitingReconcile();
    mockApiClient.mockResolvedValue(undefined);
    await act(async () => {
      expect(await latest().markAllRead()).toBe(true);
    });
    expect(listCalls()[1]![1].signal.aborted).toBe(true);
    await act(async () => reconcile.resolve({ ...page, total: 51, unread_count: 2 }));
    expect(latest()).toMatchObject({ unreadCount: 0, isLoading: false, isRefreshing: false });
    // Reconciliation is cleared, so a later visible write owes no GET.
    await act(async () => {
      expect(await latest().markRead(UUID_1)).toBe(true);
    });
    expect(latest().unreadCount).toBe(0);
    expect(listCalls()).toHaveLength(2);
    await view.unmount();
  });

  it.each(['markRead', 'markAllRead'] as const)(
    'a failed %s keeps its message and reconciles once, without retrying a failed GET',
    async (method) => {
      const { view } = await offPageReadAwaitingReconcile();
      const followUp = deferred<unknown>();
      mockApiClient
        .mockRejectedValueOnce(new ApiError('SERVER_ERROR', 'Write failed.', 500))
        .mockReturnValueOnce(followUp.promise);
      await act(async () => {
        const write = method === 'markRead' ? latest().markRead(UUID_1) : latest().markAllRead();
        expect(await write).toBe(false);
      });
      expect(listCalls()).toHaveLength(3);
      expect(latest()).toMatchObject({ error: 'Write failed.', unreadCount: 2 });
      await act(async () => followUp.reject(new Error('List failed.')));
      expect(listCalls()).toHaveLength(3);
      expect(latest()).toMatchObject({
        error: 'List failed.',
        unreadCount: 2,
        isLoading: false,
        isRefreshing: false,
      });
      // The failed GET did not clear the flag: the next settled write reconciles again.
      mockApiClient.mockResolvedValueOnce(undefined).mockResolvedValueOnce(allRead);
      await act(async () => {
        expect(await latest().markRead(UUID_1)).toBe(true);
      });
      expect(listCalls()).toHaveLength(4);
      expect(latest()).toMatchObject({ error: null, unreadCount: 0 });
      await view.unmount();
    },
  );

  it('waits for the last pending write before reconciling', async () => {
    asTenant();
    const visible = deferred<void>();
    const offPage = deferred<void>();
    mockApiClient
      .mockResolvedValueOnce({ ...page, total: 51, unread_count: 2 })
      .mockReturnValueOnce(visible.promise)
      .mockReturnValueOnce(offPage.promise)
      .mockResolvedValueOnce(allRead);
    const view = await renderWithProviders(<ContextProbe />);
    await act(async () => {
      void latest().markRead(UUID_1);
      void latest().markRead(UUID_2);
    });
    await act(async () => offPage.resolve());
    expect(latest().pendingIds).toEqual([UUID_1]);
    expect(listCalls()).toHaveLength(1);
    await act(async () => visible.resolve());
    expect(listCalls()).toHaveLength(2);
    expect(latest()).toMatchObject({ unreadCount: 0, pendingIds: [] });
    await view.unmount();
  });

  it('shows no empty copy while markAllRead interrupts a filter replacement', async () => {
    asTenant();
    const emptyCopy = 'You have read all of your notifications.';
    const replacement = deferred<unknown>();
    const post = deferred<void>();
    const reload = deferred<unknown>();
    mockApiClient
      .mockResolvedValueOnce(page)
      .mockReturnValueOnce(replacement.promise)
      .mockReturnValueOnce(post.promise)
      .mockReturnValueOnce(reload.promise);
    const view = await renderWithProviders(
      <>
        <TenantNotificationsScreen />
        <ContextProbe />
      </>,
    );
    await fireEvent.press(view.getByRole('tab', { name: 'Unread' }));
    expect(latest().isLoading).toBe(true);
    expect(view.getByRole('button', { name: 'Mark all as read' })).toBeDisabled();
    // The button is disabled, so start the write through the provider.
    await act(async () => {
      void latest().markAllRead();
    });
    expect(listCalls()[1]![1].signal.aborted).toBe(true);
    expect(latest()).toMatchObject({ isMarkingAll: true, isLoading: false, items: [] });
    expect(view.queryByText(emptyCopy)).toBeNull();
    expect(view.getByLabelText('Loading preview')).toBeTruthy();
    await act(async () => replacement.resolve(page));
    expect(view.queryByText(emptyCopy)).toBeNull();
    await act(async () => post.resolve());
    expect(latest()).toMatchObject({ unreadCount: 0, isMarkingAll: false, isLoading: true });
    expect(view.queryByText(emptyCopy)).toBeNull();
    await act(async () => reload.resolve({ items: [], total: 0, unread_count: 0 }));
    expect(view.getByText(emptyCopy)).toBeTruthy();
    await view.unmount();
  });

  const empty = {
    items: [],
    total: 0,
    unreadCount: null,
    unreadOnly: false,
    isRefreshing: false,
    isLoading: false,
  };
  const tree = () => (
    <NotificationsProvider>
      <ContextProbe />
    </NotificationsProvider>
  );
  async function loadedUnread() {
    asTenant();
    mockApiClient.mockResolvedValueOnce(page).mockResolvedValueOnce(page);
    const view = await render(tree());
    await act(async () => latest().setUnreadOnly(true));
    expect(latest()).toMatchObject({ items: page.items, unreadOnly: true, unreadCount: 1 });
    return view;
  }

  it.each(['account switch', 'logout', 'role change'])(
    'clears recipient state on the first render after %s',
    async (change) => {
      const view = await loadedUnread();
      const get = deferred<unknown>();
      mockApiClient.mockReturnValueOnce(get.promise);
      if (change === 'logout') mockAuthState = { ...mockAuthState, status: 'guest', user: null };
      else
        mockAuthState = {
          ...mockAuthState,
          user: {
            ...mockAuthState.user!,
            ...(change === 'role change' ? { role: 'owner' as const } : { id: 'tenant-b' }),
          },
        };
      const first = history.length;
      await view.rerender(tree());
      expect(history[first]).toMatchObject(empty);
      if (change === 'logout') {
        expect(mockApiClient).toHaveBeenCalledTimes(2);
        expect(latest()).toMatchObject(empty);
      } else {
        expect(latest()).toMatchObject({ ...empty, isLoading: true });
        expect(mockApiClient.mock.calls[2][1].bearer).toBe('bearer-' + mockAuthState.user?.id);
        const items = [makeNotification({ id: UUID_2, title: 'New recipient' })];
        await act(async () => get.resolve({ ...page, items }));
        expect(latest().items).toEqual(items);
      }
      await view.unmount();
    },
  );

  it.each([401, 403])(
    'wipes data and invalidates a pending POST on GET denial %i',
    async (status) => {
      const view = await loadedUnread();
      const post = deferred<void>();
      mockApiClient
        .mockReturnValueOnce(post.promise)
        .mockRejectedValueOnce(new ApiError('DENIED', 'Denied', status));
      let write!: Promise<boolean>;
      await act(async () => {
        write = latest().markAllRead();
      });
      await act(async () => latest().refresh());
      expect(latest()).toMatchObject(empty);
      await act(async () => {
        post.resolve();
        expect(await write).toBe(false);
      });
      expect(latest()).toMatchObject(empty);
      await view.unmount();
    },
  );

  it('preserves child state and mount count through authenticated A → loading → authenticated A and refetches', async () => {
    asTenant();
    let mounts = 0;
    function Child() {
      const [value, setValue] = React.useState('initial');
      React.useEffect(() => {
        mounts++;
      }, []);
      return <Text onPress={() => setValue('edited')}>{value}</Text>;
    }
    const app = () => (
      <NotificationsProvider>
        <Child />
        <ContextProbe />
      </NotificationsProvider>
    );
    const get = deferred<unknown>();
    mockApiClient.mockResolvedValueOnce(page).mockReturnValueOnce(get.promise);
    const view = await render(app());
    expect(latest().unreadCount).toBe(1);
    await fireEvent.press(view.getByText('initial'));
    mockAuthState.status = 'loading';
    await view.rerender(app());
    expect(latest()).toMatchObject(empty);
    expect(view.getByText('edited')).toBeTruthy();
    mockAuthState.status = 'authenticated';
    const first = history.length;
    await view.rerender(app());
    expect(history[first]).toMatchObject(empty);
    expect(latest().isLoading).toBe(true);
    expect(mockApiClient).toHaveBeenCalledTimes(2);
    await act(async () => get.resolve(page));
    expect(latest().unreadCount).toBe(1);
    expect(view.getByText('edited')).toBeTruthy();
    expect(mounts).toBe(1);
    await view.unmount();
  });

  it('refreshes on AppState active transition, polls every 60s when active, and cleans up timers on background/unmount', async () => {
    jest.useFakeTimers();

    mockAuthState = {
      status: 'authenticated',
      sessionGeneration: 1,
      user: { id: 'tenant-1', role: 'tenant', status: 'active', email_verified: true },
      credentialForUser: (id) => `bearer-${id}`,
    };
    mockApiClient.mockResolvedValue({ items: [], total: 0, unread_count: 0 });

    const Probe = () => {
      useNotifications();
      return null;
    };

    const view = await renderWithProviders(<Probe />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockApiClient).toHaveBeenCalledTimes(1);

    await act(async () => {
      jest.advanceTimersByTime(NOTIFICATION_POLL_INTERVAL_MS);
      await Promise.resolve();
    });
    expect(mockApiClient).toHaveBeenCalledTimes(2);

    await act(async () => {
      appStateListener?.('background');
    });

    await act(async () => {
      jest.advanceTimersByTime(NOTIFICATION_POLL_INTERVAL_MS * 2);
      await Promise.resolve();
    });
    expect(mockApiClient).toHaveBeenCalledTimes(2);

    await act(async () => {
      appStateListener?.('active');
      await Promise.resolve();
    });
    expect(mockApiClient).toHaveBeenCalledTimes(3);

    await view.unmount();

    await act(async () => {
      jest.advanceTimersByTime(NOTIFICATION_POLL_INTERVAL_MS * 2);
      await Promise.resolve();
    });
    expect(mockApiClient).toHaveBeenCalledTimes(3);
  });
});
