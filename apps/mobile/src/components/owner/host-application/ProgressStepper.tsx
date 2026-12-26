import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { tokens as t } from '../../../theme';
import { HostCard } from './parts';
import { host, tabular } from './theme';

export type ApplicationStep = 1 | 2 | 3;

const STEP_META: readonly {
  step: ApplicationStep;
  short: string;
  label: string;
  /** The label on two lines, so that the three columns stay equally high. */
  lines: string;
}[] = [
  { step: 1, short: 'Step 1', label: 'Host & Property Details', lines: 'Host &\nProperty' },
  { step: 2, short: 'Step 2', label: 'Verification Documents', lines: 'Verification\nDocuments' },
  { step: 3, short: 'Step 3', label: 'Review & Submit', lines: 'Review &\nSubmit' },
];

/** Three columns have no room for more. The caption below them grows with the text size. */
const LABEL_MAX_SCALE = 1.3;

export function ProgressStepper({
  activeStep,
  completedSteps,
  percent,
  onSelectStep,
  locked = false,
}: {
  activeStep: ApplicationStep;
  completedSteps: readonly ApplicationStep[];
  /** How much of what the application needs is really there. */
  percent: number;
  onSelectStep: (step: ApplicationStep) => void;
  locked?: boolean;
}) {
  const current = STEP_META.find((item) => item.step === activeStep) ?? STEP_META[0]!;
  const done = (step: number) => locked || completedSteps.includes(step as ApplicationStep);

  return (
    <HostCard style={styles.card} testID="host-progress-stepper">
      <View style={styles.header}>
        <Text style={styles.title}>Steps to Complete</Text>
        <View style={styles.percentPill}>
          <Text style={styles.percentText}>{`${percent}% Complete`}</Text>
        </View>
      </View>

      <View
        style={styles.stepsRow}
        accessibilityRole="tablist"
        accessibilityLabel="Application steps"
      >
        {STEP_META.map((item, idx) => {
          const isCurrent = item.step === activeStep;
          const isDone = done(item.step);

          return (
            <Pressable
              key={item.step}
              accessibilityRole="tab"
              accessibilityLabel={`${item.short}: ${item.label}`}
              accessibilityState={{ selected: isCurrent }}
              accessibilityValue={{ text: isDone ? 'Complete' : 'Not complete' }}
              onPress={() => onSelectStep(item.step)}
              style={styles.stepItem}
            >
              <View style={styles.dotRow}>
                {idx > 0 ? (
                  <View
                    style={[
                      styles.connector,
                      done(item.step - 1) ? styles.connectorActive : styles.connectorPending,
                    ]}
                  />
                ) : (
                  <View style={styles.connectorSpacer} />
                )}
                <View
                  style={[
                    styles.circle,
                    isDone || isCurrent ? styles.circleActive : styles.circlePending,
                  ]}
                >
                  {isDone ? (
                    <Check size={13} color="#FFFFFF" strokeWidth={3} accessible={false} />
                  ) : (
                    <Text
                      style={[styles.circleText, isCurrent ? styles.circleTextActive : null]}
                      maxFontSizeMultiplier={1.2}
                    >
                      {item.step}
                    </Text>
                  )}
                </View>
                {idx < STEP_META.length - 1 ? (
                  <View
                    style={[
                      styles.connector,
                      isDone ? styles.connectorActive : styles.connectorPending,
                    ]}
                  />
                ) : (
                  <View style={styles.connectorSpacer} />
                )}
              </View>
              <Text
                style={[styles.stepShort, isCurrent ? styles.stepShortActive : null]}
                maxFontSizeMultiplier={LABEL_MAX_SCALE}
              >
                {item.short}
              </Text>
              <Text
                style={[styles.stepLabel, isCurrent ? styles.stepLabelActive : null]}
                numberOfLines={2}
                maxFontSizeMultiplier={LABEL_MAX_SCALE}
              >
                {item.lines}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.progressSection}>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${percent}%` }]} />
        </View>
        <Text style={styles.caption}>{`Step ${current.step} of 3 • ${current.label}`}</Text>
      </View>
    </HostCard>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 14,
    gap: 12,
    borderRadius: 16,
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    lineHeight: 20,
    color: host.heading,
  },
  percentPill: {
    backgroundColor: host.pillBg,
    borderWidth: 1,
    borderColor: host.pillBorder,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  percentText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    color: host.violetText,
    ...tabular,
  },
  stepsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  stepItem: {
    flex: 1,
    minHeight: 76,
    alignItems: 'center',
    gap: 3,
  },
  dotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginBottom: 2,
  },
  connector: {
    flex: 1,
    height: 3,
  },
  connectorSpacer: {
    flex: 1,
  },
  connectorActive: {
    backgroundColor: host.violet,
  },
  connectorPending: {
    backgroundColor: '#E5E7EB',
  },
  circle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleActive: {
    backgroundColor: host.violet,
  },
  circlePending: {
    backgroundColor: '#E5E7EB',
  },
  circleText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    color: host.muted,
    ...tabular,
  },
  circleTextActive: { color: '#FFFFFF' },
  stepShort: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    lineHeight: 15,
    color: host.muted,
    textAlign: 'center',
  },
  stepShortActive: {
    color: host.heading,
  },
  stepLabel: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: host.muted,
    textAlign: 'center',
    paddingHorizontal: 2,
  },
  stepLabelActive: {
    fontFamily: t.fonts.medium,
    color: host.heading,
  },
  progressSection: {
    gap: 6,
  },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#E5E7EB',
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: host.violet,
  },
  caption: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: host.muted,
  },
});
