import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from './api-client';
import { observeSessionWrites } from './auth-api';
import { useOptionalAuth } from './auth-store';
import { ToastContext } from './toast-context';
import {
  getSavedProperties,
  saveProperty,
  unsaveProperty,
  type SavedPropertyListResponse,
} from './saved-properties-api';
import {
  SavedPropertiesContext,
  savedQueryKey,
  type SavedMode,
  type SavedPropertiesContextValue,
  type SaveTarget,
} from './saved-properties-store';
import { AuthGateModal } from '../components/property/AuthGateModal';

/**
 * Local intent for one property while the server has not yet confirmed it.
 * `desired` is what the user last asked for (shown immediately); `confirmed` is the last state
 * the server acknowledged. Requests for one property run one at a time until they agree.
 */
interface Intent {
  desired: boolean;
  confirmed: boolean;
  inflight: boolean;
  /** Sequence number when the property last settled; a list started before then is stale. */
  settledSeq: number;
}

type SavedListData = SavedPropertyListResponse & { startedSeq: number };

const SESSION_CODES = new Set([
  'SESSION_EXPIRED',
  'SESSION_REVOKED',
  'SESSION_INVALID',
  'UNAUTHORIZED',
]);

class StaleScopeError extends Error {
  constructor() {
    super('The signed-in account changed.');
    this.name = 'StaleScopeError';
  }
}

function failureMessage(error: unknown, saving: boolean, name: string | null): string {
  const subject = name ?? 'this property';
  if (error instanceof ApiError) {
    if (error.status === 401 || SESSION_CODES.has(error.code))
      return 'Your session has ended. Sign in again to manage saved properties.';
    if (error.code === 'SAVED_LIMIT_REACHED') return error.message;
    if (error.code === 'PROPERTY_NOT_FOUND') return `${subject} is no longer available to save.`;
    if (error.code === 'ACCOUNT_DISABLED') return error.message;
    if (error.code === 'FORBIDDEN_ROLE') return 'Only student accounts can save properties.';
    if (error.code.startsWith('CSRF_'))
      return 'Your security check expired. Nothing changed — please try again.';
    if (error.status === 429) return 'Too many requests. Please wait a moment and try again.';
  }
  return saving
    ? `We couldn’t save ${subject}. Nothing changed — please try again.`
    : `We couldn’t remove ${subject} from your saved list. Please try again.`;
}

/**
 * Shared saved-properties state for every Save control (T-28). Without an auth provider (isolated
 * route previews) it adds nothing; `AuthProvider` always sits inside a QueryClient.
 */
export function SavedPropertiesProvider({ children }: { children: ReactNode }) {
  const auth = useOptionalAuth();
  if (!auth) return <>{children}</>;
  return <TenantSavedPropertiesProvider>{children}</TenantSavedPropertiesProvider>;
}

function TenantSavedPropertiesProvider({ children }: { children: ReactNode }) {
  const auth = useOptionalAuth();
  const queryClient = useQueryClient();
  const toast = useContext(ToastContext);
  const location = useLocation();
  const [gate, setGate] = useState<{ name: string | null } | null>(null);

  const status = auth?.status ?? 'guest';
  const user = auth?.user ?? null;
  let mode: SavedMode;
  if (!auth || auth.authDisabled) mode = 'unavailable';
  else if (status === 'loading') mode = 'loading';
  else if (status === 'authenticated' && user)
    mode = user.role === 'tenant' ? 'tenant' : 'unavailable';
  else if (status === 'guest' || status === 'expired') mode = 'guest';
  else mode = 'unavailable';

  // The authorization scope. A window-focus check runs in the background and changes nothing here.
  // While a session is loading, the previous scope is kept (its state is not displayed); any other
  // change starts a new generation, which discards local intents and makes every late response or
  // rollback from the old scope a no-op. A session can change without the account changing
  // (sign-out and sign-in to the same account, here or in another tab), so the session-change
  // signals below also end the generation immediately, before the auth check settles.
  const nextScope = mode === 'tenant' && user ? `tenant:${user.id}` : null;
  const [scope, setScope] = useState<{ key: string | null; gen: number }>({ key: null, gen: 0 });
  const genRef = useRef(0);
  const intentsRef = useRef<ReadonlyMap<string, Intent>>(new Map());
  const [intents, setIntents] = useState<ReadonlyMap<string, Intent>>(intentsRef.current);
  if (mode !== 'loading' && nextScope !== scope.key) {
    const gen = genRef.current + 1;
    genRef.current = gen;
    intentsRef.current = new Map();
    setIntents(intentsRef.current);
    setScope({ key: nextScope, gen });
  }
  const scopeKey = mode === 'loading' ? scope.key : nextScope;
  const seqRef = useRef(0);

  useEffect(() => {
    const endGeneration = () => {
      const gen = genRef.current + 1;
      genRef.current = gen;
      intentsRef.current = new Map();
      setIntents(intentsRef.current);
      // A null key makes the next signed-in render, even for the same account, a new scope.
      setScope({ key: null, gen });
    };
    // Sign-in, sign-out and other session-changing writes in this tab, as they begin.
    const unsubscribe = observeSessionWrites((phase) => {
      if (phase === 'begin') endGeneration();
    });
    // Another tab changed the session (dispatched by AuthProvider's BroadcastChannel handler).
    window.addEventListener('dormiostay-session-changed', endGeneration);
    return () => {
      unsubscribe();
      window.removeEventListener('dormiostay-session-changed', endGeneration);
    };
  }, []);

  useEffect(() => {
    // Private lists of any other scope never stay in memory.
    queryClient.removeQueries({
      queryKey: ['saved'],
      predicate: (query) => query.queryKey[1] !== scope.key,
    });
  }, [queryClient, scope.key]);

  const listQuery = useQuery({
    queryKey: savedQueryKey(scopeKey),
    enabled: mode === 'tenant' && scopeKey !== null,
    queryFn: async ({ signal }): Promise<SavedListData> => {
      const gen = genRef.current;
      const startedSeq = seqRef.current;
      const data = await getSavedProperties(signal);
      if (gen !== genRef.current) throw new StaleScopeError();
      return { ...data, startedSeq };
    },
  });
  const listData = mode === 'tenant' ? listQuery.data : undefined;
  const listFailed = mode === 'tenant' && listData === undefined && listQuery.isError;
  const serverSaved = useMemo(
    () => new Set((listData?.items ?? []).map((entry) => entry.property_id)),
    [listData],
  );
  const serverSavedRef = useRef(serverSaved);
  useEffect(() => {
    serverSavedRef.current = serverSaved;
  }, [serverSaved]);

  const writeIntent = useCallback((id: string, intent: Intent | null) => {
    const next = new Map(intentsRef.current);
    if (intent) next.set(id, intent);
    else next.delete(id);
    intentsRef.current = next;
    setIntents(next);
  }, []);

  // A list fetched after a property settled is authoritative for it again (so changes made in
  // another tab show up); a list fetched before that never overrides the newer local result.
  useEffect(() => {
    if (!listData) return;
    let changed = false;
    const next = new Map(intentsRef.current);
    for (const [id, intent] of next) {
      if (!intent.inflight && intent.settledSeq <= listData.startedSeq) {
        next.delete(id);
        changed = true;
      }
    }
    if (changed) {
      intentsRef.current = next;
      setIntents(next);
    }
  }, [listData]);

  const refreshSession = auth?.refreshSession;
  const report = useCallback(
    (error: unknown, saving: boolean, name: string | null) => {
      toast?.({ message: failureMessage(error, saving, name), tone: 'error' });
      if (
        error instanceof ApiError &&
        (error.status === 401 || SESSION_CODES.has(error.code) || error.code === 'ACCOUNT_DISABLED')
      ) {
        void refreshSession?.();
      }
    },
    [toast, refreshSession],
  );

  const run = useCallback(
    async (id: string, name: string | null, gen: number, key: string) => {
      for (;;) {
        if (genRef.current !== gen) return;
        const entry = intentsRef.current.get(id);
        if (!entry) return;
        if (entry.desired === entry.confirmed) {
          seqRef.current += 1;
          writeIntent(id, { ...entry, inflight: false, settledSeq: seqRef.current });
          void queryClient.invalidateQueries({ queryKey: savedQueryKey(key), exact: true });
          return;
        }
        const target = entry.desired;
        writeIntent(id, { ...entry, inflight: true });
        try {
          await (target ? saveProperty(id) : unsaveProperty(id));
        } catch (error) {
          if (genRef.current !== gen) return;
          // Roll back this property only, to what the server last confirmed for it.
          const latest = intentsRef.current.get(id) ?? entry;
          seqRef.current += 1;
          writeIntent(id, {
            desired: latest.confirmed,
            confirmed: latest.confirmed,
            inflight: false,
            settledSeq: seqRef.current,
          });
          report(error, target, name);
          if (error instanceof ApiError && error.code === 'PROPERTY_NOT_FOUND') {
            void queryClient.invalidateQueries({ queryKey: savedQueryKey(key), exact: true });
          }
          return;
        }
        if (genRef.current !== gen) return;
        const latest = intentsRef.current.get(id);
        if (!latest) return;
        writeIntent(id, { ...latest, confirmed: target });
      }
    },
    [queryClient, report, writeIntent],
  );

  const isSaved = useCallback(
    (id: string) => intents.get(id)?.desired ?? serverSaved.has(id),
    [intents, serverSaved],
  );
  const isPending = useCallback((id: string) => intents.get(id)?.inflight === true, [intents]);

  const setDesired = useCallback(
    (target: SaveTarget, desiredFor: (current: boolean) => boolean) => {
      if (mode === 'guest') {
        setGate({ name: target.name });
        return;
      }
      // Before the list has loaded the current state is unknown, so nothing is sent; if it
      // failed to load, an unknown property counts as unsaved (a save is idempotent anyway).
      if (mode !== 'tenant' || scopeKey === null || (listData === undefined && !listFailed)) return;
      const existing = intentsRef.current.get(target.id);
      const current = existing?.desired ?? serverSavedRef.current.has(target.id);
      const desired = desiredFor(current);
      if (existing) {
        if (existing.desired === desired) return;
        writeIntent(target.id, { ...existing, desired });
        if (existing.inflight) return; // the running request loop picks up the new intent
      } else {
        if (desired === current) return;
        writeIntent(target.id, { desired, confirmed: current, inflight: false, settledSeq: 0 });
      }
      void run(target.id, target.name, genRef.current, scopeKey);
    },
    [mode, scopeKey, listData, listFailed, run, writeIntent],
  );

  const toggle = useCallback(
    (target: SaveTarget) => setDesired(target, (current) => !current),
    [setDesired],
  );
  const remove = useCallback((target: SaveTarget) => setDesired(target, () => false), [setDesired]);

  const refetch = listQuery.refetch;
  const value = useMemo<SavedPropertiesContextValue>(
    () => ({
      mode,
      ready: listData !== undefined || listFailed,
      isSaved,
      isPending,
      toggle,
      remove,
      list: {
        status:
          mode !== 'tenant'
            ? 'idle'
            : listData !== undefined
              ? 'success'
              : listQuery.isError
                ? 'error'
                : 'loading',
        data: listData,
        isFetching: listQuery.isFetching,
        refetch: () => void refetch(),
      },
    }),
    [
      mode,
      listData,
      listFailed,
      isSaved,
      isPending,
      toggle,
      remove,
      listQuery.isError,
      listQuery.isFetching,
      refetch,
    ],
  );

  const returnTo = `${location.pathname}${location.search}`;
  return (
    <SavedPropertiesContext.Provider value={value}>
      {children}
      <AuthGateModal
        open={gate !== null && mode === 'guest'}
        onOpenChange={(open) => {
          if (!open) setGate(null);
        }}
        propertyName={gate?.name ?? null}
        description={
          gate?.name
            ? `Sign in or create a free student account to save ${gate.name}. You’ll come back here afterwards.`
            : 'Sign in or create a free student account to save properties. You’ll come back here afterwards.'
        }
        returnTo={returnTo}
      />
    </SavedPropertiesContext.Provider>
  );
}
