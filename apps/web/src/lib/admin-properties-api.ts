import { apiClient } from './api-client';
import type {
  FoodPolicy,
  GenderPolicy,
  OwnerPropertyLocation,
  PropertyStatus,
  PropertyVerificationStatus,
  RoomConfiguration,
  SmokingPolicy,
  VisitorPolicy,
} from './properties-api';
import type { PropertyImageRecord } from './property-images-api';

export type AdminPropertyModerationAction =
  'approve' | 'request_changes' | 'reject' | 'suspend' | 'restore';
export type AdminPropertyVerificationAction = 'award' | 'remove';

export interface AdminPropertyQueueSummary {
  id: string;
  owner_id: string;
  owner_email: string;
  owner_account_status: string;
  owner_application_status: string | null;
  name: string;
  slug: string;
  category_id: string;
  status: PropertyStatus;
  verification_status: PropertyVerificationStatus;
  review_version: number;
  submitted_at: string | null;
  reviewed_at: string | null;
  updated_at: string;
  room_count: number;
  image_count: number;
}

export interface AdminPropertyQueueResponse {
  items: AdminPropertyQueueSummary[];
  total: number;
  page: number;
  page_size: number;
}

export interface AdminPropertyDetail {
  id: string;
  owner_id: string;
  owner_email: string;
  owner_account_status: string;
  owner_application_status: string | null;
  name: string;
  slug: string;
  category_id: string;
  description: string | null;
  gender_policy: GenderPolicy | null;
  food_policy: FoodPolicy | null;
  visitor_policy: VisitorPolicy | null;
  curfew_time: string | null;
  smoking_policy: SmokingPolicy | null;
  status: PropertyStatus;
  verification_status: PropertyVerificationStatus;
  review_version: number;
  submitted_at: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  review_notes: string | null;
  rejection_reason: string | null;
  suspension_reason: string | null;
  verified_by: string | null;
  verified_at: string | null;
  published_at: string | null;
  last_availability_update_at: string | null;
  view_count: number;
  created_at: string;
  updated_at: string;
  location: OwnerPropertyLocation | null;
  rooms: RoomConfiguration[];
  images: PropertyImageRecord[];
  amenity_ids: string[];
}

export interface AdminPropertyModerationPayload {
  action: AdminPropertyModerationAction;
  notes?: string | null;
  /** Admin-only; recorded for suspend and restore. */
  internal_note?: string;
  expected_review_version: number;
}

export interface AdminPropertyVerificationPayload {
  action: AdminPropertyVerificationAction;
  reason?: string | null;
  expected_review_version: number;
}

export function listAdminProperties(
  params: {
    status?: PropertyStatus | 'all';
    page?: number;
    page_size?: number;
  },
  signal?: AbortSignal,
): Promise<AdminPropertyQueueResponse> {
  const qs = new URLSearchParams();
  if (params.status && params.status !== 'all') qs.set('status', params.status);
  qs.set('page', String(params.page ?? 1));
  qs.set('page_size', String(params.page_size ?? 20));
  return apiClient<AdminPropertyQueueResponse>(`/admin/properties?${qs.toString()}`, {
    ...(signal ? { signal } : {}),
  });
}

export function getAdminPropertyDetail(
  propertyId: string,
  signal?: AbortSignal,
): Promise<AdminPropertyDetail> {
  return apiClient<AdminPropertyDetail>(`/admin/properties/${propertyId}`, {
    ...(signal ? { signal } : {}),
  });
}

export function moderateAdminProperty(
  propertyId: string,
  payload: AdminPropertyModerationPayload,
  signal?: AbortSignal,
): Promise<AdminPropertyDetail> {
  return apiClient<AdminPropertyDetail>(`/admin/properties/${propertyId}/moderation`, {
    method: 'PATCH',
    body: payload,
    ...(signal ? { signal } : {}),
  });
}

export function updateAdminPropertyVerification(
  propertyId: string,
  payload: AdminPropertyVerificationPayload,
  signal?: AbortSignal,
): Promise<AdminPropertyDetail> {
  return apiClient<AdminPropertyDetail>(`/admin/properties/${propertyId}/verification`, {
    method: 'PATCH',
    body: payload,
    ...(signal ? { signal } : {}),
  });
}
