import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { tokens as t } from '../theme';
import { StyledPressable } from './styled-pressable';

const STEPS = [
  { num: '1', label: 'Request' },
  { num: '2', label: 'Review' },
  { num: '3', label: 'Call owner' },
] as const;

/** Option B compact 3-step How Visits Work card. */
export function VisitsBanner({ onLearnMore }: { onLearnMore: () => void }) {
  const { fontScale } = useWindowDimensions();
  const stack = fontScale >= 1.4;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>
          How Visits Work
        </Text>
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel="Learn more about visits"
          hitSlop={6}
          onPress={onLearnMore}
          style={styles.button}
          pressedStyle={styles.buttonPressed}
        >
          <Text style={styles.buttonText}>Learn More →</Text>
        </StyledPressable>
      </View>

      <View style={[styles.stepsRow, stack && styles.stepsStacked]}>
        {STEPS.map((step) => (
          <View key={step.num} style={styles.stepPill}>
            <View style={styles.stepNum}>
              <Text style={styles.stepNumText}>{step.num}</Text>
            </View>
            <Text style={styles.stepLabel}>{step.label}</Text>
          </View>
        ))}
      </View>

      <Text style={styles.caption}>Zero brokerage • 100% Free</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginTop: 18,
    padding: 12,
    gap: 11,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#dfd8f7',
    backgroundColor: '#f2effb',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 16.5,
    lineHeight: 22,
    color: t.colors.navy,
  },
  button: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 13,
    borderRadius: 999,
    backgroundColor: t.colors.violet,
  },
  buttonPressed: {
    backgroundColor: t.colors.violetPressed,
  },
  buttonText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    color: t.colors.surface,
  },
  stepsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  stepsStacked: {
    flexDirection: 'column',
  },
  stepPill: {
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 13,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: '#e6e1f8',
  },
  stepNum: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.violet,
  },
  stepNumText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    color: t.colors.surface,
  },
  stepLabel: {
    flexShrink: 0,
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.navy,
  },
  caption: {
    fontFamily: t.fonts.medium,
    fontSize: 11.5,
    lineHeight: 15,
    color: t.colors.violetPressed,
  },
});
