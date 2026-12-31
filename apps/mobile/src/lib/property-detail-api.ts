// T-27M native property details: the accepted T-27 public detail contract, a validated
// projection, error classification and the durable-denial (C4) query.
import { useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { QueryClient, QueryClientContext, skipToken, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import {
  PROPERTY_NOT_FOUND_CODE,
  isValidPropertySlug,
  normalizeInstitutionId,
  propertyDetailApiPath,
} from '../../../property-detail';
import { ApiError } from './api-client';
import { apiClient } from './client';

const fallbackClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

// Only the public projection is kept: unknown fields (anything else the API adds) are stripped.
const roomSchema = z.object({
  id: z.string().min(1),
  sharing_type: z.enum(['single', 'double', 'triple', 'four']),
  description: z.string().nullable(),
  monthly_rent: z.number().int().nonnegative(),
  security_deposit: z.number().int().nonnegative(),
  additional_charges: z.string().nullable(),
  total_beds: z.number().int().nonnegative(),
  available_beds: z.number().int().nonnegative(),
});

const imageSchema = z.object({
  id: z.string().min(1),
  url: z.string().min(1),
  alt_text: z.string(),
  sort_order: z.number().int(),
  is_cover: z.boolean(),
});

const detailSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  category_id: z.string(),
  category_name: z.string().nullable().optional(),
  description: z.string().nullable(),
  gender_policy: z.enum(['boys', 'girls', 'coed']).nullable(),
  food_policy: z.enum(['included', 'optional', 'not_provided']).nullable(),
  visitor_policy: z.enum(['allowed_daytime', 'restricted', 'not_allowed']).nullable(),
  curfew_time: z.string().nullable(),
  smoking_policy: z.enum(['allowed', 'designated_area', 'not_allowed']).nullable(),
  verification_status: z.enum(['unverified', 'pending', 'verified', 'rejected']),
  published_at: z.string().nullable(),
  last_availability_update_at: z.string().nullable(),
  updated_at: z.string().nullable().optional(),
  location: z
    .object({
      location_id: z.string(),
      public_address_text: z.string(),
      public_latitude: z.number().finite().min(-90).max(90),
      public_longitude: z.number().finite().min(-180).max(180),
      landmark: z.string().nullable(),
      location_name: z.string().nullable().optional(),
      is_exact_location: z.boolean().nullable().optional(),
    })
    .nullable(),
  rooms: z.array(roomSchema),
  images: z.array(imageSchema),
  amenities: z
    .array(z.object({ id: z.string(), name: z.string(), icon: z.string().nullable() }))
    .optional()
    .default([]),
  distance_km: z.number().nullable().optional(),
  distance_is_approximate: z.boolean().nullable().optional(),
  distance_label: z.string().nullable().optional(),
  // T-39. Secondary to the listing itself: an absent or unusable rating is left out, never an error.
  rating_avg: z.number().min(1).max(5).nullish().catch(null),
  rating_count: z.number().int().min(0).nullish().catch(null),
  // Native never requests a preview; a preview projection is never accepted here.
  is_preview: z.literal(false).optional(),
});

export type NativePropertyDetail = z.infer<typeof detailSchema>;
export type NativePropertyRoom = z.infer<typeof roomSchema>;

/**
 * The public detail of a listing. Never sends a session credential and never asks for an
 * Owner/Admin preview, so every viewer receives the same public-safe projection.
 */
export async function getNativePropertyDetail(
  slug: string,
  institutionId: string | null,
  signal?: AbortSignal,
): Promise<NativePropertyDetail> {
  if (!isValidPropertySlug(slug)) {
    // A malformed slug can never name a public listing: the same answer as the API's.
    throw new ApiError(PROPERTY_NOT_FOUND_CODE, 'Property not found.', 404);
  }
  const data = await apiClient<unknown>(propertyDetailApiPath(slug, { institutionId }), {
    skipAuth: true,
    ...(signal ? { signal } : {}),
  });
  const parsed = detailSchema.safeParse(data);
  if (!parsed.success || parsed.data.slug !== slug) {
    throw new ApiError('INVALID_RESPONSE', 'The server returned unexpected details.', 200);
  }
  return parsed.data;
}

export type PropertyDetailErrorKind =
  'not-found' | 'unavailable' | 'offline' | 'invalid-institution' | 'server';

/**
 * Only the API's own uniform PROPERTY_NOT_FOUND answer means "not available". A bare 404 (the
 * public routes are not mounted, AUTH-02) is "details unavailable"; connectivity problems and
 * server failures are retryable and never presented as a missing listing.
 */
export function propertyDetailErrorKind(error: unknown): PropertyDetailErrorKind {
  if (error instanceof ApiError) {
    if (error.status === 404) {
      return error.code === PROPERTY_NOT_FOUND_CODE ? 'not-found' : 'unavailable';
    }
    if (error.code === 'NETWORK_ERROR' || error.code === 'TIMEOUT') return 'offline';
    if (
      error.status === 422 &&
      (error.code === 'INVALID_INSTITUTION' || 'institution_id' in error.fields)
    ) {
      return 'invalid-institution';
    }
  }
  return 'server';
}

export function isDefinitiveDenial(error: unknown): boolean {
  return propertyDetailErrorKind(error) === 'not-found';
}

export function propertyDetailQueryKey(
  slug: string,
  institutionId: string | null,
  viewerKey: string,
) {
  return [
    'public',
    'property-detail',
    slug,
    normalizeInstitutionId(institutionId),
    false,
    viewerKey,
  ] as const;
}

/*
 * Durable denial (T-27 C4, ported unchanged in behaviour). Every details request takes a sequence
 * number when it starts, and every observed PROPERTY_NOT_FOUND records a newer one for its
 * listing, per QueryClient. Details are shown only when they come from a request that started
 * after the listing's latest denial, so no copy fetched before the denial (retained query data,
 * placeholder data, another campus or authorization context, another mounted screen, or a late
 * response) can restore it through a later network failure, server error or pending retry. Only
 * a fresh success requested after the denial restores it. Same request-sequence pattern as the
 * native T-25M discovery gate.
 */
let requestSequence = 0;
interface DenialStore {
  denials: Map<string, number>;
  listeners: Set<() => void>;
}
const denialStores = new WeakMap<QueryClient, DenialStore>();
const responseSequence = new WeakMap<object, number>();

function denialStore(client: QueryClient): DenialStore {
  let store = denialStores.get(client);
  if (!store) {
    store = { denials: new Map(), listeners: new Set() };
    denialStores.set(client, store);
  }
  return store;
}

function latestDenial(client: QueryClient, slug: string): number {
  return denialStores.get(client)?.denials.get(slug) ?? 0;
}

function recordDenial(client: QueryClient, slug: string): void {
  const store = denialStore(client);
  store.denials.set(slug, ++requestSequence);
  store.listeners.forEach((listener) => listener());
}

/** True only for details fetched by a request that began after the listing's latest denial. */
export function isFresherThanDenial(client: QueryClient, slug: string, data: unknown): boolean {
  const denial = latestDenial(client, slug);
  if (denial === 0) return true;
  return typeof data === 'object' && data !== null && (responseSequence.get(data) ?? 0) > denial;
}

/**
 * Public details for one listing and campus. `viewerKey` names the settled authorization context
 * (the auth provider also clears every query on identity changes); `enabled: false` defers the
 * request until that context is known.
 */
export function useNativePropertyDetail(
  slug: string,
  institutionId: string | null,
  viewerKey: string,
  options: { enabled?: boolean } = {},
) {
  const client = useContext(QueryClientContext) ?? fallbackClient;
  const enabled = options.enabled ?? true;
  const queryKey = propertyDetailQueryKey(slug, institutionId, viewerKey);
  const query = useQuery(
    {
      queryKey,
      queryFn: enabled
        ? async ({ signal }) => {
            const started = ++requestSequence;
            let detail: NativePropertyDetail;
            try {
              detail = await getNativePropertyDetail(slug, institutionId, signal);
            } catch (error) {
              if (isDefinitiveDenial(error)) recordDenial(client, slug);
              throw error;
            }
            // A success requested before a denial that has since been observed is stale.
            if (latestDenial(client, slug) > started) {
              throw new ApiError(PROPERTY_NOT_FOUND_CODE, 'Property not found.', 404);
            }
            responseSequence.set(detail, started);
            return detail;
          }
        : skipToken,
      structuralSharing: false,
      // Changing the campus keeps the same listing on screen while its distance reloads. Another
      // listing or authorization context never reuses a response, and nothing fetched before the
      // listing's latest denial is ever shown again.
      placeholderData: (previous, previousQuery) => {
        const key = previousQuery?.queryKey;
        if (!key || !previous) return undefined;
        if (isDefinitiveDenial(previousQuery.state.error)) return undefined;
        if (!isFresherThanDenial(client, slug, previous)) return undefined;
        return key[2] === slug && key[5] === viewerKey ? previous : undefined;
      },
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry: false,
    },
    client,
  );

  const subscribe = useCallback(
    (listener: () => void) => {
      const { listeners } = denialStore(client);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    [client],
  );
  useSyncExternalStore(subscribe, () => latestDenial(client, slug));
  const denied =
    (query.isError && isDefinitiveDenial(query.error)) ||
    (query.data !== undefined && !isFresherThanDenial(client, slug, query.data));
  const currentHash = JSON.stringify(queryKey);
  useEffect(() => {
    if (!denied) return;
    client.removeQueries({
      queryKey: ['public', 'property-detail', slug],
      type: 'inactive',
      predicate: (entry) => JSON.stringify(entry.queryKey) !== currentHash,
    });
  }, [client, denied, slug, currentHash]);

  // Whether the visible details come from a fresh, non-placeholder response (view counting).
  const visibleData = denied ? undefined : query.data;
  const fresh = visibleData !== undefined && !query.isPlaceholderData;
  return { ...query, visibleData, denied, fresh };
}

/**
 * The settled authorization context for detail queries: guest, or the signed-in account, role
 * and session generation. While the provider revalidates (app resume), the last settled context
 * is kept so the screen is not blanked; an identity change clears every query anyway.
 */
export function useSettledViewerKey(auth: {
  status: 'loading' | 'authenticated' | 'guest';
  user: { id: string; role: string } | null;
  sessionGeneration: number;
}): string | null {
  const current =
    auth.status === 'guest'
      ? 'guest'
      : auth.status === 'authenticated' && auth.user
        ? JSON.stringify(['user', auth.user.id, auth.user.role, auth.sessionGeneration])
        : null;
  const [settled, setSettled] = useState<string | null>(current);
  if (current !== null && current !== settled) setSettled(current);
  return current ?? settled;
}
