import { useCallback, useContext, useSyncExternalStore } from 'react';
import {
  QueryClient,
  QueryClientContext,
  useInfiniteQuery,
  skipToken,
  useQuery,
  type InfiniteData,
} from '@tanstack/react-query';
import { z } from 'zod';
import {
  buildPropertySearchQueryString,
  FIXED_PUBLIC_SEARCH_PAGE_SIZE,
  nextResultPage,
  normalizeSearchParams,
  type NormalizedSearchParams,
  type PublicPropertySearchParams,
  type PublicPropertySearchResponse,
} from '../../../discovery-search';
import { confirmsAppliedBbox } from '../../../discovery-map';
import { ApiError } from './api-client';
import { apiClient } from './client';

const fallbackClient = new QueryClient({
  defaultOptions: { queries: { retry: false, gcTime: Infinity } },
});

// Only the public projection is kept: unknown fields (anything private) are stripped by Zod.
const itemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  category_id: z.string(),
  category_name: z.string(),
  gender_policy: z.enum(['boys', 'girls', 'coed']).nullable(),
  verification_status: z.string(),
  published_at: z.string().nullable(),
  updated_at: z.string(),
  last_availability_update_at: z.string().nullable(),
  starting_monthly_rent: z.number().int().nonnegative().nullable(),
  matching_available_beds: z.number().int().nonnegative().nullable().catch(null),
  total_available_beds: z.number().int().nonnegative().nullable().catch(null),
  sharing_types: z.array(z.enum(['single', 'double', 'triple', 'four'])),
  sharing_prices: z
    .array(
      z.object({
        sharing_type: z.enum(['single', 'double', 'triple', 'four']),
        monthly_rent: z.number().int().nonnegative(),
      }),
    )
    .optional()
    .catch(undefined),
  location: z
    .object({
      location_id: z.string(),
      location_name: z.string(),
      public_address_text: z.string(),
      public_latitude: z.number(),
      public_longitude: z.number(),
      landmark: z.string().nullable(),
      is_exact_location: z.boolean(),
    })
    .nullable(),
  cover_image: z.object({ url: z.string(), alt_text: z.string() }).nullable(),
  images: z
    .array(z.object({ url: z.string(), alt_text: z.string() }))
    .optional()
    .catch(undefined),
  amenities: z.array(z.object({ id: z.string(), name: z.string(), icon: z.string().nullable() })),
  distance_km: z.number().nullable(),
  distance_is_approximate: z.boolean().nullable(),
  distance_label: z.string().nullable(),
});

const searchResponseSchema = z.object({
  items: z.array(itemSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  page_size: z.number().int().positive(),
  // T-26 area searches echo the canonical area they applied; read only to confirm it.
  applied_bbox: z.unknown().optional(),
});

const homepageSchema = z.object({
  hero_title: z.string().min(1).max(200),
  hero_subtitle: z.string().min(1).max(500),
  budget_threshold: z.number().int().min(1000).max(100_000),
});

export type PublicHomepage = z.infer<typeof homepageSchema>;

export const FALLBACK_HOMEPAGE: PublicHomepage = {
  hero_title: 'Find a place that feels like home.',
  hero_subtitle: 'Discover verified PGs, hostels and student stays near your campus.',
  budget_threshold: 8000,
};

/** Error code for an area search whose response did not confirm exactly the requested area. */
export const AREA_NOT_CONFIRMED = 'AREA_NOT_CONFIRMED';

/**
 * Public search. Never sends a stored session token, so guests and signed-in users match.
 * `bbox` is a canonical wire area (shared `wireBbox`); a response for it is accepted only when
 * its `applied_bbox` confirms exactly that area, so an area search never shows unrestricted rows.
 */
export async function searchPublicProperties(
  params: PublicPropertySearchParams,
  signal?: AbortSignal,
  bbox: string | null = null,
): Promise<PublicPropertySearchResponse> {
  const query = buildPropertySearchQueryString(params);
  const data = await apiClient<unknown>(
    `/properties?${bbox === null ? query : `${query}&bbox=${encodeURIComponent(bbox)}`}`,
    { skipAuth: true, ...(signal ? { signal } : {}) },
  );
  const parsed = searchResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new ApiError(
      'INVALID_RESPONSE',
      'The server returned an unexpected search response.',
      200,
    );
  }
  const { applied_bbox: applied, ...response } = parsed.data;
  if (bbox !== null && !confirmsAppliedBbox(applied, bbox)) {
    throw new ApiError(AREA_NOT_CONFIRMED, 'The server did not confirm the map area.', 200);
  }
  return response;
}

/** Published homepage content, or null when it is unavailable (callers use the fallback). */
export async function getPublicHomepage(signal?: AbortSignal): Promise<PublicHomepage | null> {
  try {
    const data = await apiClient<unknown>('/homepage', {
      skipAuth: true,
      ...(signal ? { signal } : {}),
    });
    const parsed = homepageSchema.safeParse(data);
    return parsed.success ? parsed.data : null;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export type DiscoveryErrorKind =
  'disabled' | 'offline' | 'invalid' | 'area' | 'rejected' | 'unavailable';

/**
 * Disabled discovery (routes absent, 404) is distinct from failures; failures never read as
 * "0 stays". `rejected` is a 422 for parameters the server refused.
 */
export function discoveryErrorKind(error: unknown): DiscoveryErrorKind {
  if (error instanceof ApiError) {
    if (error.status === 404) return 'disabled';
    if (error.code === 'NETWORK_ERROR' || error.code === 'TIMEOUT') return 'offline';
    if (error.code === 'INVALID_RESPONSE') return 'invalid';
    if (error.code === AREA_NOT_CONFIRMED) return 'area';
    if (error.status === 422) return 'rejected';
  }
  return 'unavailable';
}

export function discoveryErrorMessage(kind: DiscoveryErrorKind): {
  title: string;
  message: string;
} {
  switch (kind) {
    case 'disabled':
      return {
        title: 'Public search is not enabled yet',
        message:
          'Property discovery is currently disabled on this environment. Check back once public discovery is activated.',
      };
    case 'offline':
      return {
        title: 'You appear to be offline',
        message: 'Check your connection and try again. Your filters are kept.',
      };
    case 'invalid':
      return {
        title: 'Could not read the results',
        message: 'The server sent an unexpected response. Try again in a moment.',
      };
    case 'area':
      return {
        title: 'Map area search could not be confirmed',
        message: 'Try again, or remove the map area to see all matching stays.',
      };
    case 'rejected':
      return {
        title: 'Some filters were not accepted',
        message: 'Adjust or clear your filters and try again.',
      };
    default:
      return {
        title: 'Could not load properties',
        message: 'Something went wrong on our side. Try again in a moment.',
      };
  }
}

/** The provider's QueryClient, or the module fallback used when none is mounted. */
export function useDiscoveryQueryClient(): QueryClient {
  return useContext(QueryClientContext) ?? fallbackClient;
}

export function usePublicHomepage() {
  const client = useContext(QueryClientContext) ?? fallbackClient;
  return useQuery(
    {
      queryKey: ['public', 'homepage'],
      queryFn: ({ signal }) => getPublicHomepage(signal),
      staleTime: 60_000,
      retry: false,
    },
    client,
  );
}

/** One page of results, used by homepage rails (same key shape as Web T-25). */
export function usePublicPropertySearch(
  params: PublicPropertySearchParams,
  options?: { enabled?: boolean },
) {
  const client = useContext(QueryClientContext) ?? fallbackClient;
  const normalized = normalizeSearchParams(params);
  return useQuery(
    {
      enabled: options?.enabled ?? true,
      queryKey: ['public', 'properties', 'search', normalized],
      queryFn: ({ signal }) => searchPublicProperties(normalized, signal),
      staleTime: 30_000,
      retry: false,
    },
    client,
  );
}

/** Results key per filter set and committed map area; a new area always starts at page 1. */
export function searchResultsQueryKey(
  params: PublicPropertySearchParams,
  bbox: string | null = null,
) {
  const { page: _page, ...filters } = normalizeSearchParams(params);
  void _page;
  return bbox === null
    ? (['public', 'properties', 'results', filters] as const)
    : (['public', 'properties', 'results', filters, { bbox }] as const);
}

/**
 * Discovery availability, tracked per QueryClient from actual network outcomes (never from cache
 * writes). Every results-page request gets an increasing sequence number:
 * - a confirmed `404` from a request newer than the last success latches "disabled" and makes
 *   every request already issued when that 404 arrives ineligible for recovery;
 * - only a success from a request started after that `404` releases the latch.
 * So `setQueryData`, a cleared error, a later offline failure, a late page from an older request
 * or another filter set's cached pages cannot bring pre-404 results back.
 */
interface DiscoveryGate {
  seq: number;
  lastSuccessSeq: number;
  recoveryCutoff: number;
  latched: boolean;
  pageSeq: WeakMap<object, number>;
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
      pageSeq: new WeakMap(),
      listeners: new Set(),
    };
    gates.set(client, gate);
  }
  return gate;
}

function pagesAreCurrent(gate: DiscoveryGate, pages: readonly PublicPropertySearchResponse[]) {
  return pages.every((page) => (gate.pageSeq.get(page) ?? 0) > gate.recoveryCutoff);
}

function setLatched(gate: DiscoveryGate, latched: boolean) {
  if (gate.latched === latched) return;
  gate.latched = latched;
  gate.listeners.forEach((listener) => listener());
}

async function fetchGatedResultsPage(
  client: QueryClient,
  params: NormalizedSearchParams,
  page: number,
  signal: AbortSignal,
  bbox: string | null,
): Promise<PublicPropertySearchResponse> {
  const gate = discoveryGate(client);
  gate.seq += 1;
  const seq = gate.seq;
  try {
    // Every page of an area search, not just the first, must confirm the requested area before
    // it can count as a success or be cached.
    const response = await searchPublicProperties({ ...params, page }, signal, bbox);
    // An abandoned observer cannot establish availability, even if the transport completes.
    if (signal.aborted) return response;
    gate.pageSeq.set(response, seq);
    if (seq > gate.recoveryCutoff) {
      gate.lastSuccessSeq = Math.max(gate.lastSuccessSeq, seq);
      setLatched(gate, false);
    }
    return response;
  } catch (error) {
    if (!signal.aborted && discoveryErrorKind(error) === 'disabled' && seq > gate.lastSuccessSeq) {
      gate.recoveryCutoff = gate.seq;
      setLatched(gate, true);
      // Other filter sets' cached pages are now unusable; refetch them when next shown.
      void client.invalidateQueries({
        queryKey: ['public', 'properties', 'results'],
        refetchType: 'none',
      });
    }
    throw error;
  }
}

/** Whether discovery is confirmed disabled, and whether cached pages may still be shown. */
export function useDiscoveryAvailability() {
  const client = useDiscoveryQueryClient();
  const gate = discoveryGate(client);
  const subscribe = useCallback(
    (listener: () => void) => {
      gate.listeners.add(listener);
      return () => {
        gate.listeners.delete(listener);
      };
    },
    [gate],
  );
  const disabled = useSyncExternalStore(subscribe, () => gate.latched);
  return {
    disabled,
    pagesAreCurrent: (pages: readonly PublicPropertySearchResponse[]) =>
      pagesAreCurrent(gate, pages),
  };
}

/**
 * Paginated results for one committed filter set and optional committed map area (canonical wire
 * `bbox`). Each filter set and area has its own key, so an older
 * request can never overwrite newer results, and React Query aborts requests that lose their
 * observers through the forwarded AbortSignal. `enabled: false` defers the request (for example
 * while Distance support for a campus is still unknown).
 */
export function usePropertySearchResults(
  params: NormalizedSearchParams,
  options?: { enabled?: boolean; bbox?: string | null },
) {
  const client = useContext(QueryClientContext) ?? fallbackClient;
  const enabled = options?.enabled ?? true;
  const bbox = options?.bbox ?? null;
  return useInfiniteQuery<
    PublicPropertySearchResponse,
    Error,
    InfiniteData<PublicPropertySearchResponse, number>,
    ReturnType<typeof searchResultsQueryKey> | readonly ['public', 'awaiting-campus'],
    number
  >(
    {
      enabled,
      // Detach from the Distance query while waiting, including any multi-page refetch.
      queryKey: enabled ? searchResultsQueryKey(params, bbox) : ['public', 'awaiting-campus'],
      initialPageParam: 1,
      queryFn: enabled
        ? ({ pageParam, signal }) => fetchGatedResultsPage(client, params, pageParam, signal, bbox)
        : skipToken,
      getNextPageParam: (last) => nextResultPage(last),
      // A late pre-cutoff page can settle after invalidation. Revisit it on remount.
      staleTime: (query) =>
        query.state.data && pagesAreCurrent(discoveryGate(client), query.state.data.pages)
          ? 30_000
          : 0,
      retry: false,
      // Keep the fetched page objects as-is: the discovery gate identifies each page's request
      // by object identity, which structural sharing would replace with copies.
      structuralSharing: false,
    },
    client,
  );
}

export { FIXED_PUBLIC_SEARCH_PAGE_SIZE };
