import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useReviewWrite, useSheetAccount } from '../../hooks/use-property-reviews';
import { isSameId } from '../../lib/response-validation';
import {
  createReviewApi,
  deleteReviewApi,
  formatVisitDate,
  listPropertyReviews,
  reviewTextError,
  sameReviewContent,
  SUB_RATINGS,
  updateReviewApi,
  viewerRecognised,
  type EligibleVisit,
  type OwnReview,
  type ReviewContent,
  type ReviewViewerState,
  type SubRatingField,
} from '../../lib/reviews-api';
import { tokens as t } from '../../theme';
import { InlineNotice } from '../visits/VisitStatusBadge';
import { DeleteAction, ReviewTextField, SheetFrame } from './SheetFrame';
import { StarInput } from './StarRating';

/** A new review for one of `visits`, or a change to `review`. */
export interface ReviewTarget {
  slug: string;
  propertyName: string;
  visits: readonly EligibleVisit[];
  review: OwnReview | null;
}
type SheetProps = {
  target: ReviewTarget | null;
  onClose: () => void;
  /** Receives what to tell the person once the sheet has closed. */
  onDone: (message: string) => void;
};

export function ReviewSheet({ target, onClose, onDone }: SheetProps) {
  const key = target ? `${target.slug}:${target.review?.id ?? 'new'}` : null;
  const account = useSheetAccount(key, 'tenant', onClose);
  if (!target || !account) return null;
  return (
    <ReviewForm
      key={account.formKey}
      target={target}
      userId={account.user.id}
      verified={account.user.email_verified}
      ready={account.ready}
      onClose={onClose}
      onDone={onDone}
    />
  );
}

const RATING_ERROR = 'Choose an overall rating.';

function ReviewForm({
  target,
  userId,
  verified,
  ready,
  onClose,
  onDone,
}: {
  target: ReviewTarget;
  userId: string;
  verified: boolean;
  ready: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { slug, review, visits } = target;
  const [visitId, setVisitId] = useState(visits[0]?.visit_request_id ?? '');
  const [rating, setRating] = useState<number | null>(review?.rating ?? null);
  const [subRatings, setSubRatings] = useState<Record<SubRatingField, number | null>>({
    cleanliness_rating: review?.cleanliness_rating ?? null,
    food_rating: review?.food_rating ?? null,
    wifi_power_rating: review?.wifi_power_rating ?? null,
    safety_rating: review?.safety_rating ?? null,
  });
  const [comment, setComment] = useState(review?.comment ?? '');
  const write = useReviewWrite({ slug, userId, kind: 'review', onDone });
  const textError = reviewTextError(comment, 'review');
  const disabled = !write.editable;

  const readOwn = async (bearer: string): Promise<ReviewViewerState> => {
    const { viewer_state } = await listPropertyReviews(slug, { limit: 1, offset: 0 }, bearer);
    // A guest's answer holds no reviews of this account, which would read as "not saved".
    if (!viewerRecognised(viewer_state)) throw new Error('The session was not recognised.');
    return viewer_state;
  };

  const submit = () => {
    if (rating === null) return write.setFailure(RATING_ERROR);
    if (textError) return write.setFailure(textError);
    const content: ReviewContent = { rating, ...subRatings, comment: comment.trim() || null };
    if (review && sameReviewContent(review, content)) return onClose();
    void write.run({
      send: (bearer) =>
        review
          ? updateReviewApi(bearer, review.id, content)
          : createReviewApi(bearer, slug, visitId, content),
      check: async (bearer) => {
        const { my_reviews } = await readOwn(bearer);
        const saved = my_reviews.find((own) =>
          review ? isSameId(own.id, review.id) : isSameId(own.visit_request_id, visitId),
        );
        if (saved?.status === 'published' && sameReviewContent(saved, content)) return 'applied';
        // Nothing for this visit yet, or the review as it was before this change.
        const unchanged = review ? saved && sameReviewContent(saved, review) : !saved;
        return unchanged && saved?.status !== 'hidden' ? 'not-applied' : 'conflict';
      },
      done: review ? 'Your review was updated.' : 'Your review was posted.',
    });
  };

  const remove = () => {
    if (!review) return;
    void write.run({
      send: (bearer) => deleteReviewApi(bearer, review.id),
      check: async (bearer) => {
        const { my_reviews } = await readOwn(bearer);
        const saved = my_reviews.find((own) => isSameId(own.id, review.id));
        if (!saved) return 'applied';
        return saved.status === 'hidden' ? 'conflict' : 'not-applied';
      },
      done: 'Your review was deleted.',
    });
  };

  // Hidden while the session is being rechecked; the text and any request in flight stay.
  if (!ready) return null;
  return (
    <SheetFrame
      title={review ? 'Edit your review' : 'Write a review'}
      subtitle={target.propertyName}
      closeLabel="Close review"
      onClose={onClose}
      phase={write.phase}
      failure={write.failure}
      onCheckAgain={() => void write.checkAgain()}
      submitLabel={review ? 'Save changes' : 'Post review'}
      onSubmit={verified ? submit : null}
    >
      {verified ? (
        <>
          {!review && visits.length > 1 ? (
            <View style={styles.card}>
              <Text style={styles.label}>Which visit is this about?</Text>
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel="Which visit is this about?"
                style={styles.visitList}
              >
                {visits.map((visit, idx) => {
                  const checked = visit.visit_request_id === visitId;
                  const label = `Visit confirmed ${formatVisitDate(visit.confirmed_at)}`;
                  return (
                    <Pressable
                      key={visit.visit_request_id}
                      accessibilityRole="radio"
                      accessibilityLabel={label}
                      accessibilityState={{ checked, disabled }}
                      disabled={disabled}
                      onPress={() => setVisitId(visit.visit_request_id)}
                      style={[
                        styles.visit,
                        idx > 0 && styles.visitDivider,
                        checked && styles.visitChecked,
                      ]}
                    >
                      <View style={[styles.radio, checked && styles.radioChecked]}>
                        {checked ? <View style={styles.radioDot} /> : null}
                      </View>
                      <Text style={[styles.visitText, checked && styles.visitTextChecked]}>
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
          <View style={styles.card}>
            <StarInput
              label="Overall rating"
              value={rating}
              disabled={disabled}
              onChange={(value) => {
                setRating(value);
                if (write.failure === RATING_ERROR) write.setFailure(null);
              }}
            />
          </View>
          <ReviewTextField
            label="Your experience (optional)"
            value={comment}
            onChange={setComment}
            editable={!disabled}
            error={textError}
          />
          <View style={styles.card}>
            <Text style={styles.small}>Rate these too, if you like.</Text>
            <View style={styles.optional}>
              {SUB_RATINGS.map(({ field, label }) => (
                <StarInput
                  key={field}
                  label={label}
                  value={subRatings[field]}
                  disabled={disabled}
                  optional
                  onChange={(value) => setSubRatings((all) => ({ ...all, [field]: value }))}
                />
              ))}
            </View>
          </View>
        </>
      ) : (
        <InlineNotice
          tone="info"
          message="Verify your email to edit your review. You can still delete it."
        />
      )}
      {review ? (
        <DeleteAction
          label="Delete review"
          question="Delete your review? The owner’s reply goes with it. You can write a new review for the same visit later."
          confirmLabel="Yes, delete my review"
          disabled={disabled}
          onConfirm={remove}
        />
      ) : null}
    </SheetFrame>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: t.colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    padding: 14,
    gap: 10,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  label: { fontFamily: t.fonts.bold, fontSize: 15.5, lineHeight: 21, color: t.colors.navy },
  small: { fontFamily: t.fonts.body, fontSize: 13, lineHeight: 18, color: t.colors.slate },
  optional: { gap: t.spacing.md },
  visitList: {
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#eae8f3',
    overflow: 'hidden',
  },
  visit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: t.target,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: t.colors.surface,
  },
  visitDivider: { borderTopWidth: 1, borderTopColor: '#f1f0f7' },
  visitChecked: { backgroundColor: '#f5f2ff' },
  visitText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 14.5,
    lineHeight: 20,
    color: t.colors.navy,
  },
  visitTextChecked: { fontFamily: t.fonts.bold, color: t.colors.violetPressed },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioChecked: { borderColor: t.colors.violet },
  radioDot: {
    width: 11,
    height: 11,
    borderRadius: 5.5,
    backgroundColor: t.colors.violet,
  },
});
