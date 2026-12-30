import { apiClient } from './api-client';

export const REVIEW_TEXT_MAX = 500;
export const REVIEW_INITIAL_LIMIT = 5;

export type IneligibleReason =
  'email_unverified' | 'no_completed_visit' | 'is_owner' | 'already_reviewed' | 'role_not_allowed';

export type ReviewStatus = 'published' | 'hidden';

export interface ReviewSubRatings {
  cleanliness: number | null;
  food: number | null;
  wifi_power: number | null;
  safety: number | null;
}

export interface ReviewSummary {
  review_count: number;
  rating_avg: number | null;
  distribution: Record<'1' | '2' | '3' | '4' | '5', number>;
  sub_rating_avgs: ReviewSubRatings;
}

export interface ReviewItem {
  id: string;
  property_id: string;
  reviewer_display_name: string;
  reviewer_initials: string;
  verified_visit: boolean;
  rating: number;
  cleanliness_rating: number | null;
  food_rating: number | null;
  wifi_power_rating: number | null;
  safety_rating: number | null;
  comment: string | null;
  owner_reply: string | null;
  owner_replied_at: string | null;
  status: ReviewStatus;
  created_at: string;
  updated_at: string;
  is_mine: boolean;
}

export interface ReviewViewerState {
  can_review: boolean;
  ineligible_reason: IneligibleReason | null;
  my_reviews: (ReviewItem & { visit_request_id: string; moderation_reason: string | null })[];
  eligible_visits: { visit_request_id: string; confirmed_at: string }[];
  is_owner: boolean;
}

export interface PropertyReviewsResponse {
  summary: ReviewSummary;
  items: ReviewItem[];
  total: number;
  limit: number;
  offset: number;
  viewer_state: ReviewViewerState;
}

export interface ReviewCreatePayload {
  visit_request_id: string;
  rating: number;
  cleanliness_rating?: number | null;
  food_rating?: number | null;
  wifi_power_rating?: number | null;
  safety_rating?: number | null;
  comment?: string | null;
}

export interface ReviewUpdatePayload {
  rating?: number;
  cleanliness_rating?: number | null;
  food_rating?: number | null;
  wifi_power_rating?: number | null;
  safety_rating?: number | null;
  comment?: string | null;
}

const PHONE_RUN_RE = /(?:\+?\d[\s()./_-]*){7,}/g;
const ORDINARY_NUMBER = /^(?:\d{1,6}\.\d{1,2}|(?:19|20)\d{2}-(?:19|20)\d{2})$/;

function decimalDigit(char: string): string {
  const code = char.codePointAt(0)!;
  if (code <= 57) return char;
  // Unicode decimal digits occur in contiguous sets of ten, sometimes back to back.
  let start = code;
  while (/\p{Nd}/u.test(String.fromCodePoint(start - 1))) start--;
  return String((code - start) % 10);
}

export function containsPhoneNumber(value: string): boolean {
  const plain = value
    .normalize('NFKC')
    .replace(/[\p{Cf}\p{Mn}\p{Me}]/gu, '')
    .replace(/\p{Nd}/gu, decimalDigit)
    .replace(/[\p{Pd}−]/gu, '-');
  return (plain.match(PHONE_RUN_RE) ?? []).some(
    (run) => !ORDINARY_NUMBER.test(run.replace(/[ .)]+$/u, '')),
  );
}

export function reviewsQueryKey(propertyKey: string, viewerKey: string) {
  return ['public', 'property-reviews', propertyKey, viewerKey] as const;
}

export async function listPropertyReviews(
  propertyIdOrSlug: string,
  params: { limit?: number; offset?: number } = {},
  signal?: AbortSignal,
): Promise<PropertyReviewsResponse> {
  const qs = new URLSearchParams();
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  if (params.offset !== undefined) qs.set('offset', String(params.offset));
  const query = qs.toString();
  const data = await apiClient<PropertyReviewsResponse>(
    `/properties/${encodeURIComponent(propertyIdOrSlug)}/reviews${query ? `?${query}` : ''}`,
    signal ? { signal } : {},
  );
  if (!Array.isArray(data?.items) || !data.summary?.sub_rating_avgs || !data.viewer_state) {
    throw new Error('Invalid property reviews response.');
  }
  return data;
}

export function createReview(
  propertyIdOrSlug: string,
  payload: ReviewCreatePayload,
): Promise<ReviewItem> {
  return apiClient<ReviewItem>(`/properties/${encodeURIComponent(propertyIdOrSlug)}/reviews`, {
    method: 'POST',
    body: payload,
  });
}

export function updateReview(reviewId: string, payload: ReviewUpdatePayload): Promise<ReviewItem> {
  return apiClient<ReviewItem>(`/reviews/${encodeURIComponent(reviewId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function deleteReview(reviewId: string): Promise<void> {
  return apiClient<void>(`/reviews/${encodeURIComponent(reviewId)}`, {
    method: 'DELETE',
  });
}

export function putOwnerReply(reviewId: string, reply: string): Promise<ReviewItem> {
  return apiClient<ReviewItem>(`/reviews/${encodeURIComponent(reviewId)}/reply`, {
    method: 'PUT',
    body: { reply },
  });
}

export function deleteOwnerReply(reviewId: string): Promise<void> {
  return apiClient<void>(`/reviews/${encodeURIComponent(reviewId)}/reply`, {
    method: 'DELETE',
  });
}

export function moderateAdminReviewStatus(
  reviewId: string,
  payload: {
    action: 'hide' | 'restore';
    internal_note: string;
    user_facing_reason: string;
  },
): Promise<ReviewItem> {
  return apiClient<ReviewItem>(`/admin/reviews/${encodeURIComponent(reviewId)}/status`, {
    method: 'PATCH',
    body: payload,
  });
}

export function formatReviewDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffDays = Math.floor(diffMs / 86_400_000);
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return '1 day ago';
  if (diffDays < 30) return `${diffDays} days ago`;
  return new Intl.DateTimeFormat('en-IN', {
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}
