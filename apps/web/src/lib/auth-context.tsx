import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, clearCsrfToken } from './api-client';
import {
  fetchAdminSession,
  fetchMe,
  logoutApi,
  observeSessionWrites,
  type ProfileResponse,
  type UserResponse,
} from './auth-api';
import { AuthContext, type AuthContextValue, type AuthStatus } from './auth-store';

const EXPIRED_CODES = new Set([
  'SESSION_EXPIRED',
  'SESSION_REVOKED',
  'SESSION_INVALID',
  'UNAUTHORIZED',
]);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<UserResponse | null>(null);
  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [adminMfaVerified, setAdminMfaVerified] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [authDisabled, setAuthDisabled] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const authEpochRef = useRef(0);
  const identity = useRef<string | null>(null);
  const writing = useRef(false);
  const hadAuthenticatedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const loadSession = useCallback(async () => {
    if (writing.current) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const epoch = ++authEpochRef.current;

    try {
      const me = await fetchMe(controller.signal);
      if (epoch !== authEpochRef.current || controller.signal.aborted) return;

      let mfaOk = false;
      if (me.user.role === 'admin') {
        const admin = await fetchAdminSession(controller.signal);
        if (admin.id !== me.user.id) throw new Error('Admin session mismatch');
        mfaOk = true;
      }
      if (epoch !== authEpochRef.current || controller.signal.aborted) return;

      const nextIdentity = JSON.stringify([
        me.user.id,
        me.user.role,
        me.user.email_verified,
        mfaOk,
      ]);
      if (identity.current !== nextIdentity) {
        queryClient.clear();
        clearCsrfToken();
      }
      identity.current = nextIdentity;
      hadAuthenticatedRef.current = true;
      setUser(me.user);
      setProfile(me.profile);
      setAdminMfaVerified(mfaOk);
      setSessionExpired(false);
      setAuthDisabled(false);
      setErrorMessage(null);
      setStatus('authenticated');
      queryClient.setQueryData(['auth', 'me'], me);
    } catch (err: unknown) {
      if (epoch !== authEpochRef.current || controller.signal.aborted) return;

      queryClient.clear();
      if (identity.current !== null) clearCsrfToken();
      identity.current = null;
      if (err instanceof ApiError) {
        if (err.status === 404 && err.code === 'NOT_FOUND') {
          setUser(null);
          setProfile(null);
          setAdminMfaVerified(false);
          setAuthDisabled(true);
          setErrorMessage(null);
          setStatus('guest');
          return;
        }
        if (err.status === 401 || EXPIRED_CODES.has(err.code)) {
          const wasAuth =
            hadAuthenticatedRef.current ||
            err.code === 'SESSION_EXPIRED' ||
            err.code === 'SESSION_REVOKED';
          hadAuthenticatedRef.current = false;
          setUser(null);
          setProfile(null);
          setAdminMfaVerified(false);
          setAuthDisabled(false);
          setErrorMessage(null);
          if (wasAuth) {
            setSessionExpired(true);
            setStatus('expired');
            queryClient.clear();
          } else {
            setStatus('guest');
          }
          return;
        }
        setUser(null);
        setProfile(null);
        setAdminMfaVerified(false);
        setErrorMessage('Unable to verify your session. Please try again.');
        setStatus('error');
        return;
      }

      setUser(null);
      setProfile(null);
      setAdminMfaVerified(false);
      setErrorMessage('Unable to verify your session. Check your connection.');
      setStatus('error');
    }
  }, [queryClient]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadSession();
    });
    const onFocus = () => {
      if (identity.current && !writing.current) {
        setStatus('loading');
        setUser(null);
        setProfile(null);
        setAdminMfaVerified(false);
      }
      void loadSession();
    };
    window.addEventListener('focus', onFocus);
    const channel =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('dormiostay-session') : null;
    if (channel)
      channel.onmessage = () => {
        window.dispatchEvent(new Event('dormiostay-session-changed'));
        clearCsrfToken();
        queryClient.clear();
        setUser(null);
        setProfile(null);
        setAdminMfaVerified(false);
        setStatus('loading');
        onFocus();
      };
    const unsubscribe = observeSessionWrites(async (phase, path, confirmed) => {
      if (phase === 'begin') {
        writing.current = true;
        ++authEpochRef.current;
        abortRef.current?.abort();
        if (identity.current) {
          setUser(null);
          setProfile(null);
          setAdminMfaVerified(false);
          setStatus('loading');
        }
        queryClient.clear();
        return;
      }
      writing.current = false;
      channel?.postMessage(path);
      await loadSession();
      if (cancelled) return;
      if (confirmed && path === '/auth/login' && !identity.current) {
        setErrorMessage('Sign-in could not be confirmed. Please try again.');
      }
      if (confirmed && path === '/auth/logout' && !identity.current) {
        setSessionExpired(false);
        setStatus((previous) => (previous === 'expired' ? 'guest' : previous));
      }
    });
    return () => {
      cancelled = true;
      abortRef.current?.abort();
      unsubscribe();
      window.removeEventListener('focus', onFocus);
      channel?.close();
    };
  }, [loadSession, queryClient]);

  const logout = useCallback(async () => {
    try {
      await logoutApi();
    } catch {
      setErrorMessage('Sign-out could not be confirmed. Please try again.');
    }
  }, []);

  const clearExpiredNotice = useCallback(() => {
    setSessionExpired(false);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      profile,
      adminMfaVerified,
      sessionExpired,
      authDisabled,
      errorMessage,
      refreshSession: loadSession,
      logout,
      clearExpiredNotice,
    }),
    [
      status,
      user,
      profile,
      adminMfaVerified,
      sessionExpired,
      authDisabled,
      errorMessage,
      loadSession,
      logout,
      clearExpiredNotice,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
