import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { tokens as t } from '../theme';
import { StyledPressable } from './styled-pressable';

/** Tenant workspace building blocks. Owner screens keep the shared `ui.tsx` defaults. */

export type PillTone = 'amber' | 'emerald' | 'violet' | 'blue' | 'slate' | 'rose';

const PILL_TONES: Record<PillTone, { bg: string; fg: string }> = {
  amber: { bg: t.colors.warningBg, fg: t.colors.warningText },
  emerald: { bg: t.colors.verifiedBg, fg: t.colors.successText },
  violet: { bg: t.colors.lavender, fg: t.colors.violetPressed },
  blue: { bg: t.colors.infoBg, fg: t.colors.infoText },
  slate: { bg: t.colors.cardBorder, fg: t.colors.charcoal },
  rose: { bg: t.colors.errorBg, fg: t.colors.errorText },
};

/** The label always carries the meaning; the colour only repeats it. */
export function StatusPill({
  label,
  tone,
  icon,
}: {
  label: string;
  tone: PillTone;
  icon?: ReactNode;
}) {
  const { bg, fg } = PILL_TONES[tone];
  return (
    <View accessible accessibilityLabel={label} style={[styles.pill, { backgroundColor: bg }]}>
      {icon ?? <View style={[styles.pillDot, { backgroundColor: fg }]} />}
      <Text style={[styles.pillText, { color: fg }]}>{label}</Text>
    </View>
  );
}

/** Same roles, names and selected state as the shared `Tabs`, shown as one toggle. */
export function SegmentedTabs<T extends string>({
  options,
  value,
  tone = 'violet',
  onChange,
}: {
  options: readonly T[];
  value: T;
  tone?: 'violet' | 'navy';
  onChange: (value: T) => void;
}) {
  return (
    <View accessibilityRole="tablist" style={styles.segments}>
      {options.map((option) => {
        const selected = option === value;
        return (
          <StyledPressable
            key={option}
            accessibilityRole="tab"
            accessibilityLabel={option}
            accessibilityState={{ selected }}
            onPress={() => onChange(option)}
            style={[styles.segment, selected ? { backgroundColor: t.colors[tone] } : null]}
            pressedStyle={styles.dimmed}
          >
            <Text style={[styles.segmentText, selected ? styles.segmentTextSelected : null]}>
              {option}
            </Text>
          </StyledPressable>
        );
      })}
    </View>
  );
}

export function TenantEmptyState({
  icon,
  title,
  message,
  children,
}: {
  icon: ReactNode;
  title: string;
  message: string;
  children?: ReactNode;
}) {
  return (
    <View style={[tenantCard, styles.empty]}>
      <View style={styles.emptyIcon}>{icon}</View>
      <Text accessibilityRole="header" style={styles.emptyTitle}>
        {title}
      </Text>
      <Text style={styles.emptyMessage}>{message}</Text>
      {children ? <View style={styles.emptyActions}>{children}</View> : null}
    </View>
  );
}

/** A card of rows; put `RowDivider` between them. */
export function RowGroup({ children }: { children: ReactNode }) {
  return <View style={styles.rowGroup}>{children}</View>;
}

export function RowDivider() {
  return <View style={styles.rowDivider} />;
}

export function MenuRow({
  icon,
  iconBg = t.colors.pastelPurple,
  label,
  description,
  accessibilityLabel = label,
  accessibilityRole = 'button',
  accessibilityValue,
  onPress,
}: {
  icon: ReactNode;
  iconBg?: string;
  label: string;
  description?: string;
  accessibilityLabel?: string;
  accessibilityRole?: 'button' | 'link';
  /** Saved data shown in the description, which the label alone does not announce. */
  accessibilityValue?: string | undefined;
  onPress: () => void;
}) {
  return (
    <StyledPressable
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={accessibilityValue ? { text: accessibilityValue } : undefined}
      onPress={onPress}
      style={styles.row}
      pressedStyle={styles.rowPressed}
    >
      <View style={[styles.rowIcon, { backgroundColor: iconBg }]}>{icon}</View>
      <View style={styles.rowContent}>
        <Text style={styles.rowLabel}>{label}</Text>
        {description ? <Text style={styles.rowDescription}>{description}</Text> : null}
      </View>
      <ChevronRight size={18} color={t.colors.slate} accessible={false} />
    </StyledPressable>
  );
}

/** A read-only fact in a `RowGroup`. */
export function InfoRow({
  icon,
  iconBg = t.colors.pastelPurple,
  label,
  value,
}: {
  icon: ReactNode;
  iconBg?: string;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.row}>
      <View style={[styles.rowIcon, { backgroundColor: iconBg }]}>{icon}</View>
      <View style={styles.rowContent}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowDescription} selectable>
          {value}
        </Text>
      </View>
    </View>
  );
}

/** The white card used across the Tenant screens. */
export const tenantCard = {
  backgroundColor: t.colors.surface,
  borderRadius: t.radius.card,
  borderWidth: 1,
  borderColor: t.colors.cardOutline,
  shadowColor: t.colors.navy,
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.05,
  shadowRadius: 8,
  elevation: 1,
} as const;

// No fixed heights and no line limits: the text must grow with the system font size.
const styles = StyleSheet.create({
  pill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: t.spacing.xs,
    borderRadius: t.radius.full,
  },
  pillDot: { width: 6, height: 6, borderRadius: t.radius.full },
  pillText: { flexShrink: 1, fontFamily: t.fonts.bold, fontSize: 12, lineHeight: 18 },
  segments: {
    flexDirection: 'row',
    gap: t.spacing.xs,
    padding: 4,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },
  segment: {
    flex: 1,
    minHeight: t.target,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: t.spacing.sm,
    paddingVertical: 8,
    borderRadius: t.radius.full,
  },
  segmentText: {
    fontFamily: t.fonts.bold,
    fontSize: 13.5,
    lineHeight: 18,
    color: t.colors.slate,
    textAlign: 'center',
  },
  segmentTextSelected: { color: t.colors.surface },
  dimmed: { opacity: 0.75 },
  empty: { alignItems: 'center', padding: t.spacing.xxl, gap: t.spacing.sm },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: t.spacing.xs,
  },
  emptyTitle: {
    fontFamily: t.fonts.heading,
    fontSize: 20,
    lineHeight: 28,
    color: t.colors.navy,
    textAlign: 'center',
  },
  emptyMessage: {
    fontFamily: t.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: t.colors.slate,
    textAlign: 'center',
  },
  emptyActions: { width: '100%', gap: t.spacing.sm, marginTop: t.spacing.sm },
  rowGroup: {
    backgroundColor: t.colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    overflow: 'hidden',
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  rowDivider: { height: 1, marginLeft: 62, backgroundColor: t.colors.cardOutline },
  row: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing.md,
    paddingHorizontal: t.spacing.lg,
    paddingVertical: t.spacing.md,
  },
  rowPressed: { backgroundColor: t.colors.pastelPurple },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: t.radius.control,
    backgroundColor: t.colors.pastelPurple,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowContent: { flex: 1, gap: 2 },
  rowLabel: { fontFamily: t.fonts.bold, fontSize: 15, lineHeight: 21, color: t.colors.navy },
  rowDescription: { fontFamily: t.fonts.body, fontSize: 13, lineHeight: 18, color: t.colors.slate },
});
