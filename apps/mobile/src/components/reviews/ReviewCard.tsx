import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatReviewDate, type ReviewItem } from '../../lib/reviews-api';
import { tokens as t } from '../../theme';
import { Badge } from '../ui';
import { StarRow } from './StarRating';

/** One review with the owner's reply. `children` are the actions of whoever is looking at it. */
export function ReviewCard({
  review,
  own = false,
  children,
}: {
  review: ReviewItem;
  own?: boolean;
  children?: ReactNode;
}) {
  return (
    <View style={[styles.card, own && styles.own]} testID={own ? 'own-review' : 'review-card'}>
      <View style={styles.header}>
        <View
          style={styles.avatar}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Text style={styles.initials} maxFontSizeMultiplier={1.3}>
            {review.reviewer_initials}
          </Text>
        </View>
        <View style={styles.who}>
          <Text style={styles.name}>{own ? 'Your review' : review.reviewer_display_name}</Text>
          <View style={styles.meta}>
            <StarRow rating={review.rating} />
            <Text style={styles.small}>{formatReviewDate(review.created_at)}</Text>
          </View>
        </View>
      </View>
      {review.verified_visit ? (
        <View style={styles.badge}>
          <Badge label="Verified visit" tone="success" />
        </View>
      ) : null}
      {review.comment ? <Text style={styles.body}>{review.comment}</Text> : null}
      {review.owner_reply ? (
        <View style={styles.reply}>
          <Text style={styles.name}>Owner’s reply</Text>
          <Text style={styles.body}>{review.owner_reply}</Text>
          {review.owner_replied_at ? (
            <Text style={styles.small}>{formatReviewDate(review.owner_replied_at)}</Text>
          ) : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: t.spacing.sm,
    padding: t.spacing.md,
    borderRadius: t.radius.control,
    borderWidth: 1,
    borderColor: t.colors.border,
    backgroundColor: t.colors.ivory,
  },
  own: { borderColor: t.colors.violet },
  header: { flexDirection: 'row', alignItems: 'center', gap: t.spacing.md },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: t.radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.lavender,
  },
  initials: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.indigo },
  who: { flex: 1, gap: 2 },
  name: { fontFamily: t.fonts.bold, fontSize: 15, lineHeight: 22, color: t.colors.indigo },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.spacing.sm },
  badge: { alignItems: 'flex-start' },
  small: { fontFamily: t.fonts.body, fontSize: 14, lineHeight: 20, color: t.colors.slate },
  body: { fontFamily: t.fonts.body, fontSize: 16, lineHeight: 24, color: t.colors.charcoal },
  reply: {
    gap: t.spacing.xs,
    padding: t.spacing.md,
    borderLeftWidth: 3,
    borderLeftColor: t.colors.violet,
    borderRadius: t.radius.small,
    backgroundColor: t.colors.surface,
  },
});
