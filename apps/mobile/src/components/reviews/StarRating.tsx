import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Star } from 'lucide-react-native';
import { tokens as t } from '../../theme';

const STARS = [1, 2, 3, 4, 5] as const;

/** Read-only stars, announced as one sentence. */
export function StarRow({ rating, size = 16 }: { rating: number; size?: number }) {
  const filled = Math.round(rating);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${rating} out of 5 stars`}
      style={styles.row}
    >
      {STARS.map((star) => (
        <StarIcon key={star} filled={star <= filled} size={size} />
      ))}
    </View>
  );
}

export function StarIcon({ filled, size }: { filled: boolean; size: number }) {
  return (
    <Star
      size={size}
      color={filled ? t.colors.amber : t.colors.borderStrong}
      fill={filled ? t.colors.amber : 'transparent'}
      accessible={false}
    />
  );
}

/** Five radio buttons in the form of stars. An optional rating can be cleared again. */
export function StarInput({
  label,
  value,
  onChange,
  disabled = false,
  optional = false,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  disabled?: boolean;
  optional?: boolean;
}) {
  return (
    <View style={styles.input}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>{label}</Text>
        {optional && value !== null ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Clear ${label} rating`}
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={() => onChange(null)}
            style={styles.clear}
          >
            <Text style={styles.clearText}>Clear</Text>
          </Pressable>
        ) : null}
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.stars}>
        {STARS.map((star) => (
          <Pressable
            key={star}
            accessibilityRole="radio"
            accessibilityLabel={`${label}: ${star} ${star === 1 ? 'star' : 'stars'}`}
            accessibilityState={{ checked: value === star, disabled }}
            disabled={disabled}
            onPress={() => onChange(star)}
            style={styles.star}
          >
            <StarIcon filled={value !== null && star <= value} size={30} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 2 },
  input: { gap: t.spacing.xs },
  labelRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing.sm,
  },
  label: {
    flexShrink: 1,
    fontFamily: t.fonts.bold,
    fontSize: 16,
    lineHeight: 24,
    color: t.colors.indigo,
  },
  clear: { minHeight: t.target, minWidth: t.target, justifyContent: 'center' },
  clearText: { fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.violetPressed },
  stars: { flexDirection: 'row', flexWrap: 'wrap', marginLeft: -t.spacing.sm },
  star: {
    width: t.target,
    height: t.target,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
