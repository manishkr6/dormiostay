// T-39 native reviews client. The contract is `apps/api/app/schemas/review.py`; the wording and the
// client-side checks follow `apps/web/src/lib/reviews-api.ts`.
import { z } from 'zod';
import { ApiError } from './api-client';
import { apiClient } from './client';
import { retryAfterSeconds } from './reports-api';
import { apiId, apiTimestamp, checkResponse, haveUniqueIds, isSameId } from './response-validation';

export const REVIEW_TEXT_MAX = 500;
/** Reviews shown at first, and added by each "Show more". */
export const REVIEWS_PAGE_SIZE = 5;
/** The largest page and offset the API accepts. */
const REVIEWS_PAGE_MAX = 50;
export const REVIEWS_MAX_OFFSET = 10_000;

export const SUB_RATINGS = [
  { key: 'cleanliness', field: 'cleanliness_rating', label: 'Cleanliness' },
  { key: 'food', field: 'food_rating', label: 'Food' },
  { key: 'wifi_power', field: 'wifi_power_rating', label: 'Wi-Fi & power' },
  { key: 'safety', field: 'safety_rating', label: 'Safety' },
] as const;
export type SubRatingField = (typeof SUB_RATINGS)[number]['field'];

const stars = z.number().int().min(1).max(5);
const average = z.number().min(0).max(5).nullable();
const count = z.number().int().min(0);

// Parsing keeps only these fields, so nothing else a response might hold reaches a screen.
const reviewShape = {
  id: apiId,
  reviewer_display_name: z.string().min(1),
  reviewer_initials: z.string(),
  verified_visit: z.boolean(),
  rating: stars,
  cleanliness_rating: stars.nullable(),
  food_rating: stars.nullable(),
  wifi_power_rating: stars.nullable(),
  safety_rating: stars.nullable(),
  comment: z.string().nullable(),
  owner_reply: z.string().nullable(),
  owner_replied_at: apiTimestamp.nullable(),
  status: z.enum(['published', 'hidden']),
  created_at: apiTimestamp,
  is_mine: z.boolean(),
};
const reviewItem = z.object(reviewShape);
const ownReview = z.object({
  ...reviewShape,
  visit_request_id: apiId,
  /** Only ever sent to the author. */
  moderation_reason: z.string().nullable(),
});
const eligibleVisit = z.object({ visit_request_id: apiId, confirmed_at: apiTimestamp });
const reviewsPage = z.object({
  summary: z.object({
    review_count: count,
    rating_avg: average,
    distribution: z.object({ '1': count, '2': count, '3': count, '4': count, '5': count }),
    sub_rating_avgs: z.object({
      cleanliness: average,
      food: average,
      wifi_power: average,
      safety: average,
    }),
  }),
  // A hidden review in the public list is a contract violation, not something to show.
  items: z.array(reviewItem.refine((item) => item.status === 'published')).refine(haveUniqueIds),
  total: count,
  offset: count,
  viewer_state: z.object({
    can_review: z.boolean(),
    ineligible_reason: z
      .enum([
        'email_unverified',
        'no_completed_visit',
        'is_owner',
        'already_reviewed',
        'role_not_allowed',
      ])
      .nullable(),
    my_reviews: z.array(ownReview),
    eligible_visits: z.array(eligibleVisit),
    is_owner: z.boolean(),
  }),
});

export type ReviewItem = z.infer<typeof reviewItem>;
export type OwnReview = z.infer<typeof ownReview>;
export type EligibleVisit = z.infer<typeof eligibleVisit>;
export type ReviewsPage = z.infer<typeof reviewsPage>;
export type ReviewViewerState = ReviewsPage['viewer_state'];

export type ReviewContent = { rating: number; comment: string | null } & Record<
  SubRatingField,
  number | null
>;

const NATIVE_HEADERS = { 'X-Client-Type': 'native' } as const;

/** One page of published reviews. Without a `bearer` it is read as a guest. */
export async function listPropertyReviews(
  slug: string,
  params: { limit: number; offset: number },
  bearer: string | null,
  signal?: AbortSignal,
): Promise<ReviewsPage> {
  const data = await apiClient<unknown>(
    `/properties/${slug}/reviews?limit=${params.limit}&offset=${params.offset}`,
    {
      ...(bearer ? { bearer, headers: NATIVE_HEADERS } : { skipAuth: true }),
      ...(signal ? { signal } : {}),
    },
  );
  return reviewsPage.parse(checkResponse(reviewsPage, data));
}

async function writeReview(
  path: string,
  method: 'POST' | 'PATCH' | 'PUT',
  body: unknown,
  bearer: string,
): Promise<ReviewItem> {
  const data = await apiClient<unknown>(path, { method, body, bearer, headers: NATIVE_HEADERS });
  return reviewItem.parse(checkResponse(reviewItem, data));
}

export const createReviewApi = (
  bearer: string,
  slug: string,
  visitId: string,
  content: ReviewContent,
) =>
  writeReview(
    `/properties/${slug}/reviews`,
    'POST',
    { visit_request_id: visitId, ...content },
    bearer,
  );

export const updateReviewApi = (bearer: string, reviewId: string, content: ReviewContent) =>
  writeReview(`/reviews/${reviewId}`, 'PATCH', content, bearer);

export const deleteReviewApi = (bearer: string, reviewId: string) =>
  apiClient<void>(`/reviews/${reviewId}`, { method: 'DELETE', bearer, headers: NATIVE_HEADERS });

export const putOwnerReplyApi = (bearer: string, reviewId: string, reply: string) =>
  writeReview(`/reviews/${reviewId}/reply`, 'PUT', { reply }, bearer);

export const deleteOwnerReplyApi = (bearer: string, reviewId: string) =>
  apiClient<void>(`/reviews/${reviewId}/reply`, {
    method: 'DELETE',
    bearer,
    headers: NATIVE_HEADERS,
  });

/** Reads the public list until `reviewId` turns up. Null when it is not listed any more. */
export async function findPublishedReview(
  slug: string,
  reviewId: string,
  bearer: string,
): Promise<ReviewItem | null> {
  for (let offset = 0; offset <= REVIEWS_MAX_OFFSET;) {
    const page = await listPropertyReviews(slug, { limit: REVIEWS_PAGE_MAX, offset }, bearer);
    const found = page.items.find((item) => isSameId(item.id, reviewId));
    if (found) return found;
    offset += page.items.length;
    if (!page.items.length || offset >= page.total) return null;
  }
  return null;
}

/**
 * Whether the API answered as the signed-in person. It reads an expired or revoked session as a
 * guest, without an error. For a tenant or an owner it recognises, it always says that they can
 * review or why they cannot, so an answer with neither is a guest's.
 */
export const viewerRecognised = (viewer: ReviewViewerState): boolean =>
  viewer.can_review || viewer.ineligible_reason !== null;

export function sameReviewContent(review: ReviewContent, content: ReviewContent): boolean {
  return (
    review.rating === content.rating &&
    review.comment === content.comment &&
    SUB_RATINGS.every(({ field }) => review[field] === content[field])
  );
}

// ---------------------------------------------------------------------------------------------
// Text checks. The API repeats them and has the last word.
// ---------------------------------------------------------------------------------------------

/** Characters as the API counts them (code points), without surrounding spaces. */
export const reviewTextLength = (text: string): number => Array.from(text.trim()).length;

// No Unicode property classes (`\p{…}`): Hermes and the engine that runs the tests carry different
// Unicode tables, so these lists are written out.
/** The zero of each common decimal digit set, which holds ten characters in order. */
const DIGIT_ZEROS = [
  0x0660, 0x06f0, 0x07c0, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66,
  0x0de6, 0x0e50, 0x0ed0, 0x0f20, 0x1040, 0x1090, 0x17e0, 0x1810, 0x1946, 0x19d0, 0x1a80, 0x1a90,
  0x1b50, 0x1bb0, 0x1c40, 0x1c50, 0xa620, 0xa8d0, 0xa900, 0xa9d0, 0xa9f0, 0xaa50, 0xabf0, 0xff10,
];
/** Invisible characters and combining marks that can be put between digits. */
const IGNORED_RANGES: readonly (readonly [number, number])[] = [
  [0x00ad, 0x00ad],
  [0x0300, 0x036f],
  [0x061c, 0x061c],
  [0x180b, 0x180e],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0x20d0, 0x20f0],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xe0000, 0xe01ef],
];
const DASHES = new Set([0x058a, 0x05be, 0x2212, 0x2e3a, 0x2e3b, 0x301c, 0x3030, 0x30a0]);

function plainCharacter(char: string): string {
  const code = char.codePointAt(0) ?? 0;
  if (code < 0x80) return char;
  if (IGNORED_RANGES.some(([from, to]) => code >= from && code <= to)) return '';
  if ((code >= 0x2010 && code <= 0x2015) || DASHES.has(code)) return '-';
  const zero = DIGIT_ZEROS.find((start) => code >= start && code < start + 10);
  return zero === undefined ? char : String(code - zero);
}

const DIGIT_RUN = /(?:\+?[0-9][\s()./_-]*){7,}/g;
/** A price such as `12500.50` or years such as `2025-2026`. */
const ORDINARY_NUMBER = /^(?:[0-9]{1,6}\.[0-9]{1,2}|(?:19|20)[0-9]{2}-(?:19|20)[0-9]{2})$/;

export function containsPhoneNumber(text: string): boolean {
  const plain = Array.from(text.normalize('NFKC')).map(plainCharacter).join('');
  return (plain.match(DIGIT_RUN) ?? []).some(
    (run) => !ORDINARY_NUMBER.test(run.replace(/[ .)]+$/, '')),
  );
}

/** What is wrong with a review or reply text, or null. */
export function reviewTextError(text: string, kind: 'review' | 'reply'): string | null {
  if (reviewTextLength(text) > REVIEW_TEXT_MAX)
    return `Use ${REVIEW_TEXT_MAX} characters or fewer.`;
  if (containsPhoneNumber(text)) return `Remove the phone number from your ${kind}.`;
  return null;
}

// ---------------------------------------------------------------------------------------------
// Failures
// ---------------------------------------------------------------------------------------------

/** After these, the server may or may not have applied the write. */
export function isUncertainWrite(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  if (error.status >= 500 || error.status === 408) return true;
  return ['NETWORK_ERROR', 'TIMEOUT', 'INVALID_RESPONSE', 'REDIRECT_REJECTED'].includes(error.code);
}

const REFUSALS: Record<string, string> = {
  INVALID_CREDENTIAL: 'Your session has ended. Sign in again to continue.',
  EMAIL_NOT_VERIFIED: 'Verify your email first. Nothing was changed.',
  OWNER_NOT_APPROVED:
    'Your owner application has to be approved before you can reply. Nothing was changed.',
  FORBIDDEN_OWNER:
    'You can only reply to published reviews of your own listing. This one may have been hidden or removed.',
  FORBIDDEN_ROLE: 'This account can’t do that. Reviews are written by students.',
  SELF_REVIEW_FORBIDDEN: 'You can’t review your own listing.',
  VISIT_REQUIRED:
    'You can review a stay after you visit it. Open your visits and tap “I visited” on that visit first.',
  REVIEW_HIDDEN: 'Our team hid this review, so it can’t be changed, deleted or replaced.',
  REVIEW_ALREADY_EXISTS: 'You already reviewed this visit. Close this window to see that review.',
};

/** A definite answer that trying again cannot change, or null. */
export function reviewRefusal(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const known = REFUSALS[error.code];
  if (known) return known;
  if (error.status === 401) return 'Your session has ended. Sign in again to continue.';
  if (error.status === 403) return 'This isn’t available for your account right now.';
  if (error.status === 404) return 'This isn’t available any more. Close this window to refresh.';
  return null;
}

/** A definite refusal that can be corrected or tried again later. Nothing was saved. */
export function describeWriteFailure(error: unknown, kind: 'review' | 'reply'): string {
  if (error instanceof ApiError) {
    if (error.status === 429) {
      const seconds = retryAfterSeconds(error.retryAfter);
      const hours = seconds === null ? null : Math.ceil(seconds / 3600);
      return `You’ve made too many changes to reviews today. ${
        hours ? `Try again in about ${hours} hour${hours === 1 ? '' : 's'}.` : 'Try again later.'
      }`;
    }
    if (error.status === 422)
      return `Your ${kind} wasn’t saved. Check the text: use up to ${REVIEW_TEXT_MAX} characters and no phone numbers.`;
  }
  return `Your ${kind} wasn’t saved. Try again.`;
}

export function describeReviewsFailure(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'NETWORK_ERROR' || error.code === 'TIMEOUT')
      return 'Reviews couldn’t load. Check your connection and try again.';
    // A bare 404: the routes are switched off (AUTH-02).
    if (error.status === 404 || error.code === 'NOT_CONFIGURED')
      return 'Reviews aren’t available right now. Try again later.';
  }
  return 'Reviews couldn’t load right now.';
}

// ---------------------------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------------------------

export function formatReviewDate(iso: string, now: number = Date.now()): string {
  const days = Math.floor((now - Date.parse(iso)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days < 30) return days === 1 ? '1 day ago' : `${days} days ago`;
  return new Date(iso).toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

export function formatVisitDate(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}
