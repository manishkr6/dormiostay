/**
 * Unsaved host application entries and the session, with the real `AuthProvider`: only `/auth/me`,
 * secure storage, the app state and the application's own requests are controlled.
 */
import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import '../test-support/query-notifications';
import { HostApplicationSection } from '../components/host-application-section';
import { ApiError } from '../lib/api-client';
import * as authApi from '../lib/auth-api';
import { keptHostApplicationEntries } from '../lib/host-application-draft';
import { secureAuthStore } from '../lib/secure-auth-store';
import { endSession } from '../lib/session-end';
import { AuthProvider, useAuth } from '../providers/auth-context';

jest.mock('../lib/secure-auth-store', () => ({
  ...jest.requireActual('../lib/secure-auth-store'),
  secureAuthStore: {
    getSessionToken: jest.fn(),
    setSessionToken: jest.fn(),
    clearSessionToken: jest.fn(),
  },
}));
jest.mock('../lib/auth-api', () => ({
  ...jest.requireActual('../lib/auth-api'),
  loginApi: jest.fn(),
  fetchMeApi: jest.fn(),
  logoutApi: jest.fn(),
}));
const mockRequest = jest.fn();
jest.mock('../lib/client', () => ({ apiClient: (...args: unknown[]) => mockRequest(...args) }));
jest.mock('../lib/master-data-api', () => ({
  usePublicMasterData: () => ({
    locations: {
      data: [
        {
          id: 'loc-tadong',
          name: 'Tadong',
          type: 'neighbourhood',
          parent_id: null,
          latitude: null,
          longitude: null,
          aliases: [],
          display_order: 1,
        },
      ],
      isLoading: false,
      error: null,
    },
  }),
}));

const store = jest.mocked(secureAuthStore);
const api = jest.mocked(authApi);
const owner = (id: string) =>
  ({
    id,
    email: `${id}@example.com`,
    role: 'owner',
    status: 'active',
    email_verified: true,
  }) as authApi.UserResponse;
const OFFLINE = new ApiError('NETWORK_ERROR', 'Network error');
const ADDRESS = '5th Mile Tadong';

let auth: ReturnType<typeof useAuth>;
let appState: (state: AppStateStatus) => void;
function Probe() {
  const value = useAuth();
  React.useEffect(() => {
    auth = value;
  });
  return null;
}

const field = (name: RegExp) => screen.getByLabelText(name);
const type = async (name: RegExp, value: string) => {
  await fireEvent.changeText(field(name), value);
};
const returnToApp = async () => {
  await act(async () => appState('background'));
  await act(async () => appState('active'));
};
const formIsBack = () => waitFor(() => expect(field(/^Property address/)).toBeTruthy());

async function openWithEntries() {
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
        }
      >
        <AuthProvider>
          <Probe />
          <HostApplicationSection />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  await formIsBack();
  await type(/^Legal full name/, 'Karma Bhutia');
  await type(/^PG \/ Hostel name/, 'Tashi House');
  await type(/^Contact phone/, '9800000046');
  await type(/^Property address/, ADDRESS);
  await type(/^Additional notes/, 'Two rooms');
}

beforeEach(() => {
  jest.clearAllMocks();
  endSession({ interrupted: false, nextUserId: null });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    appState = handler as typeof appState;
    return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  store.getSessionToken.mockResolvedValue('token-a');
  store.setSessionToken.mockResolvedValue();
  store.clearSessionToken.mockResolvedValue(true);
  api.fetchMeApi.mockResolvedValue({ user: owner('owner-a'), profile: null });
  api.logoutApi.mockResolvedValue({ status: 'ok' });
  mockRequest.mockResolvedValue({ application: null });
});
afterEach(() => jest.restoreAllMocks());

it('hides the form while the server cannot be reached, and brings the entries back', async () => {
  await openWithEntries();
  api.fetchMeApi.mockRejectedValue(OFFLINE);
  await returnToApp();

  expect(auth.status).toBe('guest');
  expect(auth.user).toBeNull();
  expect(() => auth.credentialForUser('owner-a')).toThrow();
  expect(screen.queryByLabelText(/^Property address/)).toBeNull();
  expect(screen.queryByDisplayValue(ADDRESS)).toBeNull();

  // A second failed return must not lose them either.
  await returnToApp();
  expect(auth.status).toBe('guest');

  api.fetchMeApi.mockResolvedValue({ user: owner('owner-a'), profile: null });
  await returnToApp();
  await formIsBack();
  expect(field(/^Legal full name/).props.value).toBe('Karma Bhutia');
  expect(field(/^PG \/ Hostel name/).props.value).toBe('Tashi House');
  expect(field(/^Contact phone/).props.value).toBe('9800000046');
  expect(field(/^Property address/).props.value).toBe(ADDRESS);
  expect(field(/^Additional notes/).props.value).toBe('Two rooms');
});

it('brings the entries back when the same owner signs in with the password', async () => {
  await openWithEntries();
  api.fetchMeApi.mockRejectedValue(OFFLINE);
  await returnToApp();
  api.loginApi.mockResolvedValue({ user: owner('owner-a'), token: 'token-a2' } as never);
  await act(async () => {
    await auth.login('owner-a@example.com', 'x');
  });
  await formIsBack();
  expect(field(/^Property address/).props.value).toBe(ADDRESS);
});

it.each(['session check', 'password'])(
  'never shows them to another owner, who signs in by %s, and erases them',
  async (how) => {
    await openWithEntries();
    api.fetchMeApi.mockRejectedValue(OFFLINE);
    await returnToApp();
    if (how === 'password') {
      api.loginApi.mockResolvedValue({ user: owner('owner-b'), token: 'token-b' } as never);
      await act(async () => {
        await auth.login('owner-b@example.com', 'x');
      });
    } else {
      store.getSessionToken.mockResolvedValue('token-b');
      api.fetchMeApi.mockResolvedValue({ user: owner('owner-b'), profile: null });
      await returnToApp();
    }
    await formIsBack();
    expect(auth.user?.id).toBe('owner-b');
    expect(field(/^Property address/).props.value).toBe('');
    expect(field(/^Contact phone/).props.value).toBe('');
    expect(keptHostApplicationEntries('owner-a')).toEqual({});
  },
);

it('erases them at an explicit sign-out', async () => {
  await openWithEntries();
  expect(keptHostApplicationEntries('owner-a').propertyAddress).toBe(ADDRESS);
  await act(async () => {
    await auth.logout();
  });
  expect(keptHostApplicationEntries('owner-a')).toEqual({});
});

it('erases them when the server refuses the session', async () => {
  await openWithEntries();
  api.fetchMeApi.mockRejectedValue(new ApiError('SESSION_REVOKED', 'Revoked', 401));
  await returnToApp();
  await waitFor(() => expect(auth.status).toBe('guest'));
  expect(keptHostApplicationEntries('owner-a')).toEqual({});
});

it.each([
  ['Save Draft', 'draft'],
  ['Submit application', 'submitted'],
])('erases them once "%s" has stored them', async (button, status) => {
  const application = {
    id: 'app-1',
    status: 'draft',
    legal_name: 'Karma Bhutia',
    business_name: null,
    contact_phone: '+91 9800000046',
    property_address: 'Old address',
    city_location_id: null,
    notes: null,
    admin_feedback: null,
    documents: [
      { id: 'd1', doc_type: 'property_proof', status: 'uploaded', content_type: 'image/png' },
    ],
  };
  mockRequest.mockImplementation(async (_path: string, options?: { method?: string }) =>
    options?.method ? { ...application, status, property_address: ADDRESS } : { application },
  );
  await openWithEntries();
  if (status === 'submitted') {
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
  }
  await fireEvent.press(screen.getByRole('button', { name: button }));
  await waitFor(() => expect(keptHostApplicationEntries('owner-a')).toEqual({}));
  if (status === 'draft') expect(field(/^Property address/).props.value).toBe(ADDRESS);
});

it('keeps them when saving fails', async () => {
  await openWithEntries();
  mockRequest.mockRejectedValue(OFFLINE);
  await fireEvent.press(screen.getByRole('button', { name: 'Save Draft' }));
  await waitFor(() => expect(screen.getByText('Network error')).toBeTruthy());
  expect(keptHostApplicationEntries('owner-a').propertyAddress).toBe(ADDRESS);
});

it('erases them after a submission whose answer was lost, so they never cover later corrections', async () => {
  let application = {
    id: 'app-1',
    status: 'draft',
    legal_name: 'Karma Bhutia',
    business_name: null,
    contact_phone: '+91 9800000046',
    property_address: 'Old address',
    city_location_id: null,
    notes: null,
    admin_feedback: null,
    documents: [
      { id: 'd1', doc_type: 'property_proof', status: 'uploaded', content_type: 'image/png' },
    ],
  };
  mockRequest.mockImplementation(async (_path: string, options?: { method?: string }) => {
    if (!options?.method) return { application };
    application = { ...application, status: 'submitted', property_address: ADDRESS };
    throw OFFLINE;
  });
  await openWithEntries();
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Submit application' }));
  await waitFor(() => expect(application.status).toBe('submitted'));
  api.fetchMeApi.mockRejectedValue(OFFLINE);
  await returnToApp();
  // Until the server is asked again, nobody knows whether it was submitted.
  expect(keptHostApplicationEntries('owner-a').propertyAddress).toBe(ADDRESS);

  api.fetchMeApi.mockResolvedValue({ user: owner('owner-a'), profile: null });
  await returnToApp();
  await waitFor(() => expect(keptHostApplicationEntries('owner-a')).toEqual({}));

  // A reviewer returns it, and the owner corrects it on Web.
  application = { ...application, status: 'needs_info', property_address: 'Corrected on Web' };
  api.fetchMeApi.mockRejectedValue(OFFLINE);
  await returnToApp();
  api.fetchMeApi.mockResolvedValue({ user: owner('owner-a'), profile: null });
  await returnToApp();
  await formIsBack();
  expect(field(/^Property address/).props.value).toBe('Corrected on Web');
});
