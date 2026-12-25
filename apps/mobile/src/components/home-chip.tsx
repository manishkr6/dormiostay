import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { tokens as t } from '../theme';

export interface HomeChipProps {
  label: string;
  accessibilityLabel: string;
  selected: boolean;
  icon?: LucideIcon;
  onPress: () => void;
}

/** Pressed feedback uses state and plain styles: NativeWind drops function-style Pressable styles. */
export function HomeChip({
  label,
  accessibilityLabel,
  selected,
  icon: Icon,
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
      style={[styles.chip, selected ? styles.selected : null, pressed ? { opacity: 0.7 } : null]}
    >
      {Icon && (
        <Icon size={15} color={selected ? t.colors.surface : t.colors.violet} accessible={false} />
      )}
      <Text style={[styles.label, selected ? { color: t.colors.surface } : null]}>{label}</Text>
    </Pressable>
  );
}

/** Horizontal chip rows: the padding keeps each chip's touch target inside the scroller. */
export const chipRow = { gap: 8, paddingHorizontal: 20, paddingVertical: 5 } as const;

const styles = StyleSheet.create({
  chip: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  selected: { backgroundColor: t.colors.navy, borderColor: t.colors.navy },
  label: { fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.navy },
});
