import { useContext } from 'react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { apiClient } from './api-client';

const fallbackClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});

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

export interface AdminLocation extends PublicLocation {
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PublicInstitution {
  id: string;
  name: string;
  aliases: string[];
  location_id: string;
  latitude: number | null;
  longitude: number | null;
}

export interface AdminInstitution extends PublicInstitution {
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PublicAmenity {
  id: string;
  name: string;
  icon: string | null;
}

export interface AdminAmenity extends PublicAmenity {
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PublicPropertyCategory {
  id: string;
  name: string;
}

export interface AdminPropertyCategory extends PublicPropertyCategory {
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

const reqOpts = (signal?: AbortSignal) => (signal ? { signal } : {});

export async function listPublicLocations(signal?: AbortSignal): Promise<PublicLocation[]> {
  const res = await apiClient<{ items: PublicLocation[] }>('/locations', reqOpts(signal));
  return res.items;
}

export async function listPublicInstitutions(signal?: AbortSignal): Promise<PublicInstitution[]> {
  const res = await apiClient<{ items: PublicInstitution[] }>('/institutions', reqOpts(signal));
  return res.items;
}

export async function listPublicAmenities(signal?: AbortSignal): Promise<PublicAmenity[]> {
  const res = await apiClient<{ items: PublicAmenity[] }>('/amenities', reqOpts(signal));
  return res.items;
}

export async function listPublicPropertyCategories(
  signal?: AbortSignal,
): Promise<PublicPropertyCategory[]> {
  const res = await apiClient<{ items: PublicPropertyCategory[] }>(
    '/property-categories',
    reqOpts(signal),
  );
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

export async function listAdminLocations(signal?: AbortSignal): Promise<AdminLocation[]> {
  const res = await apiClient<{ items: AdminLocation[] }>('/admin/locations', reqOpts(signal));
  return res.items;
}

export async function createAdminLocation(payload: {
  name: string;
  type: LocationType;
  parent_id: string | null;
  latitude: number | null;
  longitude: number | null;
  aliases: string[];
  display_order: number;
  is_active: boolean;
}): Promise<AdminLocation> {
  return apiClient<AdminLocation>('/admin/locations', {
    method: 'POST',
    body: payload,
  });
}

export async function updateAdminLocation(
  id: string,
  payload: Partial<{
    name: string;
    type: LocationType;
    parent_id: string | null;
    latitude: number | null;
    longitude: number | null;
    aliases: string[];
    display_order: number;
    is_active: boolean;
  }>,
): Promise<AdminLocation> {
  return apiClient<AdminLocation>(`/admin/locations/${id}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function listAdminInstitutions(signal?: AbortSignal): Promise<AdminInstitution[]> {
  const res = await apiClient<{ items: AdminInstitution[] }>(
    '/admin/institutions',
    reqOpts(signal),
  );
  return res.items;
}

export async function createAdminInstitution(payload: {
  name: string;
  location_id: string;
  latitude: number | null;
  longitude: number | null;
  aliases: string[];
  is_active: boolean;
}): Promise<AdminInstitution> {
  return apiClient<AdminInstitution>('/admin/institutions', {
    method: 'POST',
    body: payload,
  });
}

export async function updateAdminInstitution(
  id: string,
  payload: Partial<{
    name: string;
    location_id: string;
    latitude: number | null;
    longitude: number | null;
    aliases: string[];
    is_active: boolean;
  }>,
): Promise<AdminInstitution> {
  return apiClient<AdminInstitution>(`/admin/institutions/${id}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function listAdminAmenities(signal?: AbortSignal): Promise<AdminAmenity[]> {
  const res = await apiClient<{ items: AdminAmenity[] }>('/admin/amenities', reqOpts(signal));
  return res.items;
}

export async function createAdminAmenity(payload: {
  name: string;
  icon: string | null;
  is_active: boolean;
}): Promise<AdminAmenity> {
  return apiClient<AdminAmenity>('/admin/amenities', {
    method: 'POST',
    body: payload,
  });
}

export async function updateAdminAmenity(
  id: string,
  payload: Partial<{ name: string; icon: string | null; is_active: boolean }>,
): Promise<AdminAmenity> {
  return apiClient<AdminAmenity>(`/admin/amenities/${id}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function listAdminPropertyCategories(
  signal?: AbortSignal,
): Promise<AdminPropertyCategory[]> {
  const res = await apiClient<{ items: AdminPropertyCategory[] }>(
    '/admin/property-categories',
    reqOpts(signal),
  );
  return res.items;
}

export async function createAdminPropertyCategory(payload: {
  name: string;
  is_active: boolean;
}): Promise<AdminPropertyCategory> {
  return apiClient<AdminPropertyCategory>('/admin/property-categories', {
    method: 'POST',
    body: payload,
  });
}

export async function updateAdminPropertyCategory(
  id: string,
  payload: Partial<{ name: string; is_active: boolean }>,
): Promise<AdminPropertyCategory> {
  return apiClient<AdminPropertyCategory>(`/admin/property-categories/${id}`, {
    method: 'PATCH',
    body: payload,
  });
}
