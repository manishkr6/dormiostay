import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import hillside from '../../assets/sikkim-auth-bg.webp';
import { tokens as t } from '../theme';

/** Explains the visit steps. The photo fades into the card so the text stays on plain navy. */
export function VisitsBanner({ onLearnMore }: { onLearnMore: () => void }) {
  const [pressed, setPressed] = useState(false);
  const [height, setHeight] = useState(0);
  return (
    <View style={styles.card}>
      <View
        style={styles.photo}
        pointerEvents="none"
        onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}
      >
        <Image
          source={hillside as number}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          contentPosition={{ right: 0, top: '66%' }}
          accessible={false}
        />
        {/* The key redraws the fade when larger text or rotation changes the card height. */}
        <Svg key={height} style={StyleSheet.absoluteFill} width="100%" height="100%">
          <Defs>
            <LinearGradient id="fade" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor={t.colors.navy} stopOpacity={1} />
              <Stop offset="0.7" stopColor={t.colors.navy} stopOpacity={0.1} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#fade)" />
        </Svg>
      </View>
      <View style={styles.copy}>
        <Text accessibilityRole="header" style={styles.title}>
          How Visits Work
        </Text>
        <Text style={styles.steps}>Request visit → Owner reviews → Phone shared on accept</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Learn more about visits"
          hitSlop={8}
          onPress={onLearnMore}
          onPressIn={() => setPressed(true)}
          onPressOut={() => setPressed(false)}
          style={[styles.button, pressed ? { opacity: 0.75 } : null]}
        >
          <Text style={styles.buttonText}>Learn More →</Text>
        </Pressable>
        <Text style={styles.caption}>Zero brokerage • 100% Free</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 20,
    marginTop: 20,
    overflow: 'hidden',
    borderRadius: 20,
    backgroundColor: t.colors.navy,
  },
  photo: { position: 'absolute', top: 0, right: 0, bottom: 0, width: '48%' },
  copy: { width: '66%', padding: 16, gap: 7, alignItems: 'flex-start' },
  title: { fontFamily: t.fonts.bold, fontSize: 17, lineHeight: 23, color: t.colors.surface },
  steps: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: 'rgba(255,255,255,0.88)',
  },
  button: {
    minHeight: 34,
    marginVertical: 3,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: t.colors.surface,
  },
  buttonText: { fontFamily: t.fonts.bold, fontSize: 13, color: t.colors.navy },
  caption: { fontFamily: t.fonts.medium, fontSize: 11, color: t.colors.brandWordmarkStayDark },
});
