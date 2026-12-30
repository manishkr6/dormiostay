import { apiClient } from './api-client';

/** Messages (T-40) are not reportable yet. */
export type ReportTargetType = 'listing' | 'user' | 'review';
export type ReportStatus =
  'pending' | 'under_investigation' | 'action_required' | 'resolved' | 'dismissed';
export type ReportReason =
  | 'inaccurate_details'
  | 'fake_or_scam'
  | 'wrong_price_or_availability'
  | 'unsafe'
  | 'inappropriate_content'
  | 'harassment'
  | 'fraud'
  | 'no_show_or_misconduct'
  | 'other';

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  inaccurate_details: 'Details or photos are inaccurate',
  fake_or_scam: 'Fake listing or scam',
  wrong_price_or_availability: 'Wrong price or availability',
  unsafe: 'Unsafe stay',
  inappropriate_content: 'Inappropriate content',
  harassment: 'Harassment or abuse',
  fraud: 'Fraud or a payment problem',
  no_show_or_misconduct: 'No-show or misconduct',
  other: 'Something else',
};
export const REPORT_REASONS: Record<ReportTargetType, readonly ReportReason[]> = {
  listing: [
    'inaccurate_details',
    'fake_or_scam',
    'wrong_price_or_availability',
    'unsafe',
    'inappropriate_content',
    'other',
  ],
  user: ['harassment', 'fraud', 'no_show_or_misconduct', 'other'],
  review: ['inappropriate_content', 'fake_or_scam', 'harassment', 'unsafe', 'other'],
};
export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  pending: 'Received',
  under_investigation: 'Under investigation',
  action_required: 'Action required',
  resolved: 'Resolved',
  dismissed: 'Closed',
};
export const REPORT_STATUS_TONES: Record<
  ReportStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'error'
> = {
  pending: 'info',
  under_investigation: 'info',
  action_required: 'warning',
  resolved: 'success',
  dismissed: 'neutral',
};
export const REPORT_DETAILS_MIN = 10;
export const REPORT_DETAILS_MAX = 1000;

/** A user is only ever named through a shared visit; the server works out who that is. */
export type ReportCreatePayload = { reason: ReportReason; details: string } & (
  | { target_type: 'listing'; property_id: string }
  | { target_type: 'user'; visit_id: string }
  | { target_type: 'review'; review_id: string }
);

export interface OwnReport {
  id: string;
  target_type: ReportTargetType;
  target_label: string;
  property_name: string | null;
  reason: ReportReason;
  status: ReportStatus;
  created_at: string;
  updated_at: string;
}

export interface Page<T> {
  items: T[];
  total: number;
}

export interface AdminReportSummary {
  id: string;
  target_type: ReportTargetType;
  target_id: string;
  target_label: string;
  reason: ReportReason;
  status: ReportStatus;
  review_version: number;
  reporter_email: string;
  /** `null` without a saved name; missing from an API that does not send it yet. */
  reporter_name?: string | null;
  reporter_role: string;
  created_at: string;
  updated_at: string;
}

export interface ModerationHistoryItem {
  id: string;
  report_id: string | null;
  admin_id: string;
  admin_email: string;
  action:
    | 'investigate'
    | 'require_action'
    | 'resolve'
    | 'dismiss'
    | 'hide_listing'
    | 'suspend_user'
    | 'restore_listing'
    | 'reactivate_user'
    | 'hide_review'
    | 'restore_review';
  internal_note: string | null;
  user_facing_reason: string | null;
  created_at: string;
}

export interface AdminReportDetail extends AdminReportSummary {
  details: string;
  visit_id: string | null;
  reporter_id: string;
  listing: {
    property_id: string;
    name: string;
    slug: string;
    status: string;
    review_version: number;
    owner_id: string;
    owner_email: string;
    owner_name?: string | null;
    owner_account_status: string;
  } | null;
  user: {
    user_id: string;
    email: string;
    full_name: string | null;
    role: string;
    account_status: string;
  } | null;
  review?: {
    review_id: string;
    property_id: string;
    property_name: string;
    property_slug: string;
    rating: number;
    comment: string | null;
    status: 'published' | 'hidden';
    author_email: string;
    author_name?: string | null;
    deleted_at?: string | null;
  } | null;
  other_open_reports: number;
  history: ModerationHistoryItem[];
}

export type AdminReportAction =
  | 'investigate'
  | 'require_action'
  | 'resolve'
  | 'dismiss'
  | 'hide_listing'
  | 'suspend_user'
  | 'hide_review';

export interface AdminReportDecision {
  action: AdminReportAction;
  expected_version: number;
  /** Admin-only. Never sent to the reporter or the reported user. */
  internal_note: string;
  /** Sent to the sanctioned Owner or Tenant. Only for hide_listing and suspend_user. */
  user_facing_reason?: string;
  expected_listing_version?: number;
}

export function isOpenReport(status: ReportStatus): boolean {
  return status !== 'resolved' && status !== 'dismissed';
}

export function formatReportTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

export function createReport(payload: ReportCreatePayload): Promise<OwnReport> {
  return apiClient<OwnReport>('/reports', { method: 'POST', body: payload });
}

export function listOwnReports(
  params: { limit: number; offset: number },
  signal?: AbortSignal,
): Promise<Page<OwnReport>> {
  return apiClient<Page<OwnReport>>(`/reports?limit=${params.limit}&offset=${params.offset}`, {
    ...(signal ? { signal } : {}),
  });
}

export function listAdminReports(
  params: {
    /** `open` is every status that is still being handled. */
    status: ReportStatus | 'open' | '';
    target_type: ReportTargetType | '';
    page: number;
    page_size: number;
  },
  signal?: AbortSignal,
): Promise<Page<AdminReportSummary>> {
  const qs = new URLSearchParams({
    page: String(params.page),
    page_size: String(params.page_size),
  });
  if (params.status) qs.set('status', params.status);
  if (params.target_type) qs.set('target_type', params.target_type);
  return apiClient<Page<AdminReportSummary>>(`/admin/reports?${qs.toString()}`, {
    ...(signal ? { signal } : {}),
  });
}

export const REPORT_STATUSES = [
  'pending',
  'under_investigation',
  'action_required',
  'resolved',
  'dismissed',
] as const satisfies readonly ReportStatus[];
export type AdminReportCounts = Record<ReportStatus | 'open' | 'all', number>;

/** How many reports are in each status. The API has no route for it, so each status is asked. */
export async function getAdminReportCounts(
  target_type: ReportTargetType | '',
  signal?: AbortSignal,
): Promise<AdminReportCounts> {
  const totals = await Promise.all(
    REPORT_STATUSES.map(async (status) => {
      const { total } = await listAdminReports(
        { status, target_type, page: 1, page_size: 1 },
        signal,
      );
      return [status, total] as const;
    }),
  );
  const sum = (part: typeof totals) => part.reduce((all, [, total]) => all + total, 0);
  return {
    ...(Object.fromEntries(totals) as Record<ReportStatus, number>),
    open: sum(totals.filter(([status]) => isOpenReport(status))),
    all: sum(totals),
  };
}

export function getAdminReport(reportId: string, signal?: AbortSignal): Promise<AdminReportDetail> {
  return apiClient<AdminReportDetail>(`/admin/reports/${encodeURIComponent(reportId)}`, {
    ...(signal ? { signal } : {}),
  });
}

export function decideAdminReport(
  reportId: string,
  decision: AdminReportDecision,
): Promise<AdminReportDetail> {
  return apiClient<AdminReportDetail>(`/admin/reports/${encodeURIComponent(reportId)}`, {
    method: 'PATCH',
    body: decision,
  });
}

export function updateAdminUserStatus(
  userId: string,
  payload: {
    action: 'suspend' | 'reactivate';
    internal_note: string;
    user_facing_reason: string;
  },
): Promise<{ user_id: string; account_status: string }> {
  return apiClient(`/admin/users/${encodeURIComponent(userId)}/status`, {
    method: 'PATCH',
    body: payload,
  });
}
