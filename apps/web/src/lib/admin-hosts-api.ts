import { apiClient } from './api-client';
import type {
  AllowedDocumentContentType,
  HostApplicationStatus,
  VerificationDocument,
} from './host-application-api';

export type OwnerAccountStatus = 'active' | 'suspended' | 'banned';
export type AdminReviewAction = 'approve' | 'needs_info' | 'reject';
export type OwnerAccountStatusAction = 'suspend' | 'reactivate';

export interface AdminHostApplicationSummary {
  id: string;
  owner_id: string;
  owner_email: string;
  owner_account_status: OwnerAccountStatus;
  status: HostApplicationStatus;
  legal_name: string;
  business_name: string | null;
  contact_phone: string;
  city_location_id: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  updated_at: string;
  document_count: number;
}

export interface AdminHostApplicationQueueResponse {
  items: AdminHostApplicationSummary[];
  total: number;
  page: number;
  page_size: number;
}

export interface AdminHostApplicationDetail {
  id: string;
  owner_id: string;
  owner_email: string;
  owner_account_status: OwnerAccountStatus;
  status: HostApplicationStatus;
  legal_name: string;
  business_name: string | null;
  contact_phone: string;
  property_address: string;
  city_location_id: string | null;
  notes: string | null;
  review_notes: string | null;
  reviewed_by: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  documents: VerificationDocument[];
}

export interface AdminHostApplicationDecisionPayload {
  action: AdminReviewAction;
  review_notes: string;
  expected_updated_at: string;
}

export interface AdminOwnerAccountStatusPayload {
  action: OwnerAccountStatusAction;
  reason: string;
}

export interface AdminOwnerAccountStatusResponse {
  owner_id: string;
  owner_account_status: OwnerAccountStatus;
  sessions_revoked: number;
  application_status: HostApplicationStatus | null;
}

export interface AdminDocumentLinkResponse {
  url: string;
  expires_in: number;
  content_type: AllowedDocumentContentType;
}

export function listAdminHostApplications(
  params: {
    status?: HostApplicationStatus | 'all';
    page?: number;
    page_size?: number;
  },
  signal?: AbortSignal,
): Promise<AdminHostApplicationQueueResponse> {
  const qs = new URLSearchParams();
  if (params.status && params.status !== 'all') qs.set('status', params.status);
  qs.set('page', String(params.page ?? 1));
  qs.set('page_size', String(params.page_size ?? 20));
  return apiClient<AdminHostApplicationQueueResponse>(`/admin/hosts?${qs.toString()}`, {
    ...(signal ? { signal } : {}),
  });
}

export const HOST_STATUSES = ['submitted', 'needs_info', 'approved', 'rejected', 'draft'] as const;
export type AdminHostCounts = Record<HostApplicationStatus | 'all', number>;

/**
 * The number of applications in every status. The API has no summary route, so this reads the
 * `total` of each filtered queue and drops the one row that comes with it.
 */
export async function getAdminHostCounts(signal?: AbortSignal): Promise<AdminHostCounts> {
  const totals = await Promise.all(
    HOST_STATUSES.map(async (status) => {
      const { total } = await listAdminHostApplications({ status, page: 1, page_size: 1 }, signal);
      return [status, total] as const;
    }),
  );
  const counts = Object.fromEntries(totals) as Record<HostApplicationStatus, number>;
  return { ...counts, all: totals.reduce((sum, [, total]) => sum + total, 0) };
}

export function getAdminHostApplicationDetail(
  applicationId: string,
  signal?: AbortSignal,
): Promise<AdminHostApplicationDetail> {
  return apiClient<AdminHostApplicationDetail>(`/admin/hosts/${applicationId}`, {
    ...(signal ? { signal } : {}),
  });
}

export function reviewAdminHostApplication(
  applicationId: string,
  payload: AdminHostApplicationDecisionPayload,
  signal?: AbortSignal,
): Promise<AdminHostApplicationDetail> {
  return apiClient<AdminHostApplicationDetail>(`/admin/hosts/${applicationId}`, {
    method: 'PATCH',
    ...(signal ? { signal } : {}),
    body: payload,
  });
}

export function updateAdminOwnerAccountStatus(
  ownerId: string,
  payload: AdminOwnerAccountStatusPayload,
  signal?: AbortSignal,
): Promise<AdminOwnerAccountStatusResponse> {
  return apiClient<AdminOwnerAccountStatusResponse>(`/admin/hosts/owners/${ownerId}/status`, {
    method: 'PATCH',
    ...(signal ? { signal } : {}),
    body: payload,
  });
}

export function getAdminDocumentViewLink(
  documentId: string,
  signal?: AbortSignal,
): Promise<AdminDocumentLinkResponse> {
  return apiClient<AdminDocumentLinkResponse>(`/admin/documents/${documentId}/link`, {
    ...(signal ? { signal } : {}),
  });
}
