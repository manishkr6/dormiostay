import { StyleSheet, Text, View } from 'react-native';
import { tokens as t } from '../theme';

/** The visit flow in one line. The owner's phone is shared only once a visit is accepted. */
export function VisitSteps() {
  return (
    <View
      accessible
      accessibilityLabel="1. Browse. 2. Request visit. 3. Phone shared once the owner accepts."
      style={styles.steps}
    >
      <Text style={styles.stepsText}>1. Browse → 2. Request visit → 3. Phone shared</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  steps: {
    marginHorizontal: 20,
    marginTop: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: '#f2effb',
  },
  stepsText: {
    fontFamily: t.fonts.medium,
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
    color: t.colors.navy,
  },
});
