import { isValidPropertySlug } from '../../../property-detail';
import { ApiError } from './api-client';
import { apiClient } from './client';

export type InboxRole = 'tenant' | 'owner';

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

export interface NotificationUnreadCountResponse {
  unread_count: number;
}

const NATIVE_HEADERS = { 'X-Client-Type': 'native' } as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))$/;

const unreadable = () =>
  new ApiError('INVALID_RESPONSE', 'We could not load your notifications right now.', 0);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNullableString = (value: unknown): value is string | null =>
  value === null || typeof value === 'string';

function isValidUuid(value: string): boolean {
  return UUID_RE.test(value);
}

function isValidIsoDatetime(value: string): boolean {
  const match = ISO_DATETIME_RE.exec(value);
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const day = Number(match[3]);
  if (
    m < 1 ||
    m > 12 ||
    day < 1 ||
    day > 31 ||
    Number(match[4]) > 23 ||
    Number(match[5]) > 59 ||
    Number(match[6]) > 59 ||
    Number(match[7] ?? 0) > 23 ||
    Number(match[8] ?? 0) > 59
  )
    return false;
  const d = new Date(Date.UTC(y, m - 1, day));
  return (
    d.getUTCFullYear() === y &&
    d.getUTCMonth() === m - 1 &&
    d.getUTCDate() === day &&
    Number.isFinite(Date.parse(value))
  );
}

function parseNotificationItem(raw: unknown): NotificationItem | null {
  if (!isRecord(raw)) return null;
  const { id, type, title, body, link, property_id, property_name, read_at, created_at } = raw;
  if (
    typeof id !== 'string' ||
    !isValidUuid(id) ||
    typeof type !== 'string' ||
    !type ||
    typeof title !== 'string' ||
    typeof body !== 'string' ||
    !isNullableString(link) ||
    !isNullableString(property_id) ||
    (property_id !== null && !isValidUuid(property_id)) ||
    !isNullableString(property_name) ||
    !isNullableString(read_at) ||
    (read_at !== null && !isValidIsoDatetime(read_at)) ||
    typeof created_at !== 'string' ||
    !isValidIsoDatetime(created_at)
  ) {
    return null;
  }
  return {
    id,
    type,
    title,
    body,
    link,
    property_id,
    property_name,
    read_at,
    created_at,
  };
}

/**
 * Strictly allow only single-slash relative in-app paths (no //, \, schemes, whitespace, or control chars).
 */
export function sanitizeNotificationLink(link: string | null | undefined): string | null {
  if (!link) return null;
  if (/\s/.test(link)) return null;
  for (let i = 0; i < link.length; i += 1) {
    const code = link.charCodeAt(i);
    if (code < 32 || code === 127) return null;
  }
  if (!link.startsWith('/') || link.startsWith('//')) return null;
  if (link.includes('\\')) return null;
  const pathOnly = link.split('?')[0]?.split('#')[0] ?? '';
  if (pathOnly.includes(':')) return null;
  return link;
}

const TENANT_ALLOWED_EXACT = new Set([
  '/',
  '/search',
  '/help',
  '/tenant',
  '/tenant/saved',
  '/tenant/visits',
  '/tenant/notifications',
  '/tenant/profile',
]);

const OWNER_ALLOWED_EXACT = new Set([
  '/',
  '/search',
  '/help',
  '/owner',
  '/owner/properties',
  '/owner/properties/new',
  '/owner/visits',
  '/owner/availability',
  '/owner/account',
  '/owner/application',
  '/owner/notifications',
]);

const PROPERTY_LINK_RE = /^\/propert(?:y|ies)\/([^/?#]+)$/;

/**
 * Maps a validated single-slash relative notification link to an authorized native Expo Router
 * destination for the active role, returning null for unknown or cross-role paths.
 */
export function mapNotificationLinkForRole(
  link: string | null | undefined,
  role: InboxRole,
): string | null {
  const safe = sanitizeNotificationLink(link);
  if (!safe) return null;

  const pathOnly = safe.split('?')[0]?.split('#')[0] ?? '';
  if (!pathOnly || pathOnly.startsWith('/admin')) return null;

  const propertyMatch = PROPERTY_LINK_RE.exec(pathOnly);
  if (propertyMatch) {
    const slug = propertyMatch[1];
    if (!slug || !isValidPropertySlug(slug)) return null;
    return `/properties/${slug}`;
  }

  // Report outcomes (T-32M): only the role's own, exact path, with no query or fragment.
  if (pathOnly === '/tenant/reports' || pathOnly === '/owner/reports')
    return safe === `/${role}/reports` ? safe : null;

  if (role === 'tenant') {
    return TENANT_ALLOWED_EXACT.has(pathOnly) ? pathOnly : null;
  }
  return OWNER_ALLOWED_EXACT.has(pathOnly) ? pathOnly : null;
}

export async function listNotificationsApi(
  bearer: string,
  params: { unread_only?: boolean; limit?: number; offset?: number } = {},
  signal?: AbortSignal,
): Promise<NotificationListResponse> {
  const sp = new URLSearchParams();
  if (params.unread_only) sp.set('unread_only', 'true');
  if (params.limit !== undefined) sp.set('limit', String(params.limit));
  if (params.offset !== undefined) sp.set('offset', String(params.offset));
  const qs = sp.toString();
  const data = await apiClient<unknown>(
    `/notifications${qs ? `?${qs}` : ''}`,
    signal ? { bearer, headers: NATIVE_HEADERS, signal } : { bearer, headers: NATIVE_HEADERS },
  );
  if (!isRecord(data) || !Array.isArray(data.items)) throw unreadable();
  const { total, unread_count } = data;
  if (
    typeof total !== 'number' ||
    !Number.isInteger(total) ||
    total < 0 ||
    typeof unread_count !== 'number' ||
    !Number.isInteger(unread_count) ||
    unread_count < 0
  ) {
    throw unreadable();
  }
  const items: NotificationItem[] = [];
  const seen = new Set<string>();
  for (const rawItem of data.items) {
    const parsed = parseNotificationItem(rawItem);
    if (!parsed || seen.has(parsed.id)) throw unreadable();
    seen.add(parsed.id);
    items.push(parsed);
  }
  return { items, total, unread_count };
}

export async function getUnreadCountApi(
  bearer: string,
  signal?: AbortSignal,
): Promise<NotificationUnreadCountResponse> {
  const data = await apiClient<unknown>(
    '/notifications/unread-count',
    signal ? { bearer, headers: NATIVE_HEADERS, signal } : { bearer, headers: NATIVE_HEADERS },
  );
  if (
    !isRecord(data) ||
    typeof data.unread_count !== 'number' ||
    !Number.isInteger(data.unread_count) ||
    data.unread_count < 0
  ) {
    throw unreadable();
  }
  return { unread_count: data.unread_count };
}

export async function markNotificationReadApi(
  bearer: string,
  notificationId: string,
): Promise<void> {
  await apiClient<void>(`/notifications/${encodeURIComponent(notificationId)}/read`, {
    bearer,
    headers: NATIVE_HEADERS,
    method: 'POST',
  });
}

export async function markAllNotificationsReadApi(bearer: string): Promise<void> {
  await apiClient<void>('/notifications/read-all', {
    bearer,
    headers: NATIVE_HEADERS,
    method: 'POST',
  });
}
