import { useState } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

/**
 * A Pressable with a pressed look. NativeWind wraps Pressable and silently drops a style given as a
 * function (`style={({ pressed }) => …}`), which leaves no layout or colours at all, so the pressed
 * state is kept here and only plain styles are passed on.
 */
export function StyledPressable({
  style,
  pressedStyle,
  onPressIn,
  onPressOut,
  ...rest
}: Omit<PressableProps, 'style'> & {
  style: StyleProp<ViewStyle>;
  pressedStyle?: StyleProp<ViewStyle>;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      {...rest}
      onPressIn={(event) => {
        setPressed(true);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        setPressed(false);
        onPressOut?.(event);
      }}
      style={[style, pressed ? pressedStyle : null]}
    />
  );
}
