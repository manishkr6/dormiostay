import { apiClient } from './api-client';

export type EmailOutboxStatus =
  'queued' | 'sending' | 'accepted_by_provider' | 'delivered' | 'failed';

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string | null;
  property_id: string | null;
  property_name: string | null;
  read_at: string | null;
  created_at: string;
}

export interface NotificationListResponse {
  items: NotificationItem[];
  total: number;
  unread_count: number;
}

export interface AdminEmailStatusItem {
  id: string;
  status: EmailOutboxStatus;
  created_at: string;
  event_category: string;
}

export interface AdminEmailStatusListResponse {
  items: AdminEmailStatusItem[];
  total: number;
}

/**
 * Strictly allow only single-slash relative in-app paths (no //, \, schemes, or whitespace).
 */
export function sanitizeNotificationLink(link: string | null | undefined): string | null {
  if (!link) return null;
  const trimmed = link.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null;
  if (trimmed.includes('\\') || /\s/.test(trimmed)) return null;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 32 || code === 127) return null;
  }
  const pathOnly = trimmed.split('?')[0]?.split('#')[0] ?? '';
  if (pathOnly.includes(':')) return null;
  return trimmed;
}

export async function listNotifications(params?: {
  unread_only?: boolean;
  limit?: number;
  offset?: number;
}): Promise<NotificationListResponse> {
  const sp = new URLSearchParams();
  if (params?.unread_only) sp.set('unread_only', 'true');
  if (params?.limit !== undefined) sp.set('limit', String(params.limit));
  if (params?.offset !== undefined) sp.set('offset', String(params.offset));
  const qs = sp.toString();
  return apiClient<NotificationListResponse>(`/notifications${qs ? `?${qs}` : ''}`);
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  await apiClient<void>(`/notifications/${encodeURIComponent(notificationId)}/read`, {
    method: 'POST',
  });
}

export async function markAllNotificationsRead(): Promise<void> {
  await apiClient<void>('/notifications/read-all', { method: 'POST' });
}

export async function listAdminEmailStatus(
  params?: {
    status?: EmailOutboxStatus | '';
    limit?: number;
    offset?: number;
  },
  signal?: AbortSignal,
): Promise<AdminEmailStatusListResponse> {
  const sp = new URLSearchParams();
  if (params?.status) sp.set('status', params.status);
  if (params?.limit !== undefined) sp.set('limit', String(params.limit));
  if (params?.offset !== undefined) sp.set('offset', String(params.offset));
  const qs = sp.toString();
  return apiClient<AdminEmailStatusListResponse>(`/admin/email-status${qs ? `?${qs}` : ''}`, {
    ...(signal ? { signal } : {}),
  });
}
