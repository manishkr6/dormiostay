// T-26M results bottom sheet over the search map. Three snap states: collapsed (the result count),
// half (cards with the map still visible) and full (the scrollable results). Built on React
// Native's own Animated and PanResponder: dragging works on the handle and header, so it never
// competes with scrolling the list, and the Expand / Collapse buttons are the non-gesture route.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useReducedMotion } from '../../hooks/use-reduced-motion';
import { tokens as t } from '../../theme';

export type SheetState = 'collapsed' | 'half' | 'full';
const ORDER: SheetState[] = ['collapsed', 'half', 'full'];
const STATE_LABEL: Record<SheetState, string> = {
  collapsed: 'collapsed',
  half: 'partly expanded',
  full: 'expanded',
};

/** Handle plus one title row; the bottom safe-area inset is added on top of this. */
export const SHEET_COLLAPSED_HEIGHT = 76;

/** Visible sheet height for each state within the map area. */
export function sheetHeights(areaHeight: number, bottomInset: number) {
  const collapsed = Math.min(areaHeight, SHEET_COLLAPSED_HEIGHT + bottomInset);
  const full = Math.max(collapsed, areaHeight);
  // Half keeps at least 40% of the map visible and never drops below the collapsed height.
  const half = Math.max(collapsed, Math.min(Math.round(areaHeight * 0.5), full - 120));
  return { collapsed, half, full } satisfies Record<SheetState, number>;
}

export function ResultsSheet({
  areaHeight,
  bottomInset,
  state,
  onStateChange,
  title,
  actions,
  children,
}: {
  areaHeight: number;
  bottomInset: number;
  state: SheetState;
  onStateChange: (next: SheetState) => void;
  title: string;
  /** Extra header controls, such as Show list. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const reducedMotion = useReducedMotion();
  const heights = useMemo(() => sheetHeights(areaHeight, bottomInset), [areaHeight, bottomInset]);
  // translateY = areaHeight - visible height; the sheet itself is always areaHeight tall.
  const [translate] = useState(() => new Animated.Value(areaHeight - heights[state]));
  const dragStart = useRef(0);
  const current = useRef(areaHeight - heights[state]);

  useEffect(() => {
    const to = areaHeight - heights[state];
    current.current = to;
    if (reducedMotion) {
      translate.setValue(to);
      return;
    }
    const animation = Animated.spring(translate, {
      toValue: to,
      useNativeDriver: true,
      damping: 26,
      stiffness: 260,
      mass: 0.9,
    });
    animation.start();
    return () => animation.stop();
  }, [state, heights, areaHeight, reducedMotion, translate]);

  // Latest values for the responder, which is created once.
  const live = useRef({ heights, areaHeight, state, onStateChange });
  useLayoutEffect(() => {
    live.current = { heights, areaHeight, state, onStateChange };
  }, [heights, areaHeight, state, onStateChange]);

  // The refs are read only inside gesture callbacks, never during render; the rule cannot tell
  // PanResponder callbacks from render-time calls.
  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderGrant: () => {
        dragStart.current = current.current;
        translate.stopAnimation();
      },
      onPanResponderMove: (_e, g) => {
        const { heights: h, areaHeight: area } = live.current;
        const min = area - h.full;
        const max = area - h.collapsed;
        translate.setValue(Math.min(max, Math.max(min, dragStart.current + g.dy)));
      },
      onPanResponderRelease: (_e, g) => {
        const { heights: h, areaHeight: area, state: s, onStateChange: change } = live.current;
        const visible =
          area - Math.min(area - h.collapsed, Math.max(area - h.full, dragStart.current + g.dy));
        // A flick moves one state in its direction; otherwise snap to the nearest state.
        let next: SheetState;
        if (Math.abs(g.vy) > 0.6) {
          const i = ORDER.indexOf(s) + (g.vy < 0 ? 1 : -1);
          next = ORDER[Math.max(0, Math.min(ORDER.length - 1, i))] as SheetState;
        } else {
          next = ORDER.reduce((best, k) =>
            Math.abs(h[k] - visible) < Math.abs(h[best] - visible) ? k : best,
          );
        }
        if (next === s) {
          // Same state: settle back to its own offset.
          Animated.spring(translate, {
            toValue: area - h[s],
            useNativeDriver: true,
            damping: 26,
            stiffness: 260,
          }).start();
        } else change(next);
      },
      onPanResponderTerminate: () => {
        const { heights: h, areaHeight: area, state: s } = live.current;
        translate.setValue(area - h[s]);
      },
    }),
  );

  // The cards fade in as the sheet rises from collapsed, so nothing peeks under the title row.
  const collapsedOffset = areaHeight - heights.collapsed;
  const fadeEnd = collapsedOffset - 60;
  const bodyOpacity =
    collapsedOffset > 0
      ? translate.interpolate({
          inputRange: [fadeEnd, collapsedOffset],
          outputRange: [1, 0],
          extrapolate: 'clamp',
        })
      : 1;

  const index = ORDER.indexOf(state);
  const canExpand = index < ORDER.length - 1;
  const canCollapse = index > 0;

  return (
    <Animated.View
      style={[styles.sheet, { height: areaHeight, transform: [{ translateY: translate }] }]}
      testID="results-sheet"
      accessibilityLabel={`Results, ${STATE_LABEL[state]}`}
    >
      <View {...responder.panHandlers} style={styles.header} testID="results-sheet-handle">
        <View style={styles.grabber} accessible={false} />
        <View style={styles.titleRow}>
          {/* Two lines on narrow screens, so the map count is never cut off. */}
          <Text style={styles.title} accessibilityRole="header" numberOfLines={2}>
            {title}
          </Text>
          {actions}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Collapse results"
            accessibilityState={{ disabled: !canCollapse }}
            disabled={!canCollapse}
            onPress={() => onStateChange(ORDER[index - 1] as SheetState)}
            style={[styles.round, !canCollapse && styles.disabled]}
            hitSlop={4}
          >
            <ChevronDown size={18} color={t.colors.indigo} accessible={false} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Expand results"
            accessibilityState={{ disabled: !canExpand }}
            disabled={!canExpand}
            onPress={() => onStateChange(ORDER[index + 1] as SheetState)}
            style={[styles.round, !canExpand && styles.disabled]}
            hitSlop={4}
          >
            <ChevronUp size={18} color={t.colors.indigo} accessible={false} />
          </Pressable>
        </View>
      </View>
      {/* Collapsed: the cards sit below the screen, so they are hidden from screen readers too. */}
      <Animated.View
        style={[styles.body, { opacity: bodyOpacity }]}
        testID="results-sheet-body"
        accessibilityElementsHidden={state === 'collapsed'}
        importantForAccessibility={state === 'collapsed' ? 'no-hide-descendants' : 'auto'}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    backgroundColor: t.colors.ivory,
    borderTopLeftRadius: t.radius.modal,
    borderTopRightRadius: t.radius.modal,
    shadowColor: '#171923',
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -2 },
    elevation: 12,
  },
  header: { paddingTop: 8, paddingBottom: 6, paddingHorizontal: 16 },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: t.colors.borderStrong,
    marginBottom: 6,
  },
  titleRow: { minHeight: t.target, flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 16,
    lineHeight: 20,
    color: t.colors.indigo,
  },
  round: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: t.colors.border,
  },
  disabled: { opacity: 0.35 },
  body: { flex: 1 },
});
