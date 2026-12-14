import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Screen } from '../../src/components/screen';
import { Body, Button, Card, Heading } from '../../src/components/ui';

/**
 * Property detail destination for public discovery. The full detail page is T-27M; this keeps
 * navigation honest and does not fetch or show any private property data.
 */
export default function PropertyDetailPlaceholderScreen() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug?: string | string[] }>();
  const value = Array.isArray(slug) ? slug[0] : slug;

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Property details' }} />
      <Card>
        <Heading>Property details are coming soon</Heading>
        <Body muted>
          Full photos, rooms, rules and visit requests arrive in a later release. You can keep
          exploring other stays meanwhile.
        </Body>
        {value ? <Body muted>{`Listing reference: ${value}`}</Body> : null}
        <Button
          label="Back to results"
          variant="secondary"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
      </Card>
    </Screen>
  );
}
