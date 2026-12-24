import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatSavedErrorMessage,
  SAVED_SESSION_ERROR_CODES,
  type SavedIntent,
  type SavedListState,
  type SavedMode,
  type SavedPropertyListResponse,
  type SaveTarget,
} from '../../../saved-properties';
import { ApiError } from '../lib/api-client';
import {
  getSavedPropertiesApi,
  savePropertyApi,
  unsavePropertyApi,
} from '../lib/saved-properties-api';
import { useOptionalAuth } from './auth-context';
import { useFeedback } from './feedback';

export interface SavedPropertiesContextValue {
  mode: SavedMode;
  /** Save controls are usable: the tenant list loaded (or failed, leaving states unknown). */
  ready: boolean;
  isSaved: (propertyId: string) => boolean;
  /** A save or removal for this property is waiting for the server. */
  isPending: (propertyId: string) => boolean;
  /** Toggle (or, for guests, no-op here; callers handle guest auth gate). */
  toggle: (target: SaveTarget) => void;
  /** Remove a bookmark (used for entries whose listing is no longer available). */
  remove: (target: SaveTarget) => void;
  list: SavedListState;
}

type SavedListData = SavedPropertyListResponse & { startedSeq: number };

class StaleScopeError extends Error {
  constructor() {
    super('The signed-in session changed.');
    this.name = 'StaleScopeError';
  }
}

export function savedQueryKey(scope: string | null) {
  return ['saved', scope] as const;
}

const SavedPropertiesContext = createContext<SavedPropertiesContextValue | null>(null);

export function useSavedProperties(): SavedPropertiesContextValue | null {
  return useContext(SavedPropertiesContext);
}

function isAuthFailureError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return (
    error.status === 401 ||
    error.status === 403 ||
    error.status === 404 ||
    SAVED_SESSION_ERROR_CODES.has(error.code) ||
    error.code === 'ACCOUNT_DISABLED' ||
    error.code === 'FORBIDDEN_ROLE'
  );
}

/**
 * Property-specific 404 (`PROPERTY_NOT_FOUND`) on POST/DELETE /saved/{id} is not an account-wide
 * authorization denial; 401/403/session/role/disabled errors are.
 */
function isMutationAuthDenialError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return (
    error.status === 401 ||
    error.status === 403 ||
    SAVED_SESSION_ERROR_CODES.has(error.code) ||
    error.code === 'ACCOUNT_DISABLED' ||
    error.code === 'FORBIDDEN_ROLE'
  );
}

/**
 * Shared saved-properties state for native cards, details, and the Saved tab (T-28M).
 * Scoped to the active `AuthProvider` session generation; clears private state on logout,
 * account switch, revocation, or same-account re-login.
 */
export function SavedPropertiesProvider({ children }: { children: ReactNode }) {
  const auth = useOptionalAuth();
  if (!auth) return <>{children}</>;
  return <TenantSavedPropertiesProvider>{children}</TenantSavedPropertiesProvider>;
}

function TenantSavedPropertiesProvider({ children }: { children: ReactNode }) {
  const auth = useOptionalAuth();
  const queryClient = useQueryClient();
  const showFeedback = useFeedback();

  const status = auth?.status ?? 'guest';
  const user = auth?.user ?? null;
  const sessionGeneration = auth?.sessionGeneration ?? 0;
  const authDisabled = auth?.authDisabled ?? false;

  let mode: SavedMode;
  if (!auth || authDisabled) mode = 'unavailable';
  // A known Owner stays without Save controls while the session is checked again.
  else if (user && user.role !== 'tenant') mode = 'unavailable';
  else if (status === 'loading') mode = 'loading';
  else if (status === 'authenticated' && user) mode = 'tenant';
  else if (status === 'guest') mode = 'guest';
  else mode = 'unavailable';

  // Scope key includes both user.id and sessionGeneration so logout + re-login to the same
  // account always creates a distinct authorization scope. While AppState background/resume is
  // revalidating (`mode === 'loading'`), the prior scope is retained only until validation
  // settles; if the session was revoked or changed, the next render starts a new generation.
  const nextScope = mode === 'tenant' && user ? `tenant:${user.id}:${sessionGeneration}` : null;
  const [scope, setScope] = useState<{ key: string | null; gen: number }>({ key: null, gen: 0 });
  const genRef = useRef(0);
  const denialEpochRef = useRef(0);
  const deniedScopeRef = useRef<string | null>(null);
  const [deniedScope, setDeniedScope] = useState<string | null>(null);
  const intentsRef = useRef<ReadonlyMap<string, SavedIntent>>(new Map());
  const [intents, setIntents] = useState<ReadonlyMap<string, SavedIntent>>(intentsRef.current);

  if (mode !== 'loading' && nextScope !== scope.key) {
    const gen = genRef.current + 1;
    genRef.current = gen;
    denialEpochRef.current += 1;
    deniedScopeRef.current = null;
    setDeniedScope(null);
    intentsRef.current = new Map();
    setIntents(intentsRef.current);
    setScope({ key: nextScope, gen });
  }

  const scopeKey = mode === 'loading' ? scope.key : nextScope;
  const activeUserId = mode === 'tenant' && user ? user.id : null;
  const seqRef = useRef(0);

  // Keep refs to the latest auth context values so async loops can recheck before/after awaits.
  const authRef = useRef(auth);
  authRef.current = auth;
  const scopeKeyRef = useRef(scopeKey);
  scopeKeyRef.current = scopeKey;
  const revalidatedForGenRef = useRef<number | null>(null);

  useEffect(() => {
    // Private lists of any other scope never stay in memory.
    queryClient.removeQueries({
      queryKey: ['saved'],
      predicate: (query) => query.queryKey[1] !== scope.key,
    });
  }, [queryClient, scope.key]);

  const listQuery = useQuery({
    queryKey: savedQueryKey(scopeKey),
    enabled: mode === 'tenant' && scopeKey !== null && activeUserId !== null,
    retry: false,
    staleTime: 0,
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }): Promise<SavedListData> => {
      const gen = genRef.current;
      const expectedScope = scopeKeyRef.current;
      const startedDenialEpoch = denialEpochRef.current;
      const userId = activeUserId;
      if (!userId || !authRef.current) throw new StaleScopeError();
      const startedSeq = seqRef.current;
      let bearer: string;
      try {
        bearer = authRef.current.credentialForUser(userId);
      } catch {
        throw new StaleScopeError();
      }
      if (
        gen !== genRef.current ||
        expectedScope !== scopeKeyRef.current ||
        denialEpochRef.current !== startedDenialEpoch
      ) {
        throw new StaleScopeError();
      }
      try {
        const data = await getSavedPropertiesApi(bearer, signal);
        if (
          gen !== genRef.current ||
          expectedScope !== scopeKeyRef.current ||
          denialEpochRef.current !== startedDenialEpoch
        ) {
          throw new StaleScopeError();
        }
        if (deniedScopeRef.current === expectedScope) {
          deniedScopeRef.current = null;
          setDeniedScope(null);
        }
        return { ...data, startedSeq };
      } catch (error) {
        if (gen !== genRef.current || expectedScope !== scopeKeyRef.current) {
          throw new StaleScopeError();
        }
        if (isAuthFailureError(error)) {
          denialEpochRef.current += 1;
          deniedScopeRef.current = expectedScope;
          setDeniedScope(expectedScope);
          intentsRef.current = new Map();
          setIntents(intentsRef.current);
          if (revalidatedForGenRef.current !== gen) {
            revalidatedForGenRef.current = gen;
            void authRef.current?.refreshSession();
          }
        }
        throw error;
      }
    },
  });

  const authFailure = mode === 'tenant' && listQuery.isError && isAuthFailureError(listQuery.error);
  const isDenied =
    mode === 'tenant' && (authFailure || (scopeKey !== null && deniedScope === scopeKey));
  const listData = mode === 'tenant' && !isDenied ? listQuery.data : undefined;
  const listFailed = mode === 'tenant' && !isDenied && listData === undefined && listQuery.isError;
  const refreshError =
    mode === 'tenant' && !isDenied && listData !== undefined && listQuery.isError
      ? 'Couldn’t refresh your saved stays. Showing last loaded list.'
      : null;
  const serverSaved = useMemo(
    () => new Set((listData?.items ?? []).map((entry) => entry.property_id)),
    [listData],
  );
  const serverSavedRef = useRef(serverSaved);
  useEffect(() => {
    serverSavedRef.current = serverSaved;
  }, [serverSaved]);

  const writeIntent = useCallback((id: string, intent: SavedIntent | null) => {
    const next = new Map(intentsRef.current);
    if (intent) next.set(id, intent);
    else next.delete(id);
    intentsRef.current = next;
    setIntents(next);
  }, []);

  // A list fetched after a property settled is authoritative for it again; a list started before
  // then never overrides the newer local result.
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

  const report = useCallback(
    (error: unknown, saving: boolean, name: string | null) => {
      const shape =
        error instanceof ApiError
          ? { status: error.status, code: error.code, message: error.message }
          : null;
      showFeedback({
        message: formatSavedErrorMessage(shape, saving, name),
        tone: 'error',
      });
      if (
        error instanceof ApiError &&
        (error.status === 401 ||
          SAVED_SESSION_ERROR_CODES.has(error.code) ||
          error.code === 'ACCOUNT_DISABLED')
      ) {
        void authRef.current?.refreshSession();
      }
    },
    [showFeedback],
  );

  const run = useCallback(
    async (id: string, name: string | null, gen: number, key: string, userId: string) => {
      const startedDenialEpoch = denialEpochRef.current;
      for (;;) {
        if (
          genRef.current !== gen ||
          scopeKeyRef.current !== key ||
          denialEpochRef.current !== startedDenialEpoch ||
          deniedScopeRef.current === key
        ) {
          return;
        }
        const entry = intentsRef.current.get(id);
        if (!entry) return;
        if (entry.desired === entry.confirmed) {
          seqRef.current += 1;
          writeIntent(id, { ...entry, inflight: false, settledSeq: seqRef.current });
          void queryClient.invalidateQueries({ queryKey: savedQueryKey(key), exact: true });
          return;
        }
        const target = entry.desired;
        let bearer: string;
        try {
          if (!authRef.current) return;
          bearer = authRef.current.credentialForUser(userId);
        } catch {
          // Authorization context changed or is revalidating; roll back local intent silently
          // without dispatching a request.
          if (genRef.current !== gen || scopeKeyRef.current !== key) return;
          const latest = intentsRef.current.get(id) ?? entry;
          seqRef.current += 1;
          writeIntent(id, {
            desired: latest.confirmed,
            confirmed: latest.confirmed,
            inflight: false,
            settledSeq: seqRef.current,
          });
          return;
        }
        if (
          genRef.current !== gen ||
          scopeKeyRef.current !== key ||
          denialEpochRef.current !== startedDenialEpoch ||
          deniedScopeRef.current === key
        ) {
          return;
        }
        writeIntent(id, { ...entry, inflight: true });
        try {
          await (target ? savePropertyApi(id, bearer) : unsavePropertyApi(id, bearer));
        } catch (error) {
          if (
            genRef.current !== gen ||
            scopeKeyRef.current !== key ||
            denialEpochRef.current !== startedDenialEpoch ||
            deniedScopeRef.current === key
          ) {
            return;
          }
          if (isMutationAuthDenialError(error)) {
            denialEpochRef.current += 1;
            deniedScopeRef.current = key;
            setDeniedScope(key);
            intentsRef.current = new Map();
            setIntents(intentsRef.current);
            if (revalidatedForGenRef.current !== gen) {
              revalidatedForGenRef.current = gen;
              void authRef.current?.refreshSession();
            }
            return;
          }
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
          } else if (!(error instanceof ApiError) || error.status === 0) {
            // Reconcile ambiguous network outcomes through a safe read without retrying the write.
            void queryClient.invalidateQueries({ queryKey: savedQueryKey(key), exact: true });
          }
          return;
        }
        if (
          genRef.current !== gen ||
          scopeKeyRef.current !== key ||
          denialEpochRef.current !== startedDenialEpoch ||
          deniedScopeRef.current === key
        ) {
          return;
        }
        const latest = intentsRef.current.get(id);
        if (!latest) return;
        writeIntent(id, { ...latest, confirmed: target });
      }
    },
    [queryClient, report, writeIntent],
  );

  const isSaved = useCallback(
    (id: string) => (isDenied ? false : (intents.get(id)?.desired ?? serverSaved.has(id))),
    [isDenied, intents, serverSaved],
  );
  const isPending = useCallback(
    (id: string) => (isDenied ? false : intents.get(id)?.inflight === true),
    [isDenied, intents],
  );

  const setDesired = useCallback(
    (target: SaveTarget, desiredFor: (current: boolean) => boolean) => {
      if (mode !== 'tenant' || scopeKey === null || activeUserId === null) return;
      if (isDenied || deniedScopeRef.current === scopeKey) return;
      if (listData === undefined && !listFailed) return;
      const existing = intentsRef.current.get(target.id);
      const current = existing?.desired ?? serverSavedRef.current.has(target.id);
      const desired = desiredFor(current);
      if (existing) {
        if (existing.desired === desired) return;
        writeIntent(target.id, { ...existing, desired });
        if (existing.inflight) return;
      } else {
        if (desired === current) return;
        writeIntent(target.id, { desired, confirmed: current, inflight: false, settledSeq: 0 });
      }
      void run(target.id, target.name, genRef.current, scopeKey, activeUserId);
    },
    [mode, scopeKey, activeUserId, isDenied, listData, listFailed, run, writeIntent],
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
      ready: mode === 'tenant' && !isDenied && (listData !== undefined || listFailed),
      isSaved,
      isPending,
      toggle,
      remove,
      list: {
        status:
          mode !== 'tenant'
            ? 'idle'
            : isDenied
              ? 'error'
              : listData !== undefined
                ? 'success'
                : listQuery.isError
                  ? 'error'
                  : 'loading',
        data: listData,
        isFetching: listQuery.isFetching,
        refreshError,
        refetch: () => void refetch(),
      },
    }),
    [
      mode,
      isDenied,
      listData,
      listFailed,
      isSaved,
      isPending,
      toggle,
      remove,
      listQuery.isError,
      listQuery.isFetching,
      refreshError,
      refetch,
    ],
  );

  return (
    <SavedPropertiesContext.Provider value={value}>{children}</SavedPropertiesContext.Provider>
  );
}
