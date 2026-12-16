// T-27 property details: API contract, query hook, view counting and canonical links.
import { useCallback, useContext, useEffect, useSyncExternalStore } from 'react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { ApiError, apiClient } from './api-client';
import type { AuthContextValue } from './auth-store';
import type {
  FoodPolicy,
  GenderPolicy,
  PropertyVerificationStatus,
  RoomConfiguration,
  SmokingPolicy,
  VisitorPolicy,
} from './properties-api';

const fallbackClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

export interface PublicPropertyDetailLocation {
  location_id: string;
  public_address_text: string;
  public_latitude: number;
  public_longitude: number;
  landmark: string | null;
  /** T-27 additive fields; older API revisions omit them. */
  location_name?: string | null;
  is_exact_location?: boolean | null;
}

export interface PublicPropertyDetailImage {
  id: string;
  url: string;
  alt_text: string;
  sort_order: number;
  is_cover: boolean;
}

export interface PublicPropertyDetailAmenity {
  id: string;
  name: string;
  icon: string | null;
}

export interface PublicPropertyDetail {
  id: string;
  name: string;
  slug: string;
  category_id: string;
  category_name?: string | null;
  description: string | null;
  gender_policy: GenderPolicy | null;
  food_policy: FoodPolicy | null;
  visitor_policy: VisitorPolicy | null;
  curfew_time: string | null;
  smoking_policy: SmokingPolicy | null;
  verification_status: PropertyVerificationStatus;
  published_at: string | null;
  last_availability_update_at: string | null;
  updated_at?: string | null;
  location: PublicPropertyDetailLocation | null;
  rooms: RoomConfiguration[];
  images: PublicPropertyDetailImage[];
  amenity_ids: string[];
  amenities?: PublicPropertyDetailAmenity[];
  distance_km?: number | null;
  distance_is_approximate?: boolean | null;
  distance_label?: string | null;
  is_preview?: boolean;
}

export interface PropertyDetailRequest {
  institutionId?: string | null | undefined;
  preview?: boolean | undefined;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Only a well-formed UUID is ever forwarded as an institution selection. */
export function normalizeInstitutionId(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return UUID_RE.test(trimmed) ? trimmed.toLowerCase() : null;
}

export function propertyDetailApiPath(slug: string, request: PropertyDetailRequest = {}): string {
  const params = new URLSearchParams();
  const institutionId = normalizeInstitutionId(request.institutionId);
  if (institutionId) params.set('institution_id', institutionId);
  if (request.preview) params.set('preview', 'true');
  const qs = params.toString();
  return `/properties/${encodeURIComponent(slug)}${qs ? `?${qs}` : ''}`;
}

export async function getPublicPropertyDetail(
  slug: string,
  request: PropertyDetailRequest = {},
  signal?: AbortSignal,
): Promise<PublicPropertyDetail> {
  const data = await apiClient<PublicPropertyDetail>(
    propertyDetailApiPath(slug, request),
    signal ? { signal } : {},
  );
  if (
    !data ||
    typeof data !== 'object' ||
    typeof data.slug !== 'string' ||
    !Array.isArray(data.rooms) ||
    !Array.isArray(data.images)
  ) {
    throw new ApiError(502, 'INVALID_RESPONSE', 'Unexpected property details response format.');
  }
  return data;
}

/**
 * Only the API's own uniform PROPERTY_NOT_FOUND answer means "no public listing". A bare 404
 * (for example the public routes not being mounted yet) or any network failure is reported as
 * "details unavailable" instead, so an outage is never presented as a missing listing.
 */
export function isPropertyNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404 && error.code === 'PROPERTY_NOT_FOUND';
}

/**
 * The authorization context a property response was fetched under: session status, account,
 * role and Admin MFA state. An Owner/Admin preview is only ever shown under the exact context
 * that fetched it, so logout, account switching, a role change or a lost MFA verification never
 * reuses one (the auth provider also clears the whole cache on identity changes).
 */
export function propertyViewerKey(auth: AuthContextValue | null): string {
  if (!auth || auth.status !== 'authenticated' || !auth.user) {
    return `anon:${auth?.status ?? 'none'}`;
  }
  return JSON.stringify([
    'user',
    auth.user.id,
    auth.user.role,
    auth.user.role === 'admin' ? auth.adminMfaVerified : null,
  ]);
}

export function propertyDetailQueryKey(
  slug: string,
  request: PropertyDetailRequest,
  viewerKey: string,
) {
  return [
    'public',
    'property-detail',
    slug,
    normalizeInstitutionId(request.institutionId),
    Boolean(request.preview),
    viewerKey,
  ] as const;
}

/**
 * The API's definitive answer that this listing is not available to this viewer. It overrides
 * any previously loaded details; transient network or server errors do not.
 */
export function isDefinitiveDenial(error: unknown): boolean {
  return isPropertyNotFound(error);
}

/*
 * Durable denial (C4). Every details request takes a sequence number when it starts, and every
 * observed PROPERTY_NOT_FOUND records a newer one for its listing, per QueryClient. Details are
 * shown only when they come from a request that started after the listing's latest denial, so
 * no copy fetched before the denial (retained query data, placeholder data, another campus or
 * authorization context, or a late response) can restore it through a later network failure,
 * server error or pending retry. Only a fresh success requested after the denial restores it.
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
  // Every view of this listing re-evaluates what it may show.
  store.listeners.forEach((listener) => listener());
}

/** True only for details fetched by a request that began after the listing's latest denial. */
function isFresherThanDenial(client: QueryClient, slug: string, data: unknown): boolean {
  const denial = latestDenial(client, slug);
  if (denial === 0) return true;
  return typeof data === 'object' && data !== null && (responseSequence.get(data) ?? 0) > denial;
}

export function usePublicPropertyDetail(
  slug: string,
  request: PropertyDetailRequest,
  viewerKey: string,
  options: { enabled?: boolean } = {},
) {
  const client = useContext(QueryClientContext) ?? fallbackClient;
  const queryKey = propertyDetailQueryKey(slug, request, viewerKey);
  const query = useQuery(
    {
      enabled: options.enabled ?? true,
      queryKey,
      queryFn: async ({ signal }) => {
        const started = ++requestSequence;
        let detail: PublicPropertyDetail;
        try {
          detail = await getPublicPropertyDetail(slug, request, signal);
        } catch (error) {
          if (isDefinitiveDenial(error)) recordDenial(client, slug);
          throw error;
        }
        // A success requested before a denial that has since been observed is stale: it keeps
        // the denial instead of restoring the listing.
        if (latestDenial(client, slug) > started) {
          throw new ApiError(404, 'PROPERTY_NOT_FOUND', 'Property not found.');
        }
        responseSequence.set(detail, started);
        return detail;
      },
      // Each response keeps its own identity (and request sequence): an identical fresh answer
      // must not be replaced by the older object fetched before a denial.
      structuralSharing: false,
      // Changing the campus keeps the same listing on screen while its distance reloads. A
      // different listing, mode or authorization context never reuses another response, and a
      // response fetched before the listing's latest denial is never shown again.
      placeholderData: (previous, previousQuery) => {
        const key = previousQuery?.queryKey;
        if (!key || !previous) return undefined;
        if (isDefinitiveDenial(previousQuery.state.error)) return undefined;
        if (!isFresherThanDenial(client, slug, previous)) return undefined;
        return key[2] === slug && key[4] === Boolean(request.preview) && key[5] === viewerKey
          ? previous
          : undefined;
      },
      // Previews are private and must never be served from cache after the page closes.
      staleTime: request.preview ? 0 : 30_000,
      gcTime: request.preview ? 0 : 5 * 60_000,
      retry: false,
    },
    client,
  );

  // Re-render whenever any request observes a denial of this listing.
  const subscribe = useCallback(
    (listener: () => void) => {
      const { listeners } = denialStore(client);
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    [client],
  );
  useSyncExternalStore(subscribe, () => latestDenial(client, slug));
  // Denied while the latest answer is a denial, and also while the only details available were
  // fetched before the latest denial (for example after a later network failure or server error).
  const denied =
    (query.isError && isDefinitiveDenial(query.error)) ||
    (query.data !== undefined && !isFresherThanDenial(client, slug, query.data));
  // A definitive denial also discards every other unobserved cached copy of this listing (other
  // campuses, modes and authorization contexts). Copies still observed elsewhere stay attached to
  // their view but are hidden by the request-sequence check above until a fresh success.
  const currentHash = JSON.stringify(queryKey);
  useEffect(() => {
    if (!denied) return;
    client.removeQueries({
      queryKey: ['public', 'property-detail', slug],
      type: 'inactive',
      predicate: (entry) => JSON.stringify(entry.queryKey) !== currentHash,
    });
  }, [client, denied, slug, currentHash]);

  return {
    ...query,
    /** Details safe to render: only a response requested after the listing's latest denial. */
    visibleData: denied ? undefined : query.data,
    denied,
  };
}

/**
 * Best-effort view count (T-27). The server counts at most once per listing per anonymous visitor
 * session and always answers 204; any failure is ignored so counting can never affect browsing. Never sent
 * for previews.
 */
export async function recordPropertyView(slug: string, signal?: AbortSignal): Promise<void> {
  try {
    await apiClient<void>(`/properties/${encodeURIComponent(slug)}/views`, {
      method: 'POST',
      ...(signal ? { signal } : {}),
      timeoutMs: 15_000,
    });
  } catch {
    // Intentionally ignored: view counting is best-effort.
  }
}

/** Canonical client route for a property, optionally carrying the selected institution. */
export function propertyDetailPath(
  slug: string,
  options: { institutionId?: string | null | undefined } = {},
): string {
  const institutionId = normalizeInstitutionId(options.institutionId);
  const base = `/property/${encodeURIComponent(slug)}`;
  return institutionId ? `${base}?institution_id=${encodeURIComponent(institutionId)}` : base;
}

/**
 * Owner/Admin preview of a listing on the canonical route (T-27). Only linked from the signed-in
 * Owner and Admin property-management pages; the API still decides who may see a non-public
 * listing, and the page marks it noindex, never shares it and never counts a view.
 */
export function propertyPreviewPath(slug: string): string {
  return `/property/${encodeURIComponent(slug)}?preview=true`;
}

/** Canonical public URL (no query string) used for sharing, canonical metadata and JSON-LD. */
export function propertyCanonicalUrl(slug: string, origin: string = window.location.origin) {
  return `${origin}/property/${encodeURIComponent(slug)}`;
}

/**
 * Cloudinary display transformation (Frontend Specification D4): limits the delivered width and
 * lets Cloudinary choose format and quality. Only genuine Cloudinary delivery URLs without an
 * existing transformation are rewritten; every other URL is returned unchanged.
 */
export function cloudinaryDisplayUrl(url: string, width: number): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com') return url;
  const marker = '/image/upload/';
  const index = parsed.pathname.indexOf(marker);
  if (index < 0) return url;
  const rest = parsed.pathname.slice(index + marker.length);
  // Already transformed (first segment holds transformation parameters such as w_800).
  if (/^[a-z]{1,3}_[^/]*\//.test(rest)) return url;
  parsed.pathname = `${parsed.pathname.slice(0, index + marker.length)}f_auto,q_auto,c_limit,w_${Math.round(width)}/${rest}`;
  return parsed.toString();
}
