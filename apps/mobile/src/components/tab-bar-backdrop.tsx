import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useFloatingTabBarTop } from './floating-tab-bar';

const FADE = 20;

/**
 * Covers the page behind and below the floating tab bar, down to the bottom edge of the screen, so
 * that no half-cut content shows under the pill. Content fades out just above it. The covered part
 * also takes touches, because whatever lies there cannot be seen.
 */
export function TabBarBackdrop({ color }: { color: string }) {
  const height = useFloatingTabBarTop();
  return (
    <View
      style={[styles.frame, { height: height + FADE }]}
      pointerEvents="box-none"
      testID="tab-bar-backdrop"
    >
      <View pointerEvents="none">
        <Svg width="100%" height={FADE} accessible={false}>
          <Defs>
            <LinearGradient id="tab-bar-fade" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={color} stopOpacity={0} />
              <Stop offset="1" stopColor={color} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height={FADE} fill="url(#tab-bar-fade)" />
        </Svg>
      </View>
      <View
        style={{ height, backgroundColor: color }}
        onStartShouldSetResponder={() => true}
        testID="tab-bar-backdrop-solid"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
