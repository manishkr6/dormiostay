import { useEffect, useState } from 'react';
import { AccessibilityInfo, AppState, StyleSheet, View, type AppStateStatus } from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import heroBackdrop from '../../assets/sikkim-auth-bg.webp';
import { useLaunchIntroActive } from '../providers/launch-intro-context';
import { clampOverlayOpacity, isHttpsUrl, type PublicHomeHeroTheme } from '../lib/home-hero-api';

function HeroVideoLayer({
  uri,
  onReady,
  onError,
  visible,
}: {
  uri: string;
  onReady: () => void;
  onError: () => void;
  visible: boolean;
}) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = true;
    instance.muted = true;
    instance.play();
  });

  useEffect(() => {
    const subscription = player.addListener('statusChange', ({ status }) => {
      if (status === 'error') onError();
    });
    return () => {
      subscription.remove();
    };
  }, [player, onError]);

  return (
    <View
      testID="home-hero-video-wrap"
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, visible ? styles.videoVisible : styles.videoHidden]}
    >
      <VideoView
        testID="home-hero-video"
        player={player}
        contentFit="cover"
        nativeControls={false}
        fullscreenOptions={{ enable: false }}
        allowsPictureInPicture={false}
        surfaceType="textureView"
        onFirstFrameRender={onReady}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

export interface DynamicHomeHeroMediaProps {
  theme: PublicHomeHeroTheme | null;
  /** True while the Home screen is focused; pauses/releases video on blur. */
  isFocused: boolean;
}

/**
 * Layered Home hero backdrop:
 * 1. Bundled local Sikkim sunrise fallback image (always mounted underneath).
 * 2. Remote theme image or video poster (`cover` fit, falls back to local image on error).
 * 3. Muted looping `expo-video` layer (only when focused, foregrounded, and reduced motion is off).
 * 4. Smooth dark navy/indigo gradient scrim driven by clamped `overlay_opacity`.
 */
export function DynamicHomeHeroMedia({ theme, isFocused }: DynamicHomeHeroMediaProps) {
  const launchIntroActive = useLaunchIntroActive();
  const [reducedMotion, setReducedMotion] = useState(false);
  const [appState, setAppState] = useState<AppStateStatus>(AppState.currentState);
  const [failedMediaUri, setFailedMediaUri] = useState<string | null>(null);
  const [failedPosterUri, setFailedPosterUri] = useState<string | null>(null);
  const [readyVideoUri, setReadyVideoUri] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReducedMotion(enabled);
      })
      .catch(() => {});
    const reduceSub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      setReducedMotion(enabled);
    });
    const appSub = AppState.addEventListener('change', (nextState) => {
      setAppState(nextState);
    });
    return () => {
      active = false;
      reduceSub.remove();
      appSub.remove();
    };
  }, []);

  const validTheme = theme && isHttpsUrl(theme.effective_media_url) ? theme : null;
  const imageUri =
    validTheme?.media_type === 'image' && failedMediaUri !== validTheme.effective_media_url
      ? validTheme.effective_media_url
      : null;
  const posterUri =
    validTheme?.media_type === 'video' &&
    validTheme.effective_poster_url &&
    isHttpsUrl(validTheme.effective_poster_url) &&
    failedPosterUri !== validTheme.effective_poster_url
      ? validTheme.effective_poster_url
      : null;

  const canPlayVideo =
    validTheme?.media_type === 'video' &&
    isFocused &&
    !launchIntroActive &&
    appState === 'active' &&
    !reducedMotion &&
    failedMediaUri !== validTheme.effective_media_url;

  const opacity = validTheme ? clampOverlayOpacity(validTheme.overlay_opacity) : null;
  const topStop = opacity !== null ? opacity : 0.62;
  const midStop = opacity !== null ? Math.max(0.2, opacity - 0.14) : 0.34;
  const lowStop = opacity !== null ? Math.min(0.84, opacity + 0.18) : 0.68;
  const bottomStop = opacity !== null ? Math.min(0.96, opacity + 0.36) : 0.96;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {/* Zero-flash bundled Sikkim sunrise fallback */}
      <Image
        testID="home-hero-fallback-image"
        source={heroBackdrop as number}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        contentPosition={{ top: '26%', left: '50%' }}
        accessible={false}
      />

      {imageUri ? (
        <Image
          testID="home-hero-remote-image"
          key={imageUri}
          source={{ uri: imageUri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          onError={() => setFailedMediaUri(imageUri)}
          accessible={false}
        />
      ) : null}

      {posterUri ? (
        <Image
          testID="home-hero-poster-image"
          key={posterUri}
          source={{ uri: posterUri }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          onError={() => setFailedPosterUri(posterUri)}
          accessible={false}
        />
      ) : null}

      {canPlayVideo && validTheme ? (
        <HeroVideoLayer
          key={validTheme.effective_media_url}
          uri={validTheme.effective_media_url}
          visible={readyVideoUri === validTheme.effective_media_url}
          onReady={() => setReadyVideoUri(validTheme.effective_media_url)}
          onError={() => setFailedMediaUri(validTheme.effective_media_url)}
        />
      ) : null}

      {/* Non-transparent dark navy/indigo gradient scrim guaranteeing readable hero copy */}
      <View
        testID="home-hero-scrim"
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: `rgba(30,27,75,${(opacity !== null ? opacity * 0.45 : 0.18).toFixed(2)})`,
          },
        ]}
      >
        <Svg
          style={StyleSheet.absoluteFill}
          width="100%"
          height="100%"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          pointerEvents="none"
        >
          <Defs>
            <LinearGradient
              id="heroScrim"
              x1="0"
              y1="0"
              x2="0"
              y2="100"
              gradientUnits="userSpaceOnUse"
            >
              <Stop offset="0" stopColor="#1e1b4b" stopOpacity={topStop} />
              <Stop offset="0.38" stopColor="#1e1b4b" stopOpacity={midStop} />
              <Stop offset="0.68" stopColor="#1e1b4b" stopOpacity={lowStop} />
              <Stop offset="1" stopColor="#1e1b4b" stopOpacity={bottomStop} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100" height="100" fill="url(#heroScrim)" />
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  videoHidden: { opacity: 0 },
  videoVisible: { opacity: 1 },
});
