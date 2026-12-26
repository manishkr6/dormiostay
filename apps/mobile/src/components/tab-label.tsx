import React from 'react';
import { Animated, StyleSheet, Text, useWindowDimensions, type ColorValue } from 'react-native';
import { tokens as t } from '../theme';

/**
 * Tab labels grow with the system text size up to this limit, so that five tabs fit on a phone.
 * On iOS, holding a tab at the largest text sizes shows its label enlarged (Large Content Viewer).
 */
export const TAB_LABEL_MAX_SCALE = 1.3;

const BAR_HEIGHT = 56;
const LABEL_LINE_HEIGHT = 15;

/** Height of the signed-in tab bars without the safe area: it grows with the label. */
export function useTabBarHeight(): number {
  const { fontScale } = useWindowDimensions();
  const scale = Math.min(Math.max(fontScale, 1), TAB_LABEL_MAX_SCALE);
  return BAR_HEIGHT + Math.ceil(LABEL_LINE_HEIGHT * (scale - 1));
}

/**
 * Label of the signed-in tab bars. Each tab has a fixed width, so a long label such as
 * "Notifications" is made slightly smaller instead of being cut off.
 */
export function TabLabel({ color, children }: { color: ColorValue; children: string }) {
  return (
    <Text
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.6}
      maxFontSizeMultiplier={TAB_LABEL_MAX_SCALE}
      style={[styles.label, { color }]}
    >
      {children}
    </Text>
  );
}

/** The header above the signed-in tabs has a fixed height, so its title grows up to this limit. */
export const TAB_TITLE_MAX_SCALE = 1.5;

/** Title of the signed-in tab screens. Without a limit, large text is cut off by the header. */
export function TabTitle({
  children,
  style,
}: {
  children: string;
  style?: React.ComponentProps<typeof Animated.Text>['style'];
}) {
  return (
    <Animated.Text
      role="heading"
      aria-level={1}
      numberOfLines={1}
      maxFontSizeMultiplier={TAB_TITLE_MAX_SCALE}
      style={style}
    >
      {children}
    </Animated.Text>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: t.fonts.medium, fontSize: 12, textAlign: 'center', maxWidth: '100%' },
});
