import React from 'react';
import { AppState, Text } from 'react-native';
import { act, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from '../providers/auth-context';
import { ApiError } from '../lib/api-client';
import * as authApi from '../lib/auth-api';
import { secureAuthStore, SecureStorageError } from '../lib/secure-auth-store';

jest.mock('../lib/secure-auth-store', () => {
  const actual = jest.requireActual('../lib/secure-auth-store');
  return {
    ...actual,
    secureAuthStore: {
      getSessionToken: jest.fn(),
      setSessionToken: jest.fn(),
      clearSessionToken: jest.fn(),
    },
  };
});

jest.mock('../lib/auth-api', () => {
  const actual = jest.requireActual('../lib/auth-api');
  return {
    ...actual,
    loginApi: jest.fn(),
    fetchMeApi: jest.fn(),
    logoutApi: jest.fn(),
  };
});

const mockedStore = jest.mocked(secureAuthStore);
const mockedAuthApi = jest.mocked(authApi);

function Probe({ onReady }: { onReady: (ctx: ReturnType<typeof useAuth>) => void }) {
  const ctx = useAuth();
  React.useEffect(() => {
    onReady(ctx);
  }, [ctx, onReady]);
  return <Text testID="auth-status">{ctx.status}</Text>;
}

describe('AuthProvider lifecycle and concurrency (T-14M)', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    jest.clearAllMocks();
    mockedAuthApi.logoutApi.mockResolvedValue({ status: 'ok' });
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false } },
    });
    mockedStore.getSessionToken.mockResolvedValue(null);
    mockedStore.setSessionToken.mockResolvedValue();
    mockedStore.clearSessionToken.mockResolvedValue(true);
  });

  const renderWithProvider = async () => {
    let latest!: ReturnType<typeof useAuth>;
    const utils = await render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Probe
            onReady={(ctx) => {
              latest = ctx;
            }}
          />
        </AuthProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(latest.status).not.toBe('loading'));
    return { ...utils, getCtx: () => latest };
  };

  it('restores valid session from SecureStore and /auth/me', async () => {
    mockedStore.getSessionToken.mockResolvedValueOnce('valid_opaque_token_12345678');
    mockedAuthApi.fetchMeApi.mockResolvedValueOnce({
      user: {
        id: 'u1',
        email: 'student@icfai.edu.in',
        role: 'tenant',
        status: 'active',
        email_verified: true,
        created_at: '2026-01-01T00:00:00Z',
      },
      profile: null,
    });

    const { getCtx } = await renderWithProvider();
    expect(getCtx().status).toBe('authenticated');
    expect(getCtx().user?.email).toBe('student@icfai.edu.in');
    expect(getCtx().credentialForUser('u1')).toBe('valid_opaque_token_12345678');
    expect(() => getCtx().credentialForUser('u2')).toThrow();
    const updated = { full_name: 'Updated Student', preferred_areas: [] };
    await act(async () => getCtx().syncProfile('u2', updated));
    expect(getCtx().profile).toBeNull();
    await act(async () => getCtx().syncProfile('u1', updated));
    expect(getCtx().profile).toEqual(updated);
    await act(async () => {
      await getCtx().logout();
    });
    expect(() => getCtx().credentialForUser('u1')).toThrow();
    expect(getCtx().profile).toBeNull();
  });

  it('does not establish authenticated state when SecureStore write fails', async () => {
    mockedAuthApi.loginApi.mockResolvedValueOnce({
      token: 'opaque_token_from_server_12345',
      user: {
        id: 'u1',
        email: 'student@icfai.edu.in',
        role: 'tenant',
        status: 'active',
        email_verified: true,
        created_at: '2026-01-01T00:00:00Z',
      },
    });
    mockedStore.setSessionToken.mockRejectedValueOnce(
      new SecureStorageError('Keychain write failed'),
    );

    const { getCtx } = await renderWithProvider();
    await expect(
      act(async () => {
        await getCtx().login('student@icfai.edu.in', 'StrongPass#2026');
      }),
    ).rejects.toThrow(SecureStorageError);
    expect(getCtx().status).toBe('guest');
    expect(getCtx().user).toBeNull();
  });

  it('clears SecureStore, clears QueryClient cache, and surfaces offline logout warning', async () => {
    queryClient.setQueryData(['private-saved'], ['stay-1']);
    mockedStore.getSessionToken.mockResolvedValueOnce('valid_opaque_token_12345678');
    mockedAuthApi.fetchMeApi.mockResolvedValueOnce({
      user: {
        id: 'u1',
        email: 'student@icfai.edu.in',
        role: 'tenant',
        status: 'active',
        email_verified: true,
        created_at: '2026-01-01T00:00:00Z',
      },
      profile: null,
    });
    mockedAuthApi.logoutApi.mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Offline', 0));

    const { getCtx } = await renderWithProvider();
    let result!: Awaited<ReturnType<ReturnType<typeof useAuth>['logout']>>;
    await act(async () => {
      result = await getCtx().logout();
    });

    expect(result.serverRevoked).toBe(false);
    expect(result.warning).toContain('could not be confirmed offline');
    expect(mockedStore.clearSessionToken).toHaveBeenCalled();
    expect(queryClient.getQueryData(['private-saved'])).toBeUndefined();
    expect(getCtx().status).toBe('guest');
  });

  it('handles disabled auth 404 safely without crashing', async () => {
    mockedStore.getSessionToken.mockResolvedValueOnce('valid_opaque_token_12345678');
    mockedAuthApi.fetchMeApi.mockRejectedValueOnce(new ApiError('NOT_FOUND', 'Not found', 404));

    const { getCtx } = await renderWithProvider();
    expect(getCtx().authDisabled).toBe(true);
    expect(getCtx().status).toBe('guest');
    expect(mockedStore.clearSessionToken).toHaveBeenCalled();
  });

  it('ignores stale refreshSession response after newer logout', async () => {
    let resolveMe!: (v: authApi.MeResponse) => void;
    mockedStore.getSessionToken.mockResolvedValue('valid_opaque_token_12345678');
    mockedAuthApi.fetchMeApi.mockImplementationOnce(
      () =>
        new Promise((res) => {
          resolveMe = res;
        }),
    );
    mockedAuthApi.logoutApi.mockResolvedValueOnce({ status: 'ok' });

    let latest!: ReturnType<typeof useAuth>;
    await render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Probe
            onReady={(ctx) => {
              latest = ctx;
            }}
          />
        </AuthProvider>
      </QueryClientProvider>,
    );

    await act(async () => {
      await latest.logout();
    });

    await act(async () => {
      resolveMe({
        user: {
          id: 'u1',
          email: 'stale@icfai.edu.in',
          role: 'tenant',
          status: 'active',
          email_verified: true,
          created_at: '2026-01-01T00:00:00Z',
        },
        profile: null,
      });
    });

    expect(latest.status).toBe('guest');
    expect(latest.user).toBeNull();
  });
  const existingUser: authApi.UserResponse = {
    id: 'a',
    email: 'a@example.test',
    role: 'tenant',
    status: 'active',
    email_verified: true,
    created_at: '2026-01-01T00:00:00Z',
  };

  it('waits for a delayed rotation write before revalidation and queued logout', async () => {
    let stored = 'old';
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockedStore.getSessionToken.mockImplementation(async () => stored);
    mockedStore.setSessionToken.mockImplementationOnce(async (next) => {
      await gate;
      stored = next;
    });
    mockedAuthApi.fetchMeApi.mockResolvedValue({ user: existingUser, profile: null });
    mockedAuthApi.loginApi.mockResolvedValueOnce({ user: existingUser, token: 'replacement' });
    const { getCtx } = await renderWithProvider();
    let login!: Promise<authApi.UserResponse>,
      refresh!: Promise<authApi.UserResponse | null>,
      logout!: Promise<unknown>;
    await act(async () => {
      login = getCtx().login(existingUser.email, 'synthetic');
    });
    expect(mockedStore.setSessionToken).toHaveBeenCalledWith('replacement');
    await act(async () => {
      refresh = getCtx().refreshSession();
      logout = getCtx().logout();
    });
    expect(mockedAuthApi.fetchMeApi).toHaveBeenCalledTimes(1);
    expect(mockedAuthApi.logoutApi).not.toHaveBeenCalled();
    await act(async () => {
      release();
      await Promise.all([login, refresh, logout]);
    });
    expect(mockedAuthApi.loginApi).toHaveBeenCalledWith(
      { email: existingUser.email, password: 'synthetic' },
      'old',
    );
    expect(mockedAuthApi.logoutApi).toHaveBeenCalledWith('replacement');
    expect(getCtx().status).toBe('guest');
  });

  it('isolates a new identity from a pending query and a stale unauthorized refresh', async () => {
    let rejectMe!: (err: Error) => void, finishQuery!: (value: string) => void;
    mockedStore.getSessionToken.mockResolvedValue('old');
    mockedAuthApi.fetchMeApi
      .mockResolvedValueOnce({ user: existingUser, profile: null })
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectMe = reject;
          }),
      );
    const { getCtx } = await renderWithProvider();
    const query = queryClient
      .fetchQuery({
        queryKey: ['private'],
        queryFn: () =>
          new Promise<string>((resolve) => {
            finishQuery = resolve;
          }),
      })
      .catch(() => undefined);
    let refresh!: Promise<unknown>;
    await act(async () => {
      refresh = getCtx().refreshSession();
    });
    await act(async () => {
      await getCtx().logout();
    });
    const next = { ...existingUser, id: 'b', email: 'b@example.test' };
    mockedAuthApi.loginApi.mockResolvedValueOnce({ user: next, token: 'replacement' });
    await act(async () => {
      await getCtx().login(next.email, 'synthetic');
    });
    await act(async () => {
      rejectMe(new ApiError('SESSION_EXPIRED', 'Expired', 401));
      finishQuery('old-user-data');
      await Promise.all([query, refresh]);
    });
    expect(queryClient.getQueryData(['private'])).toBeUndefined();
    expect(getCtx().user?.id).toBe('b');
    expect(mockedStore.clearSessionToken).toHaveBeenCalledTimes(1);
  });

  it('never confirms server revocation from a forbidden response', async () => {
    mockedStore.getSessionToken.mockResolvedValue('old');
    mockedAuthApi.fetchMeApi.mockResolvedValueOnce({ user: existingUser, profile: null });
    mockedAuthApi.logoutApi.mockRejectedValueOnce(new ApiError('FORBIDDEN', 'Denied', 403));
    const { getCtx } = await renderWithProvider();
    await act(async () => {
      expect((await getCtx().logout()).serverRevoked).toBe(false);
    });
    expect(getCtx().status).toBe('guest');
  });

  it('withholds the identity on foreground when SecureStore cannot restore it', async () => {
    const subscription = jest
      .spyOn(AppState, 'addEventListener')
      .mockReturnValue({ remove: jest.fn() } as unknown as ReturnType<
        typeof AppState.addEventListener
      >);
    try {
      mockedStore.getSessionToken.mockResolvedValueOnce('old').mockResolvedValueOnce(null);
      mockedAuthApi.fetchMeApi.mockResolvedValueOnce({ user: existingUser, profile: null });
      const { getCtx } = await renderWithProvider();
      const listener = subscription.mock.calls.find(([event]) => event === 'change')![1];
      await act(async () => {
        listener('background');
      });
      expect(getCtx().status).toBe('loading');
      await act(async () => {
        listener('active');
      });
      expect(getCtx().status).toBe('guest');
      expect(getCtx().user).toBeNull();
    } finally {
      subscription.mockRestore();
    }
  });

  it('increments sessionGeneration on same-user token replacement and blocks credentialForUser while revalidating', async () => {
    const subscription = jest
      .spyOn(AppState, 'addEventListener')
      .mockReturnValue({ remove: jest.fn() } as unknown as ReturnType<
        typeof AppState.addEventListener
      >);
    try {
      mockedStore.getSessionToken
        .mockResolvedValueOnce('tok-1')
        .mockResolvedValueOnce('tok-1')
        .mockResolvedValueOnce('tok-2');
      mockedAuthApi.fetchMeApi.mockResolvedValue({ user: existingUser, profile: null });
      const { getCtx } = await renderWithProvider();
      const genAfterInitial = getCtx().sessionGeneration;
      expect(getCtx().credentialForUser(existingUser.id)).toBe('tok-1');

      const listener = subscription.mock.calls.find(([event]) => event === 'change')![1];
      await act(async () => {
        listener('background');
      });
      expect(getCtx().status).toBe('loading');
      expect(() => getCtx().credentialForUser(existingUser.id)).toThrow(
        'Session changed before request',
      );

      await act(async () => {
        listener('active');
      });
      expect(getCtx().sessionGeneration).toBe(genAfterInitial);
      expect(getCtx().credentialForUser(existingUser.id)).toBe('tok-1');

      await act(async () => {
        await getCtx().refreshSession();
      });
      expect(getCtx().sessionGeneration).toBe(genAfterInitial + 1);
      expect(getCtx().credentialForUser(existingUser.id)).toBe('tok-2');
    } finally {
      subscription.mockRestore();
    }
  });
});
