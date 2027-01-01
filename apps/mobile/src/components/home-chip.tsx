import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { tokens as t } from '../theme';

export interface HomeChipProps {
  label: string;
  accessibilityLabel: string;
  selected: boolean;
  icon?: LucideIcon;
  /** Selected fill & border accent (defaults to Royal Violet to match Explore controls). */
  accentColor?: string;
  /** Small semantic dot shown while unselected (e.g. Girls rose, Boys blue). */
  dotColor?: string;
  onPress: () => void;
}

/** Pressed feedback uses state and plain styles: NativeWind drops function-style Pressable styles. */
export function HomeChip({
  label,
  accessibilityLabel,
  selected,
  icon: Icon,
  accentColor = t.colors.violet,
  dotColor,
  onPress,
}: HomeChipProps) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      hitSlop={{ top: 5, bottom: 5 }} // 38 dp chip, 48 dp touch target
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[
        styles.chip,
        selected ? { backgroundColor: accentColor, borderColor: accentColor } : null,
        pressed ? { opacity: 0.78 } : null,
      ]}
    >
      {Icon ? (
        <Icon size={15} color={selected ? t.colors.surface : accentColor} accessible={false} />
      ) : dotColor && !selected ? (
        <View style={[styles.dot, { backgroundColor: dotColor }]} accessible={false} />
      ) : null}
      <Text style={[styles.label, selected ? styles.labelSelected : null]}>{label}</Text>
    </Pressable>
  );
}

/** Horizontal chip rows: the padding keeps each chip's touch target inside the scroller. */
export const chipRow = { gap: 8, paddingHorizontal: 16, paddingVertical: 5 } as const;

const styles = StyleSheet.create({
  chip: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 15,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#e4e2ef',
    backgroundColor: t.colors.surface,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  label: { fontFamily: t.fonts.bold, fontSize: 13.5, color: t.colors.navy },
  labelSelected: { color: t.colors.surface },
});
