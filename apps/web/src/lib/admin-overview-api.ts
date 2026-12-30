import { apiClient } from './api-client';

// The API rejects any other filter value; `test_t33_admin_overview.py` keeps these lists equal.
export const AUDIT_ACTIONS = [
  'admin.verification_document.link_issued',
  'admin_bootstrap_created',
  'admin_mfa_enabled',
  'admin_mfa_rotated',
  'admin_mfa_setup_initiated',
  'admin_mfa_verified',
  'admin_recovery_code_used',
  'admin_recovery_codes_regenerated',
  'amenity.create',
  'amenity.deactivate',
  'amenity.reactivate',
  'amenity.seed',
  'amenity.update',
  'host_application.approve',
  'host_application.draft_saved',
  'host_application.needs_info',
  'host_application.reject',
  'host_application.submitted',
  'institution.create',
  'institution.deactivate',
  'institution.reactivate',
  'institution.seed',
  'institution.update',
  'location.create',
  'location.deactivate',
  'location.reactivate',
  'location.seed',
  'location.update',
  'owner.reactivated',
  'owner.suspended',
  'property.approve',
  'property.reject',
  'property.request_changes',
  'property.restore',
  'property.submitted',
  'property.suspend',
  'property.verification_award',
  'property.verification_remove',
  'property_category.create',
  'property_category.deactivate',
  'property_category.reactivate',
  'property_category.seed',
  'property_category.update',
  'report.action_required',
  'report.dismissed',
  'report.investigating',
  'report.resolved',
  'review.hide',
  'review.restore',
  'room.availability_updated',
  'tenant.reactivated',
  'tenant.suspended',
  'verification_document.confirmed',
] as const;
export const AUDIT_TARGET_TYPES = [
  'amenity',
  'host_application',
  'institution',
  'location',
  'property',
  'property_category',
  'report',
  'review',
  'room_configuration',
  'user',
  'verification_document',
] as const;
export const AUDIT_ACTOR_ROLES = ['tenant', 'owner', 'admin', 'system'] as const;

export const AUDIT_PAGE_SIZE = 25;
/** The API does not page further back than this; a date range reaches older entries. */
export const AUDIT_MAX_OFFSET = 10_000;

export interface AuditEntry {
  id: string;
  created_at: string;
  /** Null for system entries. */
  actor: { id: string; role: string; display_name: string } | null;
  action: string;
  target_type: string;
  target_id: string | null;
  reason: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

/** An account as the audit log page shows it. The dashboard never receives these fields. */
export interface AuditAccount {
  id: string;
  role: string;
  /** The profile name, or the email address when there is no usable name. */
  display_name: string;
  email: string | null;
  avatar_url: string | null;
}
export type AuditActor = AuditAccount & { phone: string | null };

export interface AuditLogItem extends AuditEntry {
  actor: AuditActor | null;
  /** Set only when `target_type` is `user` and the account exists. */
  target_user: AuditAccount | null;
}

export type AdminEnvironment = 'development' | 'staging' | 'production';

export interface AdminOverview {
  environment: AdminEnvironment;
  counts: {
    pending_hosts: number;
    pending_listings: number;
    open_reports: number;
    visits_this_week: number;
    live_listings: number;
    failed_emails: number;
  };
  /** Calendar days in IST: the Monday and Sunday of the counted week. */
  week_start: string;
  week_end: string;
  recent_activity: AuditEntry[];
}

export interface AuditFilters {
  actor_role?: string;
  actor_id?: string;
  action?: string;
  target_type?: string;
  target_id?: string;
  window?: AuditWindow;
  date_from?: string;
  date_to?: string;
}

/** `24h` is the last 24 hours; the others are today and the days before it, in IST. */
export type AuditWindow = '24h' | '7d' | '30d';
export type AuditRange = { window: AuditWindow } | { date_from: string; date_to: string };

export type AuditSeries = 'security' | 'moderation' | 'system';
export type AuditRole = (typeof AUDIT_ACTOR_ROLES)[number];
export type AuditBucket = Record<AuditSeries | 'recovery_used', number> & { start: string };

/** Counts for one period. It holds no account, ID or reason. */
export interface AuditSummary {
  range_start: string;
  range_end: string;
  bucket: 'hour' | 'day';
  total: number;
  /** The same length of time directly before it. */
  previous_total: number;
  categories: Record<AuditSeries, number>;
  recovery_used: number;
  actors: Record<AuditRole, number>;
  /** Oldest first, with an entry for every hour or day of the period. */
  buckets: AuditBucket[];
}

export interface AuditPage {
  items: AuditLogItem[];
  /** With `total_capped`, the server stopped counting: read `total` as "at least". */
  total: number;
  total_capped: boolean;
  limit: number;
  offset: number;
}

/** `host_application.needs_info` → `Host application needs info` */
export function auditLabel(value: string): string {
  const words = value.replace(/[._]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function getAdminOverview(signal?: AbortSignal): Promise<AdminOverview> {
  return apiClient<AdminOverview>('/admin/overview', { ...(signal ? { signal } : {}) });
}

export function listAuditLog(
  filters: AuditFilters,
  offset: number,
  signal?: AbortSignal,
  limit = AUDIT_PAGE_SIZE,
): Promise<AuditPage> {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) if (value) query.set(name, value);
  query.set('limit', String(limit));
  query.set('offset', String(offset));
  return apiClient<AuditPage>(`/admin/audit?${query.toString()}`, {
    ...(signal ? { signal } : {}),
  });
}

export function getAuditSummary(range: AuditRange, signal?: AbortSignal): Promise<AuditSummary> {
  return apiClient<AuditSummary>(
    `/admin/audit/summary?${new URLSearchParams(range).toString()}`,
    signal ? { signal } : {},
  );
}

export interface DailySubmissions {
  /** When the IST day starts. */
  start: string;
  count: number;
}
/**
 * How many applications or listings were submitted on each of the last 30 days in IST, oldest
 * first. It counts the audit log's own entries, so one that was sent again counts again.
 */
export async function getDailySubmissions(
  action: 'host_application.submitted' | 'property.submitted',
  signal?: AbortSignal,
): Promise<DailySubmissions[]> {
  const { buckets } = await apiClient<AuditSummary>(
    `/admin/audit/summary?action=${action}&window=30d`,
    signal ? { signal } : {},
  );
  return buckets.map((day) => ({
    start: day.start,
    count: day.security + day.moderation + day.system,
  }));
}
