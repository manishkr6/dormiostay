import { StyleSheet, Text, View } from 'react-native';
import { CheckCircle2 } from 'lucide-react-native';
import { formatGenderLabel, type PublicPropertySearchItem } from '../../../discovery-search';
import { tokens as t } from '../theme';

const GENDER_TONES = {
  girls: { backgroundColor: t.colors.pastelPink, color: '#be123c' },
  boys: { backgroundColor: t.colors.infoBg, color: t.colors.infoText },
  coed: { backgroundColor: t.colors.lavender, color: t.colors.purpleDark },
} as const;
const VERIFIED_TONE = { backgroundColor: t.colors.verifiedBg, color: t.colors.successText };

function Tag({
  label,
  tone,
  verified = false,
}: {
  label: string;
  tone: { backgroundColor: string; color: string };
  verified?: boolean;
}) {
  return (
    <View style={[styles.tag, { backgroundColor: tone.backgroundColor }]}>
      {verified && <CheckCircle2 size={12} color={tone.color} accessible={false} />}
      <Text style={[styles.text, { color: tone.color }]}>{label}</Text>
    </View>
  );
}

/** Compact listing tags. Verified is awarded separately from the review every live listing passed. */
export function StayTags({
  item,
}: {
  item: Pick<PublicPropertySearchItem, 'gender_policy' | 'verification_status'>;
}) {
  const gender = formatGenderLabel(item.gender_policy);
  return (
    <>
      {gender && item.gender_policy && (
        <Tag label={gender} tone={GENDER_TONES[item.gender_policy]} />
      )}
      {item.verification_status === 'verified' && (
        <Tag label="Verified" tone={VERIFIED_TONE} verified />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: t.radius.full,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  text: { fontFamily: t.fonts.bold, fontSize: 11 },
});
