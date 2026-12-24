/** What follows a confirmed verification link, over the real AuthProvider and API client. */
jest.mock('expo-constants', () => ({ expoConfig: { scheme: 'dormiostay' } }));
jest.mock('../lib/client', () => {
  const { createApiClient } = jest.requireActual('../lib/api-client');
  return {
    apiClient: createApiClient('https://api.dormiostay.test/api/v1', {
      fetch: (url: string, init: RequestInit) => mockFetch(url, init),
    }),
  };
});
const mockStore = { token: null as string | null, clears: true };
jest.mock('../lib/secure-auth-store', () => ({
  ...jest.requireActual('../lib/secure-auth-store'),
  secureAuthStore: {
    getSessionToken: jest.fn(async () => mockStore.token),
    setSessionToken: jest.fn(),
    clearSessionToken: jest.fn(async () => {
      if (mockStore.clears) mockStore.token = null;
      return mockStore.clears;
    }),
  },
}));
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { redirectSystemPath } from '../../app/+native-intent';
import VerifyEmailScreen from '../../app/auth/verify-email';
import { AuthProvider } from '../providers/auth-context';

const server = {
  role: 'owner' as 'owner' | 'tenant',
  verified: false,
  onVerify: () => {},
  holdMe: null as Promise<void> | null,
  posts: [] as string[],
};

async function mockFetch(url: string, init: RequestInit): Promise<Response> {
  const path = new URL(url).pathname.replace('/api/v1', '');
  if (init.method === 'POST') server.posts.push(path);
  let body: unknown = { status: 'ok' };
  if (path === '/auth/me') {
    await server.holdMe;
    body = {
      user: {
        id: '00000000-0000-4000-8000-000000000001',
        email: 'account-a@example.com',
        role: server.role,
        status: 'active',
        email_verified: server.verified,
        created_at: '2026-12-01T00:00:00Z',
      },
      profile: null,
    };
  } else if (path === '/auth/verify-email') {
    server.onVerify();
    body = { status: 'ok', message: 'Email verified successfully.' };
  }
  return {
    ok: true,
    status: 200,
    redirected: false,
    url: '',
    headers: new Headers(),
    json: async () => body,
  } as unknown as Response;
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });
const verify = () => screen.getByRole('button', { name: 'Verify Email Address' });
const press = async (name: string) => {
  await fireEvent.press(screen.getByRole('button', { name }));
  await settle();
};

let links = 0;
async function openLink() {
  // Each test uses its own token: a confirmed link is consumed.
  redirectSystemPath({
    path: `https://dormiostay.com/verify-email#token=synthetic_verify_${1000 + links++}`,
    initial: true,
  });
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 44, left: 0, right: 0, bottom: 34 },
      }}
    >
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <VerifyEmailScreen />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>,
  );
  await settle();
}

beforeEach(() => {
  mockReplace.mockClear();
  Object.assign(mockStore, { token: 'a'.repeat(43), clears: true });
  Object.assign(server, {
    role: 'owner',
    verified: false,
    onVerify: () => {},
    holdMe: null,
    posts: [],
  });
});

const MISMATCH =
  /This link may belong to another account\. You’re signed in as account-a@example\.com/;
const SIGN_OUT = 'Sign out of account-a@example.com';

it.each([
  ['owner', 'Continue to host application', '/owner/application'],
  ['tenant', 'Find a stay', '/tenant'],
] as const)('offers a newly verified %s "%s"', async (role, label, destination) => {
  server.role = role;
  server.onVerify = () => (server.verified = true);
  await openLink();
  expect(server.posts).toEqual([]);
  await fireEvent.press(verify());
  await settle();
  expect(server.posts).toEqual(['/auth/verify-email']);
  expect(screen.queryByText(MISMATCH)).toBeNull();
  expect(mockReplace).not.toHaveBeenCalled();
  await press(label);
  expect(mockReplace).toHaveBeenCalledWith(destination);
});

it('keeps "Continue to Sign In" without a session, and never signs in by itself', async () => {
  mockStore.token = null;
  await openLink();
  await fireEvent.press(verify());
  await settle();
  expect(screen.queryByText(MISMATCH)).toBeNull();
  await press('Continue to Sign In');
  expect(mockReplace).toHaveBeenCalledWith('/auth/login');
  expect(server.posts).toEqual(['/auth/verify-email']);
});

it.each([
  ['is still unverified', false],
  ['was already verified', true],
])('explains a mismatch when the signed-in account %s, and signs out', async (_, verified) => {
  server.verified = verified;
  await openLink();
  await fireEvent.press(verify());
  await settle();
  expect(screen.getByText(MISMATCH)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Continue|Find a stay/ })).toBeNull();
  await press(SIGN_OUT);
  expect(server.posts).toEqual(['/auth/verify-email', '/auth/logout']);
  expect(mockReplace).toHaveBeenCalledWith('/auth/login');
});

it('keeps the mismatch message and shows the error when sign-out fails, then allows a retry', async () => {
  mockStore.clears = false;
  await openLink();
  await fireEvent.press(verify());
  await settle();
  await press(SIGN_OUT);
  expect(screen.getByText(MISMATCH)).toBeTruthy();
  expect(screen.getByText(/Device credential removal failed/)).toBeTruthy();
  expect(mockReplace).not.toHaveBeenCalled();

  mockStore.clears = true;
  await press(SIGN_OUT);
  expect(mockReplace).toHaveBeenCalledWith('/auth/login');
});

it('waits for the first session check before the link can be confirmed', async () => {
  let release!: () => void;
  server.holdMe = new Promise((resolve) => (release = resolve));
  await openLink();
  expect(verify()).toBeDisabled();
  await fireEvent.press(verify());
  expect(server.posts).toEqual([]);
  await act(async () => release());
  await settle();
  expect(verify()).toBeEnabled();
});

it('says it is checking, not that accounts differ, until the session was read again', async () => {
  let release!: () => void;
  server.onVerify = () => {
    server.verified = true;
    server.holdMe = new Promise((resolve) => (release = resolve));
  };
  await openLink();
  await fireEvent.press(verify());
  await settle();
  expect(screen.getByLabelText('Checking your session')).toBeTruthy();
  expect(screen.queryByText(MISMATCH)).toBeNull();
  await act(async () => release());
  await settle();
  expect(screen.getByRole('button', { name: 'Continue to host application' })).toBeTruthy();
});
