import { StyleSheet, Text, View } from 'react-native';
import { formatGenderLabel, type PublicPropertySearchItem } from '../../../discovery-search';
import { tokens as t } from '../theme';

const GENDER_TONES = {
  girls: { backgroundColor: '#ffe4e6', color: '#be123c' },
  boys: { backgroundColor: '#dbeafe', color: '#1d4ed8' },
  coed: { backgroundColor: '#ede9fe', color: '#6d28d9' },
} as const;
const VERIFIED_TONE = { backgroundColor: '#d1fae5', color: '#065f46' };

function Tag({ label, tone }: { label: string; tone: { backgroundColor: string; color: string } }) {
  return (
    <View style={[styles.tag, { backgroundColor: tone.backgroundColor }]}>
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
      {item.verification_status === 'verified' && <Tag label="Verified" tone={VERIFIED_TONE} />}
    </>
  );
}

const styles = StyleSheet.create({
  tag: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  text: { fontFamily: t.fonts.bold, fontSize: 11 },
});
