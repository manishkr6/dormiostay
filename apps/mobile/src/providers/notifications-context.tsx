import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { onlineManager } from '@tanstack/react-query';
import { ApiError } from '../lib/api-client';
import {
  listNotificationsApi,
  markAllNotificationsReadApi,
  markNotificationReadApi,
  type InboxRole,
  type NotificationItem,
} from '../lib/notifications-api';
import { useOptionalAuth } from './auth-context';

export const NOTIFICATION_POLL_INTERVAL_MS = 60_000;

const AUTH_DENIAL_CODES = new Set([
  'UNAUTHORIZED',
  'SESSION_EXPIRED',
  'SESSION_REVOKED',
  'ACCOUNT_SUSPENDED',
  'ACCOUNT_BANNED',
  'ACCOUNT_DISABLED',
  'FORBIDDEN_ROLE',
  'ADMIN_NATIVE_ACCESS_DISALLOWED',
  'INVALID_CREDENTIAL',
]);

function isForegroundState(state: AppStateStatus | undefined): boolean {
  return state !== 'background' && state !== 'inactive';
}

function isAuthDenialError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.status === 401 || error.status === 403 || AUTH_DENIAL_CODES.has(error.code);
}

export interface NotificationsContextValue {
  items: NotificationItem[];
  total: number;
  unreadCount: number | null;
  hasLoaded: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  unreadOnly: boolean;
  /** Filter of the page in `items`, or null while no page is loaded for the current filter. */
  loadedUnreadOnly: boolean | null;
  setUnreadOnly: (unreadOnly: boolean) => void;
  pendingIds: readonly string[];
  isMarkingAll: boolean;
  refresh: (options?: { unreadOnly?: boolean }) => Promise<void>;
  markRead: (notificationId: string) => Promise<boolean>;
  markAllRead: () => Promise<boolean>;
}

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

export function useNotifications(): NotificationsContextValue {
  const ctx = useContext(NotificationsContext);
  if (!ctx) {
    throw new Error('useNotifications must be used inside NotificationsProvider');
  }
  return ctx;
}

export function useOptionalNotifications(): NotificationsContextValue | null {
  return useContext(NotificationsContext);
}

interface InboxState {
  scopeKey: string;
  items: NotificationItem[];
  total: number;
  unreadCount: number | null;
  hasLoaded: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;
  unreadOnly: boolean;
  loadedUnreadOnly: boolean | null;
  /** An off-page read left `unreadCount` stale until an authoritative response replaces it. */
  needsReconcile: boolean;
  /** Bumped when the last pending write settles and a GET is owed. A failed GET never bumps it. */
  reconcileRequest: number;
  pendingIds: string[];
  isMarkingAll: boolean;
}

function createEmptyState(scopeKey: string): InboxState {
  return {
    scopeKey,
    items: [],
    total: 0,
    unreadCount: null,
    hasLoaded: false,
    isLoading: false,
    isRefreshing: false,
    error: null,
    unreadOnly: false,
    loadedUnreadOnly: null,
    needsReconcile: false,
    reconcileRequest: 0,
    pendingIds: [],
    isMarkingAll: false,
  };
}

type InboxAction = { scopeKey: string } & (
  | { type: 'RESET_SCOPE' }
  | { type: 'FETCH_START'; unreadOnly: boolean; keepError: boolean }
  | {
      type: 'FETCH_SUCCESS';
      items: NotificationItem[];
      total: number;
      unreadCount: number;
      keepError: boolean;
    }
  | { type: 'FETCH_ERROR'; message: string }
  | { type: 'MARK_ONE_START'; id: string }
  | { type: 'MARK_ONE_SUCCESS'; id: string; readAt: string }
  | { type: 'MARK_ONE_ERROR'; id: string; message: string }
  | { type: 'MARK_ALL_START' }
  | { type: 'MARK_ALL_SUCCESS'; readAt: string }
  | { type: 'MARK_ALL_ERROR'; message: string }
);

/** Requests one GET once no write is pending, if the count is stale or a page load was interrupted. */
function settleWrite(state: InboxState): InboxState {
  const writePending = state.pendingIds.length > 0 || state.isMarkingAll;
  const pageInterrupted = !state.hasLoaded && !state.isLoading;
  if (writePending || !(state.needsReconcile || pageInterrupted)) return state;
  return { ...state, reconcileRequest: state.reconcileRequest + 1 };
}

function inboxReducer(state: InboxState, action: InboxAction): InboxState {
  if (action.type === 'RESET_SCOPE') return createEmptyState(action.scopeKey);
  if (action.scopeKey !== state.scopeKey) return state;
  switch (action.type) {
    case 'FETCH_START': {
      const keepPage = state.loadedUnreadOnly === action.unreadOnly;
      return {
        ...state,
        unreadOnly: action.unreadOnly,
        items: keepPage ? state.items : [],
        total: keepPage ? state.total : 0,
        loadedUnreadOnly: keepPage ? state.loadedUnreadOnly : null,
        hasLoaded: keepPage,
        isLoading: !keepPage,
        isRefreshing: keepPage,
        error: action.keepError ? state.error : null,
      };
    }
    case 'FETCH_SUCCESS':
      return {
        ...state,
        items: action.items,
        total: action.total,
        unreadCount: action.unreadCount,
        hasLoaded: true,
        loadedUnreadOnly: state.unreadOnly,
        needsReconcile: false,
        isLoading: false,
        isRefreshing: false,
        error: action.keepError ? state.error : null,
      };
    case 'FETCH_ERROR':
      return {
        ...state,
        isLoading: false,
        isRefreshing: false,
        error: action.message,
      };
    case 'MARK_ONE_START':
      return {
        ...state,
        isRefreshing: false,
        isLoading: false,
        pendingIds: state.pendingIds.includes(action.id)
          ? state.pendingIds
          : [...state.pendingIds, action.id],
      };
    case 'MARK_ONE_SUCCESS': {
      let decremented = false;
      const mapped = state.items.map((item) => {
        if (item.id === action.id && item.read_at === null) {
          decremented = true;
          return { ...item, read_at: action.readAt };
        }
        return item;
      });
      const nextItems = state.unreadOnly ? mapped.filter((item) => item.read_at === null) : mapped;
      const nextTotal =
        state.unreadOnly && decremented ? Math.max(0, state.total - 1) : state.total;
      const nextUnread =
        state.unreadCount === null
          ? null
          : decremented
            ? Math.max(0, state.unreadCount - 1)
            : state.unreadCount;
      return settleWrite({
        ...state,
        isRefreshing: false,
        isLoading: false,
        items: nextItems,
        needsReconcile: state.needsReconcile || !state.items.some((item) => item.id === action.id),
        total: nextTotal,
        unreadCount: nextUnread,
        pendingIds: state.pendingIds.filter((id) => id !== action.id),
        error: null,
      });
    }
    case 'MARK_ONE_ERROR':
      return settleWrite({
        ...state,
        pendingIds: state.pendingIds.filter((id) => id !== action.id),
        error: action.message,
      });
    case 'MARK_ALL_START':
      return { ...state, isMarkingAll: true, isLoading: false, isRefreshing: false };
    case 'MARK_ALL_SUCCESS': {
      const nextItems = state.unreadOnly
        ? []
        : state.items.map((item) =>
            item.read_at === null ? { ...item, read_at: action.readAt } : item,
          );
      return settleWrite({
        ...state,
        isRefreshing: false,
        isLoading: false,
        items: nextItems,
        total: state.unreadOnly ? 0 : state.total,
        needsReconcile: false,
        unreadCount: 0,
        isMarkingAll: false,
        error: null,
      });
    }
    case 'MARK_ALL_ERROR':
      return settleWrite({
        ...state,
        isMarkingAll: false,
        error: action.message,
      });
  }
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const auth = useOptionalAuth();
  const status = auth?.status ?? 'guest';
  const user = auth?.user ?? null;
  const sessionGeneration = auth?.sessionGeneration ?? 0;
  const credentialForUser = auth?.credentialForUser;

  const inboxRole: InboxRole | null =
    status === 'authenticated' && user && (user.role === 'tenant' || user.role === 'owner')
      ? user.role
      : null;

  const scopeKey = inboxRole && user ? `${user.id}:${inboxRole}:${sessionGeneration}` : 'anonymous';

  const userId = user?.id ?? null;
  const [state, dispatch] = useReducer(inboxReducer, scopeKey, createEmptyState);
  const [appState, setAppState] = useState<AppStateStatus>(AppState.currentState ?? 'active');

  const currentScopeKeyRef = useRef(scopeKey);
  const scopeEpochRef = useRef(0);
  const fetchSeqRef = useRef(0);
  const writeSeqRef = useRef(0);
  const mountedRef = useRef(false);
  const unreadOnlyRef = useRef(false);
  const inFlightAbortRef = useRef<AbortController | null>(null);

  const abortFetch = useCallback(() => {
    inFlightAbortRef.current?.abort();
    inFlightAbortRef.current = null;
  }, []);

  const resetScope = useCallback(() => {
    scopeEpochRef.current += 1;
    unreadOnlyRef.current = false;
    abortFetch();
    dispatch({ type: 'RESET_SCOPE', scopeKey });
  }, [scopeKey, abortFetch]);

  useLayoutEffect(() => {
    mountedRef.current = true;
    if (currentScopeKeyRef.current !== scopeKey) {
      currentScopeKeyRef.current = scopeKey;
      resetScope();
    }
    return () => {
      mountedRef.current = false;
      scopeEpochRef.current += 1;
      abortFetch();
    };
  }, [scopeKey, resetScope, abortFetch]);

  const refresh = useCallback(
    async (options?: { unreadOnly?: boolean; keepError?: boolean }) => {
      if (
        !mountedRef.current ||
        scopeKey !== currentScopeKeyRef.current ||
        !inboxRole ||
        !userId ||
        !credentialForUser
      )
        return;
      const targetUnreadOnly = options?.unreadOnly ?? unreadOnlyRef.current;
      const keepError = options?.keepError ?? false;
      unreadOnlyRef.current = targetUnreadOnly;
      const startedScopeEpoch = scopeEpochRef.current;
      const startedFetchSeq = ++fetchSeqRef.current;
      const startedWriteSeq = writeSeqRef.current;
      abortFetch();
      dispatch({ scopeKey, type: 'FETCH_START', unreadOnly: targetUnreadOnly, keepError });
      if (!onlineManager.isOnline()) {
        dispatch({
          scopeKey,
          type: 'FETCH_ERROR',
          message: 'You appear to be offline. Connect to the internet and try again.',
        });
        return;
      }
      const controller = new AbortController();
      inFlightAbortRef.current = controller;
      const isCurrent = () =>
        mountedRef.current &&
        !controller.signal.aborted &&
        startedScopeEpoch === scopeEpochRef.current &&
        startedFetchSeq === fetchSeqRef.current &&
        startedWriteSeq === writeSeqRef.current;
      try {
        const res = await listNotificationsApi(
          credentialForUser(userId),
          { unread_only: targetUnreadOnly, limit: 50, offset: 0 },
          controller.signal,
        );
        if (!isCurrent()) return;
        dispatch({
          scopeKey,
          type: 'FETCH_SUCCESS',
          items: res.items,
          total: res.total,
          unreadCount: res.unread_count,
          keepError,
        });
      } catch (err) {
        if (!isCurrent()) return;
        if (isAuthDenialError(err)) return resetScope();
        dispatch({
          scopeKey,
          type: 'FETCH_ERROR',
          message:
            err instanceof Error && err.message
              ? err.message
              : 'We could not load your notifications right now.',
        });
      } finally {
        if (inFlightAbortRef.current === controller) inFlightAbortRef.current = null;
      }
    },
    [scopeKey, inboxRole, userId, credentialForUser, resetScope, abortFetch],
  );

  const setUnreadOnly = useCallback(
    (unreadOnly: boolean) => {
      void refresh({ unreadOnly });
    },
    [refresh],
  );

  useEffect(() => {
    // Keep the message of a write that just failed; this GET was not asked for by the user.
    if (state.scopeKey === scopeKey && state.reconcileRequest > 0)
      void refresh({ keepError: true });
  }, [state.scopeKey, scopeKey, state.reconcileRequest, refresh]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      setAppState(nextState);
    });
    return () => {
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!inboxRole || !userId || !isForegroundState(appState)) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void refresh();
    });
    const timer = setInterval(() => {
      if (isForegroundState(AppState.currentState)) {
        void refresh();
      }
    }, NOTIFICATION_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [inboxRole, userId, appState, refresh]);

  const mutate = useCallback(
    async (id?: string): Promise<boolean> => {
      const startedScopeKey = scopeKey;
      const startedScopeEpoch = scopeEpochRef.current;
      const isCurrent = () =>
        mountedRef.current &&
        startedScopeEpoch === scopeEpochRef.current &&
        startedScopeKey === currentScopeKeyRef.current;
      if (!isCurrent() || !inboxRole || !userId || !credentialForUser) return false;

      const fail = (message: string) =>
        dispatch(
          id === undefined
            ? { scopeKey, type: 'MARK_ALL_ERROR', message }
            : { scopeKey, type: 'MARK_ONE_ERROR', id, message },
        );
      if (!onlineManager.isOnline()) {
        fail('You appear to be offline. Connect to the internet and try again.');
        return false;
      }

      // Invalidate reads on both sides of the POST. A poll can start while it is pending.
      writeSeqRef.current += 1;
      abortFetch();
      dispatch(
        id === undefined
          ? { scopeKey, type: 'MARK_ALL_START' }
          : { scopeKey, type: 'MARK_ONE_START', id },
      );
      try {
        const bearer = credentialForUser(userId);
        if (id === undefined) await markAllNotificationsReadApi(bearer);
        else await markNotificationReadApi(bearer, id);
        if (!isCurrent()) return false;
        writeSeqRef.current += 1;
        abortFetch();
        const readAt = new Date().toISOString();
        dispatch(
          id === undefined
            ? { scopeKey, type: 'MARK_ALL_SUCCESS', readAt }
            : { scopeKey, type: 'MARK_ONE_SUCCESS', id, readAt },
        );
        return true;
      } catch (err) {
        if (!isCurrent()) return false;
        if (isAuthDenialError(err)) resetScope();
        else
          fail(
            err instanceof Error && err.message
              ? err.message
              : id === undefined
                ? 'We could not mark all notifications as read right now.'
                : 'We could not update this notification right now.',
          );
        return false;
      }
    },
    [scopeKey, inboxRole, userId, credentialForUser, abortFetch, resetScope],
  );

  const markRead = useCallback((id: string) => mutate(id), [mutate]);
  const markAllRead = useCallback(() => mutate(), [mutate]);

  // Synchronous scope guard: never expose state belonging to a different scopeKey.
  const alignedState = state.scopeKey === scopeKey ? state : createEmptyState(scopeKey);

  const value = useMemo<NotificationsContextValue>(
    () => ({
      items: alignedState.items,
      total: alignedState.total,
      unreadCount: alignedState.unreadCount,
      hasLoaded: alignedState.hasLoaded,
      isLoading: alignedState.isLoading,
      isRefreshing: alignedState.isRefreshing,
      error: alignedState.error,
      unreadOnly: alignedState.unreadOnly,
      loadedUnreadOnly: alignedState.loadedUnreadOnly,
      setUnreadOnly,
      pendingIds: alignedState.pendingIds,
      isMarkingAll: alignedState.isMarkingAll,
      refresh,
      markRead,
      markAllRead,
    }),
    [alignedState, setUnreadOnly, refresh, markRead, markAllRead],
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}
