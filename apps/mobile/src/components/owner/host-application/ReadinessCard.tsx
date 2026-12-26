import { Children, type ReactNode, type Ref } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle as Ring } from 'react-native-svg';
import { Check, Circle } from 'lucide-react-native';
import type { HostApplicationStatus } from '../../../lib/host-application-api';
import { tokens as t } from '../../../theme';
import { HostCard, Pill, styles as shared } from './parts';
import { host, tabular, tones } from './theme';

const STEPS = ['Draft', 'In review', 'Approved'];
const RADIUS = 26;
const LENGTH = 2 * Math.PI * RADIUS;

/** What is still missing, where the application is, and (as children) every action, once. */
export function ReadinessCard({
  status,
  items,
  locality,
  children,
  headingRef,
}: {
  headingRef?: Ref<Text>;
  status: HostApplicationStatus | 'not_started';
  items: readonly { label: string; ready: boolean }[];
  /** The optional locality, when one is chosen. It is not one of the counted items. */
  locality: { name: string; fromDevice: boolean } | null;
  children: ReactNode;
}) {
  const ready = items.filter((item) => item.ready).length;
  const complete = ready === items.length;
  const returned = status === 'needs_info' || status === 'rejected';
  const current = status === 'approved' ? 2 : status === 'submitted' ? 1 : 0;
  const currentTone =
    tones[
      status === 'rejected'
        ? 'error'
        : status === 'needs_info'
          ? 'warning'
          : status === 'approved'
            ? 'success'
            : 'draft'
    ];

  return (
    <HostCard testID="host-readiness">
      <View style={styles.head}>
        <View
          style={styles.ring}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Svg width={64} height={64} viewBox="0 0 64 64">
            <Ring
              cx={32}
              cy={32}
              r={RADIUS}
              stroke={host.lavenderStrong}
              strokeWidth={6}
              fill="none"
            />
            {ready > 0 ? (
              <Ring
                cx={32}
                cy={32}
                r={RADIUS}
                stroke={complete ? tones.success.accent : host.violet}
                strokeWidth={6}
                strokeLinecap="round"
                strokeDasharray={[LENGTH, LENGTH]}
                strokeDashoffset={LENGTH * (1 - ready / items.length)}
                transform="rotate(-90 32 32)"
                fill="none"
              />
            ) : null}
          </Svg>
          <View style={styles.percent}>
            <Text style={styles.percentText} maxFontSizeMultiplier={1.2}>
              {`${Math.round((ready / items.length) * 100)}%`}
            </Text>
          </View>
        </View>
        <View style={styles.headText}>
          <Text ref={headingRef} accessibilityRole="header" style={shared.title}>
            Readiness
          </Text>
          <Pill tone={complete ? 'success' : 'draft'}>{`${ready} of ${items.length} ready`}</Pill>
        </View>
      </View>

      <View
        style={styles.steps}
        accessibilityRole="list"
        accessibilityLabel="Application status tracker"
      >
        {STEPS.map((step, index) => {
          const active = index === current;
          const name = `${index + 1}. ${step}`;
          const needsAction = active && returned;
          return (
            <View
              key={step}
              accessible
              accessibilityLabel={needsAction ? `${name}, action needed` : name}
              accessibilityState={{ selected: active }}
              style={styles.step}
            >
              <View
                style={[
                  styles.bar,
                  {
                    backgroundColor: active
                      ? currentTone.accent
                      : index < current
                        ? host.violet
                        : tones.neutral.border,
                  },
                ]}
              />
              <Text style={[styles.stepText, active ? styles.stepTextActive : null]}>{name}</Text>
              {needsAction ? (
                <Text style={[styles.stepText, styles.action, { color: currentTone.text }]}>
                  Action needed
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>

      <View style={styles.items} accessibilityRole="list" accessibilityLabel="Required to submit">
        {items.map((item) => (
          <View
            key={item.label}
            accessible
            accessibilityLabel={`${item.label}, ${item.ready ? 'done' : 'still needed'}`}
            style={styles.item}
          >
            {item.ready ? (
              <Check size={18} color={tones.success.accent} accessible={false} />
            ) : (
              <Circle size={18} color={host.lavenderLine} accessible={false} />
            )}
            <Text style={[styles.itemText, item.ready ? styles.itemReady : null]}>
              {item.label}
            </Text>
          </View>
        ))}
      </View>
      {locality ? (
        <View style={styles.locality}>
          <Text style={[shared.mutedSmall, styles.shrink]}>
            {`Optional locality: ${locality.name}`}
          </Text>
          {locality.fromDevice ? <Text style={styles.gps}>GPS</Text> : null}
        </View>
      ) : null}

      {status !== 'approved' && Children.toArray(children).length > 0 ? (
        <View style={styles.divider} />
      ) : null}
      {children}
    </HostCard>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  headText: { flex: 1, gap: 4 },
  ring: { width: 64, height: 64 },
  percent: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  percentText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    lineHeight: 18,
    color: host.text,
    ...tabular,
  },
  steps: { flexDirection: 'row', gap: 8 },
  step: { flex: 1, gap: 4 },
  bar: { height: 6, borderRadius: 3, marginBottom: 4 },
  stepText: { fontFamily: t.fonts.body, fontSize: 12, lineHeight: 18, color: host.muted },
  stepTextActive: { fontFamily: t.fonts.bold, color: host.text },
  action: { fontFamily: t.fonts.bold },
  items: { gap: 8 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  itemText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: host.muted,
  },
  itemReady: { color: host.text },
  locality: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  shrink: { flexShrink: 1 },
  gps: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    lineHeight: 16,
    color: host.indigo,
    backgroundColor: host.lavenderStrong,
    borderRadius: 8,
    overflow: 'hidden',
    paddingHorizontal: 8,
  },
  divider: { height: 1, backgroundColor: host.border },
});
