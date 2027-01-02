import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import dormioStayLogo from '../../assets/dormiostay-logo.png';
import { BrandWordmark } from './brand-wordmark';
import { tokens as t } from '../theme';

let hasPlayedLaunchIntro = false;

export function shouldPlayLaunchIntro() {
  return !hasPlayedLaunchIntro;
}

type LaunchIntroOverlayProps = {
  start: boolean;
  onFinish: () => void;
};

export function LaunchIntroOverlay({ start, onFinish }: LaunchIntroOverlayProps) {
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(() => {
    if (hasPlayedLaunchIntro) return false;
    hasPlayedLaunchIntro = true;
    return true;
  });
  const [logoLoaded, setLogoLoaded] = useState(false);
  const finished = useRef(false);
  const skipping = useRef(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const ringOne = useSharedValue(0);
  const ringTwo = useSharedValue(0);
  const logoScale = useSharedValue(1);
  const logoY = useSharedValue(0);
  const glowOpacity = useSharedValue(0);
  const wordmarkOpacity = useSharedValue(reducedMotion ? 1 : 0);
  const wordmarkY = useSharedValue(reducedMotion ? 0 : 16);
  const progress = useSharedValue(0);
  const exitOpacity = useSharedValue(1);
  const exitScale = useSharedValue(1);

  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setVisible(false);
    onFinish();
  };

  const finishFromUI = (completed: boolean | undefined) => {
    'worklet';
    if (completed) scheduleOnRN(finish);
  };

  const ringOneStyle = useAnimatedStyle(() => ({
    opacity: reducedMotion ? 0 : interpolate(ringOne.value, [0, 1], [0.55, 0]),
    transform: [{ scale: interpolate(ringOne.value, [0, 1], [0.75, 1.85]) }],
  }));
  const ringTwoStyle = useAnimatedStyle(() => ({
    opacity: reducedMotion ? 0 : interpolate(ringTwo.value, [0, 1], [0.4, 0]),
    transform: [{ scale: interpolate(ringTwo.value, [0, 1], [0.75, 2.15]) }],
  }));
  const logoStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: reducedMotion ? 0 : logoY.value },
      { scale: reducedMotion ? 1 : logoScale.value },
    ],
  }));
  const glowStyle = useAnimatedStyle(() => ({ opacity: reducedMotion ? 0 : glowOpacity.value }));
  const wordmarkStyle = useAnimatedStyle(() => ({
    opacity: wordmarkOpacity.value,
    transform: [{ translateY: wordmarkY.value }],
  }));
  const progressStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: progress.value }],
  }));
  const exitStyle = useAnimatedStyle(() => ({
    opacity: exitOpacity.value,
    transform: [{ scale: exitScale.value }],
  }));

  useEffect(() => {
    if (!visible || !start) return;
    const safetyTimer = setTimeout(finish, reducedMotion ? 850 : 1850);
    timers.current.push(safetyTimer);
    return () => {
      clearTimeout(safetyTimer);
      timers.current = timers.current.filter((timer) => timer !== safetyTimer);
    };
    // Safety is started at the root layout handoff, independently of image decode readiness.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reducedMotion, start]);

  useEffect(() => {
    if (!visible || !start || !logoLoaded) return;

    const reduced = reducedMotion;
    const exitDuration = reduced ? 180 : 260;

    if (!reduced) {
      ringOne.set(withTiming(1, { duration: 950, easing: Easing.out(Easing.cubic) }));
      ringTwo.set(
        withDelay(200, withTiming(1, { duration: 950, easing: Easing.out(Easing.cubic) })),
      );
      logoScale.set(
        withSequence(
          withSpring(1.08, { damping: 14, stiffness: 190 }),
          withSpring(1, { damping: 16, stiffness: 170 }),
        ),
      );
      glowOpacity.set(withTiming(0.18, { duration: 420, easing: Easing.out(Easing.cubic) }));
      logoY.set(
        withDelay(420, withTiming(-28, { duration: 420, easing: Easing.out(Easing.cubic) })),
      );
      wordmarkOpacity.set(
        withDelay(400, withTiming(1, { duration: 500, easing: Easing.out(Easing.cubic) })),
      );
      wordmarkY.set(
        withDelay(400, withTiming(0, { duration: 500, easing: Easing.out(Easing.cubic) })),
      );
      progress.set(
        withDelay(400, withTiming(1, { duration: 950, easing: Easing.inOut(Easing.quad) })),
      );
    } else {
      wordmarkOpacity.set(1);
      wordmarkY.set(0);
    }

    exitOpacity.set(
      withDelay(
        reduced ? 300 : 1380,
        withTiming(0, { duration: exitDuration, easing: Easing.out(Easing.cubic) }, finishFromUI),
      ),
    );
    exitScale.set(withDelay(reduced ? 300 : 1380, withTiming(1.03, { duration: exitDuration })));
    return () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
      [
        ringOne,
        ringTwo,
        logoScale,
        logoY,
        glowOpacity,
        wordmarkOpacity,
        wordmarkY,
        progress,
        exitOpacity,
        exitScale,
      ].forEach(cancelAnimation);
    };
    // The module-level first-launch decision and animation values are stable for this instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reducedMotion, start, logoLoaded]);

  const skip = () => {
    skipping.current = true;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    [
      ringOne,
      ringTwo,
      logoScale,
      logoY,
      glowOpacity,
      wordmarkOpacity,
      wordmarkY,
      progress,
      exitOpacity,
      exitScale,
    ].forEach(cancelAnimation);
    exitOpacity.set(withTiming(0, { duration: 150 }, finishFromUI));
    exitScale.set(withTiming(1.03, { duration: 150 }));
    timers.current.push(setTimeout(finish, 170));
  };

  if (!visible) return null;

  return (
    <Animated.View
      testID="launch-intro-overlay"
      pointerEvents="auto"
      style={[styles.overlay, exitStyle]}
    >
      <View pointerEvents="none" style={styles.centerMark}>
        <Animated.View testID="launch-intro-ripple-one" style={[styles.ring, ringOneStyle]} />
        <Animated.View testID="launch-intro-ripple-two" style={[styles.ring, ringTwoStyle]} />
        <Animated.View style={[styles.softGlow, glowStyle]} />
        <Animated.Image
          testID="launch-intro-logo"
          source={dormioStayLogo}
          resizeMode="contain"
          fadeDuration={0}
          onLoad={() => {
            if (!skipping.current) setLogoLoaded(true);
          }}
          accessibilityLabel="DormioStay logo"
          style={[styles.logo, logoStyle]}
        />
      </View>

      <Animated.View style={[styles.wordmarkBlock, { top: '50%', marginTop: 58 }, wordmarkStyle]}>
        <BrandWordmark size="lg" />
        <Text style={styles.tagline}>Find your home away from home</Text>
        <View testID="launch-intro-progress-track" style={styles.progressTrack}>
          <Animated.View
            testID="launch-intro-progress"
            style={[styles.progressFill, progressStyle]}
          />
        </View>
      </Animated.View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Skip intro"
        hitSlop={8}
        onPress={skip}
        style={[styles.skip, { top: Math.max(insets.top, 8), right: Math.max(insets.right, 12) }]}
      >
        <Text style={styles.skipText}>Skip</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 1000,
    alignItems: 'center',
    backgroundColor: t.colors.ivory,
  },
  centerMark: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: 96,
    height: 96,
    marginLeft: -48,
    marginTop: -48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    ...StyleSheet.absoluteFill,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(109,74,255,0.2)',
    backgroundColor: t.colors.lavender,
  },
  softGlow: {
    ...StyleSheet.absoluteFill,
    borderRadius: 999,
    backgroundColor: 'rgba(109,74,255,0.12)',
  },
  logo: {
    width: 96,
    height: 96,
    borderRadius: 48,
  },
  wordmarkBlock: {
    position: 'absolute',
    left: 12,
    right: 12,
    alignItems: 'center',
  },
  tagline: {
    marginTop: 7,
    color: t.colors.slate,
    fontFamily: t.fonts.body,
    fontSize: 14,
  },
  progressTrack: {
    width: 64,
    height: 3,
    marginTop: 14,
    overflow: 'hidden',
    borderRadius: 99,
    backgroundColor: t.colors.lavender,
  },
  progressFill: {
    width: '100%',
    height: '100%',
    borderRadius: 99,
    backgroundColor: t.colors.violet,
    transformOrigin: 'left',
  },
  skip: {
    position: 'absolute',
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.lavender,
  },
  skipText: {
    color: t.colors.violetPressed,
    fontFamily: t.fonts.medium,
    fontSize: 14,
  },
});
