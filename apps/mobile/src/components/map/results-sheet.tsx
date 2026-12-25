// T-26M results bottom sheet over the search map. Three snap states: collapsed (the result count),
// half (cards with the map still visible) and full (the scrollable results). Built on React
// Native's own Animated and PanResponder: dragging works on the handle and header, so it never
// competes with scrolling the list; pressing the handle is the non-gesture route.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from '../../hooks/use-reduced-motion';
import { tokens as t } from '../../theme';

/** Movement before a touch on the header stops being a press, and the least that may move the sheet. */
const DRAG_START = 6;
const FLICK_DISTANCE = 24;

export type SheetState = 'collapsed' | 'half' | 'full';
const ORDER: SheetState[] = ['collapsed', 'half', 'full'];
const STATE_LABEL: Record<SheetState, string> = {
  collapsed: 'collapsed',
  half: 'partly expanded',
  full: 'expanded',
};

/** Handle plus one title row; the covered height at the bottom is added on top of this. */
export const SHEET_COLLAPSED_HEIGHT = 76;

/**
 * Visible sheet height for each state within the map area. `bottomInset` is the height that the
 * floating tab bar and the safe area cover at the bottom.
 */
export function sheetHeights(areaHeight: number, bottomInset: number) {
  const collapsed = Math.min(areaHeight, SHEET_COLLAPSED_HEIGHT + bottomInset);
  const full = Math.max(collapsed, areaHeight);
  // Half shows part of a card above the tab bar even on a short screen, and always some map.
  const half = Math.max(
    collapsed,
    Math.min(Math.max(Math.round(areaHeight * 0.5), collapsed + 110), full - 120),
  );
  return { collapsed, half, full } satisfies Record<SheetState, number>;
}

export function ResultsSheet({
  areaHeight,
  bottomInset,
  state,
  onStateChange,
  title,
  subtitle,
  actions,
  children,
}: {
  areaHeight: number;
  bottomInset: number;
  state: SheetState;
  onStateChange: (next: SheetState) => void;
  title: string;
  subtitle?: string | undefined;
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
  // Only a one-finger, mostly vertical drag moves the sheet. Any other movement that begins on the
  // header is taken too, so that it cannot end as a press on the handle, but it leaves the sheet
  // where it is: a sideways pan along the map's edge, or a pinch with one finger on the header.
  const ignored = useRef(false);
  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => {
        // Decided here: the distances start again from zero once the drag is granted.
        ignored.current = g.numberActiveTouches > 1 || Math.abs(g.dy) <= Math.abs(g.dx);
        return Math.hypot(g.dx, g.dy) > DRAG_START;
      },
      onPanResponderGrant: () => {
        dragStart.current = current.current;
        if (!ignored.current) translate.stopAnimation();
      },
      onPanResponderMove: (_e, g) => {
        if (ignored.current) return;
        if (g.numberActiveTouches > 1) {
          ignored.current = true;
          translate.setValue(dragStart.current);
          return;
        }
        const { heights: h, areaHeight: area } = live.current;
        const min = area - h.full;
        const max = area - h.collapsed;
        translate.setValue(Math.min(max, Math.max(min, dragStart.current + g.dy)));
      },
      onPanResponderRelease: (_e, g) => {
        if (ignored.current) return;
        const { heights: h, areaHeight: area, state: s, onStateChange: change } = live.current;
        const visible =
          area - Math.min(area - h.collapsed, Math.max(area - h.full, dragStart.current + g.dy));
        // A flick moves one state in its direction; otherwise snap to the nearest state.
        let next: SheetState;
        if (Math.abs(g.vy) > 0.6 && Math.abs(g.dy) > FLICK_DISTANCE) {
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
        if (ignored.current) return;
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
  // One press per state on the way up; from the top it folds away.
  const next = ORDER[index + 1] ?? 'collapsed';

  return (
    <Animated.View
      style={[styles.sheet, { height: areaHeight, transform: [{ translateY: translate }] }]}
      testID="results-sheet"
      accessibilityLabel={`Results, ${STATE_LABEL[state]}`}
    >
      <View {...responder.panHandlers} style={styles.header} testID="results-sheet-handle">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={next === 'collapsed' ? 'Collapse results' : 'Expand results'}
          onPress={() => onStateChange(next)}
          hitSlop={{ bottom: 22 }}
          style={styles.handle}
        >
          <View style={styles.grabber} />
        </Pressable>
        <View style={styles.titleRow}>
          <View style={styles.titles}>
            <Text
              style={styles.title}
              accessibilityRole="header"
              maxFontSizeMultiplier={1.2}
              numberOfLines={1}
            >
              {title}
            </Text>
            {subtitle && (
              <Text style={styles.subtitle} maxFontSizeMultiplier={1.2} numberOfLines={1}>
                {subtitle}
              </Text>
            )}
          </View>
          {actions}
        </View>
      </View>
      {/* Collapsed: the cards sit below the screen, so they are hidden from screen readers too. */}
      <Animated.View
        style={[styles.body, { opacity: bodyOpacity }]}
        pointerEvents={state === 'collapsed' ? 'none' : 'auto'}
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
    backgroundColor: t.colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    shadowColor: '#171923',
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -2 },
    elevation: 12,
  },
  header: { paddingBottom: 6, paddingHorizontal: 16 },
  // Only the middle: the rest of the edge is where people drag the map.
  handle: {
    width: 96,
    height: 22,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
  grabber: { width: 40, height: 5, borderRadius: 3, backgroundColor: '#dcd6f7' },
  titleRow: { minHeight: t.target, flexDirection: 'row', alignItems: 'center', gap: 10 },
  titles: { flex: 1, minWidth: 0 },
  title: { fontFamily: t.fonts.bold, fontSize: 17, lineHeight: 22, color: t.colors.navy },
  subtitle: { fontFamily: t.fonts.body, fontSize: 12, lineHeight: 17, color: '#475569' },
  body: { flex: 1 },
});
