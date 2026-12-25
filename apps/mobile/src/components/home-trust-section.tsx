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
            <Icon size={25} color={t.colors.navy} strokeWidth={1.7} accessible={false} />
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
        style={[styles.note, pressed ? { opacity: 0.6 } : null]}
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
    marginHorizontal: 20,
    marginTop: 24,
    paddingTop: 16,
    paddingHorizontal: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#dfd8f7',
    backgroundColor: '#f2effb',
  },
  title: {
    paddingHorizontal: 8,
    marginBottom: 12,
    fontFamily: t.fonts.bold,
    fontSize: 16,
    lineHeight: 22,
    color: t.colors.navy,
  },
  points: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 },
  point: { alignItems: 'center', gap: 4, paddingHorizontal: 4 },
  pointTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
    color: t.colors.navy,
  },
  pointText: {
    fontFamily: t.fonts.body,
    fontSize: 11,
    lineHeight: 15,
    textAlign: 'center',
    color: '#475569',
  },
  note: { minHeight: t.target, justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 8 },
  noteText: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
    color: '#475569',
  },
  noteLink: { fontFamily: t.fonts.bold, color: '#5538d6' },
});
