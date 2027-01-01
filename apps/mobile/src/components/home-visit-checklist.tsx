import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Check,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Flame,
  Footprints,
  ShieldCheck,
  Utensils,
  Wifi,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { tokens as t } from '../theme';
import { move, SHEET_TEXT_MAX_SCALE, SpringSheet } from './spring-sheet';

const MINT = '#d1fae5';
const GREEN = '#047857';

/** Things to ask or try in person. General advice, not claims about any listing. */
const CHECKS: readonly { title: string; text: string; icon: LucideIcon }[] = [
  { title: 'Hot water', text: 'When is it on? Extra cost in winter?', icon: Flame },
  {
    title: 'Power backup',
    text: 'What still works in a power cut?',
    icon: Zap,
  },
  { title: 'Wi-Fi', text: 'Test speed and signal in the room.', icon: Wifi },
  {
    title: 'Mess timings',
    text: 'Right times? Included in the rent?',
    icon: Utensils,
  },
  { title: 'Curfew', text: 'When does the gate close?', icon: Clock },
  {
    title: 'Uphill walk',
    text: 'Try it on foot. Picture it in rain.',
    icon: Footprints,
  },
];

function CheckRow({
  check: { title, text, icon: Icon },
  checked,
  reduced,
  onToggle,
}: {
  check: (typeof CHECKS)[number];
  checked: boolean;
  reduced: boolean;
  onToggle: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  const [mark] = useState(() => new Animated.Value(checked ? 1 : 0));
  const [press] = useState(() => new Animated.Value(1));
  useEffect(() => move(mark, checked ? 1 : 0, reduced), [mark, checked, reduced]);
  useEffect(() => move(press, pressed ? 0.975 : 1, reduced), [press, pressed, reduced]);
  return (
    <Animated.View style={{ transform: [{ scale: press }] }}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={`${title}. ${text}`}
        accessibilityState={{ checked }}
        onPress={onToggle}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={[styles.row, checked ? styles.rowChecked : null]}
      >
        <View style={[styles.rowIcon, checked ? { backgroundColor: MINT } : null]}>
          <Icon size={19} color={checked ? GREEN : t.colors.violet} accessible={false} />
        </View>
        <View style={styles.grow}>
          <Text style={styles.rowTitle}>{title}</Text>
          <Text style={styles.rowText}>{text}</Text>
        </View>
        <View style={styles.box}>
          <Animated.View style={[styles.boxFill, { opacity: mark, transform: [{ scale: mark }] }]}>
            <Check size={15} color={t.colors.surface} strokeWidth={3.2} accessible={false} />
          </Animated.View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

interface SheetProps {
  open: boolean;
  checked: readonly string[];
  trigger: RefObject<View | null>;
  onToggle: (title: string) => void;
  onReset: () => void;
  onClose: () => void;
}

function ChecklistSheet({ open, checked, trigger, onToggle, onReset, onClose }: SheetProps) {
  const reduced = useReducedMotion();
  const [resetPressed, setResetPressed] = useState(false);
  const [donePressed, setDonePressed] = useState(false);
  const count = checked.length;
  const complete = count === CHECKS.length;
  const [bar] = useState(() => new Animated.Value(count / CHECKS.length));
  // Not native: the bar animates its width.
  useEffect(() => move(bar, count / CHECKS.length, reduced, false), [bar, count, reduced]);

  return (
    <SpringSheet
      visible={open}
      title="Before You Visit"
      subtitle="Tap each one as you check it"
      closeLabel="Close checklist"
      onClose={onClose}
      returnFocus={trigger}
      backdropTestID="checklist-backdrop"
      headerExtra={
        <>
          <View style={styles.progressRow}>
            <Text
              accessibilityLiveRegion="polite"
              maxFontSizeMultiplier={SHEET_TEXT_MAX_SCALE}
              style={[styles.progressText, complete ? { color: GREEN } : null]}
            >
              {complete ? 'All checked. You’re ready.' : `${count} of ${CHECKS.length} checked`}
            </Text>
            {count > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Reset checklist"
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                onPress={onReset}
                onPressIn={() => setResetPressed(true)}
                onPressOut={() => setResetPressed(false)}
                style={resetPressed ? { opacity: 0.5 } : null}
              >
                <Text maxFontSizeMultiplier={SHEET_TEXT_MAX_SCALE} style={styles.reset}>
                  Reset
                </Text>
              </Pressable>
            )}
          </View>
          <View style={styles.track}>
            <Animated.View
              style={[
                styles.fill,
                complete ? { backgroundColor: '#10b981' } : null,
                {
                  width: bar.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['0%', '100%'],
                    extrapolate: 'clamp',
                  }),
                },
              ]}
            />
          </View>
        </>
      }
      footer={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Done"
          onPress={onClose}
          onPressIn={() => setDonePressed(true)}
          onPressOut={() => setDonePressed(false)}
          style={[styles.done, donePressed ? { opacity: 0.85 } : null]}
        >
          <Text maxFontSizeMultiplier={SHEET_TEXT_MAX_SCALE} style={styles.doneText}>
            Done
          </Text>
        </Pressable>
      }
    >
      {CHECKS.map((check) => (
        <CheckRow
          key={check.title}
          check={check}
          checked={checked.includes(check.title)}
          reduced={reduced}
          onToggle={() => onToggle(check.title)}
        />
      ))}
      <View style={styles.note}>
        <ShieldCheck size={16} color={t.colors.violet} accessible={false} />
        <Text style={styles.noteText}>
          Visit before you pay. DormioStay does not collect rent or deposits.
        </Text>
      </View>
    </SpringSheet>
  );
}

/** Home essentials card: checklist + optional verification guide row. Ticks last until reset. */
export function VisitChecklistCard({ onOpenVerification }: { onOpenVerification?: () => void }) {
  const trigger = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [verifyPressed, setVerifyPressed] = useState(false);
  const [checked, setChecked] = useState<readonly string[]>([]);
  const onClose = useCallback(() => setOpen(false), []);
  const progress = `${checked.length} of ${CHECKS.length} checked`;

  return (
    <>
      <View style={styles.cardGroup}>
        <Pressable
          ref={trigger}
          accessibilityRole="button"
          accessibilityLabel="Before You Visit Checklist"
          accessibilityHint="Opens what to check when you visit a stay"
          {...(checked.length > 0 ? { accessibilityValue: { text: progress } } : {})}
          onPress={() => setOpen(true)}
          onPressIn={() => setPressed(true)}
          onPressOut={() => setPressed(false)}
          style={[styles.cardInner, pressed ? { opacity: 0.75 } : null]}
        >
          <View style={styles.cardIcon}>
            <ClipboardCheck size={20} color={GREEN} accessible={false} />
          </View>
          <View style={styles.grow}>
            <Text style={styles.rowTitle}>Before You Visit Checklist</Text>
            {checked.length > 0 ? (
              <Text style={[styles.cardSubtitle, styles.cardProgress]}>{progress}</Text>
            ) : (
              <Text style={styles.cardSubtitle}>
                Hot water, power backup, Wi-Fi, mess timings, curfew & uphill walk
              </Text>
            )}
          </View>
          <ChevronRight size={18} color={t.colors.slate} accessible={false} />
        </Pressable>

        {onOpenVerification ? (
          <>
            <View style={styles.cardDivider} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Verification guide"
              onPress={onOpenVerification}
              onPressIn={() => setVerifyPressed(true)}
              onPressOut={() => setVerifyPressed(false)}
              style={[styles.cardInner, verifyPressed ? { opacity: 0.75 } : null]}
            >
              <View style={styles.verifyIcon}>
                <ShieldCheck size={20} color={t.colors.infoText} accessible={false} />
              </View>
              <View style={styles.grow}>
                <Text style={styles.rowTitle}>Verification Guide</Text>
                <Text style={styles.cardSubtitle}>What the Verified badge covers</Text>
              </View>
              <ChevronRight size={18} color={t.colors.slate} accessible={false} />
            </Pressable>
          </>
        ) : null}
      </View>
      <ChecklistSheet
        open={open}
        checked={checked}
        trigger={trigger}
        onToggle={(title) =>
          setChecked((now) =>
            now.includes(title) ? now.filter((item) => item !== title) : [...now, title],
          )
        }
        onReset={() => setChecked([])}
        onClose={onClose}
      />
    </>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0, gap: 2 },
  cardGroup: {
    marginHorizontal: 16,
    marginTop: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#e9e7f2',
    backgroundColor: t.colors.surface,
    overflow: 'hidden',
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  cardInner: {
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  cardDivider: {
    height: 1,
    marginLeft: 65,
    backgroundColor: '#f1f0f7',
  },
  cardIcon: {
    width: 40,
    height: 40,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: MINT,
  },
  verifyIcon: {
    width: 40,
    height: 40,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: t.colors.infoBg,
  },
  cardSubtitle: { fontFamily: t.fonts.body, fontSize: 12, lineHeight: 17, color: '#475569' },
  cardProgress: { fontFamily: t.fonts.bold, color: GREEN },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  progressText: {
    flexShrink: 1,
    fontFamily: t.fonts.bold,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.navy,
    fontVariant: ['tabular-nums'],
  },
  reset: { fontFamily: t.fonts.bold, fontSize: 13, lineHeight: 18, color: '#5538d6' },
  track: {
    height: 6,
    marginHorizontal: 20,
    marginTop: 8,
    marginBottom: 6,
    overflow: 'hidden',
    borderRadius: 3,
    backgroundColor: '#ece8fa',
  },
  fill: { height: '100%', borderRadius: 3, backgroundColor: t.colors.violet },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  rowChecked: { borderColor: '#a7f3d0', backgroundColor: '#f3fdf8' },
  rowIcon: {
    width: 40,
    height: 40,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
    backgroundColor: '#f2effb',
  },
  rowTitle: { fontFamily: t.fonts.bold, fontSize: 15, lineHeight: 20, color: t.colors.navy },
  rowText: { fontFamily: t.fonts.body, fontSize: 13, lineHeight: 18, color: '#475569' },
  box: {
    width: 26,
    height: 26,
    flexShrink: 0,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: '#cfc5f5',
  },
  boxFill: {
    position: 'absolute',
    top: -2,
    left: -2,
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
    backgroundColor: '#059669',
  },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4, paddingTop: 6 },
  noteText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: '#475569',
  },
  done: {
    minHeight: 52,
    marginHorizontal: 20,
    marginTop: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 26,
    backgroundColor: t.colors.navy,
  },
  doneText: { fontFamily: t.fonts.bold, fontSize: 16, color: t.colors.surface },
});
