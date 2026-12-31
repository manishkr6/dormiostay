import { useEffect, useRef, useState, type Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { usePropertyReviews } from '../../hooks/use-property-reviews';
import {
  describeReviewsFailure,
  SUB_RATINGS,
  type ReviewItem,
  type ReviewsPage,
} from '../../lib/reviews-api';
import { useAuth } from '../../providers/auth-context';
import { tokens as t } from '../../theme';
import { Section, SectionHeading } from '../property-detail/property-detail-sections';
import type { ReportTarget } from '../reports/ReportSheet';
import { Button, Skeleton } from '../ui';
import { InlineNotice } from '../visits/VisitStatusBadge';
import type { ReplyTarget } from './OwnerReplySheet';
import { ReviewCard } from './ReviewCard';
import type { ReviewTarget } from './ReviewSheet';
import { StarRow } from './StarRating';

/** What was just saved. `replyTo` is the review whose reply it was, or null for one's own review. */
export type SavedNotice = { message: string; replyTo: string | null };

/** Verified-visit reviews of a listing, and what the current person may do with them (T-39). */
export function ReviewsSection({
  slug,
  propertyName,
  viewerKey,
  headingRef,
  onSettled,
  saved,
  onWrite,
  onReply,
  onReport,
  onSignIn,
}: {
  slug: string;
  propertyName: string;
  viewerKey: string;
  headingRef?: Ref<Text>;
  /** Whether an answer, or a failure, is on screen. False again when they have to be reloaded. */
  onSettled: (settled: boolean) => void;
  saved: SavedNotice | null;
  onWrite: (target: ReviewTarget) => void;
  onReply: (target: ReplyTarget) => void;
  onReport: (target: ReportTarget) => void;
  onSignIn: () => void;
}) {
  const auth = useAuth();
  const reviews = usePropertyReviews(slug, viewerKey);
  const { query, summary, viewer, mine, items } = reviews;

  const settled = !query.isPending;
  const latestSettled = useRef(onSettled);
  useEffect(() => {
    latestSettled.current = onSettled;
  }, [onSettled]);
  useEffect(() => {
    latestSettled.current(settled);
    // Signing in reloads the whole listing, so the section can go away again.
    return () => latestSettled.current(false);
  }, [settled]);

  const failedMore = query.isFetchNextPageError;
  const report = (item: ReviewItem) =>
    onReport({
      kind: 'review',
      reviewId: item.id,
      label: `Review by ${item.reviewer_display_name} of ${propertyName}`,
    });

  return (
    <Section testID="property-reviews">
      <SectionHeading ref={headingRef}>Reviews</SectionHeading>
      <Text style={styles.small}>Only students who confirmed their visit can review a stay.</Text>

      {!settled ? (
        <View accessible accessibilityLabel="Loading reviews" accessibilityLiveRegion="polite">
          <Skeleton />
        </View>
      ) : null}
      {query.isError && !failedMore ? (
        <View style={styles.group}>
          <InlineNotice tone="error" message={describeReviewsFailure(query.error)} />
          <Button
            label="Load reviews again"
            variant="secondary"
            loading={query.isFetching}
            onPress={() => void query.refetch()}
          />
        </View>
      ) : null}

      {summary && viewer ? (
        <>
          {summary.review_count > 0 ? (
            <Summary summary={summary} />
          ) : (
            <Text style={styles.body}>No reviews yet.</Text>
          )}

          {reviews.unrecognised ? (
            <SessionNotice
              onCheck={async () => {
                await auth.refreshSession();
                await query.refetch();
              }}
            />
          ) : (
            <ViewerPrompt
              viewer={viewer}
              guest={auth.user === null}
              ownerNotApproved={reviews.ownerNotApproved}
              ownerUnverified={auth.user?.role === 'owner' && !auth.user.email_verified}
              onSignIn={onSignIn}
              onWrite={() =>
                onWrite({ slug, propertyName, visits: viewer.eligible_visits, review: null })
              }
            />
          )}

          {mine.map((review) => (
            <ReviewCard key={review.id} review={review} own>
              {review.status === 'hidden' ? (
                <InlineNotice
                  tone="warning"
                  message={`Our team hid this review, so only you and our team can see it. It can’t be changed or deleted.${
                    review.moderation_reason ? ` Reason: ${review.moderation_reason}` : ''
                  }`}
                />
              ) : (
                <Button
                  label="Edit or delete"
                  accessibilityLabel="Edit or delete your review"
                  variant="secondary"
                  onPress={() => onWrite({ slug, propertyName, visits: [], review })}
                />
              )}
            </ReviewCard>
          ))}

          {saved && saved.replyTo === null ? (
            <InlineNotice tone="success" message={saved.message} />
          ) : null}

          {items.map((item) => {
            const canReply =
              viewer.is_owner && !reviews.ownerNotApproved && auth.user?.role === 'owner';
            return (
              <ReviewCard key={item.id} review={item}>
                <View style={styles.actions}>
                  {canReply ? (
                    <Button
                      label={item.owner_reply ? 'Edit reply' : 'Reply'}
                      accessibilityLabel={`${item.owner_reply ? 'Edit your reply' : 'Reply'} to the review by ${item.reviewer_display_name}`}
                      variant="secondary"
                      onPress={() => onReply({ slug, review: item })}
                    />
                  ) : null}
                  {item.is_mine ? null : (
                    <Button
                      label="Report"
                      accessibilityLabel={`Report the review by ${item.reviewer_display_name}`}
                      variant="ghost"
                      onPress={() => report(item)}
                    />
                  )}
                </View>
                {saved?.replyTo === item.id ? (
                  <InlineNotice tone="success" message={saved.message} />
                ) : null}
              </ReviewCard>
            );
          })}

          {failedMore ? (
            <InlineNotice tone="error" message="More reviews couldn’t load. Try again." />
          ) : null}
          {query.hasNextPage ? (
            <Button
              label="Show more reviews"
              variant="secondary"
              loading={query.isFetchingNextPage}
              disabled={query.isFetching}
              onPress={() => void query.fetchNextPage()}
            />
          ) : null}
        </>
      ) : null}
    </Section>
  );
}

function Summary({ summary }: { summary: ReviewsPage['summary'] }) {
  const { review_count: total, rating_avg: avg, distribution } = summary;
  const averages = SUB_RATINGS.flatMap(({ key, label }) => {
    const value = summary.sub_rating_avgs[key];
    return value === null ? [] : [{ label, value }];
  });
  return (
    <View style={styles.summary} testID="reviews-summary">
      <View style={styles.averageRow}>
        {avg === null ? null : <Text style={styles.average}>{avg.toFixed(1)}</Text>}
        <View style={styles.averageText}>
          {avg === null ? null : <StarRow rating={Number(avg.toFixed(1))} size={18} />}
          <Text style={styles.small}>
            {total === 1 ? '1 review' : `${total} reviews`} from verified visits
          </Text>
        </View>
      </View>
      {(['5', '4', '3', '2', '1'] as const).map((star) => (
        <View
          key={star}
          accessible
          accessibilityLabel={`${star} ${star === '1' ? 'star' : 'stars'}: ${distribution[star]}`}
          style={styles.barRow}
        >
          <Text style={styles.barLabel}>{star}</Text>
          <View style={styles.track}>
            <View
              style={[
                styles.fill,
                { width: `${Math.min(100, Math.round((distribution[star] / total) * 100))}%` },
              ]}
            />
          </View>
          <Text style={styles.barLabel}>{distribution[star]}</Text>
        </View>
      ))}
      {averages.length > 0 ? (
        <View style={styles.averages}>
          {averages.map(({ label, value }) => (
            <Text key={label} style={styles.subAverage}>
              {label} {value.toFixed(1)}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Never says "you can't review": the API answered as if nobody were signed in. */
function SessionNotice({ onCheck }: { onCheck: () => Promise<void> }) {
  const [checking, setChecking] = useState(false);
  return (
    <View style={styles.group}>
      <InlineNotice
        tone="warning"
        message="We couldn’t confirm that you’re signed in, so your own reviews and options may be missing here."
      />
      <Button
        label="Check my sign-in"
        variant="secondary"
        loading={checking}
        disabled={checking}
        onPress={() => {
          setChecking(true);
          void onCheck()
            .catch(() => undefined)
            .finally(() => setChecking(false));
        }}
      />
    </View>
  );
}

function ViewerPrompt({
  viewer,
  guest,
  ownerNotApproved,
  ownerUnverified,
  onSignIn,
  onWrite,
}: {
  viewer: ReviewsPage['viewer_state'];
  guest: boolean;
  ownerNotApproved: boolean;
  ownerUnverified: boolean;
  onSignIn: () => void;
  onWrite: () => void;
}) {
  const router = useRouter();
  const openVisits = () => router.push('/tenant/visits' as Href);
  if (guest)
    return (
      <View style={styles.group}>
        <Text style={styles.body}>Visited this stay? Sign in to write a review.</Text>
        <Button label="Sign in to review" variant="secondary" onPress={onSignIn} />
      </View>
    );
  if (viewer.can_review && viewer.eligible_visits.length > 0)
    return <Button label="Write a review" onPress={onWrite} />;
  if (viewer.is_owner) {
    const message = ownerNotApproved
      ? 'You can reply to reviews once your owner application is approved.'
      : ownerUnverified
        ? 'Verify your email to reply to reviews.'
        : 'This is your listing. You can post one public reply to each review.';
    return <InlineNotice tone="info" message={message} />;
  }
  if (viewer.ineligible_reason === 'email_unverified')
    return (
      <View style={styles.group}>
        <InlineNotice tone="info" message="Verify your email before you write a review." />
        <Button label="Verify my email" variant="secondary" onPress={openVisits} />
      </View>
    );
  if (viewer.ineligible_reason === 'no_completed_visit')
    return (
      <View style={styles.group}>
        <InlineNotice
          tone="info"
          message="You can review this stay after you visit it. Once you’ve been there, tap “I visited” on your visit."
        />
        <Button label="View my visits" variant="secondary" onPress={openVisits} />
      </View>
    );
  return null;
}

const styles = StyleSheet.create({
  group: { gap: t.spacing.sm },
  small: { fontFamily: t.fonts.body, fontSize: 14, lineHeight: 20, color: t.colors.slate },
  body: { fontFamily: t.fonts.body, fontSize: 16, lineHeight: 24, color: t.colors.charcoal },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm },
  summary: { gap: t.spacing.sm },
  averageRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: t.spacing.md,
  },
  average: { fontFamily: t.fonts.bold, fontSize: 36, lineHeight: 44, color: t.colors.charcoal },
  averageText: { flexShrink: 1, gap: 2 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm },
  barLabel: {
    minWidth: 24,
    textAlign: 'center',
    fontFamily: t.fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.charcoal,
  },
  track: {
    flex: 1,
    height: 8,
    borderRadius: t.radius.full,
    overflow: 'hidden',
    backgroundColor: t.colors.surfaceMuted,
  },
  fill: { height: '100%', borderRadius: t.radius.full, backgroundColor: t.colors.amber },
  averages: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm },
  subAverage: {
    paddingHorizontal: t.spacing.md,
    paddingVertical: t.spacing.xs,
    borderRadius: t.radius.full,
    overflow: 'hidden',
    backgroundColor: t.colors.lavender,
    fontFamily: t.fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.indigo,
  },
});
