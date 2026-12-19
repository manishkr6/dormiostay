import { apiClient } from './api-client';
import type {
  PropertyStatus,
  PropertyVerificationStatus,
  RoomConfiguration,
  SharingType,
} from './properties-api';

export interface OwnerListingCounts {
  total: number;
  draft: number;
  pending_review: number;
  changes_requested: number;
  approved: number;
  rejected: number;
  suspended: number;
  archived: number;
}

export interface OwnerEnquiriesStatus {
  supported: false;
  count: null;
  label: string;
}

export interface StaleAvailabilityAttentionItem {
  property_id: string;
  property_name: string;
  last_availability_update_at: string | null;
}

export interface PendingVisitsAttentionItem {
  property_id: string;
  property_name: string;
  pending_count: number;
}

export interface ChangesRequestedAttentionItem {
  property_id: string;
  property_name: string;
  review_notes: string | null;
}

export interface OwnerNeedsAttention {
  stale_availability: StaleAvailabilityAttentionItem[];
  pending_visits: PendingVisitsAttentionItem[];
  changes_requested: ChangesRequestedAttentionItem[];
}

export interface OwnerDashboardRoomItem {
  id: string;
  property_id: string;
  sharing_type: SharingType;
  monthly_rent: number;
  total_beds: number;
  available_beds: number;
  is_active: boolean;
  updated_at: string;
}

export interface OwnerDashboardPropertyItem {
  id: string;
  name: string;
  slug: string;
  status: PropertyStatus;
  verification_status: PropertyVerificationStatus;
  public_address_text: string | null;
  last_availability_update_at: string | null;
  is_availability_stale: boolean;
  updated_at: string;
  total_beds: number;
  available_beds: number;
  pending_visit_count: number;
  review_notes: string | null;
  rejection_reason: string | null;
  suspension_reason: string | null;
  rooms: OwnerDashboardRoomItem[];
}

export interface OwnerDashboardResponse {
  listing_counts: OwnerListingCounts;
  pending_visit_requests_count: number;
  enquiries: OwnerEnquiriesStatus;
  stale_threshold_days: number;
  needs_attention: OwnerNeedsAttention;
  properties: OwnerDashboardPropertyItem[];
  total_properties: number;
  limit: number;
  offset: number;
}

export interface RoomAvailabilityUpdatePayload {
  available_beds: number;
  expected_updated_at: string;
}

export interface RoomAvailabilityUpdateResponse {
  room: RoomConfiguration;
  property_id: string;
  last_availability_update_at: string;
  is_availability_stale: boolean;
}

/** Prefix of every cached dashboard read (pages and single selected listings) of one Owner. */
export function ownerDashboardScopeKey(ownerId: string) {
  return ['owner', ownerId, 'dashboard'] as const;
}

export function ownerDashboardQueryKey(ownerId: string, limit = 50, offset = 0) {
  return [...ownerDashboardScopeKey(ownerId), limit, offset] as const;
}

export function ownerDashboardPropertyQueryKey(ownerId: string, propertyId: string) {
  return [...ownerDashboardScopeKey(ownerId), 'property', propertyId] as const;
}

export async function getOwnerDashboard(
  params: { limit?: number; offset?: number; propertyId?: string } = {},
  signal?: AbortSignal,
): Promise<OwnerDashboardResponse> {
  const query = new URLSearchParams();
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  if (params.offset !== undefined) query.set('offset', String(params.offset));
  if (params.propertyId !== undefined) query.set('property_id', params.propertyId);
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return apiClient<OwnerDashboardResponse>(`/owner/dashboard${suffix}`, signal ? { signal } : {});
}

export async function updateRoomAvailability(
  roomId: string,
  payload: RoomAvailabilityUpdatePayload,
): Promise<RoomAvailabilityUpdateResponse> {
  return apiClient<RoomAvailabilityUpdateResponse>(`/owner/rooms/${roomId}/availability`, {
    method: 'PATCH',
    body: payload,
  });
}
