import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Building2, Share2 } from 'lucide-react-native';
import { shareApp } from '../lib/property-share';
import { tokens as t } from '../theme';

function PillButton({
  label,
  primary = false,
  onPress,
}: {
  label: string;
  primary?: boolean;
  onPress: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: 3, bottom: 3 }}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[styles.pill, primary ? styles.pillPrimary : null, pressed ? { opacity: 0.75 } : null]}
    >
      <Text style={[styles.pillText, primary ? { color: t.colors.surface } : null]}>{label}</Text>
    </Pressable>
  );
}

/** Invites someone who knows a local PG. Says so when the share sheet cannot open. */
function ShareInvite({ area }: { area: string }) {
  const [pressed, setPressed] = useState(false);
  const [failed, setFailed] = useState(false);
  const onShare = async () => {
    setFailed(false);
    const result = await shareApp(area);
    setFailed(result === 'failed' || result === 'unavailable');
  };
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Know a PG in ${area}? Share DormioStay`}
        onPress={() => void onShare()}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={[styles.share, pressed ? { opacity: 0.6 } : null]}
      >
        <Share2 size={15} color={t.colors.slate} accessible={false} />
        <Text style={styles.shareText}>
          Know a PG in {area}? <Text style={styles.shareLink}>Share DormioStay</Text>
        </Text>
      </Pressable>
      {failed && (
        <Text accessibilityRole="alert" style={styles.text}>
          Sharing did not open. Please try again.
        </Text>
      )}
    </>
  );
}

export interface StaysEmptyStateProps {
  title: string;
  /** Area named in the invitation to share. */
  area: string;
  /** Ways to widen the search; the first is the main one. */
  actions: readonly { label: string; onPress: () => void }[];
  style?: StyleProp<ViewStyle>;
}

/** No live listing for this search. */
export function StaysEmptyState({ title, area, actions, style }: StaysEmptyStateProps) {
  return (
    <View style={[styles.card, style]} accessibilityLiveRegion="polite">
      <View style={styles.icon}>
        <Building2 size={22} color={t.colors.violet} accessible={false} />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.text}>
        Hosts and listings are reviewed before going live. New stays appear here once they are
        approved.
      </Text>
      {actions.length > 0 && (
        <View style={styles.actions}>
          {actions.map(({ label, onPress }, index) => (
            <PillButton key={label} label={label} primary={index === 0} onPress={onPress} />
          ))}
        </View>
      )}
      <ShareInvite area={area} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    gap: 8,
    padding: 20,
    borderRadius: t.radius.card,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  title: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    lineHeight: 22,
    textAlign: 'center',
    color: t.colors.navy,
  },
  text: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    color: '#475569',
  },
  icon: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 23,
    backgroundColor: t.colors.pastelPurple,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  pill: {
    minHeight: 42,
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.colors.navy,
    backgroundColor: t.colors.surface,
  },
  pillPrimary: { borderColor: t.colors.violet, backgroundColor: t.colors.violet },
  pillText: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.navy },
  share: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  shareText: {
    flexShrink: 1,
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: '#475569',
  },
  shareLink: { fontFamily: t.fonts.bold, color: t.colors.violetPressed },
});
