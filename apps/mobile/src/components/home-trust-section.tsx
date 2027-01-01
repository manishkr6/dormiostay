import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import {
  BadgeCheck,
  Handshake,
  LockKeyhole,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react-native';
import { tokens as t } from '../theme';

/** What the platform really does. Keep each point in step with the backend rules. */
const POINTS: readonly { title: string; text: string; icon: LucideIcon }[] = [
  { title: 'Reviewed First', text: 'Host & stay\nreviewed', icon: ShieldCheck },
  { title: 'Verified Badge', text: 'Separate\nverification', icon: BadgeCheck },
  { title: 'Rent Locked', text: 'Locked after\nsubmit', icon: LockKeyhole },
  { title: 'Direct Phone', text: 'Shared after\naccept', icon: Handshake },
];

export function HomeTrustSection({ onOpenVerification }: { onOpenVerification: () => void }) {
  const { width, fontScale } = useWindowDimensions();
  const [pressed, setPressed] = useState(false);
  // Four columns need room for whole words; otherwise two rows of two.
  const twoRows = width < 350 || fontScale >= 1.2;
  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>
        Our Student Promise
      </Text>
      <View style={styles.points}>
        {POINTS.map(({ title, text, icon: Icon }) => (
          <View
            key={title}
            accessible
            accessibilityLabel={`${title}: ${text.replace('\n', ' ')}`}
            style={[styles.point, { width: twoRows ? '50%' : '25%' }]}
          >
            <View style={styles.pointIconWell}>
              <Icon
                size={20}
                color={t.colors.brandWordmarkStayDark}
                strokeWidth={1.8}
                accessible={false}
              />
            </View>
            <Text style={styles.pointTitle}>{twoRows ? title : title.replace(' ', '\n')}</Text>
            <Text style={styles.pointText}>{text}</Text>
          </View>
        ))}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="How verification works. The Verified badge is not an in-person inspection."
        onPress={onOpenVerification}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={[styles.note, pressed ? { opacity: 0.68 } : null]}
      >
        <Text style={styles.noteText}>
          The Verified badge is not an in-person inspection.{' '}
          <Text style={styles.noteLink}>How verification works</Text>
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginTop: 18,
    paddingTop: 16,
    paddingHorizontal: 10,
    paddingBottom: 4,
    borderRadius: 20,
    backgroundColor: t.colors.navy,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 4,
  },
  title: {
    paddingHorizontal: 6,
    marginBottom: 14,
    fontFamily: t.fonts.bold,
    fontSize: 16,
    lineHeight: 22,
    color: t.colors.surface,
  },
  points: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 },
  point: { alignItems: 'center', gap: 5, paddingHorizontal: 4 },
  pointIconWell: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: 'rgba(196,181,253,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(196,181,253,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pointTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
    color: t.colors.surface,
  },
  pointText: {
    fontFamily: t.fonts.body,
    fontSize: 11,
    lineHeight: 15,
    textAlign: 'center',
    color: 'rgba(237,233,254,0.8)',
  },
  note: { minHeight: t.target, justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 8 },
  noteText: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
    color: 'rgba(237,233,254,0.78)',
  },
  noteLink: { fontFamily: t.fonts.bold, color: t.colors.brandWordmarkStayDark },
});
