import { useContext } from 'react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { apiClient } from './client';

export type LocationType = 'country' | 'state' | 'district' | 'city' | 'neighbourhood';

export interface PublicLocation {
  id: string;
  name: string;
  type: LocationType;
  parent_id: string | null;
  latitude: number | null;
  longitude: number | null;
  aliases: string[];
  display_order: number;
}

export interface PublicInstitution {
  id: string;
  name: string;
  aliases: string[];
  location_id: string;
  latitude: number | null;
  longitude: number | null;
}

export interface PublicAmenity {
  id: string;
  name: string;
  icon: string | null;
}

export interface PublicPropertyCategory {
  id: string;
  name: string;
}

const fallbackClient = new QueryClient({
  defaultOptions: { queries: { retry: false, gcTime: Infinity } },
});

export async function listPublicLocations(signal?: AbortSignal): Promise<PublicLocation[]> {
  const res = await apiClient<{ items: PublicLocation[] }>('/locations', {
    ...(signal ? { signal } : {}),
    skipAuth: true,
  });
  return res.items;
}

export async function listPublicInstitutions(signal?: AbortSignal): Promise<PublicInstitution[]> {
  const res = await apiClient<{ items: PublicInstitution[] }>('/institutions', {
    ...(signal ? { signal } : {}),
    skipAuth: true,
  });
  return res.items;
}

export async function listPublicAmenities(signal?: AbortSignal): Promise<PublicAmenity[]> {
  const res = await apiClient<{ items: PublicAmenity[] }>('/amenities', {
    ...(signal ? { signal } : {}),
    skipAuth: true,
  });
  return res.items;
}

export async function listPublicPropertyCategories(
  signal?: AbortSignal,
): Promise<PublicPropertyCategory[]> {
  const res = await apiClient<{ items: PublicPropertyCategory[] }>('/property-categories', {
    ...(signal ? { signal } : {}),
    skipAuth: true,
  });
  return res.items;
}

export function usePublicMasterData(
  resources: readonly ('locations' | 'institutions' | 'amenities' | 'categories')[],
) {
  const client = useContext(QueryClientContext) ?? fallbackClient;
  const locations = useQuery(
    {
      enabled: resources.includes('locations'),
      queryKey: ['public', 'master-data', 'locations'],
      queryFn: ({ signal }) => listPublicLocations(signal),
      staleTime: 60_000,
      retry: false,
    },
    client,
  );
  const institutions = useQuery(
    {
      enabled: resources.includes('institutions'),
      queryKey: ['public', 'master-data', 'institutions'],
      queryFn: ({ signal }) => listPublicInstitutions(signal),
      staleTime: 60_000,
      retry: false,
    },
    client,
  );
  const amenities = useQuery(
    {
      enabled: resources.includes('amenities'),
      queryKey: ['public', 'master-data', 'amenities'],
      queryFn: ({ signal }) => listPublicAmenities(signal),
      staleTime: 60_000,
      retry: false,
    },
    client,
  );
  const categories = useQuery(
    {
      enabled: resources.includes('categories'),
      queryKey: ['public', 'master-data', 'property-categories'],
      queryFn: ({ signal }) => listPublicPropertyCategories(signal),
      staleTime: 60_000,
      retry: false,
    },
    client,
  );
  return { locations, institutions, amenities, categories };
}
