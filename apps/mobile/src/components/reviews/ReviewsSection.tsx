import { useEffect, useRef, useState, type Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { CalendarCheck, Flag, MessageSquareText, Star } from 'lucide-react-native';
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
import { StyledPressable } from '../styled-pressable';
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
      <SectionHeading
        ref={headingRef}
        icon={Star}
        iconBg={t.colors.warningBg}
        iconColor={t.colors.amber}
      >
        Reviews
      </SectionHeading>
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
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconWell}>
                <MessageSquareText size={18} color={t.colors.violetPressed} accessible={false} />
              </View>
              <View style={styles.emptyTextWrap}>
                <Text style={styles.emptyTitle}>No reviews yet.</Text>
                <Text style={styles.emptySubtitle}>
                  Verified student reviews will appear here after visits are completed.
                </Text>
              </View>
            </View>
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
                <StyledPressable
                  accessibilityRole="button"
                  accessibilityLabel="Edit or delete your review"
                  onPress={() => onWrite({ slug, propertyName, visits: [], review })}
                  style={styles.softPill}
                  pressedStyle={styles.softPillPressed}
                >
                  <Text style={styles.softPillText}>Edit or delete</Text>
                </StyledPressable>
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
                    <StyledPressable
                      accessibilityRole="button"
                      accessibilityLabel={`${item.owner_reply ? 'Edit your reply' : 'Reply'} to the review by ${item.reviewer_display_name}`}
                      onPress={() => onReply({ slug, review: item })}
                      style={styles.softPill}
                      pressedStyle={styles.softPillPressed}
                    >
                      <Text style={styles.softPillText}>
                        {item.owner_reply ? 'Edit reply' : 'Reply'}
                      </Text>
                    </StyledPressable>
                  ) : null}
                  {item.is_mine ? null : (
                    <StyledPressable
                      accessibilityRole="button"
                      accessibilityLabel={`Report the review by ${item.reviewer_display_name}`}
                      onPress={() => report(item)}
                      style={styles.reportPill}
                      pressedStyle={styles.reportPillPressed}
                    >
                      <Flag size={12} color={t.colors.error} accessible={false} />
                      <Text style={styles.reportPillText}>Report</Text>
                    </StyledPressable>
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
            <StyledPressable
              accessibilityRole="button"
              accessibilityLabel="Show more reviews"
              accessibilityState={{ busy: query.isFetchingNextPage, disabled: query.isFetching }}
              disabled={query.isFetching}
              onPress={() => void query.fetchNextPage()}
              style={styles.softPillFull}
              pressedStyle={styles.softPillPressed}
            >
              <Text style={styles.softPillText}>
                {query.isFetchingNextPage ? 'Loading…' : 'Show more reviews'}
              </Text>
            </StyledPressable>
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
      <View style={styles.promptCard}>
        <Text style={styles.promptText}>Visited this stay? Sign in to write a review.</Text>
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel="Sign in to review"
          onPress={onSignIn}
          style={styles.softPillFull}
          pressedStyle={styles.softPillPressed}
        >
          <Text style={styles.softPillText}>Sign in to review</Text>
        </StyledPressable>
      </View>
    );
  if (viewer.can_review && viewer.eligible_visits.length > 0)
    return (
      <StyledPressable
        accessibilityRole="button"
        accessibilityLabel="Write a review"
        onPress={onWrite}
        style={styles.primaryPill}
        pressedStyle={styles.primaryPillPressed}
      >
        <Star size={16} color={t.colors.surface} accessible={false} />
        <Text style={styles.primaryPillText}>Write a review</Text>
      </StyledPressable>
    );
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
      <View style={styles.promptCard}>
        <Text style={styles.promptText}>Verify your email before you write a review.</Text>
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel="Verify my email"
          onPress={openVisits}
          style={styles.softPillFull}
          pressedStyle={styles.softPillPressed}
        >
          <Text style={styles.softPillText}>Verify my email</Text>
        </StyledPressable>
      </View>
    );
  if (viewer.ineligible_reason === 'no_completed_visit')
    return (
      <View style={styles.promptCard}>
        <View style={styles.promptRow}>
          <CalendarCheck size={16} color={t.colors.violetPressed} accessible={false} />
          <Text style={styles.promptText}>
            You can review this stay after you visit it. Once you’ve been there, tap “I visited” on
            your visit.
          </Text>
        </View>
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel="View my visits"
          onPress={openVisits}
          style={styles.softPillFull}
          pressedStyle={styles.softPillPressed}
        >
          <Text style={styles.softPillText}>View my visits</Text>
        </StyledPressable>
      </View>
    );
  return null;
}

const styles = StyleSheet.create({
  group: { gap: t.spacing.sm },
  small: { fontFamily: t.fonts.body, fontSize: 13, lineHeight: 18, color: t.colors.slate },
  emptyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#f8f7fd',
    borderWidth: 1,
    borderColor: '#ebe8f5',
  },
  emptyIconWell: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTextWrap: { flex: 1, gap: 1 },
  emptyTitle: { fontFamily: t.fonts.bold, fontSize: 14.5, lineHeight: 19, color: t.colors.navy },
  emptySubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    lineHeight: 17,
    color: t.colors.slate,
  },
  promptCard: {
    gap: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: '#f5f3ff',
    borderWidth: 1,
    borderColor: '#e2dbfb',
  },
  promptRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  promptText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.navy,
  },
  primaryPill: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 18,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.violet,
  },
  primaryPillPressed: { backgroundColor: t.colors.violetPressed },
  primaryPillText: { fontFamily: t.fonts.bold, fontSize: 14.5, color: t.colors.surface },
  softPill: {
    minHeight: 38,
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.lavender,
  },
  softPillFull: {
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: '#d9d2f7',
  },
  softPillPressed: { backgroundColor: '#ebe6fc' },
  softPillText: { fontFamily: t.fonts.bold, fontSize: 13.5, color: t.colors.violetPressed },
  reportPill: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
  },
  reportPillPressed: { backgroundColor: t.colors.errorBg },
  reportPillText: { fontFamily: t.fonts.bold, fontSize: 12.5, color: t.colors.errorText },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 2 },
  summary: {
    gap: 8,
    padding: 13,
    borderRadius: 14,
    backgroundColor: '#fafafe',
    borderWidth: 1,
    borderColor: '#eae8f3',
  },
  averageRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
  },
  average: {
    fontFamily: t.fonts.bold,
    fontSize: 32,
    lineHeight: 38,
    color: t.colors.navy,
    fontVariant: ['tabular-nums'],
  },
  averageText: { flexShrink: 1, gap: 2 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  barLabel: {
    minWidth: 20,
    textAlign: 'center',
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    lineHeight: 17,
    color: t.colors.navy,
  },
  track: {
    flex: 1,
    height: 7,
    borderRadius: 3.5,
    overflow: 'hidden',
    backgroundColor: '#ebe8f5',
  },
  fill: { height: '100%', borderRadius: 3.5, backgroundColor: t.colors.amber },
  averages: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  subAverage: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: t.radius.full,
    overflow: 'hidden',
    backgroundColor: t.colors.lavender,
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.violetPressed,
  },
});
