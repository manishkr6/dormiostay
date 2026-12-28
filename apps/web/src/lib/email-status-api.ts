import { apiClient } from './api-client';

export const EMAIL_STATUSES = [
  'queued',
  'sending',
  'accepted_by_provider',
  'delivered',
  'failed',
] as const;
export type EmailStatus = (typeof EMAIL_STATUSES)[number];

export const EMAIL_CATEGORIES = {
  auth: 'Sign-in',
  host_application: 'Host application',
  property: 'Listing',
  visit: 'Visit',
  account: 'Account',
  other: 'Other',
} as const;
export type EmailCategory = keyof typeof EMAIL_CATEGORIES;

export interface EmailRecipient {
  email: string;
  full_name: string | null;
  /** Null when no account has this address. */
  role: 'tenant' | 'owner' | 'admin' | null;
  avatar_url: string | null;
}

export interface EmailStatusItem {
  id: string;
  recipient: EmailRecipient;
  event_type: string;
  event_label: string;
  category: EmailCategory;
  status: EmailStatus;
  attempts: number;
  max_attempts: number;
  /** A fixed code, never the provider's text. */
  error_code: string | null;
  created_at: string;
  send_after: string;
  sent_at: string | null;
  delivered_at: string | null;
  failed_at: string | null;
}

/** Covers the whole outbox, whatever the list is filtered by. */
export interface EmailDeliverySummary {
  counts: Record<EmailStatus, number>;
  delivered_24h: number;
  failed_24h: number;
  oldest_queued_at: string | null;
  /** Queued for more than 30 minutes. */
  stale_queued: number;
  /** Accepted by the provider in each of the last 24 hours, oldest first. */
  hourly_sends: number[];
}

export interface EmailStatusResponse {
  items: EmailStatusItem[];
  total: number;
  limit: number;
  offset: number;
  summary: EmailDeliverySummary;
  generated_at: string;
}

export interface EmailStatusQuery {
  status: EmailStatus | '';
  category: EmailCategory | '';
  q: string;
}

export const EMAIL_PAGE_SIZE = 20;
/** The API refuses a larger offset. */
export const EMAIL_MAX_OFFSET = 10_000;

export function listEmailStatus(
  query: EmailStatusQuery,
  page: number,
  signal?: AbortSignal,
): Promise<EmailStatusResponse> {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) if (value) params.set(name, value);
  params.set('limit', String(EMAIL_PAGE_SIZE));
  params.set('offset', String((page - 1) * EMAIL_PAGE_SIZE));
  return apiClient<EmailStatusResponse>(
    `/admin/email-status?${params.toString()}`,
    signal ? { signal } : {},
  );
}

/** The summary of the whole outbox, with as little of the list as the API allows. */
export async function getEmailSummary(signal?: AbortSignal): Promise<EmailDeliverySummary | null> {
  const { summary } = await apiClient<EmailStatusResponse>(
    '/admin/email-status?limit=1',
    signal ? { signal } : {},
  );
  return summary ?? null;
}
