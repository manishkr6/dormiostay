import { z } from 'zod';
import { ApiError } from './api-client';
import { apiClient } from './client';
import { apiId, apiTimestamp, checkResponse, haveUniqueIds } from './response-validation';

// Keys and labels are a copy of `apps/web/src/lib/reports-api.ts`; the keys and their target types
// come from `apps/api/app/schemas/report.py`. Messages (T-40) come later.
const TARGET_TYPES = ['listing', 'user', 'review'] as const;
const STATUSES = [
  'pending',
  'under_investigation',
  'action_required',
  'resolved',
  'dismissed',
] as const;
const REASONS = [
  'inaccurate_details',
  'fake_or_scam',
  'wrong_price_or_availability',
  'unsafe',
  'inappropriate_content',
  'harassment',
  'fraud',
  'no_show_or_misconduct',
  'other',
] as const;

export type ReporterRole = 'tenant' | 'owner';
export type ReportTargetType = (typeof TARGET_TYPES)[number];
export type ReportStatus = (typeof STATUSES)[number];
export type ReportReason = (typeof REASONS)[number];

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
  review: ['inappropriate_content', 'fake_or_scam', 'harassment', 'unsafe', 'other'],
  user: ['harassment', 'fraud', 'no_show_or_misconduct', 'other'],
};
export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  pending: 'Received',
  under_investigation: 'Under investigation',
  action_required: 'Action required',
  resolved: 'Resolved',
  dismissed: 'Closed',
};
export const REPORT_DETAILS_MIN = 10;
export const REPORT_DETAILS_MAX = 1000;
export const REPORTS_PAGE_SIZE = 20;
/** The largest offset the API accepts. */
export const REPORTS_MAX_OFFSET = 10_000;

/** A user is only ever named through a shared visit; the server works out who that is. */
export type ReportCreatePayload = { reason: ReportReason; details: string } & (
  | { target_type: 'listing'; property_id: string }
  | { target_type: 'user'; visit_id: string }
  | { target_type: 'review'; review_id: string }
);

// Parsing keeps only these fields, so nothing else a response might hold reaches a screen.
const ownReport = z
  .object({
    id: apiId,
    target_type: z.enum(TARGET_TYPES),
    target_label: z.string().min(1),
    /** Null for review and user reports and for a listing the reporter can no longer see. */
    property_name: z.string().nullable(),
    reason: z.enum(REASONS),
    status: z.enum(STATUSES),
    created_at: apiTimestamp,
    updated_at: apiTimestamp,
  })
  .refine((report) => REPORT_REASONS[report.target_type].includes(report.reason));
const ownReportPage = z.object({
  items: z.array(ownReport).refine(haveUniqueIds),
  total: z.number().int().min(0),
});

export type OwnReport = z.infer<typeof ownReport>;
export type OwnReportPage = z.infer<typeof ownReportPage>;

const NATIVE_HEADERS = { 'X-Client-Type': 'native' } as const;

export async function createReportApi(
  bearer: string,
  payload: ReportCreatePayload,
): Promise<OwnReport> {
  const data = await apiClient<unknown>('/reports', {
    method: 'POST',
    body: payload,
    bearer,
    headers: NATIVE_HEADERS,
  });
  return ownReport.parse(checkResponse(ownReport, data));
}

export async function listOwnReportsApi(
  bearer: string,
  params: { limit: number; offset: number },
  signal?: AbortSignal,
): Promise<OwnReportPage> {
  const data = await apiClient<unknown>(
    `/reports?limit=${params.limit}&offset=${params.offset}`,
    signal ? { bearer, headers: NATIVE_HEADERS, signal } : { bearer, headers: NATIVE_HEADERS },
  );
  // An empty page with reports still to come would read as "no reports".
  const page = ownReportPage.refine(
    ({ items, total }) =>
      items.length <= params.limit && (items.length > 0 || total <= params.offset),
  );
  return ownReportPage.parse(checkResponse(page, data));
}

/** The length the API checks: characters, not UTF-16 units, without surrounding spaces. */
export function reportDetailsLength(details: string): number {
  return Array.from(details.trim()).length;
}

/** Whole seconds from a numeric `Retry-After`, or null for a missing, date or malformed value. */
export function retryAfterSeconds(value: string | undefined): number | null {
  if (value === undefined || !/^\d{1,9}$/.test(value.trim())) return null;
  return Number(value) || null;
}

export const REPORTS_OFFLINE = 'You appear to be offline. Connect to the internet and try again.';
export const REPORTS_SESSION_CHECK = 'We’re still checking your session. Try again in a moment.';

/**
 * What to say when the account may not use reports (any more), or null for any other error.
 * Nothing the account wrote or loaded may stay on screen after a denial.
 */
export function reportAccessDenial(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  if (error.status === 401 || error.code === 'INVALID_CREDENTIAL')
    return 'Your session has ended. Sign in again to use reports.';
  if (error.status !== 403 || error.code === 'SELF_REPORT_FORBIDDEN') return null;
  return error.code === 'FORBIDDEN_ROLE'
    ? 'This account can’t send or view reports.'
    : 'Reports aren’t available for this account right now.';
}

export function describeListFailure(error: unknown): string {
  const denial = reportAccessDenial(error);
  if (denial) return denial;
  if (error instanceof ApiError) {
    if (error.status === 404 || error.code === 'NOT_CONFIGURED')
      return 'Reports aren’t available right now. Try again later.';
    if (error.code === 'NETWORK_ERROR' || error.code === 'TIMEOUT') return error.message;
  }
  return 'We couldn’t load your reports right now.';
}

/** What a failed submission means. Only a definite refusal may say that nothing was sent. */
export function describeSubmitFailure(
  error: unknown,
  target: ReportTargetType = 'listing',
): string {
  const denial = reportAccessDenial(error);
  if (denial) return denial;
  if (error instanceof ApiError) {
    const { code, status } = error;
    if (status === 429) {
      const seconds = retryAfterSeconds(error.retryAfter);
      const hours = seconds === null ? null : Math.ceil(seconds / 3600);
      const wait = hours
        ? `Try again in about ${hours} hour${hours === 1 ? '' : 's'}.`
        : 'Try again later.';
      return `You’ve reached today’s report limit. ${wait} Your text is kept here until you close this window.`;
    }
    if (code === 'SELF_REPORT_FORBIDDEN')
      return `You can’t report your own ${target === 'review' ? 'review' : 'listing'}.`;
    if (code === 'PROPERTY_NOT_FOUND')
      return 'This listing isn’t available any more, so it can’t be reported.';
    if (code === 'REVIEW_NOT_FOUND')
      return 'This review isn’t available any more, so it can’t be reported.';
    if (code === 'VISIT_NOT_FOUND')
      return 'This visit isn’t available any more, so the report can’t be sent.';
    if (status === 422) return 'Your report wasn’t sent. Check the reason and details.';
    if (status === 404 || code === 'NOT_CONFIGURED')
      return 'Reporting isn’t available right now. Nothing has been sent.';
    if (status >= 400 && status < 500) return 'Your report wasn’t sent. Try again.';
  }
  return 'We couldn’t confirm that your report was sent. You can safely send it again: if it already arrived and is still open, you’ll see that instead of sending a second one.';
}

export function formatReportTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}
