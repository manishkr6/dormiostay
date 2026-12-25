import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  findNodeHandle,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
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
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { tokens as t } from '../theme';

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

/** Moves to `to` with a spring, or at once when the person prefers less motion. */
function move(value: Animated.Value, to: number, reduced: boolean, native = true) {
  if (reduced) value.setValue(to);
  else
    Animated.spring(value, {
      toValue: to,
      damping: 22,
      stiffness: 240,
      mass: 0.9,
      useNativeDriver: native,
    }).start();
}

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
  checked: readonly string[];
  reduced: boolean;
  onToggle: (title: string) => void;
  onReset: () => void;
  onClosed: () => void;
}

function ChecklistSheet({ checked, reduced, onToggle, onReset, onClosed }: SheetProps) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const heading = useRef<Text>(null);
  const [resetPressed, setResetPressed] = useState(false);
  const [closePressed, setClosePressed] = useState(false);
  const [donePressed, setDonePressed] = useState(false);
  const count = checked.length;
  const complete = count === CHECKS.length;

  const [shown] = useState(() => new Animated.Value(0));
  const [drag] = useState(() => new Animated.Value(0));
  const [bar] = useState(() => new Animated.Value(count / CHECKS.length));
  // Not native: the bar animates its width.
  useEffect(() => move(bar, count / CHECKS.length, reduced, false), [bar, count, reduced]);

  const close = useCallback(() => {
    if (reduced) onClosed();
    else
      Animated.timing(shown, { toValue: 0, duration: 200, useNativeDriver: true }).start(onClosed);
  }, [reduced, onClosed, shown]);

  // Only the header drags the sheet, so the list below still scrolls.
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, { dx, dy }) => dy > 6 && dy > Math.abs(dx),
        onPanResponderMove: (_, { dy }) => drag.setValue(Math.max(0, dy)),
        onPanResponderRelease: (_, { dy, vy }) => {
          if (dy > 110 || vy > 0.9) close();
          else move(drag, 0, reduced);
        },
        onPanResponderTerminate: () => move(drag, 0, reduced),
      }),
    [close, drag, reduced],
  );

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={close}
      onShow={() => {
        move(shown, 1, reduced);
        const handle = findNodeHandle(heading.current);
        if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
      }}
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: shown }]}>
        {/* The close button does the same for screen readers. */}
        <Pressable
          testID="checklist-backdrop"
          accessible={false}
          importantForAccessibility="no"
          onPress={close}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <View style={styles.bottom} pointerEvents="box-none">
        <Animated.View
          accessibilityViewIsModal
          onAccessibilityEscape={close}
          style={[
            styles.sheet,
            {
              maxHeight: height - insets.top - 12,
              paddingBottom: Math.max(insets.bottom, 16),
              transform: [
                {
                  translateY: Animated.add(
                    shown.interpolate({
                      inputRange: [0, 1],
                      outputRange: [height, 0],
                      extrapolateRight: 'clamp', // no gap under the sheet when the spring overshoots
                    }),
                    drag,
                  ),
                },
              ],
            },
          ]}
        >
          <View {...pan.panHandlers}>
            <View style={styles.handle} />
            <View style={styles.header}>
              <View style={styles.grow}>
                <Text
                  ref={heading}
                  accessibilityRole="header"
                  maxFontSizeMultiplier={1.5}
                  style={styles.title}
                >
                  Before You Visit
                </Text>
                <Text maxFontSizeMultiplier={1.5} style={styles.subtitle}>
                  Tap each one as you check it
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close checklist"
                hitSlop={6}
                onPress={close}
                onPressIn={() => setClosePressed(true)}
                onPressOut={() => setClosePressed(false)}
                style={[styles.close, closePressed ? { backgroundColor: '#e4def8' } : null]}
              >
                <X size={18} color={t.colors.navy} accessible={false} />
              </Pressable>
            </View>
            <View style={styles.progressRow}>
              <Text
                accessibilityLiveRegion="polite"
                maxFontSizeMultiplier={1.5}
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
                  <Text maxFontSizeMultiplier={1.5} style={styles.reset}>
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
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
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
          </ScrollView>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Done"
            onPress={close}
            onPressIn={() => setDonePressed(true)}
            onPressOut={() => setDonePressed(false)}
            style={[styles.done, donePressed ? { opacity: 0.85 } : null]}
          >
            <Text maxFontSizeMultiplier={1.5} style={styles.doneText}>
              Done
            </Text>
          </Pressable>
        </Animated.View>
      </View>
    </Modal>
  );
}

/** Home card that opens the checklist. Ticks last until the app closes or they are reset. */
export function VisitChecklistCard() {
  const reduced = useReducedMotion();
  const trigger = useRef<View>(null);
  const wasOpen = useRef(false);
  const [open, setOpen] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [checked, setChecked] = useState<readonly string[]>([]);
  const onClosed = useCallback(() => setOpen(false), []);
  const progress = `${checked.length} of ${CHECKS.length} checked`;

  useEffect(() => {
    if (wasOpen.current && !open) {
      const handle = findNodeHandle(trigger.current);
      if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
    }
    wasOpen.current = open;
  }, [open]);

  return (
    <>
      <Pressable
        ref={trigger}
        accessibilityRole="button"
        accessibilityLabel="Before You Visit Checklist"
        accessibilityHint="Opens what to check when you visit a stay"
        {...(checked.length > 0 ? { accessibilityValue: { text: progress } } : {})}
        onPress={() => setOpen(true)}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={[styles.card, pressed ? { opacity: 0.75 } : null]}
      >
        <View style={styles.cardIcon}>
          <ClipboardCheck size={22} color={GREEN} accessible={false} />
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
      {open && (
        <ChecklistSheet
          checked={checked}
          reduced={reduced}
          onToggle={(title) =>
            setChecked((now) =>
              now.includes(title) ? now.filter((item) => item !== title) : [...now, title],
            )
          }
          onReset={() => setChecked([])}
          onClosed={onClosed}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0, gap: 2 },
  card: {
    marginHorizontal: 20,
    marginTop: 20,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  cardIcon: {
    width: 42,
    height: 42,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: MINT,
  },
  cardSubtitle: { fontFamily: t.fonts.body, fontSize: 12, lineHeight: 17, color: '#475569' },
  cardProgress: { fontFamily: t.fonts.bold, color: GREEN },
  backdrop: { backgroundColor: 'rgba(30,27,75,0.5)' },
  bottom: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: t.colors.surface,
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.16,
    shadowRadius: 20,
    elevation: 16,
  },
  handle: {
    width: 40,
    height: 5,
    marginTop: 10,
    alignSelf: 'center',
    borderRadius: 3,
    backgroundColor: '#dcd6f7',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  title: { fontFamily: t.fonts.heading, fontSize: 25, lineHeight: 32, color: t.colors.navy },
  subtitle: { fontFamily: t.fonts.body, fontSize: 14, lineHeight: 20, color: '#475569' },
  close: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
    backgroundColor: '#f2effb',
  },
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
  scroll: { flexGrow: 0, flexShrink: 1 },
  list: { gap: 8, paddingHorizontal: 20, paddingVertical: 10 },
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
