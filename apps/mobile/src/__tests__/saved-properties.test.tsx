jest.mock('../lib/client', () => {
  const { createApiClient } = jest.requireActual('../lib/api-client');
  return {
    apiClient: createApiClient('https://api.dormiostay.test/api/v1', {
      fetch: (url: string, init: RequestInit) => global.fetch(url, init),
    }),
  };
});

import React from 'react';
import { AppState, Pressable, Text, View, type AppStateStatus } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { safeIncomingPath } from '../lib/linking';
import { AppProviders } from '../providers/app-providers';
import { ConnectionBadges } from '../components/screen';
import {
  formatSavedErrorMessage,
  normalizeSavedListPayload,
  SAVED_PROPERTY_LIMIT,
  type SavedPropertyEntry,
} from '../../../saved-properties';
import type { PublicPropertySearchItem } from '../../../discovery-search';
import { PublicPropertyCard } from '../components/public-property-card';
import { AuthProvider, useAuth } from '../providers/auth-context';
import { FeedbackProvider } from '../providers/feedback';
import { SavedPropertiesProvider, useSavedProperties } from '../providers/saved-properties-context';
import { SessionProvider } from '../providers/session-context';
let mockStoredToken: string | null = null;
jest.mock('../lib/secure-auth-store', () => ({
  secureAuthStore: {
    getSessionToken: jest.fn(async () => mockStoredToken),
    setSessionToken: jest.fn(async (tok: string) => {
      mockStoredToken = tok;
    }),
    clearSessionToken: jest.fn(async () => {
      mockStoredToken = null;
      return true;
    }),
  },
}));
import {
  getSavedPropertiesApi,
  savePropertyApi,
  unsavePropertyApi,
} from '../lib/saved-properties-api';
import TenantSavedScreen from '../../app/tenant/saved';
import TenantLayout from '../../app/tenant/_layout';
import LoginScreen from '../../app/auth/login';
import { AuthGateModal } from '../components/auth-gate-modal';
import { tokens as t } from '../theme';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockDismissTo = jest.fn();
let mockPathname = '/tenant/saved';

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    dismissTo: mockDismissTo,
    back: jest.fn(),
    canGoBack: () => true,
  }),
  useFocusEffect: (effect: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react');
    useEffect(effect, [effect]);
  },
  usePathname: () => mockPathname,
  useLocalSearchParams: () => ({}),
  Redirect: ({ href }: { href: unknown }) => {
    const { Text: RNText } = jest.requireActual('react-native');
    return <RNText testID="redirect">{JSON.stringify(href)}</RNText>;
  },
  Tabs: Object.assign(
    ({ children }: { children: React.ReactNode }) => {
      const { View: RNView } = jest.requireActual('react-native');
      return <RNView testID="tenant-tabs">{children}</RNView>;
    },
    {
      Screen: () => null,
    },
  ),
}));

jest.mock('expo-secure-store', () => ({
  isAvailableAsync: jest.fn(async () => true),
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

let networkListener:
  ((state: { isConnected?: boolean; isInternetReachable?: boolean }) => void) | null = null;
jest.mock('expo-network', () => ({
  getNetworkStateAsync: jest.fn(async () => ({ isConnected: true, isInternetReachable: true })),
  addNetworkStateListener: jest.fn(
    (cb: (state: { isConnected?: boolean; isInternetReachable?: boolean }) => void) => {
      networkListener = cb;
      return { remove: jest.fn() };
    },
  ),
}));

jest.mock('../hooks/use-reduced-motion', () => ({
  useReducedMotion: () => true,
}));

jest.mock('expo-image', () => ({
  Image: () => null,
}));

jest.mock('react-native-safe-area-context', () => {
  const actual = jest.requireActual('react-native-safe-area-context');
  const metrics = {
    frame: { x: 0, y: 0, width: 390, height: 844 },
    insets: { top: 0, left: 0, right: 0, bottom: 0 },
  };
  return {
    ...actual,
    initialWindowMetrics: metrics,
    useSafeAreaInsets: () => metrics.insets,
    useSafeAreaFrame: () => metrics.frame,
    SafeAreaProvider: ({ children }: { children: React.ReactNode }) => (
      <actual.SafeAreaFrameContext.Provider value={metrics.frame}>
        <actual.SafeAreaInsetsContext.Provider value={metrics.insets}>
          {children}
        </actual.SafeAreaInsetsContext.Provider>
      </actual.SafeAreaFrameContext.Provider>
    ),
  };
});

const PROP_A: PublicPropertySearchItem = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Kanchenjunga Residency',
  slug: 'kanchenjunga-residency',
  category_id: 'cat-1',
  category_name: 'Student PG',
  gender_policy: 'boys',
  verification_status: 'verified',
  published_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-10T10:00:00Z',
  last_availability_update_at: '2026-12-10T10:00:00Z',
  starting_monthly_rent: 8500,
  matching_available_beds: 3,
  total_available_beds: 5,
  sharing_types: ['single', 'double'],
  location: {
    location_id: 'loc-1',
    location_name: 'Tadong',
    public_address_text: 'Tadong, Gangtok',
    public_latitude: 27.31,
    public_longitude: 88.6,
    landmark: 'Near SMIT Bus Stop',
    is_exact_location: false,
  },
  cover_image: null,
  amenities: [{ id: 'am-1', name: 'Wi-Fi', icon: 'wifi' }],
  distance_km: 1.2,
  distance_is_approximate: true,
  distance_label: '1.2 km',
};

const PROP_B: PublicPropertySearchItem = {
  ...PROP_A,
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Deorali Scholar Home',
  slug: 'deorali-scholar-home',
  starting_monthly_rent: 7200,
};

const UNAVAILABLE_ENTRY: SavedPropertyEntry = {
  property_id: '99999999-9999-4999-8999-999999999999',
  saved_at: '2026-12-12T08:00:00Z',
  available: false,
  property: null,
};

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    redirected: false,
    url: '',
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => body,
  } as unknown as Response;
}

function empty204(): Response {
  return {
    ok: true,
    status: 204,
    redirected: false,
    url: '',
    headers: new Headers(),
    json: async () => undefined,
  } as unknown as Response;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeUser(
  overrides: Partial<{
    id: string;
    email: string;
    role: 'tenant' | 'owner' | 'admin';
    email_verified: boolean;
  }> = {},
) {
  return {
    id: overrides.id ?? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    email: overrides.email ?? 'student1@example.com',
    role: overrides.role ?? 'tenant',
    status: 'active',
    email_verified: overrides.email_verified ?? true,
    created_at: '2026-12-01T00:00:00Z',
  };
}

const activeClients: QueryClient[] = [];

async function renderWithRealProviders(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  activeClients.push(client);
  let view!: Awaited<ReturnType<typeof render>>;
  await act(async () => {
    view = await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <QueryClientProvider client={client}>
          <AuthProvider>
            <SessionProvider>
              <FeedbackProvider>
                <SavedPropertiesProvider>{ui}</SavedPropertiesProvider>
              </FeedbackProvider>
            </SessionProvider>
          </AuthProvider>
        </QueryClientProvider>
      </SafeAreaProvider>,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return view;
}

describe('T-28M shared contract & native API', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    while (activeClients.length > 0) {
      activeClients.pop()?.clear();
    }
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  it('normalizes saved list payloads and rejects malformed responses', () => {
    expect(normalizeSavedListPayload(null)).toBeNull();
    expect(normalizeSavedListPayload({ items: 'bad' })).toBeNull();

    const normalized = normalizeSavedListPayload({
      items: [
        {
          property_id: PROP_A.id,
          saved_at: '2026-12-12T00:00:00Z',
          available: true,
          property: PROP_A,
        },
        {
          property_id: UNAVAILABLE_ENTRY.property_id,
          saved_at: '2026-12-12T00:00:00Z',
          available: true,
          property: null,
        },
      ],
      total: 2,
    });
    expect(normalized).not.toBeNull();
    expect(normalized?.limit).toBe(SAVED_PROPERTY_LIMIT);
    expect(normalized?.items[1]).toEqual({
      property_id: UNAVAILABLE_ENTRY.property_id,
      saved_at: '2026-12-12T00:00:00Z',
      available: false,
      property: null,
    });
  });

  it('formats limit, unavailable, role, and session errors consistently', () => {
    expect(
      formatSavedErrorMessage(
        { status: 409, code: 'SAVED_LIMIT_REACHED', message: 'You can save up to 200 properties.' },
        true,
        PROP_A.name,
      ),
    ).toBe('You can save up to 200 properties.');
    expect(
      formatSavedErrorMessage({ status: 404, code: 'PROPERTY_NOT_FOUND' }, true, PROP_A.name),
    ).toBe('Kanchenjunga Residency is no longer available to save.');
    expect(
      formatSavedErrorMessage({ status: 401, code: 'UNAUTHORIZED' }, true, PROP_A.name),
    ).toContain('session has ended');
  });

  it('sends Bearer credentials without cookies and never retries writes', async () => {
    const fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/v1/saved') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(200, { items: [], total: 0, limit: 200 });
      }
      if (url.endsWith(`/api/v1/saved/${PROP_A.id}`) && init?.method === 'POST') {
        return empty204();
      }
      if (url.endsWith(`/api/v1/saved/${PROP_A.id}`) && init?.method === 'DELETE') {
        return jsonResponse(500, { error: { code: 'SERVER_ERROR', message: 'Boom' } });
      }
      return jsonResponse(404, {});
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const list = await getSavedPropertiesApi('tok-123');
    expect(list.items).toEqual([]);
    await savePropertyApi(PROP_A.id, 'tok-123');
    await expect(unsavePropertyApi(PROP_A.id, 'tok-123')).rejects.toThrow();

    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.credentials).toBe('omit');
      expect(init?.redirect).toBe('error');
      expect((init?.headers as Record<string, string>)?.Authorization).toBe('Bearer tok-123');
    }
  });
});

describe('T-28M SavedPropertiesProvider with real AuthProvider', () => {
  const originalFetch = global.fetch;
  let appStateListener: ((state: AppStateStatus) => void) | null = null;

  beforeEach(() => {
    mockStoredToken = null;
    appStateListener = null;
    mockPathname = '/tenant/saved';
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      appStateListener = handler;
      return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
  });

  afterEach(() => {
    while (activeClients.length > 0) {
      activeClients.pop()?.clear();
    }
    while (activeClients.length > 0) {
      activeClients.pop()?.clear();
    }
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  function Harness() {
    const auth = useAuth();
    const saved = useSavedProperties();
    return (
      <View>
        <Text testID="auth-status">{auth.status}</Text>
        <Text testID="list-status">{saved?.list.status ?? 'none'}</Text>
        <Text testID="saved-mode">{saved?.mode ?? 'none'}</Text>
        <Text testID="saved-ready">{String(saved?.ready ?? false)}</Text>
        <Text testID="saved-a">{String(saved?.isSaved(PROP_A.id) ?? false)}</Text>
        <Text testID="saved-b">{String(saved?.isSaved(PROP_B.id) ?? false)}</Text>
        <Text testID="pending-a">{String(saved?.isPending(PROP_A.id) ?? false)}</Text>
        <Pressable
          testID="toggle-a"
          onPress={() => saved?.toggle({ id: PROP_A.id, name: PROP_A.name })}
        />
        <Pressable
          testID="toggle-b"
          onPress={() => saved?.toggle({ id: PROP_B.id, name: PROP_B.name })}
        />
        <Pressable
          testID="login-a"
          onPress={() => void auth.login('student1@example.com', 'Password123!')}
        />
        <Pressable
          testID="login-b"
          onPress={() => void auth.login('student2@example.com', 'Password123!')}
        />
        <Pressable testID="logout" onPress={() => void auth.logout()} />
      </View>
    );
  }

  it('serializes rapid taps, runs different properties concurrently, and rolls back only the failed property', async () => {
    mockStoredToken = 'tok-t1';
    const postA = deferred<Response>();
    const deleteA = deferred<Response>();
    const postB = deferred<Response>();
    let postACalls = 0;
    let bSaved = false;

    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(200, { user: makeUser(), profile: null });
      }
      if (url.endsWith('/api/v1/saved') && (!init?.method || init.method === 'GET')) {
        const items = bSaved
          ? [
              {
                property_id: PROP_B.id,
                saved_at: '2026-12-12T00:00:00Z',
                available: true,
                property: PROP_B,
              },
            ]
          : [];
        return jsonResponse(200, { items, total: items.length, limit: 200 });
      }
      if (url.endsWith(`/api/v1/saved/${PROP_A.id}`) && init?.method === 'POST') {
        postACalls += 1;
        return postA.promise;
      }
      if (url.endsWith(`/api/v1/saved/${PROP_A.id}`) && init?.method === 'DELETE') {
        return deleteA.promise;
      }
      if (url.endsWith(`/api/v1/saved/${PROP_B.id}`) && init?.method === 'POST') {
        bSaved = true;
        return postB.promise;
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    const view = await renderWithRealProviders(<Harness />);
    await waitFor(() => expect(view.getByTestId('saved-ready').props.children).toBe('true'));
    expect(view.getByTestId('list-status').props.children).toBe('success');

    // Rapid tap A (save -> unsave -> save) and concurrent tap B (save)
    await act(async () => {
      await fireEvent.press(view.getByTestId('toggle-a'));
      await fireEvent.press(view.getByTestId('toggle-a'));
      await fireEvent.press(view.getByTestId('toggle-a'));
      await fireEvent.press(view.getByTestId('toggle-b'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await waitFor(() => expect(view.getByTestId('saved-a').props.children).toBe('true'));
    expect(view.getByTestId('saved-b').props.children).toBe('true');

    // B succeeds while A fails
    await act(async () => {
      postB.resolve(empty204());
      postA.resolve(jsonResponse(500, { error: { code: 'SERVER_ERROR', message: 'Failed' } }));
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    await waitFor(() => {
      expect(view.getByTestId('saved-a').props.children).toBe('false');
      expect(view.getByTestId('saved-b').props.children).toBe('true');
    });
    expect(postACalls).toBe(1);
    view.unmount();
  });

  it('ignores late in-flight responses after logout and same-account re-login', async () => {
    const tok1 = 'a'.repeat(43);
    const tok2 = 'b'.repeat(43);
    mockStoredToken = tok1;
    const postA = deferred<Response>();
    let currentToken = tok1;

    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      const authHeader = (init?.headers as Record<string, string>)?.Authorization;
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(200, { user: makeUser(), profile: null });
      }
      if (url.endsWith('/api/v1/auth/login')) {
        currentToken = tok2;
        return jsonResponse(200, { token: tok2, user: makeUser() });
      }
      if (url.endsWith('/api/v1/auth/logout')) {
        return jsonResponse(200, { status: 'ok' });
      }
      if (url.endsWith('/api/v1/saved') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(200, { items: [], total: 0, limit: 200 });
      }
      if (url.endsWith(`/api/v1/saved/${PROP_A.id}`) && init?.method === 'POST') {
        if (authHeader === `Bearer ${tok1}`) return postA.promise;
        return empty204();
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    const view = await renderWithRealProviders(<Harness />);
    await waitFor(() => expect(view.getByTestId('saved-ready').props.children).toBe('true'));
    expect(view.getByTestId('list-status').props.children).toBe('success');

    await act(async () => {
      await fireEvent.press(view.getByTestId('toggle-a'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await waitFor(() => expect(view.getByTestId('saved-a').props.children).toBe('true'));

    // Logout while POST A is in flight, then sign back into the same account
    await fireEvent.press(view.getByTestId('logout'));
    await waitFor(() => expect(view.getByTestId('auth-status').props.children).toBe('guest'));
    expect(view.getByTestId('saved-a').props.children).toBe('false');

    await fireEvent.press(view.getByTestId('login-a'));
    await waitFor(() => expect(view.getByTestId('saved-ready').props.children).toBe('true'));
    expect(currentToken).toBe(tok2);

    // Late response/failure from tok-1 must not affect the new session
    await act(async () => {
      postA.resolve(jsonResponse(500, { error: { code: 'SERVER_ERROR', message: 'Old fail' } }));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(view.getByTestId('saved-a').props.children).toBe('false');
    view.unmount();
  });

  it('prevents account B from seeing account A saved cache and hides Save for owners', async () => {
    let appState: ((state: AppStateStatus) => void) | undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      appState = handler as typeof appState;
      return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
    const tokA = 'c'.repeat(43);
    const tokOwner = 'd'.repeat(43);
    mockStoredToken = tokA;
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      const authHeader = (init?.headers as Record<string, string>)?.Authorization;
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(200, {
          user: makeUser({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }),
          profile: null,
        });
      }
      if (url.endsWith('/api/v1/auth/logout')) return jsonResponse(200, { status: 'ok' });
      if (url.endsWith('/api/v1/auth/login')) {
        return jsonResponse(200, {
          token: tokOwner,
          user: makeUser({
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            email: 'student2@example.com',
            role: 'owner',
          }),
        });
      }
      if (url.endsWith('/api/v1/saved')) {
        if (authHeader === `Bearer ${tokA}`) {
          return jsonResponse(200, {
            items: [
              {
                property_id: PROP_A.id,
                saved_at: '2026-12-12T00:00:00Z',
                available: true,
                property: PROP_A,
              },
            ],
            total: 1,
            limit: 200,
          });
        }
        return jsonResponse(403, { error: { code: 'FORBIDDEN_ROLE', message: 'Forbidden' } });
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    const view = await renderWithRealProviders(<Harness />);
    await waitFor(() => expect(view.getByTestId('saved-a').props.children).toBe('true'));

    await fireEvent.press(view.getByTestId('logout'));
    await waitFor(() => expect(view.getByTestId('auth-status').props.children).toBe('guest'));
    expect(view.getByTestId('saved-a').props.children).toBe('false');

    await fireEvent.press(view.getByTestId('login-b'));
    await waitFor(() => expect(view.getByTestId('saved-mode').props.children).toBe('unavailable'));
    expect(view.getByTestId('saved-a').props.children).toBe('false');
    // No Save control flashes while the Owner's session is checked again.
    await act(async () => appState?.('background'));
    expect(view.getByTestId('auth-status').props.children).toBe('loading');
    expect(view.getByTestId('saved-mode').props.children).toBe('unavailable');
    view.unmount();
  });

  it('revalidates on AppState background -> foreground and clears state if revoked', async () => {
    mockStoredToken = 'tok-valid';
    let revoked = false;
    global.fetch = jest.fn(async (url: string) => {
      if (url.endsWith('/api/v1/auth/me')) {
        if (revoked) {
          return jsonResponse(401, { error: { code: 'SESSION_REVOKED', message: 'Revoked' } });
        }
        return jsonResponse(200, { user: makeUser(), profile: null });
      }
      if (url.endsWith('/api/v1/saved')) {
        return jsonResponse(200, {
          items: [
            {
              property_id: PROP_A.id,
              saved_at: '2026-12-12T00:00:00Z',
              available: true,
              property: PROP_A,
            },
          ],
          total: 1,
          limit: 200,
        });
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    const view = await renderWithRealProviders(<Harness />);
    await waitFor(() => expect(view.getByTestId('saved-a').props.children).toBe('true'));

    revoked = true;
    await act(async () => {
      appStateListener?.('background');
    });
    expect(view.getByTestId('saved-mode').props.children).toBe('loading');

    await act(async () => {
      appStateListener?.('active');
    });
    await waitFor(() => expect(view.getByTestId('saved-mode').props.children).toBe('guest'));
    expect(view.getByTestId('saved-a').props.children).toBe('false');
    view.unmount();
  });
});

describe('T-28M UI, accessibility, and unverified-tenant navigation', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockPathname = '/tenant/saved';
    mockStoredToken = 'tok-tenant';
  });

  afterEach(() => {
    while (activeClients.length > 0) {
      activeClients.pop()?.clear();
    }
    while (activeClients.length > 0) {
      activeClients.pop()?.clear();
    }
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  it('renders Royal Violet filled heart when saved and accessible states on PublicPropertyCard', async () => {
    const onSave = jest.fn();
    const view = await render(
      <PublicPropertyCard
        item={PROP_A}
        saved
        savePending={false}
        saveDisabled={false}
        showSave
        onSaveAttempt={onSave}
      />,
    );
    const btn = view.getByLabelText(`Remove ${PROP_A.name} from saved`);
    expect(btn.props.accessibilityState).toEqual({ selected: true, busy: false, disabled: false });
    await fireEvent.press(btn);
    expect(onSave).toHaveBeenCalledWith(PROP_A);
    expect(t.colors.violet.toLowerCase()).toBe('#6d4aff');
    view.unmount();
  });

  it('allows unverified active tenants on /tenant/saved', async () => {
    global.fetch = jest.fn(async (url: string) => {
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(200, {
          user: makeUser({ email_verified: false }),
          profile: null,
        });
      }
      if (url.endsWith('/api/v1/saved')) {
        return jsonResponse(200, { items: [], total: 0, limit: 200 });
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    mockPathname = '/tenant/saved';
    const view1 = await renderWithRealProviders(<TenantLayout />);
    await waitFor(() => expect(view1.getByTestId('tenant-tabs')).toBeTruthy());
    view1.unmount();
  });

  it('keeps /tenant/profile gated for unverified tenants while allowing /tenant/notifications', async () => {
    global.fetch = jest.fn(async (url: string) => {
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(200, {
          user: makeUser({ email_verified: false }),
          profile: null,
        });
      }
      if (url.endsWith('/api/v1/saved')) {
        return jsonResponse(200, { items: [], total: 0, limit: 200 });
      }
      if (url.endsWith('/api/v1/notifications?limit=50&offset=0')) {
        return jsonResponse(200, { items: [], total: 0, unread_count: 0 });
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    mockPathname = '/tenant/notifications';
    const notifView = await renderWithRealProviders(<TenantLayout />);
    await waitFor(() => expect(notifView.getByTestId('tenant-tabs')).toBeTruthy());
    await notifView.unmount();

    mockPathname = '/tenant/profile';
    const view2 = await renderWithRealProviders(<TenantLayout />);
    await waitFor(() =>
      expect(view2.getByTestId('redirect').props.children).toBe(
        JSON.stringify('/auth/verify-email'),
      ),
    );
    view2.unmount();
  });

  it('renders available and unavailable entries on TenantSavedScreen and removes unavailable entries without raw UUIDs', async () => {
    let deleted = false;
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(200, { user: makeUser({ email_verified: false }), profile: null });
      }
      if (url.endsWith('/api/v1/saved') && (!init?.method || init.method === 'GET')) {
        const items = deleted
          ? [
              {
                property_id: PROP_A.id,
                saved_at: '2026-12-12T00:00:00Z',
                available: true,
                property: PROP_A,
              },
            ]
          : [
              {
                property_id: PROP_A.id,
                saved_at: '2026-12-12T00:00:00Z',
                available: true,
                property: PROP_A,
              },
              UNAVAILABLE_ENTRY,
            ];
        return jsonResponse(200, { items, total: items.length, limit: 200 });
      }
      if (
        url.endsWith(`/api/v1/saved/${UNAVAILABLE_ENTRY.property_id}`) &&
        init?.method === 'DELETE'
      ) {
        deleted = true;
        return empty204();
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    const view = await renderWithRealProviders(<TenantSavedScreen />);
    await waitFor(() => expect(view.getByText(PROP_A.name)).toBeTruthy());
    expect(view.getByText('This stay is no longer available')).toBeTruthy();
    expect(view.queryByText(UNAVAILABLE_ENTRY.property_id)).toBeNull();

    await act(async () => {
      await fireEvent.press(view.getByLabelText('Remove unavailable stay from saved'));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    await waitFor(() => expect(view.queryByText('This stay is no longer available')).toBeNull());
    expect(deleted).toBe(true);
    view.unmount();
  });

  it('keeps the stay and says so when removing it from the Saved screen fails', async () => {
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(200, { user: makeUser(), profile: null });
      }
      if (init?.method === 'DELETE') {
        return jsonResponse(500, { error: { code: 'SERVER_ERROR', message: 'Oops' } });
      }
      const entry = {
        property_id: PROP_A.id,
        saved_at: '2026-12-12T00:00:00Z',
        available: true,
        property: PROP_A,
      };
      return jsonResponse(200, { items: [entry], total: 1, limit: 200 });
    }) as unknown as typeof fetch;

    const view = await renderWithRealProviders(<TenantSavedScreen />);
    const label = `Remove ${PROP_A.name} from saved`;
    await waitFor(() => expect(view.getByLabelText(label)).toBeTruthy());
    await act(async () => {
      await fireEvent.press(view.getByLabelText(label));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    await waitFor(() =>
      expect(view.getByText(/couldn’t remove Kanchenjunga Residency/)).toBeTruthy(),
    );
    expect(view.getByLabelText(label)).toBeSelected();
    expect(view.getByText(PROP_A.name)).toBeTruthy();
    view.unmount();
  });

  it('renders retryable error state when saved list fails to load', async () => {
    let fail = true;
    global.fetch = jest.fn(async (url: string) => {
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(200, { user: makeUser(), profile: null });
      }
      if (url.endsWith('/api/v1/saved')) {
        if (fail) return jsonResponse(500, { error: { code: 'SERVER_ERROR', message: 'Oops' } });
        return jsonResponse(200, { items: [], total: 0, limit: 200 });
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    const view = await renderWithRealProviders(<TenantSavedScreen />);
    await waitFor(() => expect(view.getByTestId('saved-error')).toBeTruthy());

    fail = false;
    await fireEvent.press(view.getByLabelText('Retry'));
    await waitFor(() => expect(view.getByTestId('saved-empty')).toBeTruthy());
    expect(view.getByRole('header', { name: 'No saved stays yet' })).toBeTruthy();
    const browse = view.getByRole('button', { name: 'Browse stays' });
    expect(browse).toHaveStyle({ backgroundColor: t.colors.violet });
    await fireEvent.press(browse);
    expect(mockReplace).toHaveBeenCalledWith('/');
    view.unmount();
  });

  it('preserves encoded /search query params and rejects malformed encoding (Residual Correction A)', () => {
    expect(safeIncomingPath('/search?bbox=88.5%2C27.2%2C88.7%2C27.4')).toBe(
      '/search?bbox=88.5%2C27.2%2C88.7%2C27.4',
    );
    expect(safeIncomingPath(`/search?amenities=${PROP_A.id}%2C${PROP_B.id}`)).toBe(
      `/search?amenities=${PROP_A.id}%2C${PROP_B.id}`,
    );
    expect(safeIncomingPath('/search?location_query=A+%26+B')).toBe(
      '/search?location_query=A+%26+B',
    );
    expect(safeIncomingPath('/search?location_query=Tadong&max_rent=7000&bad=1')).toBe(
      '/search?location_query=Tadong&max_rent=7000',
    );
    expect(safeIncomingPath('/search?location_query=%ZZ')).toBe('/');
    expect(safeIncomingPath('/search?sort=distance')).toBe('/search');
    expect(safeIncomingPath('https://evil.example/search?max_rent=7000')).toBe('/');
    expect(safeIncomingPath('/properties/hilltop-residency?preview=true')).toBe('/');
  });

  it('conceals private data during delayed revalidation and handles 403/404 and persistent denial (Residual Correction B)', async () => {
    for (const status of [403, 404] as const) {
      mockStoredToken = 'tok-tenant';
      const delayedMe = deferred<Response>();
      let meCalls = 0;
      let savedCalls = 0;
      global.fetch = jest.fn(async (url: string) => {
        if (url.endsWith('/api/v1/auth/me')) {
          meCalls += 1;
          if (meCalls === 1) return jsonResponse(200, { user: makeUser(), profile: null });
          return delayedMe.promise;
        }
        if (url.endsWith('/api/v1/saved')) {
          savedCalls += 1;
          return jsonResponse(status, { error: { code: 'FORBIDDEN_ROLE', message: 'Denied' } });
        }
        return jsonResponse(404, {});
      }) as unknown as typeof fetch;

      const view = await renderWithRealProviders(<TenantSavedScreen />);
      // While delayed /auth/me revalidation is pending, private data stays concealed
      await waitFor(() => expect(meCalls).toBe(2));
      expect(view.queryByText(PROP_A.name)).toBeNull();

      // Persistent denial when /auth/me still returns 200 keeps saved list concealed without looping
      await act(async () => {
        delayedMe.resolve(jsonResponse(200, { user: makeUser(), profile: null }));
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
      await waitFor(() => expect(view.getByTestId('saved-error')).toBeTruthy());
      expect(view.queryByText(PROP_A.name)).toBeNull();
      expect(meCalls).toBe(2);
      expect(savedCalls).toBeLessThanOrEqual(2);
      await act(async () => {
        view.unmount();
      });
    }
  });

  it('isolates Tenant A and Tenant B saved lists and drops late Tenant A callbacks (Residual Correction B)', async () => {
    const tokA = 'e'.repeat(43);
    const tokB = 'f'.repeat(43);
    const latePostA = deferred<Response>();
    mockStoredToken = tokA;
    let currentRoleUser = makeUser({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
    let oldSessionWritesAfterSwitch = 0;

    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      const authHeader = (init?.headers as Record<string, string>)?.Authorization;
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(200, { user: currentRoleUser, profile: null });
      }
      if (url.endsWith('/api/v1/auth/logout')) return jsonResponse(200, { status: 'ok' });
      if (url.endsWith('/api/v1/auth/login')) {
        currentRoleUser = makeUser({
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          email: 'student2@example.com',
          role: 'tenant',
        });
        return jsonResponse(200, { token: tokB, user: currentRoleUser });
      }
      if (url.endsWith('/api/v1/saved') && (!init?.method || init.method === 'GET')) {
        if (authHeader === `Bearer ${tokA}`) {
          return jsonResponse(200, {
            items: [
              {
                property_id: PROP_A.id,
                saved_at: '2026-12-12T00:00:00Z',
                available: true,
                property: PROP_A,
              },
            ],
            total: 1,
            limit: 200,
          });
        }
        return jsonResponse(200, {
          items: [
            {
              property_id: PROP_B.id,
              saved_at: '2026-12-12T00:00:00Z',
              available: true,
              property: PROP_B,
            },
          ],
          total: 1,
          limit: 200,
        });
      }
      if (url.endsWith(`/api/v1/saved/${PROP_B.id}`) && init?.method === 'POST') {
        if (authHeader === `Bearer ${tokA}`) return latePostA.promise;
        oldSessionWritesAfterSwitch += 1;
        return empty204();
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    function TenantSwitchHarness() {
      const auth = useAuth();
      const saved = useSavedProperties();
      return (
        <View>
          <Text testID="sw-status">{auth.status}</Text>
          <Text testID="sw-a">{String(saved?.isSaved(PROP_A.id) ?? false)}</Text>
          <Text testID="sw-b">{String(saved?.isSaved(PROP_B.id) ?? false)}</Text>
          <Pressable
            testID="sw-save-b"
            onPress={() => saved?.toggle({ id: PROP_B.id, name: PROP_B.name })}
          />
          <Pressable testID="sw-logout" onPress={() => void auth.logout()} />
          <Pressable
            testID="sw-login-b"
            onPress={() => void auth.login('student2@example.com', 'Password123!')}
          />
        </View>
      );
    }

    const view = await renderWithRealProviders(<TenantSwitchHarness />);
    await waitFor(() => expect(view.getByTestId('sw-a').props.children).toBe('true'));
    expect(view.getByTestId('sw-b').props.children).toBe('false');

    // Start mutation in Tenant A, logout, login as distinct Tenant B
    await act(async () => {
      await fireEvent.press(view.getByTestId('sw-save-b'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await fireEvent.press(view.getByTestId('sw-logout'));
    await waitFor(() => expect(view.getByTestId('sw-status').props.children).toBe('guest'));
    await fireEvent.press(view.getByTestId('sw-login-b'));
    await waitFor(() => expect(view.getByTestId('sw-b').props.children).toBe('true'));
    expect(view.getByTestId('sw-a').props.children).toBe('false');

    // Late Tenant A failure must not roll back or alter Tenant B's saved state
    await act(async () => {
      latePostA.resolve(
        jsonResponse(500, { error: { code: 'SERVER_ERROR', message: 'Late fail' } }),
      );
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(view.getByTestId('sw-a').props.children).toBe('false');
    expect(view.getByTestId('sw-b').props.children).toBe('true');
    expect(oldSessionWritesAfterSwitch).toBe(0);
    view.unmount();
  });

  it('reconciles saved list through real AppProviders and Expo Network listener (Residual Correction D)', async () => {
    const origDefaultQueryOptions = QueryClient.prototype.defaultQueryOptions;
    const gcSpy = jest
      .spyOn(QueryClient.prototype, 'defaultQueryOptions')
      .mockImplementation(function (this: QueryClient, options) {
        const resolved = origDefaultQueryOptions.call(this, options);
        return { ...resolved, gcTime: 0 };
      });
    mockStoredToken = 'tok-reconnect';
    let savedCalls = 0;
    let meCalls = 0;
    global.fetch = jest.fn(async (url: string) => {
      if (url.endsWith('/api/v1/auth/me')) {
        meCalls += 1;
        return jsonResponse(200, { user: makeUser(), profile: null });
      }
      if (url.endsWith('/api/v1/saved')) {
        savedCalls += 1;
        const items =
          savedCalls >= 2
            ? [
                {
                  property_id: PROP_A.id,
                  saved_at: '2026-12-12T00:00:00Z',
                  available: true,
                  property: PROP_A,
                },
              ]
            : [];
        return jsonResponse(200, { items, total: items.length, limit: 200 });
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    const view = await render(
      <AppProviders>
        <TenantSavedScreen />
      </AppProviders>,
    );
    await waitFor(() => expect(view.getByTestId('saved-empty')).toBeTruthy());
    expect(savedCalls).toBe(1);
    expect(networkListener).not.toBeNull();

    await act(async () => {
      networkListener?.({ isConnected: false, isInternetReachable: false });
    });
    await act(async () => {
      networkListener?.({ isConnected: true, isInternetReachable: true });
    });
    await waitFor(() => expect(view.getByText(PROP_A.name)).toBeTruthy());
    expect(savedCalls).toBe(2);
    expect(meCalls).toBe(1);
    await act(async () => {
      view.unmount();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    gcSpy.mockRestore();
  });

  it('shows offline banner only when disconnected, not on Android reachability false-negatives', async () => {
    global.fetch = jest.fn(async () => jsonResponse(401, {})) as unknown as typeof fetch;
    const view = await render(
      <AppProviders>
        <ConnectionBadges />
      </AppProviders>,
    );
    try {
      await act(async () => {
        networkListener?.({ isConnected: true, isInternetReachable: false });
      });
      expect(view.queryByText('You’re offline. Previews still work.')).toBeNull();
      expect(onlineManager.isOnline()).toBe(true);

      await act(async () => {
        networkListener?.({ isConnected: false, isInternetReachable: false });
      });
      expect(view.getByText('You’re offline. Previews still work.')).toBeTruthy();
      expect(onlineManager.isOnline()).toBe(false);

      await act(async () => {
        networkListener?.({ isConnected: true, isInternetReachable: false });
      });
      expect(view.queryByText('You’re offline. Previews still work.')).toBeNull();
      expect(onlineManager.isOnline()).toBe(true);
    } finally {
      onlineManager.setOnline(true);
      await act(async () => {
        view.unmount();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
  });

  it('preserves cached items on refresh failure, clears banner on retry-to-empty, and hides on 401 (Correction C)', async () => {
    let phase: 'ok' | 'fail' | 'empty' | 'revoked' = 'ok';
    global.fetch = jest.fn(async (url: string) => {
      if (url.endsWith('/api/v1/auth/me')) {
        if (phase === 'revoked') {
          return jsonResponse(401, { error: { code: 'SESSION_EXPIRED', message: 'Expired' } });
        }
        return jsonResponse(200, { user: makeUser(), profile: null });
      }
      if (url.endsWith('/api/v1/saved')) {
        if (phase === 'fail') {
          return jsonResponse(500, { error: { code: 'SERVER_ERROR', message: 'Transient error' } });
        }
        if (phase === 'revoked') {
          return jsonResponse(401, { error: { code: 'SESSION_EXPIRED', message: 'Expired' } });
        }
        if (phase === 'empty') {
          return jsonResponse(200, { items: [], total: 0, limit: 200 });
        }
        return jsonResponse(200, {
          items: [
            {
              property_id: PROP_A.id,
              saved_at: '2026-12-12T00:00:00Z',
              available: true,
              property: PROP_A,
            },
          ],
          total: 1,
          limit: 200,
        });
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    const view = await renderWithRealProviders(<TenantSavedScreen />);
    await waitFor(() => expect(view.getByText(PROP_A.name)).toBeTruthy());

    // Recoverable refresh failure keeps cached data + shows Retry banner
    phase = 'fail';
    await act(async () => {
      await view.getByTestId('saved-list').props.refreshControl.props.onRefresh();
    });
    await waitFor(() => expect(view.getByTestId('saved-refresh-error')).toBeTruthy());
    expect(view.getByText(PROP_A.name)).toBeTruthy();

    // Successful retry-to-empty clears banner and shows empty state
    phase = 'empty';
    await fireEvent.press(view.getByLabelText('Retry'));
    await waitFor(() => expect(view.getByTestId('saved-empty')).toBeTruthy());
    expect(view.queryByTestId('saved-refresh-error')).toBeNull();
    view.unmount();
  });

  it('hides cached private data immediately when refresh fails with 401 (Correction C)', async () => {
    let phase: 'ok' | 'revoked' = 'ok';
    global.fetch = jest.fn(async (url: string) => {
      if (url.endsWith('/api/v1/auth/me')) {
        if (phase === 'revoked') {
          return jsonResponse(401, { error: { code: 'SESSION_EXPIRED', message: 'Expired' } });
        }
        return jsonResponse(200, { user: makeUser(), profile: null });
      }
      if (url.endsWith('/api/v1/saved')) {
        if (phase === 'revoked') {
          return jsonResponse(401, { error: { code: 'SESSION_EXPIRED', message: 'Expired' } });
        }
        return jsonResponse(200, {
          items: [
            {
              property_id: PROP_A.id,
              saved_at: '2026-12-12T00:00:00Z',
              available: true,
              property: PROP_A,
            },
          ],
          total: 1,
          limit: 200,
        });
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    const view = await renderWithRealProviders(<TenantSavedScreen />);
    await waitFor(() => expect(view.getByText(PROP_A.name)).toBeTruthy());

    phase = 'revoked';
    await act(async () => {
      await view.getByTestId('saved-list').props.refreshControl.props.onRefresh();
    });
    await waitFor(() => expect(view.getByTestId('saved-guest-prompt')).toBeTruthy());
    expect(view.getByText(/compare your saved stays, and request visits\./)).toBeTruthy();
    expect(view.queryByText(/availability alert/i)).toBeNull();
    expect(view.queryByText(PROP_A.name)).toBeNull();
    view.unmount();
  });

  it('reconciles saved list on short-disconnection reconnect within 30s staleTime (Correction D)', async () => {
    let savedCalls = 0;
    global.fetch = jest.fn(async (url: string) => {
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(200, { user: makeUser(), profile: null });
      }
      if (url.endsWith('/api/v1/saved')) {
        savedCalls += 1;
        const items =
          savedCalls >= 2
            ? [
                {
                  property_id: PROP_A.id,
                  saved_at: '2026-12-12T00:00:00Z',
                  available: true,
                  property: PROP_A,
                },
              ]
            : [];
        return jsonResponse(200, { items, total: items.length, limit: 200 });
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    const view = await renderWithRealProviders(<TenantSavedScreen />);
    await waitFor(() => expect(view.getByTestId('saved-empty')).toBeTruthy());
    expect(savedCalls).toBe(1);

    await act(async () => {
      onlineManager.setOnline(false);
    });
    await act(async () => {
      onlineManager.setOnline(true);
    });
    await waitFor(() => expect(view.getByText(PROP_A.name)).toBeTruthy());
    expect(savedCalls).toBeGreaterThanOrEqual(2);
    view.unmount();
  });

  it('completes guest prompt -> login submission -> encoded Search return without replaying Save (Residual Correction A)', async () => {
    mockStoredToken = null;
    const encodedSearch = '/search?bbox=88.5%2C27.2%2C88.7%2C27.4&location_query=A+%26+B';
    let postSaveCalls = 0;

    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/v1/auth/login') && init?.method === 'POST') {
        return jsonResponse(200, {
          token: 'g'.repeat(43),
          user: makeUser({ email_verified: false }),
        });
      }
      if (url.endsWith('/api/v1/saved') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(200, { items: [], total: 0, limit: 200 });
      }
      if (url.includes('/api/v1/saved/') && init?.method === 'POST') {
        postSaveCalls += 1;
        return empty204();
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    function GuestReturnHarness() {
      const [modalOpen, setModalOpen] = React.useState(true);
      const [showLogin, setShowLogin] = React.useState(false);
      return (
        <View>
          <AuthGateModal
            visible={modalOpen}
            onClose={() => {
              setModalOpen(false);
              setShowLogin(true);
            }}
            featureContext="saved"
            returnTo={encodedSearch}
          />
          {showLogin ? <LoginScreen /> : null}
        </View>
      );
    }

    const view = await renderWithRealProviders(<GuestReturnHarness />);
    await waitFor(() => expect(view.getByText('Sign in')).toBeTruthy());
    await fireEvent.press(view.getByText('Sign in'));
    expect(mockPush).toHaveBeenCalledWith('/auth/login');

    await waitFor(() => expect(view.getByPlaceholderText('you@example.com')).toBeTruthy());
    await fireEvent.changeText(
      view.getByPlaceholderText('you@example.com'),
      'student1@example.com',
    );
    await fireEvent.changeText(view.getByPlaceholderText('Enter your password'), 'Password123!');
    await fireEvent.press(view.getByText('Sign in to DormioStay'));

    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith(
        '/search?location_query=A+%26+B&bbox=88.5%2C27.2%2C88.7%2C27.4',
      ),
    );
    expect(postSaveCalls).toBe(0);
    await act(async () => {
      view.unmount();
    });
  });

  it('locks down ready, blocks writes, conceals optimistic intents, and ignores same-tenant 200 /auth/me on 403/404 denial', async () => {
    const tok1 = 'h'.repeat(43);
    const tok2 = 'i'.repeat(43);
    mockStoredToken = tok1;
    let denyList = false;
    let meCalls = 0;
    let writeCallsAfterDenial = 0;

    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/v1/auth/me')) {
        meCalls += 1;
        return jsonResponse(200, { user: makeUser(), profile: null });
      }
      if (url.endsWith('/api/v1/auth/logout')) {
        return jsonResponse(200, { status: 'ok' });
      }
      if (url.endsWith('/api/v1/auth/login')) {
        denyList = false;
        return jsonResponse(200, { token: tok2, user: makeUser() });
      }
      if (url.endsWith('/api/v1/saved') && (!init?.method || init.method === 'GET')) {
        if (denyList) {
          return jsonResponse(403, { error: { code: 'FORBIDDEN_ROLE', message: 'Denied' } });
        }
        return jsonResponse(200, {
          items: [
            {
              property_id: PROP_A.id,
              saved_at: '2026-12-12T00:00:00Z',
              available: true,
              property: PROP_A,
            },
          ],
          total: 1,
          limit: 200,
        });
      }
      if (url.endsWith(`/api/v1/saved/${PROP_B.id}`) && init?.method === 'POST') {
        if (denyList) {
          writeCallsAfterDenial += 1;
          return jsonResponse(403, { error: { code: 'FORBIDDEN_ROLE', message: 'Denied' } });
        }
        return empty204();
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    function DenialHarness() {
      const auth = useAuth();
      const saved = useSavedProperties();
      return (
        <View>
          <Text testID="dn-ready">{String(saved?.ready ?? false)}</Text>
          <Text testID="dn-a">{String(saved?.isSaved(PROP_A.id) ?? false)}</Text>
          <Text testID="dn-b">{String(saved?.isSaved(PROP_B.id) ?? false)}</Text>
          <Pressable
            testID="dn-save-b"
            onPress={() => saved?.toggle({ id: PROP_B.id, name: PROP_B.name })}
          />
          <Pressable testID="dn-refetch" onPress={() => saved?.list.refetch()} />
          <Pressable testID="dn-logout" onPress={() => void auth.logout()} />
          <Pressable
            testID="dn-login"
            onPress={() => void auth.login('student1@example.com', 'Password123!')}
          />
        </View>
      );
    }

    const view = await renderWithRealProviders(<DenialHarness />);
    await waitFor(() => expect(view.getByTestId('dn-ready').props.children).toBe('true'));
    expect(view.getByTestId('dn-a').props.children).toBe('true');

    // Trigger 403 denial on refresh while /auth/me still returns 200 for the same tenant
    denyList = true;
    await act(async () => {
      await fireEvent.press(view.getByTestId('dn-refetch'));
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    // Must lock down ready, conceal saved state, and bound /auth/me revalidation
    expect(view.getByTestId('dn-ready').props.children).toBe('false');
    expect(view.getByTestId('dn-a').props.children).toBe('false');
    expect(meCalls).toBe(2);

    // Attempting Save while denied must not set optimistic intent or dispatch POST /saved
    await act(async () => {
      await fireEvent.press(view.getByTestId('dn-save-b'));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(view.getByTestId('dn-b').props.children).toBe('false');
    expect(writeCallsAfterDenial).toBe(0);

    // Fresh authorization transition (logout + login) recovers saved state
    await fireEvent.press(view.getByTestId('dn-logout'));
    await waitFor(() => expect(view.getByTestId('dn-ready').props.children).toBe('false'));
    await fireEvent.press(view.getByTestId('dn-login'));
    await waitFor(() => expect(view.getByTestId('dn-ready').props.children).toBe('true'));
    expect(view.getByTestId('dn-a').props.children).toBe('true');
    await act(async () => {
      view.unmount();
    });
  });

  it('does not treat mutation PROPERTY_NOT_FOUND (404) as account-wide authorization denial', async () => {
    mockStoredToken = 'j'.repeat(43);
    let meCalls = 0;

    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/v1/auth/me')) {
        meCalls += 1;
        return jsonResponse(200, { user: makeUser(), profile: null });
      }
      if (url.endsWith('/api/v1/saved') && (!init?.method || init.method === 'GET')) {
        return jsonResponse(200, {
          items: [
            {
              property_id: PROP_A.id,
              saved_at: '2026-12-12T00:00:00Z',
              available: true,
              property: PROP_A,
            },
          ],
          total: 1,
          limit: 200,
        });
      }
      if (url.endsWith(`/api/v1/saved/${PROP_B.id}`) && init?.method === 'POST') {
        return jsonResponse(404, { error: { code: 'PROPERTY_NOT_FOUND', message: 'Not found' } });
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    function NotFoundHarness() {
      const saved = useSavedProperties();
      return (
        <View>
          <Text testID="nf-ready">{String(saved?.ready ?? false)}</Text>
          <Text testID="nf-a">{String(saved?.isSaved(PROP_A.id) ?? false)}</Text>
          <Text testID="nf-b">{String(saved?.isSaved(PROP_B.id) ?? false)}</Text>
          <Pressable
            testID="nf-save-b"
            onPress={() => saved?.toggle({ id: PROP_B.id, name: PROP_B.name })}
          />
        </View>
      );
    }

    const view = await renderWithRealProviders(<NotFoundHarness />);
    await waitFor(() => expect(view.getByTestId('nf-ready').props.children).toBe('true'));

    await act(async () => {
      await fireEvent.press(view.getByTestId('nf-save-b'));
      await new Promise((resolve) => setTimeout(resolve, 25));
    });

    // Property B rolls back, but account remains ready and Property A stays saved
    expect(view.getByTestId('nf-ready').props.children).toBe('true');
    expect(view.getByTestId('nf-a').props.children).toBe('true');
    expect(view.getByTestId('nf-b').props.children).toBe('false');
    expect(meCalls).toBe(1);
    await act(async () => {
      view.unmount();
    });
  });

  it('prevents stale GET initiated before a newer mutation denial from clearing denial or restoring state', async () => {
    mockStoredToken = 'k'.repeat(43);
    const staleGet = deferred<Response>();
    let getCount = 0;
    let postAfterDenial = 0;

    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse(200, { user: makeUser(), profile: null });
      }
      if (url.endsWith('/api/v1/saved') && (!init?.method || init.method === 'GET')) {
        getCount += 1;
        if (getCount === 1) {
          return jsonResponse(200, { items: [], total: 0, limit: 200 });
        }
        if (getCount === 2) {
          // 1. Saved-list GET begins and stays in flight while mutation denies
          return staleGet.promise;
        }
        // 5. Fresh GET initiated after latest denial restores authorized state
        return jsonResponse(200, {
          items: [
            {
              property_id: PROP_A.id,
              saved_at: '2026-12-12T00:00:00Z',
              available: true,
              property: PROP_A,
            },
          ],
          total: 1,
          limit: 200,
        });
      }
      if (url.endsWith(`/api/v1/saved/${PROP_B.id}`) && init?.method === 'POST') {
        if (getCount >= 3) {
          return empty204();
        }
        if (postAfterDenial > 0) {
          postAfterDenial += 1;
          return empty204();
        }
        postAfterDenial = 1;
        return jsonResponse(403, { error: { code: 'FORBIDDEN_ROLE', message: 'Denied' } });
      }
      return jsonResponse(404, {});
    }) as unknown as typeof fetch;

    function RaceHarness() {
      const saved = useSavedProperties();
      return (
        <View>
          <Text testID="rc-ready">{String(saved?.ready ?? false)}</Text>
          <Text testID="rc-status">{saved?.list.status ?? 'none'}</Text>
          <Text testID="rc-a">{String(saved?.isSaved(PROP_A.id) ?? false)}</Text>
          <Text testID="rc-b">{String(saved?.isSaved(PROP_B.id) ?? false)}</Text>
          <Pressable
            testID="rc-save-b"
            onPress={() => saved?.toggle({ id: PROP_B.id, name: PROP_B.name })}
          />
          <Pressable testID="rc-refetch" onPress={() => saved?.list.refetch()} />
        </View>
      );
    }

    const view = await renderWithRealProviders(<RaceHarness />);
    await waitFor(() => expect(view.getByTestId('rc-ready').props.children).toBe('true'));

    // 1. Start GET #2 (in-flight)
    await act(async () => {
      await fireEvent.press(view.getByTestId('rc-refetch'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(getCount).toBe(2);

    // 2. Concurrent mutation receives account-wide 403 denial
    await act(async () => {
      await fireEvent.press(view.getByTestId('rc-save-b'));
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
    expect(view.getByTestId('rc-ready').props.children).toBe('false');
    expect(view.getByTestId('rc-status').props.children).toBe('error');

    // 3. Earlier GET #2 returns 200 with PROP_A: must NOT clear denial or repopulate PROP_A
    await act(async () => {
      staleGet.resolve(
        jsonResponse(200, {
          items: [
            {
              property_id: PROP_A.id,
              saved_at: '2026-12-12T00:00:00Z',
              available: true,
              property: PROP_A,
            },
          ],
          total: 1,
          limit: 200,
        }),
      );
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
    expect(view.getByTestId('rc-ready').props.children).toBe('false');
    expect(view.getByTestId('rc-status').props.children).toBe('error');
    expect(view.getByTestId('rc-a').props.children).toBe('false');

    // 4. Writes remain blocked while denied
    await act(async () => {
      await fireEvent.press(view.getByTestId('rc-save-b'));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    expect(postAfterDenial).toBe(1);

    // 5. Fresh GET #3 initiated after latest denial restores authorized state
    await act(async () => {
      await fireEvent.press(view.getByTestId('rc-refetch'));
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
    expect(view.getByTestId('rc-ready').props.children).toBe('true');
    expect(view.getByTestId('rc-status').props.children).toBe('success');
    expect(view.getByTestId('rc-a').props.children).toBe('true');

    await act(async () => {
      view.unmount();
    });
  });
});
