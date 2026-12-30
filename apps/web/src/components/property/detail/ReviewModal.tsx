import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, Star, Trash2, X } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { ApiError } from '../../../lib/api-client';
import {
  containsPhoneNumber,
  createReview,
  deleteReview,
  REVIEW_TEXT_MAX,
  updateReview,
  type ReviewItem,
} from '../../../lib/reviews-api';
import { useMediaQuery } from '../../../lib/use-media-query';
import { cn } from '../../../lib/utils';
import { Button } from '../../ui/button';

const SUB_RATINGS = [
  { key: 'cleanliness_rating', label: 'Cleanliness' },
  { key: 'food_rating', label: 'Food' },
  { key: 'wifi_power_rating', label: 'Wi-Fi & Power' },
  { key: 'safety_rating', label: 'Safety' },
] as const;

type SubRatingKey = (typeof SUB_RATINGS)[number]['key'];

function StarSelector({
  label,
  value,
  onChange,
  size = 'lg',
  required = false,
  optional = false,
}: {
  label: string;
  value: number | null;
  onChange: (next: number | null) => void;
  size?: 'lg' | 'sm';
  required?: boolean;
  optional?: boolean;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const shown = hovered ?? value ?? 0;

  return (
    <div className={cn(size === 'lg' ? 'space-y-2' : 'space-y-1.5')}>
      <div className="flex items-center justify-between gap-2">
        <span className={cn('font-semibold text-[#231E5C]', size === 'lg' ? 'text-sm' : 'text-xs')}>
          {label}
          {required && <span className="ml-0.5 text-[#E11D48]">*</span>}
        </span>
        {optional && value !== null && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="text-[11px] font-medium text-[#64748B] hover:text-[#231E5C]"
          >
            Clear
          </button>
        )}
      </div>
      <div
        role="radiogroup"
        aria-label={label}
        className="flex items-center gap-1"
        onMouseLeave={() => setHovered(null)}
      >
        {[1, 2, 3, 4, 5].map((star) => {
          const active = star <= shown;
          return (
            <button
              key={star}
              type="button"
              role="radio"
              tabIndex={star === (value ?? 1) ? 0 : -1}
              onKeyDown={(event) => {
                const step = ['ArrowRight', 'ArrowDown'].includes(event.key)
                  ? 1
                  : ['ArrowLeft', 'ArrowUp'].includes(event.key)
                    ? -1
                    : 0;
                if (!step) return;
                event.preventDefault();
                const next = ((star - 1 + step + 5) % 5) + 1;
                setHovered(null);
                onChange(next);
                event.currentTarget.parentElement
                  ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
                  [next - 1]?.focus();
              }}
              aria-checked={value === star}
              aria-label={`${label}: ${star} star${star === 1 ? '' : 's'}`}
              onMouseEnter={() => setHovered(star)}
              onClick={() => onChange(star)}
              className={cn(
                'inline-flex items-center justify-center rounded-xl transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                size === 'lg' ? 'h-10 w-10 hover:bg-[#FFFBEB]' : 'h-8 w-8 hover:bg-[#FFFBEB]',
              )}
            >
              <Star
                className={cn(
                  size === 'lg' ? 'h-6 w-6' : 'h-[18px] w-[18px]',
                  active ? 'fill-[#F59E0B] text-[#F59E0B]' : 'fill-transparent text-[#CBD5E1]',
                )}
                aria-hidden="true"
              />
            </button>
          );
        })}
        {size === 'lg' && value !== null && (
          <span className="ml-2 text-sm font-semibold tabular-nums text-[#231E5C]">{value}.0</span>
        )}
      </div>
    </div>
  );
}

export function ReviewModal({
  propertySlug,
  propertyName,
  existingReview,
  visitId,
  queryKeysToInvalidate,
  onClose,
}: {
  propertySlug: string;
  propertyName: string;
  existingReview: ReviewItem | null;
  visitId: string;
  queryKeysToInvalidate: readonly (readonly unknown[])[];
  onClose: () => void;
}) {
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const queryClient = useQueryClient();
  const formId = useId();
  const commentId = useId();

  const [rating, setRating] = useState<number | null>(existingReview?.rating ?? null);
  const [subRatings, setSubRatings] = useState<Record<SubRatingKey, number | null>>({
    cleanliness_rating: existingReview?.cleanliness_rating ?? null,
    food_rating: existingReview?.food_rating ?? null,
    wifi_power_rating: existingReview?.wifi_power_rating ?? null,
    safety_rating: existingReview?.safety_rating ?? null,
  });
  const [comment, setComment] = useState(existingReview?.comment ?? '');
  const [showErrors, setShowErrors] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const invalidate = async () => {
    await Promise.all(
      queryKeysToInvalidate.map((key) => queryClient.invalidateQueries({ queryKey: [...key] })),
    );
  };

  const save = useMutation({
    mutationFn: async () => {
      const cleaned = comment.trim();
      const body = {
        rating: rating!,
        cleanliness_rating: subRatings.cleanliness_rating,
        food_rating: subRatings.food_rating,
        wifi_power_rating: subRatings.wifi_power_rating,
        safety_rating: subRatings.safety_rating,
        comment: cleaned || null,
      };
      return existingReview
        ? updateReview(existingReview.id, body)
        : createReview(propertySlug, { ...body, visit_request_id: visitId });
    },
    onSuccess: async () => {
      await invalidate();
      onClose();
    },
  });

  const remove = useMutation({
    mutationFn: async () => {
      if (!existingReview) return;
      await deleteReview(existingReview.id);
    },
    onSuccess: async () => {
      await invalidate();
      onClose();
    },
  });

  const trimmed = comment.trim();
  const ratingError = rating === null ? 'Please select an overall star rating.' : null;
  const commentError =
    trimmed.length > REVIEW_TEXT_MAX
      ? `Comment must be ${REVIEW_TEXT_MAX} characters or fewer.`
      : containsPhoneNumber(trimmed)
        ? 'Please do not include phone numbers in your review.'
        : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setShowErrors(true);
    if (confirmingDelete || ratingError || commentError || save.isPending || remove.isPending)
      return;
    save.mutate();
  };

  const apiError = save.error ?? remove.error;
  const apiMessage =
    apiError instanceof ApiError
      ? apiError.message
      : apiError
        ? 'Something went wrong. Please try again.'
        : null;

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending && !remove.isPending) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/45 backdrop-blur-[2px]" />
        <Dialog.Content
          className={cn(
            'fixed z-50 flex max-h-[92dvh] w-full flex-col overflow-hidden border border-[#EAE7F2] bg-white shadow-[0_24px_64px_-16px_rgba(35,30,92,0.32)] focus:outline-none',
            isDesktop
              ? 'top-1/2 left-1/2 max-w-[540px] -translate-x-1/2 -translate-y-1/2 rounded-3xl'
              : 'right-0 bottom-0 left-0 rounded-t-3xl border-b-0',
          )}
        >
          {!isDesktop && (
            <div className="flex justify-center pt-2.5 pb-1" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-[#CBD5E1]" />
            </div>
          )}
          <header className="flex items-start gap-3 border-b border-[#F1EEF8] px-5 py-4 sm:px-6">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FFFBEB] text-[#D97706] ring-1 ring-inset ring-[#FDE68A]">
              <Star
                className="h-[18px] w-[18px] fill-[#F59E0B] text-[#F59E0B]"
                aria-hidden="true"
              />
            </span>
            <div className="min-w-0 flex-1 pr-2">
              <Dialog.Title className="font-heading text-[18px]! font-bold! leading-snug! text-[#231E5C]">
                {existingReview ? 'Edit your review' : 'Write a review'}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 truncate text-xs font-medium text-[#64748B]">
                {propertyName}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close review dialog"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#EAE7F2] bg-white text-[#64748B] transition hover:border-[#CBD5E1] hover:bg-[#F7F6FB] hover:text-[#231E5C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </header>

          <form
            id={formId}
            noValidate
            onSubmit={submit}
            className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6"
          >
            {apiMessage && (
              <p
                role="alert"
                className="rounded-2xl border border-[#FECDD3] bg-[#FFF1F2] px-3.5 py-2.5 text-sm text-[#BE123C]"
              >
                {apiMessage}
              </p>
            )}

            <div className="rounded-2xl border border-[#EAE7F2] bg-[#FAF9FE] p-4">
              <StarSelector
                label="Overall rating"
                value={rating}
                onChange={setRating}
                size="lg"
                required
              />
              {showErrors && ratingError && (
                <p role="alert" className="mt-1.5 text-xs font-medium text-[#BE123C]">
                  {ratingError}
                </p>
              )}
            </div>

            <div className="space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                Optional category ratings
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {SUB_RATINGS.map((sub) => (
                  <div
                    key={sub.key}
                    className="rounded-2xl border border-[#EAE7F2] bg-[#FCFBFD] px-3.5 py-2.5"
                  >
                    <StarSelector
                      label={sub.label}
                      value={subRatings[sub.key]}
                      onChange={(next) => setSubRatings((prev) => ({ ...prev, [sub.key]: next }))}
                      size="sm"
                      optional
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={commentId} className="block text-sm font-semibold text-[#231E5C]">
                Your experience <span className="font-normal text-[#64748B]">(optional)</span>
              </label>
              <textarea
                id={commentId}
                rows={4}
                maxLength={REVIEW_TEXT_MAX}
                value={comment}
                disabled={save.isPending || remove.isPending}
                onChange={(event) => setComment(event.target.value)}
                placeholder="Share what stood out about the rooms, cleanliness, food, or safety…"
                className="w-full rounded-xl border border-[#E6E2F5] bg-[#FCFBFD] px-3.5 py-2.5 text-sm text-[#231E5C] placeholder:text-[#94A3B8] transition focus:border-[#5B3FF6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B3FF6]/15"
              />
              <div className="flex items-center justify-between gap-2 text-xs text-[#64748B]">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
                  Please do not include phone numbers.
                </span>
                <span className="shrink-0 tabular-nums">
                  {comment.length} / {REVIEW_TEXT_MAX}
                </span>
              </div>
              {commentError && (showErrors || containsPhoneNumber(trimmed)) && (
                <p role="alert" className="text-xs font-medium text-[#BE123C]">
                  {commentError}
                </p>
              )}
            </div>

            {existingReview && confirmingDelete && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-xs text-[#9F1239]"
              >
                <span className="font-medium">Delete your review permanently from this page?</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={remove.isPending || save.isPending}
                    onClick={() => setConfirmingDelete(false)}
                    className="rounded-lg border border-[#FECDD3] bg-white px-3 py-1.5 font-semibold text-[#231E5C] hover:bg-[#F7F6FB]"
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    disabled={remove.isPending || save.isPending}
                    onClick={() => remove.mutate()}
                    className="rounded-lg bg-[#E11D48] px-3 py-1.5 font-semibold text-white hover:bg-[#BE123C] disabled:opacity-60"
                  >
                    {remove.isPending ? 'Deleting…' : 'Confirm delete'}
                  </button>
                </div>
              </div>
            )}
          </form>

          <footer className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#F1EEF8] bg-[#FCFBFD] px-5 py-3.5 pb-[max(14px,env(safe-area-inset-bottom))] sm:px-6">
            <div>
              {existingReview && !confirmingDelete && (
                <button
                  type="button"
                  disabled={save.isPending || remove.isPending}
                  onClick={() => setConfirmingDelete(true)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-[#BE123C] transition hover:bg-[#FFF1F2]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Delete review
                </button>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <Button
                variant="secondary"
                className="min-h-[42px] rounded-xl border-[#DCD8EB] bg-white px-4 text-xs font-semibold text-[#231E5C] hover:bg-[#F7F6FB]"
                disabled={save.isPending || remove.isPending}
                onClick={onClose}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                form={formId}
                loading={save.isPending}
                disabled={confirmingDelete || remove.isPending || save.isPending}
                className="min-h-[42px] rounded-xl bg-[#5B3FF6] px-5 text-xs font-semibold text-white shadow-[0_8px_20px_-8px_rgba(91,63,246,0.6)] hover:bg-[#4B31E0]"
              >
                {existingReview ? 'Save changes' : 'Submit review'}
              </Button>
            </div>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
