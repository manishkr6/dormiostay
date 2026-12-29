import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { hashKey, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ApiError, clearCsrfToken, isTransientError } from './api-client';
import {
  fetchAdminSession,
  fetchMe,
  logoutApi,
  observeSessionWrites,
  type ProfileResponse,
  type UserResponse,
} from './auth-api';
import { AuthContext, type AuthContextValue, type AuthStatus } from './auth-store';
import { profileAccessDenied } from './profile-api';
import { ownerProfileQueryKey } from './visits-session';

const EXPIRED_CODES = new Set([
  'SESSION_EXPIRED',
  'SESSION_REVOKED',
  'SESSION_INVALID',
  'UNAUTHORIZED',
]);

/**
 * Reads the out-of-date queries of the open pages again. Pages stay mounted, and queries that are
 * younger than their `staleTime` or already loading are left alone. Host approval goes first, so
 * that pages which need it close before they can ask for anything else.
 */
async function refreshStalePages(
  client: QueryClient,
  user: UserResponse,
  isCurrent: () => boolean,
) {
  const stale = { type: 'active', stale: true } as const;
  const options = { cancelRefetch: false };
  const approval = ownerProfileQueryKey(user.id);
  if (user.role === 'owner') {
    await client.refetchQueries({ ...stale, queryKey: approval, exact: true }, options);
    // React Query tells the pages about the answer in a task of its own, queued before this one.
    await new Promise((resolve) => setTimeout(resolve, 0));
    // A refusal is for the page to handle. Asking for more would only be refused as well.
    if (!isCurrent() || profileAccessDenied(client.getQueryState(approval)?.error)) return;
  }
  // Approval was just asked for, so it is not asked for again even if that failed.
  const predicate = (query: { queryHash: string }) => query.queryHash !== hashKey(approval);
  await client.refetchQueries({ ...stale, predicate }, options);
}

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
  /** The account on screen. Null until a session is confirmed, and while one is being replaced. */
  const shown = useRef<{ id: string; role: string } | null>(null);
  const writing = useRef(false);
  const hadAuthenticatedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  /** Resolves with the account if it is the one already on screen, and unchanged. */
  const loadSession = useCallback(async () => {
    if (writing.current) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const epoch = ++authEpochRef.current;

    try {
      const me = await fetchMe(controller.signal);
      if (epoch !== authEpochRef.current || controller.signal.aborted) return;

      const sameAccount = shown.current?.id === me.user.id && shown.current.role === me.user.role;
      // Another account must never fall back to the previous one's screen.
      if (!sameAccount) shown.current = null;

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
      const identityChanged = identity.current !== nextIdentity;
      if (identityChanged) {
        // The pages of the same account stay mounted, so their queries must stay attached.
        if (!sameAccount) queryClient.clear();
        clearCsrfToken();
      }
      identity.current = nextIdentity;
      shown.current = { id: me.user.id, role: me.user.role };
      hadAuthenticatedRef.current = true;
      setUser(me.user);
      setProfile(me.profile);
      setAdminMfaVerified(mfaOk);
      setSessionExpired(false);
      setAuthDisabled(false);
      setErrorMessage(null);
      setStatus('authenticated');
      queryClient.setQueryData(['auth', 'me'], me);
      if (!sameAccount) return;
      if (identityChanged) void queryClient.invalidateQueries();
      else
        return {
          user: me.user,
          isCurrent: () => epoch === authEpochRef.current && !controller.signal.aborted,
        };
    } catch (err: unknown) {
      if (epoch !== authEpochRef.current || controller.signal.aborted) return;
      // A re-check that got no answer says nothing about the session. Keep the page and its
      // unsaved input; the API still authorizes every request.
      if (shown.current && isTransientError(err)) return;

      shown.current = null;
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
    // Runs in the background: closing a file picker also focuses the window, and `loading` would
    // unmount the page together with its unsaved input.
    const checkInBackground = async () => {
      const confirmed = await loadSession();
      if (confirmed?.isCurrent())
        await refreshStalePages(queryClient, confirmed.user, confirmed.isCurrent);
    };
    const onFocus = () => void checkInBackground();
    window.addEventListener('focus', onFocus);
    const channel =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('dormiostay-session') : null;
    if (channel)
      channel.onmessage = () => {
        window.dispatchEvent(new Event('dormiostay-session-changed'));
        clearCsrfToken();
        queryClient.clear();
        shown.current = null;
        setUser(null);
        setProfile(null);
        setAdminMfaVerified(false);
        setStatus('loading');
        void loadSession();
      };
    const unsubscribe = observeSessionWrites(async (phase, path, confirmed) => {
      if (phase === 'begin') {
        writing.current = true;
        ++authEpochRef.current;
        abortRef.current?.abort();
        shown.current = null;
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

  // Pages run effects on this function, so it must stay the same one between checks.
  const refreshSession = useCallback(async () => {
    await loadSession();
  }, [loadSession]);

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
      refreshSession,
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
      refreshSession,
      logout,
      clearExpiredNotice,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
