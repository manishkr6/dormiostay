import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BottomTabBar } from '../src/components/bottom-tab-bar';
import { ExploreScreen } from '../src/components/explore/explore-screen';

/** Public Explore: guests, owners and every search link. */
export default function SearchScreen() {
  const router = useRouter();
  return (
    <View style={styles.screen}>
      <ExploreScreen onGoHome={() => router.dismissTo('/')} />
      <BottomTabBar activeTab="explore" overlay />
    </View>
  );
}

const styles = StyleSheet.create({ screen: { flex: 1 } });
