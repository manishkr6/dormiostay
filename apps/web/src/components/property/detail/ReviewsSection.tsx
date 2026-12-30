import { useMutation, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BadgeCheck,
  Flag,
  MessageSquareText,
  Reply,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  UtensilsCrossed,
  Wifi,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ApiError } from '../../../lib/api-client';
import { useOptionalAuth } from '../../../lib/auth-store';
import {
  containsPhoneNumber,
  deleteOwnerReply,
  formatReviewDate,
  listPropertyReviews,
  putOwnerReply,
  REVIEW_INITIAL_LIMIT,
  REVIEW_TEXT_MAX,
  reviewsQueryKey,
  type ReviewItem,
} from '../../../lib/reviews-api';
import { cn } from '../../../lib/utils';
import type { ReportTarget } from '../../reports/ReportDialog';
import { ReviewModal } from './ReviewModal';

const AVATAR_TONES = [
  'bg-[#EFEBFD] text-[#5B3FF6]',
  'bg-[#DCFCE7] text-[#047857]',
  'bg-[#EFF6FF] text-[#1D4ED8]',
  'bg-[#FDF2F8] text-[#BE185D]',
  'bg-[#FEF3C7] text-[#B45309]',
] as const;

function avatarTone(initials: string): string {
  const code = initials.charCodeAt(0) || 0;
  return AVATAR_TONES[code % AVATAR_TONES.length]!;
}

function StarRow({ rating, size = 'sm' }: { rating: number; size?: 'sm' | 'md' }) {
  const filled = Math.round(rating);
  return (
    <span
      className="inline-flex items-center gap-0.5"
      role="img"
      aria-label={`${rating.toFixed(1)} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={cn(
            size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5',
            n <= filled ? 'fill-[#F59E0B] text-[#F59E0B]' : 'fill-[#E2E8F0] text-[#E2E8F0]',
          )}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

const SUB_RATING_META = [
  { key: 'cleanliness', label: 'Cleanliness', icon: Sparkles },
  { key: 'food', label: 'Food', icon: UtensilsCrossed },
  { key: 'wifi_power', label: 'Wi-Fi & Power', icon: Wifi },
  { key: 'safety', label: 'Safety', icon: ShieldCheck },
] as const;

function OwnerReplyEditor({
  review,
  queryKeysToInvalidate,
  onDone,
}: {
  review: ReviewItem;
  queryKeysToInvalidate: readonly (readonly unknown[])[];
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [text, setText] = useState(review.owner_reply ?? '');
  const [error, setError] = useState<string | null>(null);

  const invalidate = () =>
    Promise.all(
      queryKeysToInvalidate.map((key) => queryClient.invalidateQueries({ queryKey: [...key] })),
    );

  const save = useMutation({
    mutationFn: (reply: string) => putOwnerReply(review.id, reply),
    onSuccess: async () => {
      await invalidate();
      onDone();
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'Could not save reply. Try again.');
    },
  });

  const remove = useMutation({
    mutationFn: () => deleteOwnerReply(review.id),
    onSuccess: async () => {
      await invalidate();
      onDone();
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'Could not remove reply. Try again.');
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (save.isPending || remove.isPending) return;
    const cleaned = text.trim();
    if (!cleaned) {
      setError('Reply cannot be empty.');
      return;
    }
    if (cleaned.length > REVIEW_TEXT_MAX) {
      setError(`Reply must be ${REVIEW_TEXT_MAX} characters or fewer.`);
      return;
    }
    if (containsPhoneNumber(cleaned)) {
      setError('Please do not include phone numbers in your reply.');
      return;
    }
    setError(null);
    save.mutate(cleaned);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-3 space-y-2 rounded-xl border border-[#DDD6FE] bg-[#F7F6FB] p-3"
    >
      <textarea
        rows={3}
        maxLength={REVIEW_TEXT_MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Write a helpful, polite reply (no phone numbers)…"
        className="w-full rounded-lg border border-[#E6E2F5] bg-white px-3 py-2 text-sm text-[#231E5C] placeholder:text-[#94A3B8] focus:border-[#5B3FF6] focus:outline-none focus:ring-2 focus:ring-[#5B3FF6]/15"
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
        <span>
          {text.length} / {REVIEW_TEXT_MAX}
        </span>
        <div className="flex items-center gap-2">
          {review.owner_reply && (
            <button
              type="button"
              disabled={remove.isPending || save.isPending}
              onClick={() => remove.mutate()}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold text-[#BE123C] hover:bg-[#FFF1F2]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Remove
            </button>
          )}
          <button
            type="button"
            disabled={save.isPending || remove.isPending}
            onClick={onDone}
            className="rounded-lg border border-[#DCD8EB] bg-white px-3 py-1.5 font-semibold text-[#231E5C] hover:bg-[#F7F6FB]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={save.isPending || remove.isPending}
            className="rounded-lg bg-[#5B3FF6] px-3 py-1.5 font-semibold text-white hover:bg-[#4B31E0] disabled:opacity-60"
          >
            {save.isPending ? 'Saving…' : review.owner_reply ? 'Update reply' : 'Post reply'}
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-xs font-medium text-[#BE123C]">
          {error}
        </p>
      )}
    </form>
  );
}

export function ReviewsSection({
  propertySlug,
  propertyName,
  viewerKey,
  returnTo,
  onReport,
  isPreview = false,
}: {
  propertySlug: string;
  propertyName: string;
  viewerKey: string;
  returnTo: string;
  onReport: (target: ReportTarget) => void;
  isPreview?: boolean;
}) {
  const auth = useOptionalAuth();
  const [selectedVisit, setSelectedVisit] = useState('');
  const [editor, setEditor] = useState<{ visitId: string; review: ReviewItem | null } | null>(null);
  const [replyingToId, setReplyingToId] = useState<string | null>(null);

  const queryKey = reviewsQueryKey(propertySlug, viewerKey);
  const query = useInfiniteQuery({
    queryKey,
    initialPageParam: 0,
    queryFn: ({ signal, pageParam }) =>
      listPropertyReviews(propertySlug, { limit: REVIEW_INITIAL_LIMIT, offset: pageParam }, signal),
    getNextPageParam: (last) => {
      const next = last.offset + last.items.length;
      return last.items.length && next < last.total ? next : undefined;
    },
    enabled: !isPreview && propertySlug !== '',
    retry: false,
    staleTime: 30_000,
  });

  if (isPreview) return null;

  const data = query.data?.pages[0];
  const summary = data?.summary;
  const items = Array.from(
    new Map(
      query.data?.pages.flatMap((page) => page.items.map((item) => [item.id, item] as const)),
    ).values(),
  );
  const viewerState = data?.viewer_state;
  const mine = viewerState?.my_reviews ?? [];
  const visits = viewerState?.eligible_visits ?? [];
  const visitId =
    visits.find((v) => v.visit_request_id === selectedVisit)?.visit_request_id ??
    visits[0]?.visit_request_id;
  const canWrite = viewerState?.can_review && visitId;
  const failed = query.isError && !query.isFetchNextPageError;
  const showEligibilityBanner =
    !query.isLoading && !failed && !canWrite && !mine.length && !viewerState?.is_owner;
  const subRatingEntries = summary
    ? SUB_RATING_META.map((meta) => ({
        ...meta,
        value: summary.sub_rating_avgs[meta.key],
      })).filter(
        (entry): entry is (typeof SUB_RATING_META)[number] & { value: number } =>
          entry.value !== null,
      )
    : [];

  const keysToInvalidate = [queryKey, ['public', 'property-detail', propertySlug] as const];

  return (
    <section
      id="reviews"
      aria-labelledby="reviews-heading"
      className="scroll-mt-4 rounded-3xl border border-[#EAE7F2] bg-white p-5 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_10px_28px_-16px_rgba(35,30,92,0.1)] sm:p-7 lg:scroll-mt-[68px]"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="reviews-heading"
              tabIndex={-1}
              className="font-sans text-[22px]! font-bold! leading-tight! text-[#231E5C] focus:outline-none sm:text-[24px]!"
            >
              Reviews
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#A7F3D0] bg-[#DCFCE7] px-2.5 py-0.5 text-xs font-semibold text-[#047857]">
              <BadgeCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Completed &amp; confirmed visits only
            </span>
          </div>
          <p className="mt-1 text-sm text-[#64748B]">
            Students can review each visit after confirming its completion.
          </p>
        </div>

        {canWrite && visitId && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {visits.length > 1 && (
              <label className="min-w-0 text-sm">
                Completed visit
                <select
                  className="ml-2 max-w-full rounded-lg border p-2"
                  value={visitId}
                  onChange={(event) => setSelectedVisit(event.target.value)}
                >
                  {visits.map((v, i) => (
                    <option key={v.visit_request_id} value={v.visit_request_id}>
                      {i + 1}.{' '}
                      {new Date(v.confirmed_at).toLocaleString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              type="button"
              onClick={() => setEditor({ visitId, review: null })}
              className="inline-flex min-h-10 items-center gap-2 rounded-full bg-[#5B3FF6] px-4 text-sm font-semibold text-white"
            >
              <Star className="h-4 w-4" aria-hidden="true" />
              Write a review
            </button>
          </div>
        )}
      </div>

      {/* Loading / Error */}
      {query.isLoading && (
        <div className="mt-5 space-y-3" aria-busy="true">
          <div className="h-28 animate-pulse rounded-2xl bg-[#F7F6FB]" />
          <div className="h-24 animate-pulse rounded-2xl bg-[#F7F6FB]" />
        </div>
      )}

      {failed && (
        <div className="mt-5 rounded-2xl border border-[#EAE7F2] bg-[#F7F6FB] p-4 text-sm text-[#475569]">
          Reviews couldn’t load right now.{' '}
          <button
            type="button"
            onClick={() => void query.refetch()}
            className="font-semibold text-[#5B3FF6] underline underline-offset-2"
          >
            Retry
          </button>
        </div>
      )}

      {mine.map((review) => (
        <div
          key={review.id}
          className="mt-4 min-w-0 rounded-xl bg-[#F7F6FB] p-3 text-sm [overflow-wrap:anywhere]"
        >
          <p>
            Your review · {review.rating}/5 · {formatReviewDate(review.created_at)}
          </p>
          {review.status === 'hidden' ? (
            <>
              <p role="status">Your review was hidden by moderation. {review.moderation_reason}</p>
              <p>{review.comment}</p>
            </>
          ) : (
            <button
              type="button"
              className="min-h-10 font-semibold text-[#5B3FF6]"
              onClick={() => setEditor({ visitId: review.visit_request_id, review })}
            >
              Edit your review
            </button>
          )}
        </div>
      ))}

      {/* Summary + List OR Empty state */}
      {!query.isLoading && !failed && summary && summary.review_count > 0 && (
        <>
          {/* 3-column summary panel */}
          <div className="mt-5 grid grid-cols-1 gap-5 rounded-2xl bg-[#F7F6FB] p-4 sm:p-5 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center">
            {/* Left: Average */}
            <div className="flex flex-col items-start md:items-center md:pr-5 md:border-r md:border-[#EAE7F2]">
              <p className="text-[40px] font-bold leading-none tabular-nums text-[#231E5C]">
                {summary.rating_avg !== null ? summary.rating_avg.toFixed(1) : '—'}
              </p>
              <div className="mt-2">
                <StarRow rating={summary.rating_avg ?? 0} size="md" />
              </div>
              <p className="mt-1.5 text-xs font-medium text-[#64748B]">
                Based on {summary.review_count} verified{' '}
                {summary.review_count === 1 ? 'visit' : 'visits'}
              </p>
            </div>

            {/* Center: Distribution bars */}
            <ul className="space-y-1.5" aria-label="Rating distribution">
              {(['5', '4', '3', '2', '1'] as const).map((star) => {
                const count = summary.distribution[star] ?? 0;
                const pct =
                  summary.review_count > 0 ? Math.round((count / summary.review_count) * 100) : 0;
                return (
                  <li key={star} className="flex items-center gap-2.5 text-xs">
                    <span className="inline-flex w-7 shrink-0 items-center justify-end gap-0.5 font-semibold tabular-nums text-[#475569]">
                      {star}
                      <Star className="h-3 w-3 fill-[#F59E0B] text-[#F59E0B]" aria-hidden="true" />
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#E6E2F2]">
                      <div
                        className="h-full rounded-full bg-[#5B3FF6] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-6 shrink-0 text-right font-semibold tabular-nums text-[#475569]">
                      {count}
                    </span>
                  </li>
                );
              })}
            </ul>

            {/* Right: 2×2 sub-rating pills */}
            {subRatingEntries.length > 0 && (
              <dl className="grid grid-cols-2 gap-2 md:pl-5 md:border-l md:border-[#EAE7F2]">
                {subRatingEntries.map((entry) => {
                  const Icon = entry.icon;
                  return (
                    <div
                      key={entry.key}
                      className="flex min-w-0 flex-col rounded-xl border border-[#EAE7F2] bg-white px-3 py-2"
                    >
                      <dt className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B]">
                        <Icon className="h-3 w-3 shrink-0 text-[#5B3FF6]" aria-hidden="true" />
                        {entry.label}
                      </dt>
                      <dd className="mt-0.5 inline-flex items-center gap-1 text-sm font-bold tabular-nums text-[#231E5C]">
                        <Star
                          className="h-3 w-3 fill-[#F59E0B] text-[#F59E0B]"
                          aria-hidden="true"
                        />
                        {entry.value.toFixed(1)}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            )}
          </div>

          {/* Review cards */}
          <ul className="mt-5 space-y-3.5" aria-label="Guest reviews">
            {items.map((item) => {
              const isEditingReply = replyingToId === item.id;
              return (
                <li
                  key={item.id}
                  className="rounded-2xl border border-[#EAE7F2] bg-white p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold',
                          avatarTone(item.reviewer_initials),
                        )}
                      >
                        {item.reviewer_initials}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-bold text-[#231E5C]">
                            {item.reviewer_display_name}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[11px] font-semibold text-[#047857]">
                            <BadgeCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                            Verified visit
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <StarRow rating={item.rating} />
                          <span className="text-xs text-[#64748B]">
                            {formatReviewDate(item.created_at)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {!item.is_mine && (
                        <button
                          type="button"
                          onClick={() =>
                            onReport({
                              kind: 'review',
                              reviewId: item.id,
                              label: `Review by ${item.reviewer_display_name} on ${propertyName}`,
                              returnTo,
                              openedBy: auth?.user?.id ?? null,
                            })
                          }
                          className="inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-[#64748B] transition hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                        >
                          <Flag className="h-3 w-3" aria-hidden="true" />
                          Report
                        </button>
                      )}
                    </div>
                  </div>

                  {item.comment && (
                    <p className="mt-3 text-sm leading-relaxed min-w-0 [overflow-wrap:anywhere] whitespace-pre-line text-[#334155]">
                      {item.comment}
                    </p>
                  )}

                  {/* Owner reply box */}
                  {item.owner_reply && !isEditingReply && (
                    <div className="mt-3.5 ml-3 rounded-xl border border-[#EAE7F2] bg-[#F7F6FB] p-3.5 sm:ml-6">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#231E5C]">
                          <Reply className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
                          Owner reply
                        </span>
                        <div className="flex items-center gap-2">
                          {item.owner_replied_at && (
                            <span className="text-[11px] text-[#64748B]">
                              {formatReviewDate(item.owner_replied_at)}
                            </span>
                          )}
                          {viewerState?.is_owner && (
                            <button
                              type="button"
                              onClick={() => setReplyingToId(item.id)}
                              className="text-[11px] font-semibold text-[#5B3FF6] hover:underline"
                            >
                              Edit reply
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="mt-1.5 text-sm leading-relaxed min-w-0 [overflow-wrap:anywhere] whitespace-pre-line text-[#475569]">
                        {item.owner_reply}
                      </p>
                    </div>
                  )}

                  {/* Owner reply action when no reply exists yet */}
                  {viewerState?.is_owner && !item.owner_reply && !isEditingReply && (
                    <div className="mt-3">
                      <button
                        type="button"
                        onClick={() => setReplyingToId(item.id)}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-[#EFEBFD] px-3 text-xs font-semibold text-[#5B3FF6] transition hover:bg-[#E4DCFB]"
                      >
                        <Reply className="h-3.5 w-3.5" aria-hidden="true" />
                        Reply
                      </button>
                    </div>
                  )}

                  {isEditingReply && viewerState?.is_owner && (
                    <OwnerReplyEditor
                      review={item}
                      queryKeysToInvalidate={keysToInvalidate}
                      onDone={() => setReplyingToId(null)}
                    />
                  )}
                </li>
              );
            })}
          </ul>

          {query.isFetchNextPageError && (
            <p role="alert">Couldn’t load more reviews. Please try again.</p>
          )}
          {query.hasNextPage && (
            <div className="mt-4">
              <button
                type="button"
                disabled={query.isFetching}
                onClick={() => void query.fetchNextPage()}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[#EAE7F2] bg-white px-4 text-sm font-semibold text-[#231E5C] transition hover:border-[#C4B5FD] hover:text-[#5B3FF6]"
              >
                {query.isFetchingNextPage ? 'Loading…' : 'Show more reviews'}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </>
      )}

      {/* Zero-review empty state */}
      {!query.isLoading && !failed && (!summary || summary.review_count === 0) && (
        <div className="mt-5 flex flex-col items-center rounded-2xl border border-dashed border-[#D8D2EC] bg-[#F7F6FB] px-5 py-8 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EFEBFD] text-[#5B3FF6]">
            <MessageSquareText className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="mt-3 text-sm font-semibold text-[#231E5C]">
            No reviews yet — visited this stay? Share your experience.
          </p>
        </div>
      )}

      {/* Eligibility banner (hidden when already eligible, already reviewed, or owner) */}
      {showEligibilityBanner && (
        <div className="mt-5 flex items-start gap-2.5 rounded-2xl bg-[#EFEBFD] px-4 py-3 text-sm text-[#4338CA]">
          <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#5B3FF6]" aria-hidden="true" />
          <p className="max-w-none leading-relaxed">
            Visited <strong className="font-semibold text-[#231E5C]">{propertyName}</strong>? After
            you confirm a completed visit, you can share a rating.
          </p>
        </div>
      )}

      {editor && (
        <ReviewModal
          propertySlug={propertySlug}
          propertyName={propertyName}
          existingReview={editor.review}
          visitId={editor.visitId}
          queryKeysToInvalidate={keysToInvalidate}
          onClose={() => setEditor(null)}
        />
      )}
    </section>
  );
}
