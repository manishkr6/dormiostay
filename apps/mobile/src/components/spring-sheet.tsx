import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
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
import { X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { tokens as t } from '../theme';

/** Moves to `to` with a spring, or at once when the person prefers less motion. */
export function move(value: Animated.Value, to: number, reduced: boolean, native = true) {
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

/** Header text stops growing here, so the content below keeps room to scroll. */
export const SHEET_TEXT_MAX_SCALE = 1.5;

export interface SpringSheetProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  closeLabel: string;
  onClose: () => void;
  /** Beside the close button. */
  headerAction?: ReactNode;
  /** Under the title, above the scrolling content. */
  headerExtra?: ReactNode;
  footer?: ReactNode;
  /** Gets accessibility focus back when the sheet has closed. */
  returnFocus?: RefObject<View | null>;
  backdropTestID?: string;
  /** Optional scroll canvas colour (defaults to white so existing sheets stay unchanged). */
  canvasColor?: string;
  children: ReactNode;
}

/** Bottom sheet that springs in, and closes by its button, the backdrop, Back or a swipe down. */
export function SpringSheet({ returnFocus, ...props }: SpringSheetProps) {
  const { visible } = props;
  // Stays mounted after `visible` turns false, until it has slid away.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  const onClosed = useCallback(() => setMounted(false), []);
  const wasMounted = useRef(false);
  useEffect(() => {
    if (wasMounted.current && !mounted && returnFocus?.current) {
      const handle = findNodeHandle(returnFocus.current);
      if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
    }
    wasMounted.current = mounted;
  }, [mounted, returnFocus]);
  return mounted ? <Sheet {...props} onClosed={onClosed} /> : null;
}

function Sheet({
  visible,
  title,
  subtitle,
  closeLabel,
  onClose,
  onClosed,
  headerAction,
  headerExtra,
  footer,
  backdropTestID,
  canvasColor,
  children,
}: Omit<SpringSheetProps, 'returnFocus'> & { onClosed: () => void }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const heading = useRef<Text>(null);
  const [closePressed, setClosePressed] = useState(false);
  const [shown] = useState(() => new Animated.Value(0));
  const [drag] = useState(() => new Animated.Value(0));

  const closing = useRef(false);
  useEffect(() => {
    if (visible) {
      if (!closing.current) return; // the first opening waits for the modal to be on screen
      closing.current = false;
      move(drag, 0, reduced);
      move(shown, 1, reduced);
      return;
    }
    closing.current = true;
    if (reduced) onClosed();
    else
      Animated.timing(shown, { toValue: 0, duration: 200, useNativeDriver: true }).start(
        ({ finished }) => {
          if (finished) onClosed();
        },
      );
  }, [visible, reduced, onClosed, shown, drag]);

  // Only the header drags the sheet, so the content below still scrolls.
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, { dx, dy }) => dy > 6 && dy > Math.abs(dx),
        onPanResponderMove: (_, { dy }) => drag.setValue(Math.max(0, dy)),
        onPanResponderRelease: (_, { dy, vy }) => {
          if (dy > 110 || vy > 0.9) onClose();
          else move(drag, 0, reduced);
        },
        onPanResponderTerminate: () => move(drag, 0, reduced),
      }),
    [onClose, drag, reduced],
  );

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
      onShow={() => {
        move(shown, 1, reduced);
        const handle = findNodeHandle(heading.current);
        if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
      }}
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: shown }]}>
        {/* The close button does the same for screen readers. */}
        <Pressable
          testID={backdropTestID}
          accessible={false}
          importantForAccessibility="no"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <View style={styles.bottom} pointerEvents="box-none">
        <Animated.View
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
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
              <View style={styles.titles}>
                <Text
                  ref={heading}
                  accessibilityRole="header"
                  maxFontSizeMultiplier={SHEET_TEXT_MAX_SCALE}
                  style={styles.title}
                >
                  {title}
                </Text>
                {subtitle && (
                  <Text maxFontSizeMultiplier={SHEET_TEXT_MAX_SCALE} style={styles.subtitle}>
                    {subtitle}
                  </Text>
                )}
              </View>
              {headerAction}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={closeLabel}
                hitSlop={6}
                onPress={onClose}
                onPressIn={() => setClosePressed(true)}
                onPressOut={() => setClosePressed(false)}
                style={[styles.close, closePressed ? { backgroundColor: '#e4def8' } : null]}
              >
                <X size={18} color={t.colors.navy} accessible={false} />
              </Pressable>
            </View>
            {headerExtra}
          </View>
          <ScrollView
            style={[styles.scroll, canvasColor ? { backgroundColor: canvasColor } : null]}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
          {footer}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
  titles: { flex: 1, minWidth: 0, gap: 2 },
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
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: 8, paddingHorizontal: 20, paddingVertical: 10 },
});
