import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { tokens as t } from '../theme';

/** Section title with an optional violet link, which `accessibilityLabel` describes in full. */
export function HomeSectionHeader({
  title,
  link,
}: {
  title: string;
  link?: { label: string; accessibilityLabel: string; onPress: () => void } | undefined;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <View style={styles.row}>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      {link && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={link.accessibilityLabel}
          onPress={link.onPress}
          onPressIn={() => setPressed(true)}
          onPressOut={() => setPressed(false)}
          style={[styles.link, pressed ? { opacity: 0.6 } : null]}
        >
          <Text style={styles.linkText}>{link.label}</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // Very large text: the link moves below the title rather than splitting its words.
    flexWrap: 'wrap',
    columnGap: 12,
    paddingHorizontal: 20,
  },
  title: {
    flexShrink: 1,
    fontFamily: t.fonts.bold,
    fontSize: 19,
    lineHeight: 26,
    color: t.colors.navy,
  },
  link: {
    minHeight: t.target,
    minWidth: t.target,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  linkText: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.violet },
});
