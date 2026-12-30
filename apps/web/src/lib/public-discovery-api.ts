import { useContext } from 'react';
import {
  keepPreviousData,
  QueryClient,
  QueryClientContext,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';
import { ApiError, apiClient } from './api-client';
import type { GenderPolicy, PropertyVerificationStatus, SharingType } from './properties-api';

const fallbackClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

export type PropertySearchSort = 'relevance' | 'price_asc' | 'price_desc' | 'recent' | 'distance';
export const FIXED_PUBLIC_SEARCH_PAGE_SIZE = 12;

export interface PublicPropertySearchLocation {
  location_id: string;
  location_name: string;
  public_address_text: string;
  public_latitude: number;
  public_longitude: number;
  landmark: string | null;
  is_exact_location: boolean;
}

export interface PublicPropertySearchCoverImage {
  url: string;
  alt_text: string;
}

export interface PublicPropertySearchAmenity {
  id: string;
  name: string;
  icon: string | null;
}

export interface PublicPropertySearchSharingPrice {
  sharing_type: SharingType;
  monthly_rent: number;
}

export interface PublicPropertySearchItem {
  id: string;
  name: string;
  slug: string;
  category_id: string;
  category_name: string;
  gender_policy: GenderPolicy | null;
  verification_status: PropertyVerificationStatus;
  published_at: string | null;
  updated_at: string;
  last_availability_update_at: string | null;
  starting_monthly_rent: number | null;
  matching_available_beds: number;
  total_available_beds: number;
  sharing_types: SharingType[];
  sharing_prices?: PublicPropertySearchSharingPrice[];
  location: PublicPropertySearchLocation | null;
  cover_image: PublicPropertySearchCoverImage | null;
  images?: PublicPropertySearchCoverImage[];
  amenities: PublicPropertySearchAmenity[];
  distance_km: number | null;
  distance_is_approximate: boolean | null;
  distance_label: string | null;
}

export interface PublicPropertySearchResponse {
  items: PublicPropertySearchItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface PublicPropertySearchParams {
  location_id?: string | null;
  location_query?: string | null;
  /** Area names; a stay in any of them matches. Choosing a single location replaces them. */
  areas?: string[];
  institution_id?: string | null;
  min_rent?: number | null;
  max_rent?: number | null;
  sharing_type?: SharingType | null;
  gender_policy?: GenderPolicy | null;
  amenities?: string[];
  available_only?: boolean;
  verified_only?: boolean;
  sort?: PropertySearchSort;
  page?: number;
}

export interface PublicHomepageSection {
  key: string;
  type: string;
  title?: string | null;
  body?: string | null;
  data?: Record<string, unknown> | null;
}

export interface PublicHomepageResponse {
  sections?: PublicHomepageSection[];
  hero_title?: string | null;
  hero_subtitle?: string | null;
  budget_threshold?: number | null;
}

const MAX_AREAS = 10;
const MAX_AREA_LENGTH = 80;

function normalizeAreas(areas: string[]): string[] {
  const byName = new Map<string, string>();
  for (const raw of areas) {
    const area = Array.from(raw.trim().replace(/\s+/g, ' ')).slice(0, MAX_AREA_LENGTH).join('');
    if (area && !byName.has(area.toLowerCase())) byName.set(area.toLowerCase(), area);
  }
  return [...byName.values()].slice(0, MAX_AREAS);
}

export function normalizeSearchParams(params: PublicPropertySearchParams): Required<{
  location_id: string | null;
  location_query: string | null;
  institution_id: string | null;
  min_rent: number | null;
  max_rent: number | null;
  sharing_type: SharingType | null;
  gender_policy: GenderPolicy | null;
  amenities: string[];
  available_only: boolean;
  verified_only: boolean;
  sort: PropertySearchSort;
  page: number;
}> & { areas?: string[] } {
  const institutionId = params.institution_id || null;
  const sort: PropertySearchSort =
    params.sort === 'distance' && !institutionId ? 'relevance' : (params.sort ?? 'relevance');
  const trimmedQuery = params.location_query?.trim().replace(/\s+/g, ' ') || null;
  const areas = params.location_id || trimmedQuery ? [] : normalizeAreas(params.areas ?? []);
  return {
    location_id: params.location_id || null,
    location_query: trimmedQuery ? trimmedQuery.slice(0, 120) : null,
    ...(areas.length > 0 && { areas }),
    institution_id: institutionId,
    min_rent: typeof params.min_rent === 'number' && params.min_rent >= 0 ? params.min_rent : null,
    max_rent: typeof params.max_rent === 'number' && params.max_rent >= 0 ? params.max_rent : null,
    sharing_type: params.sharing_type ?? null,
    gender_policy: params.gender_policy ?? null,
    amenities: Array.from(new Set(params.amenities ?? [])).slice(0, 20),
    available_only: Boolean(params.available_only),
    verified_only: Boolean(params.verified_only),
    sort,
    page: typeof params.page === 'number' && params.page >= 1 ? Math.min(params.page, 500) : 1,
  };
}

export function buildPropertySearchQueryString(params: PublicPropertySearchParams): string {
  const n = normalizeSearchParams(params);
  const sp = new URLSearchParams();
  if (n.location_id) sp.set('location_id', n.location_id);
  if (n.location_query) sp.set('location_query', n.location_query);
  for (const area of n.areas ?? []) sp.append('areas', area);
  if (n.institution_id) sp.set('institution_id', n.institution_id);
  if (n.min_rent !== null) sp.set('min_rent', String(n.min_rent));
  if (n.max_rent !== null) sp.set('max_rent', String(n.max_rent));
  if (n.sharing_type) sp.set('sharing_type', n.sharing_type);
  if (n.gender_policy) sp.set('gender_policy', n.gender_policy);
  for (const amenityId of n.amenities) {
    sp.append('amenities', amenityId);
  }
  if (n.available_only) sp.set('available_only', 'true');
  if (n.verified_only) sp.set('verified_only', 'true');
  sp.set('sort', n.sort);
  sp.set('page', String(n.page));
  return sp.toString();
}

export async function searchPublicProperties(
  params: PublicPropertySearchParams,
  signal?: AbortSignal,
): Promise<PublicPropertySearchResponse> {
  const qs = buildPropertySearchQueryString(params);
  const data = await apiClient<PublicPropertySearchResponse>(
    `/properties?${qs}`,
    signal ? { signal } : {},
  );
  if (!data || typeof data !== 'object' || !Array.isArray(data.items)) {
    throw new ApiError(502, 'INVALID_RESPONSE', 'Unexpected property search response format.');
  }
  return data;
}

export async function getPublicHomepage(
  signal?: AbortSignal,
): Promise<PublicHomepageResponse | null> {
  try {
    return await apiClient<PublicHomepageResponse>('/homepage', signal ? { signal } : {});
  } catch (err) {
    // /homepage CMS endpoint (T-34) may not be deployed yet; fall back cleanly to live T-15/T-24 APIs.
    if (err instanceof ApiError && err.status === 404) {
      return null;
    }
    throw err;
  }
}

export function isDiscoveryUnavailableError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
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

export function usePublicPropertySearch(
  params: PublicPropertySearchParams,
  options?: { enabled?: boolean; keepPreviousResults?: boolean },
) {
  const client = useContext(QueryClientContext) ?? fallbackClient;
  const normalized = normalizeSearchParams(params);
  return useQuery(
    {
      enabled: options?.enabled ?? true,
      ...(options?.keepPreviousResults ? { placeholderData: keepPreviousData } : {}),
      queryKey: ['public', 'properties', 'search', normalized],
      queryFn: ({ signal }) => searchPublicProperties(normalized, signal),
      staleTime: 30_000,
      retry: false,
    },
    client,
  );
}

/** The same search, one page after another, for lists that load more in place. */
export function usePublicPropertySearchPages(params: Omit<PublicPropertySearchParams, 'page'>) {
  const client = useContext(QueryClientContext) ?? fallbackClient;
  const normalized = normalizeSearchParams({ ...params, page: 1 });
  return useInfiniteQuery(
    {
      queryKey: ['public', 'properties', 'search-pages', normalized],
      initialPageParam: 1,
      queryFn: ({ pageParam, signal }) =>
        searchPublicProperties({ ...normalized, page: pageParam }, signal),
      getNextPageParam: (last, _pages, page) =>
        page < 500 && page * FIXED_PUBLIC_SEARCH_PAGE_SIZE < last.total ? page + 1 : undefined,
      staleTime: 30_000,
      retry: false,
    },
    client,
  );
}
