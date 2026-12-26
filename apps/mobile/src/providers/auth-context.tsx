import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, Platform } from 'react-native';
import { focusManager, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../lib/api-client';
import {
  fetchMeApi,
  formatAuthError,
  loginApi,
  logoutApi,
  type ProfileResponse,
  type UserResponse,
} from '../lib/auth-api';
import { secureAuthStore } from '../lib/secure-auth-store';
import { endSession, type SessionEnd } from '../lib/session-end';

export type AuthStatus = 'loading' | 'authenticated' | 'guest';

export interface LogoutResult {
  serverRevoked: boolean;
  warning?: string;
}

export interface AuthContextValue {
  status: AuthStatus;
  sessionGeneration: number;
  user: UserResponse | null;
  profile: ProfileResponse | null;
  authDisabled: boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  login: (email: string, password: string) => Promise<UserResponse>;
  logout: () => Promise<LogoutResult>;
  syncProfile: (id: string, updated: ProfileResponse) => void;
  credentialForUser: (id: string) => string;
  refreshSession: (options?: { silent?: boolean }) => Promise<UserResponse | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const SIGNED_OUT: SessionEnd = { interrupted: false, nextUserId: null };

const REVOKED_CODES = new Set([
  'UNAUTHORIZED',
  'SESSION_EXPIRED',
  'SESSION_REVOKED',
  'ACCOUNT_SUSPENDED',
  'ACCOUNT_BANNED',
  'ADMIN_NATIVE_ACCESS_DISALLOWED',
  'INVALID_CREDENTIAL',
]);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [sessionGeneration, setSessionGeneration] = useState(0);
  const generation = useRef(0);
  const validated = useRef(false);
  const [user, setUser] = useState<UserResponse | null>(null);
  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [authDisabled, setAuthDisabled] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const active = useRef(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive',
  );
  const authEpochRef = useRef(0);
  const userIdRef = useRef<string | null>(null);
  const pendingMutations = useRef(0);
  const blockRestore = useRef(false);
  const emailRef = useRef<string | null>(null);
  const credential = useRef<string | null>(null);
  const mutationChainRef = useRef<Promise<unknown>>(Promise.resolve());

  const enqueueMutation = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    ++authEpochRef.current;
    pendingMutations.current++;
    const next = mutationChainRef.current.then(fn, fn).finally(() => {
      pendingMutations.current--;
    });
    mutationChainRef.current = next.catch(() => undefined);
    return next;
  }, []);

  const hideIdentity = useCallback(
    (end: SessionEnd = SIGNED_OUT) => {
      validated.current = false;
      userIdRef.current = null;
      emailRef.current = null;
      credential.current = null;
      setUser(null);
      setProfile(null);
      setStatus('guest');
      endSession(end);
      queryClient.clear();
    },
    [queryClient],
  );

  const erase = useCallback(async () => {
    blockRestore.current = true;
    hideIdentity();
    return secureAuthStore.clearSessionToken();
  }, [hideIdentity]);

  const credentialForUser = useCallback(
    (id: string) => {
      if (
        generation.current !== sessionGeneration ||
        !validated.current ||
        !active.current ||
        pendingMutations.current ||
        blockRestore.current ||
        userIdRef.current !== id ||
        !credential.current
      ) {
        throw new Error('Session changed before request');
      }
      return credential.current;
    },
    [sessionGeneration],
  );

  const syncProfile = useCallback((id: string, updated: ProfileResponse) => {
    if (
      active.current &&
      !pendingMutations.current &&
      !blockRestore.current &&
      userIdRef.current === id
    ) {
      setProfile(updated);
    }
  }, []);

  const refreshSession = useCallback(async (): Promise<UserResponse | null> => {
    if (pendingMutations.current) await mutationChainRef.current;
    if (pendingMutations.current) return null;
    if (blockRestore.current) {
      setStatus('guest');
      return null;
    }
    const epoch = ++authEpochRef.current;
    validated.current = false;
    setStatus('loading');
    try {
      const token = await secureAuthStore.getSessionToken();
      if (epoch !== authEpochRef.current) return null;
      if (!token) {
        hideIdentity();
        return null;
      }
      const me = await fetchMeApi(token);
      if (epoch !== authEpochRef.current || !active.current) return null;
      if (credential.current !== token || userIdRef.current !== me.user.id) {
        endSession({ interrupted: false, nextUserId: me.user.id });
        queryClient.clear();
        setSessionGeneration(++generation.current);
      }
      validated.current = true;
      userIdRef.current = me.user.id;
      credential.current = token;
      emailRef.current = me.user.email;
      setUser(me.user);
      setProfile(me.profile);
      setAuthDisabled(false);
      setStatus('authenticated');
      return me.user;
    } catch (error) {
      if (epoch !== authEpochRef.current) return null;
      const denied =
        error instanceof ApiError &&
        ([401, 403, 404].includes(error.status) || REVOKED_CODES.has(error.code));
      if (denied) {
        await enqueueMutation(async () => {
          const removed = await erase();
          setAuthDisabled(error.status === 404);
          setSessionNotice(
            removed
              ? error.status === 401
                ? 'Your session has expired. Please sign in again.'
                : formatAuthError(error)
              : 'Device credential removal failed. Retry sign-out before restarting.',
          );
        });
      } else {
        // Offline or a failing server: not a sign-out, so unsaved work may wait for the same user.
        hideIdentity({ interrupted: true });
        setSessionNotice(formatAuthError(error));
      }
      return null;
    }
  }, [enqueueMutation, erase, hideIdentity, queryClient]);

  useEffect(() => {
    const epoch = authEpochRef;
    let mounted = true;
    queueMicrotask(() => {
      if (mounted) void refreshSession();
    });
    if (Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', (state) => {
      active.current = state === 'active';
      focusManager.setFocused(false);
      if (active.current) void refreshSession();
      else {
        validated.current = false;
        ++authEpochRef.current;
        setStatus('loading');
      }
    });
    return () => {
      mounted = false;
      sub.remove();
      ++epoch.current;
      focusManager.setFocused(undefined);
    };
  }, [refreshSession]);

  useEffect(() => {
    if (Platform.OS !== 'web') focusManager.setFocused(active.current && status !== 'loading');
  }, [status]);

  const login = useCallback(
    (email: string, password: string) =>
      enqueueMutation(async () => {
        // Backend accepts a replacement bearer only for its current owner.
        if (credential.current && emailRef.current?.toLowerCase() !== email.trim().toLowerCase()) {
          throw new Error('Sign out before switching accounts.');
        }
        const replacement =
          credential.current ??
          (blockRestore.current ? null : await secureAuthStore.getSessionToken());
        const res = await loginApi({ email: email.trim(), password }, replacement ?? undefined);
        try {
          await secureAuthStore.setSessionToken(res.token);
        } catch (error) {
          await erase();
          await logoutApi(res.token).catch(() => undefined);
          throw error;
        }
        endSession({ interrupted: false, nextUserId: res.user.id });
        queryClient.clear();
        blockRestore.current = false;
        validated.current = active.current;
        setSessionGeneration(++generation.current);
        credential.current = res.token;
        emailRef.current = res.user.email;
        userIdRef.current = res.user.id;
        setAuthDisabled(false);
        setSessionNotice(null);
        setUser(res.user);
        setProfile(null);
        setStatus(active.current ? 'authenticated' : 'loading');
        return res.user;
      }),
    [enqueueMutation, erase, queryClient],
  );

  const logout = useCallback(
    (): Promise<LogoutResult> =>
      enqueueMutation(async () => {
        const token =
          credential.current ?? (await secureAuthStore.getSessionToken().catch(() => null));
        const removed = await erase();
        let serverRevoked = false;
        if (token) {
          try {
            await logoutApi(token);
            serverRevoked = true;
          } catch {
            /* Only a validated successful logout confirms revocation. */
          }
        }
        const warning = !removed
          ? 'Sign-out incomplete. Device credential removal failed. Retry before restarting.'
          : !serverRevoked
            ? 'Signed out on this device, but server revocation could not be confirmed offline.'
            : undefined;
        setSessionNotice(warning ?? null);
        return warning ? { serverRevoked, warning } : { serverRevoked };
      }),
    [enqueueMutation, erase],
  );

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        status,
        sessionGeneration,
        user,
        profile,
        authDisabled,
        sessionNotice,
        clearSessionNotice,
        login,
        logout,
        syncProfile,
        credentialForUser,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
