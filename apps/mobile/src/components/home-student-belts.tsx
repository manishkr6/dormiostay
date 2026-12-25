import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { MapPin } from 'lucide-react-native';
import { tokens as t } from '../theme';
import { HomeSectionHeader } from './home-section-header';

/** Areas by their catalog name, with the campus located there. No counts: none are published. */
const BELTS: readonly { area: string; campus?: string }[] = [
  { area: 'Tadong', campus: 'Sikkim Univ.' },
  { area: 'Majitar', campus: 'SMIT' },
  { area: 'Rangpo' },
  { area: 'Deorali' },
  { area: 'Sichey' },
  { area: 'Ranipool' },
  { area: 'MG Marg' },
];

function Belt({
  belt: { area, campus },
  fullWidth,
  onPress,
}: {
  belt: (typeof BELTS)[number];
  fullWidth: boolean;
  onPress: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Browse stays in ${area}${campus ? `, near ${campus}` : ''}`}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[
        styles.belt,
        { flexBasis: fullWidth ? '100%' : '45%' },
        pressed ? { opacity: 0.7 } : null,
      ]}
    >
      <MapPin size={15} color={t.colors.violet} accessible={false} />
      <Text style={styles.area}>
        {area}
        {campus && <Text style={styles.campus}> · {campus}</Text>}
      </Text>
    </Pressable>
  );
}

export function HomeStudentBelts({ onOpenArea }: { onOpenArea: (name: string) => void }) {
  const { fontScale } = useWindowDimensions();
  return (
    <View style={styles.section}>
      <HomeSectionHeader title="Browse by Student Belt" />
      <View style={styles.grid}>
        {BELTS.map((belt) => (
          <Belt
            key={belt.area}
            belt={belt}
            fullWidth={fontScale >= 1.3}
            onPress={() => onOpenArea(belt.area)}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingTop: 14 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 20 },
  belt: {
    flexGrow: 1, // an odd last one fills its row
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  area: {
    flexShrink: 1,
    fontFamily: t.fonts.bold,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.navy,
  },
  campus: { fontFamily: t.fonts.body, fontSize: 12, color: '#475569' },
});
