import { View } from 'react-native';
import { type Href, useRouter } from 'expo-router';
import { Screen } from '../../src/components/screen';
import { Button, Card, Heading } from '../../src/components/ui';
import { OwnProfileSection } from '../../src/components/own-profile-section';
import { isDevelopment } from '../../src/lib/config';

export default function OwnerAccountScreen() {
  const router = useRouter();

  return (
    <Screen title="Owner Account" subtitle="Your DormioStay account" safeBottom={false}>
      <OwnProfileSection expectedRole="owner" />

      <Card>
        <Heading>Navigation Shortcuts</Heading>
        <View style={{ gap: 12 }}>
          <Button
            label="Host Verification Application"
            variant="primary"
            onPress={() => router.push('/owner/application' as Href)}
          />
          {isDevelopment() && (
            <Button
              label="Component Showcase"
              variant="secondary"
              onPress={() => router.push('/showcase')}
            />
          )}
          <Button label="Exit to Public Explore" variant="ghost" onPress={() => router.push('/')} />
        </View>
      </Card>
    </Screen>
  );
}
