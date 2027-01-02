import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
} from '@expo-google-fonts/inter';
import { PlayfairDisplay_600SemiBold } from '@expo-google-fonts/playfair-display';
import { AppProviders } from '../src/providers/app-providers';
import { tokens as t } from '../src/theme';
import { OwnerOnboardingGate } from '../src/components/owner/OwnerOnboardingGate';
import { useOwnerLock } from '../src/hooks/use-owner-lock';
import { initTelemetry } from '../src/lib/telemetry';
import { LaunchIntroOverlay, shouldPlayLaunchIntro } from '../src/components/LaunchIntroOverlay';
import { LaunchIntroActiveProvider } from '../src/providers/launch-intro-context';

// Initialize Sentry telemetry with strict event redaction (safe no-op when DSN is unset)
initTelemetry();

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const splashHidden = useRef(false);
  const [launchIntroReady, setLaunchIntroReady] = useState(false);
  const [launchIntroActive, setLaunchIntroActive] = useState(shouldPlayLaunchIntro);
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    PlayfairDisplay_600SemiBold,
  });

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <View
      style={{ flex: 1, backgroundColor: t.colors.ivory }}
      onLayout={() => {
        if (splashHidden.current) return;
        splashHidden.current = true;
        void SplashScreen.hideAsync()
          .catch(() => {})
          .then(() => {
            requestAnimationFrame(() => setLaunchIntroReady(true));
          });
      }}
    >
      <LaunchIntroActiveProvider value={launchIntroActive}>
        <AppProviders>
          <StatusBar style="dark" />
          <OwnerOnboardingGate>
            <RootNavigator />
          </OwnerOnboardingGate>
          <LaunchIntroOverlay
            start={launchIntroReady}
            onFinish={() => setLaunchIntroActive(false)}
          />
        </AppProviders>
      </LaunchIntroActiveProvider>
    </View>
  );
}

function RootNavigator() {
  // A locked Owner has nowhere to swipe back to.
  const locked = useOwnerLock().state !== 'open';
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: t.colors.ivory },
        headerTintColor: t.colors.indigo,
        headerTitleStyle: {
          fontFamily: t.fonts.heading,
          fontSize: 20,
          color: t.colors.indigo,
        },
        contentStyle: { backgroundColor: t.colors.ivory },
        headerShadowVisible: false,
      }}
    >
      <Stack.Screen
        name="index"
        options={{
          title: 'Home',
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="welcome"
        options={{
          title: 'Welcome',
          headerShown: false,
          gestureEnabled: false,
        }}
      />
      <Stack.Screen
        name="search"
        // A tab for everyone without the signed-in tabs: no slide, and no edge swipe over the map.
        options={{ title: 'Explore', headerShown: false, animation: 'none', gestureEnabled: false }}
      />
      <Stack.Screen
        name="properties/[slug]"
        options={{ title: 'Property details', headerShown: false }}
      />
      <Stack.Screen name="help" options={{ title: 'Help & Support', headerShown: false }} />
      <Stack.Screen
        name="legal/[id]"
        options={{ title: 'Policies and help', headerShown: false }}
      />
      <Stack.Screen name="showcase" options={{ title: 'Component Showcase' }} />
      <Stack.Screen name="auth" options={{ headerShown: false }} />
      <Stack.Screen name="tenant" options={{ headerShown: false }} />
      <Stack.Screen name="owner" options={{ headerShown: false, gestureEnabled: !locked }} />
      <Stack.Screen name="+not-found" options={{ title: 'Not Found' }} />
    </Stack>
  );
}
