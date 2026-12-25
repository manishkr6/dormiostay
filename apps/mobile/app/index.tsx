import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ExploreHome } from '../src/components/explore-home';
import { BottomTabBar } from '../src/components/bottom-tab-bar';
import { useOptionalAuth } from '../src/providers/auth-context';
import { useSession } from '../src/providers/session-context';
import { tokens as t } from '../src/theme';

/** Public Explore: browsing needs no account or stored credential. */
export default function ExploreScreen() {
  const router = useRouter();
  const auth = useOptionalAuth();
  const { isAuthenticated, hasSeenWelcome, isWelcomeReady } = useSession();
  // Until the stored session is restored, nobody knows yet whether this is a guest.
  const checkingSession = auth?.status === 'loading';

  useEffect(() => {
    if (isWelcomeReady && !checkingSession && !isAuthenticated && !hasSeenWelcome) {
      router.replace('/welcome');
    }
  }, [isWelcomeReady, checkingSession, isAuthenticated, hasSeenWelcome, router]);

  // A later check, on return to the app, keeps the page of a known user or a browsing guest.
  if (!auth?.user && (!isWelcomeReady || (checkingSession && !hasSeenWelcome))) {
    return (
      <View style={[styles.screen, styles.centered]}>
        <ActivityIndicator accessibilityLabel="Checking session" color={t.colors.violet} />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <ExploreHome />
      <BottomTabBar activeTab="explore" overlay />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: t.colors.ivory },
  centered: { alignItems: 'center', justifyContent: 'center' },
});
