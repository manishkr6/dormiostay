import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ExploreHome } from '../src/components/explore-home';
import { BottomTabBar } from '../src/components/bottom-tab-bar';
import { useSession } from '../src/providers/session-context';
import { tokens as t } from '../src/theme';

/** Public Explore: browsing needs no account or stored credential. */
export default function ExploreScreen() {
  const router = useRouter();
  const { isAuthenticated, hasSeenWelcome, isWelcomeReady } = useSession();

  useEffect(() => {
    if (isWelcomeReady && !isAuthenticated && !hasSeenWelcome) {
      router.replace('/welcome');
    }
  }, [isWelcomeReady, isAuthenticated, hasSeenWelcome, router]);

  return (
    <View style={styles.screen}>
      <ExploreHome />
      <BottomTabBar activeTab="explore" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: t.colors.ivory },
});
