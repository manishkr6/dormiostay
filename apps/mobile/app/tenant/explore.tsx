import { useRouter } from 'expo-router';
import { ExploreScreen } from '../../src/components/explore/explore-screen';

/** Student Explore tab: the same screen as `/search`, which stays open between tab changes. */
export default function TenantExploreScreen() {
  const router = useRouter();
  return <ExploreScreen onGoHome={() => router.navigate('/tenant')} />;
}
