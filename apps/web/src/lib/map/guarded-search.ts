// T-26 authoritative request boundary for the Web search page (list and map share it).
//
// Every entry point (initial route, filters, sort, pagination, "Search this area", Back/Forward,
// refresh and retry) changes only the URL; the URL is parsed once, then `deriveSearchRequest`
// decides whether a request may be issued at all, and `useGuardedPropertySearch` is the only
// place that issues it. The list and the map both render from the returned view, so neither can
// show results, counts or markers the other does not.
import { useContext, useEffect, useSyncExternalStore } from 'react';
import {
  queryOptions,
  QueryClient,
  QueryClientContext,
  useQueries,
  useQuery,
} from '@tanstack/react-query';
import {
  distanceSortSupport,
  reconcileDistanceSort,
  type DistanceSortCampus,
} from '../../../../discovery-search';
import {
  buildPropertySearchQueryString,
  isDiscoveryUnavailableError,
  normalizeSearchParams,
  type PublicPropertySearchItem,
  type PublicPropertySearchResponse,
} from '../public-discovery-api';
import { ApiError, apiClient } from '../api-client';
import { confirmsAppliedBbox, validateBounds, wireBbox, type MapBounds } from './map-bounds';
import { isValidSearchResponse } from './search-response';

export type NormalizedSearch = ReturnType<typeof normalizeSearchParams>;

export type SearchRequestDecision =
  | { status: 'eligible'; params: NormalizedSearch; bounds: MapBounds | null }
  /** Distance sort for a campus whose coordinates are not known yet: wait, send nothing. */
  | { status: 'pending-campus'; catalogFailed: boolean }
  /** A committed map area that the contract would refuse: send nothing. */
  | { status: 'invalid-bounds' };

export interface SearchRequestInput {
  params: NormalizedSearch;
  bounds: MapBounds | null;
  /** True when the URL carried an area that failed client validation. */
  boundsRejected?: boolean;
  campuses: readonly DistanceSortCampus[] | undefined;
  campusCatalogFailed: boolean;
  viewportSearchSupported: boolean;
}

/** Pure eligibility decision shared by every entry point. */
export function deriveSearchRequest(input: SearchRequestInput): SearchRequestDecision {
  const { params, campuses, campusCatalogFailed, viewportSearchSupported } = input;
  // A URL area the client could not parse is never dropped silently into an unrestricted search.
  if (viewportSearchSupported && input.boundsRejected === true) return { status: 'invalid-bounds' };
  if (
    params.sort === 'distance' &&
    distanceSortSupport(params.institution_id, campuses) === 'unknown'
  ) {
    return { status: 'pending-campus', catalogFailed: campusCatalogFailed };
  }
  let bounds: MapBounds | null = null;
  if (input.bounds !== null) {
    // An unsupported area filter is never sent: the API would ignore it and fake an area search.
    if (!viewportSearchSupported) return { status: 'invalid-bounds' };
    const validated = validateBounds(input.bounds);
    // Validate the exact serialized wire value, not just the in-memory numbers.
    if (!validated.ok || wireBbox(validated.bounds) === null) return { status: 'invalid-bounds' };
    bounds = validated.bounds;
  }
  return { status: 'eligible', params: reconcileDistanceSort(params, campuses), bounds };
}

export function buildGuardedQueryString(params: NormalizedSearch, bounds: MapBounds | null) {
  const base = buildPropertySearchQueryString(params);
  if (!bounds) return base;
  const wire = wireBbox(bounds);
  if (wire === null) throw new Error('Refusing to send an invalid map area.');
  return `${base}&bbox=${encodeURIComponent(wire)}`;
}

// ---- Discovery-disabled gate (the accepted T-25M invariant, apps/mobile public-discovery-api) --
//
// Availability is tracked per QueryClient from actual network outcomes, never from cache writes.
// Every request takes an increasing sequence number when it is issued:
// - a non-aborted `404` from a request newer than the last success latches "disabled" and sets
//   the recovery cutoff to the highest sequence already issued at that moment, so no response
//   from a request that was already running (any filter set, page or area) can reopen discovery;
// - only a validated (well-formed and, for an area search, area-confirmed), non-aborted success
//   from a request issued after the cutoff releases the latch;
// - each response object is identified by the sequence of the request that produced it (a
//   WeakMap, so `setQueryData` copies are never current), and only responses newer than the
//   cutoff may be displayed. Rows, counts, markers and previews all derive from that one view.

interface DiscoveryGate {
  seq: number;
  lastSuccessSeq: number;
  recoveryCutoff: number;
  latched: boolean;
  version: number;
  responseSeq: WeakMap<object, number>;
  listeners: Set<() => void>;
}

const gates = new WeakMap<QueryClient, DiscoveryGate>();

function discoveryGate(client: QueryClient): DiscoveryGate {
  let gate = gates.get(client);
  if (!gate) {
    gate = {
      seq: 0,
      lastSuccessSeq: 0,
      recoveryCutoff: 0,
      latched: false,
      version: 0,
      responseSeq: new WeakMap(),
      listeners: new Set(),
    };
    gates.set(client, gate);
  }
  return gate;
}

function notify(gate: DiscoveryGate) {
  gate.version += 1;
  gate.listeners.forEach((listener) => listener());
}

function isCurrent(gate: DiscoveryGate, response: object | undefined): boolean {
  return response !== undefined && (gate.responseSeq.get(response) ?? 0) > gate.recoveryCutoff;
}

function subscribe(gate: DiscoveryGate, listener: () => void) {
  gate.listeners.add(listener);
  return () => {
    gate.listeners.delete(listener);
  };
}

export const GUARDED_SEARCH_KEY_ROOT = ['public', 'properties', 'guarded-search'] as const;

/** Error code for an area search whose response did not confirm the requested area. */
export const AREA_NOT_CONFIRMED = 'AREA_NOT_CONFIRMED';

/**
 * A response is shown for an area search only if it confirms exactly the area requested. The
 * optional `applied_bbox` field is read here only; the shared T-24 response type is unchanged.
 */
function confirmsArea(response: PublicPropertySearchResponse, wire: string | null): boolean {
  return (
    wire === null ||
    confirmsAppliedBbox((response as { applied_bbox?: unknown }).applied_bbox, wire)
  );
}

/** One gated request (mirrors T-25M `fetchGatedResultsPage`): the only place the gate moves. */
async function fetchGuardedPage(
  client: QueryClient,
  params: NormalizedSearch,
  bounds: MapBounds | null,
  wire: string | null,
  signal: AbortSignal,
): Promise<PublicPropertySearchResponse> {
  const gate = discoveryGate(client);
  gate.seq += 1;
  const seq = gate.seq;
  try {
    const response = await apiClient<unknown>(
      `/properties?${buildGuardedQueryString(params, bounds)}`,
      { signal },
    );
    // Structure, cards and paging are validated before any success is recorded, so a malformed
    // 200 can never reopen discovery, render rows or markers, or become a cached page.
    if (!isValidSearchResponse(response, params.page)) {
      throw new ApiError(502, 'INVALID_RESPONSE', 'Unexpected property search response format.');
    }
    if (!confirmsArea(response, wire)) {
      throw new ApiError(
        502,
        AREA_NOT_CONFIRMED,
        'The server did not confirm the map area filter.',
      );
    }
    // An abandoned observer cannot establish availability, even if the transport completes.
    if (signal.aborted) return response;
    gate.responseSeq.set(response, seq);
    if (seq > gate.recoveryCutoff) {
      gate.lastSuccessSeq = Math.max(gate.lastSuccessSeq, seq);
      if (gate.latched) {
        gate.latched = false;
        notify(gate);
      }
    }
    return response;
  } catch (err) {
    if (!signal.aborted && isDiscoveryUnavailableError(err) && seq > gate.lastSuccessSeq) {
      gate.recoveryCutoff = gate.seq;
      gate.latched = true;
      notify(gate);
      // Cached pages are now unusable; refetch them when next shown.
      void client.invalidateQueries({ queryKey: GUARDED_SEARCH_KEY_ROOT, refetchType: 'none' });
    }
    throw err;
  }
}

const fallbackClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

/** The one definition of a gated page request, shared by the first page and "Load more stays". */
function guardedPageOptions(
  client: QueryClient,
  params: NormalizedSearch | null,
  bounds: MapBounds | null,
  wire: string | null,
) {
  const gate = discoveryGate(client);
  return queryOptions({
    enabled: params !== null,
    queryKey: [...GUARDED_SEARCH_KEY_ROOT, params, wire],
    queryFn: ({ signal }) => {
      if (!params) throw new Error('Ineligible search request.');
      return fetchGuardedPage(client, params, bounds, wire, signal);
    },
    // A late pre-cutoff response can settle after invalidation. Revisit it on remount.
    staleTime: (q) => (isCurrent(gate, q.state.data) ? 30_000 : 0),
    retry: false,
    // Keep fetched response objects as-is: the gate identifies each response's request by
    // object identity, which structural sharing would replace with copies.
    structuralSharing: false,
  });
}

export type GuardedSearchView =
  | { kind: 'pending-campus'; catalogFailed: boolean }
  | { kind: 'invalid-bounds' }
  | { kind: 'loading' }
  | { kind: 'disabled' }
  /** The API did not confirm the area filter (for example an older API that ignores `bbox`). */
  | { kind: 'area-unconfirmed'; retry: () => void }
  | { kind: 'error'; error: unknown; retry: () => void }
  | { kind: 'ready'; data: PublicPropertySearchResponse; isFetching: boolean };

export function useGuardedPropertySearch(decision: SearchRequestDecision): GuardedSearchView {
  const client = useContext(QueryClientContext) ?? fallbackClient;
  const gate = discoveryGate(client);
  useSyncExternalStore(
    (listener) => subscribe(gate, listener),
    () => gate.version,
  );

  const eligible = decision.status === 'eligible';
  const params = eligible ? decision.params : null;
  const bounds = eligible ? decision.bounds : null;
  const wire = bounds ? wireBbox(bounds) : null;

  const query = useQuery(guardedPageOptions(client, params, bounds, wire), client);

  const data = query.data;
  const displayable =
    eligible && data !== undefined && isCurrent(gate, data) && confirmsArea(data, wire)
      ? data
      : undefined;
  // Once only: a failed re-request surfaces as an error (with Retry), never as a refetch loop.
  const staleUnlatched =
    eligible &&
    data !== undefined &&
    !displayable &&
    !gate.latched &&
    !query.isFetching &&
    !query.isError;
  const { refetch } = query;
  useEffect(() => {
    // A pre-cutoff response for a filter set still on screen after recovery: request it again.
    if (staleUnlatched) void refetch();
  }, [staleUnlatched, refetch]);

  if (decision.status === 'pending-campus') {
    return { kind: 'pending-campus', catalogFailed: decision.catalogFailed };
  }
  if (decision.status === 'invalid-bounds') return { kind: 'invalid-bounds' };

  const retry = () => void refetch();
  if (query.isError && isDiscoveryUnavailableError(query.error)) return { kind: 'disabled' };
  if (gate.latched && !displayable) {
    // Latched: a newer request may restore discovery, but nothing older is ever shown.
    return query.isFetching ? { kind: 'loading' } : { kind: 'disabled' };
  }
  if (query.isError) {
    return query.error instanceof ApiError && query.error.code === AREA_NOT_CONFIRMED
      ? { kind: 'area-unconfirmed', retry }
      : { kind: 'error', error: query.error, retry };
  }
  if (displayable) return { kind: 'ready', data: displayable, isFetching: query.isFetching };
  if (data !== undefined && !query.isFetching && !confirmsArea(data, wire)) {
    return { kind: 'area-unconfirmed', retry };
  }
  return { kind: 'loading' };
}

export interface GuardedMorePages {
  /** Stays of the pages loaded so far, in order; a page that is missing ends the list. */
  items: PublicPropertySearchItem[];
  loadedPages: number;
  isFetching: boolean;
  /** Set when the next page failed. */
  retry: (() => void) | null;
}

/**
 * The `count` pages after the decision's own page, each requested only because the visitor asked
 * for more. They pass the same gate and area confirmation as the first page.
 */
export function useGuardedMorePages(
  decision: SearchRequestDecision,
  count: number,
): GuardedMorePages {
  const client = useContext(QueryClientContext) ?? fallbackClient;
  const gate = discoveryGate(client);
  useSyncExternalStore(
    (listener) => subscribe(gate, listener),
    () => gate.version,
  );
  const eligible = decision.status === 'eligible';
  const bounds = eligible ? decision.bounds : null;
  const wire = bounds ? wireBbox(bounds) : null;
  const queries = useQueries(
    {
      queries: Array.from({ length: eligible ? count : 0 }, (_, i) =>
        guardedPageOptions(
          client,
          eligible ? { ...decision.params, page: decision.params.page + 1 + i } : null,
          bounds,
          wire,
        ),
      ),
    },
    client,
  );
  const items: PublicPropertySearchItem[] = [];
  let loadedPages = 0;
  for (const query of queries) {
    const page = query.data;
    if (page && isCurrent(gate, page) && confirmsArea(page, wire)) {
      items.push(...page.items);
      loadedPages += 1;
      continue;
    }
    return {
      items,
      loadedPages,
      isFetching: query.isFetching,
      retry: query.isFetching ? null : () => void query.refetch(),
    };
  }
  return { items, loadedPages, isFetching: false, retry: null };
}
