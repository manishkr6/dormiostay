import { useRef, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tokens as t } from '../theme';
import { TAB_LABEL_MAX_SCALE } from './tab-label';

const TAB_HEIGHT = 54;
const PILL_PADDING = 5;

export interface FloatingTab {
  key: string;
  label: string;
  accessibilityLabel: string;
  icon: (color: string, active: boolean) => ReactNode;
  active: boolean;
  /** Small dot for unread items; the accessibility label must say it too. */
  dot?: boolean;
  onPress: () => void;
}

const useBottomGap = () => Math.max(useSafeAreaInsets().bottom - 8, 12);

/** Height of the bar above the bottom edge of the screen, for controls that float above it. */
export function useFloatingTabBarTop() {
  return TAB_HEIGHT + 2 * PILL_PADDING + useBottomGap();
}

/** Space that content under an overlaid bar must leave free at its end. */
export function useFloatingTabBarSpace() {
  return TAB_HEIGHT + 2 * PILL_PADDING + Math.max(useSafeAreaInsets().bottom, 12) + 24;
}

/**
 * Navy pill with the active tab in white. With `overlay` the page scrolls underneath it; without,
 * it takes its own space, for screens whose content does not leave room at the end.
 */
export function FloatingTabBar({
  tabs,
  overlay = false,
}: {
  tabs: FloatingTab[];
  overlay?: boolean;
}) {
  const { fontScale } = useWindowDimensions();
  const bottom = useBottomGap();
  const scroll = useRef<ScrollView>(null);
  return (
    <View
      pointerEvents="box-none"
      style={[styles.frame, { paddingBottom: bottom }, overlay ? styles.overlay : null]}
    >
      <View style={styles.pill}>
        <ScrollView
          key={fontScale}
          ref={scroll}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.scroller}
          contentContainerStyle={styles.row}
          onContentSizeChange={() => {
            if (tabs[tabs.length - 1]?.active) scroll.current?.scrollToEnd({ animated: false });
          }}
          accessibilityRole="tablist"
          accessibilityLabel="Main Navigation Tabs"
        >
          {tabs.map((tab) => {
            const color = tab.active ? t.colors.violet : '#d6d2f0';
            return (
              <Pressable
                key={tab.key}
                accessibilityRole="tab"
                accessibilityLabel={tab.accessibilityLabel}
                accessibilityState={{ selected: tab.active }}
                accessibilityShowsLargeContentViewer
                accessibilityLargeContentTitle={tab.label}
                onPress={tab.onPress}
                style={[styles.tab, tab.active ? styles.tabActive : null]}
              >
                <View>
                  {tab.icon(color, tab.active)}
                  {tab.dot && <View style={styles.dot} testID={`tab-dot-${tab.key}`} />}
                </View>
                {/* Labels grow up to a limit; on a narrow screen the row scrolls. */}
                <Text
                  maxFontSizeMultiplier={TAB_LABEL_MAX_SCALE}
                  style={[styles.label, { color }, tab.active ? styles.labelActive : null]}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flexShrink: 0, paddingTop: 8, paddingHorizontal: 16 },
  overlay: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  pill: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    borderRadius: (TAB_HEIGHT + 2 * PILL_PADDING) / 2,
    backgroundColor: t.colors.navy,
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 14,
    elevation: 10,
  },
  scroller: { flexGrow: 0, borderRadius: (TAB_HEIGHT + 2 * PILL_PADDING) / 2 },
  row: { flexGrow: 1, padding: PILL_PADDING },
  tab: {
    flexGrow: 1,
    minWidth: t.target,
    minHeight: t.target,
    height: TAB_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 6,
    borderRadius: TAB_HEIGHT / 2,
  },
  tabActive: { paddingHorizontal: 14, backgroundColor: t.colors.surface },
  dot: {
    position: 'absolute',
    top: -2,
    right: -3,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: t.colors.navy,
    backgroundColor: t.colors.violet,
  },
  label: { fontFamily: t.fonts.medium, fontSize: 11, textAlign: 'center' },
  labelActive: { fontFamily: t.fonts.bold },
});
