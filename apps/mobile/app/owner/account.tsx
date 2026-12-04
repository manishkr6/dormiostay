import { useAuth } from '../../src/providers/auth-context';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Screen } from '../../src/components/screen';
import { Badge, Body, Button, Card, Heading } from '../../src/components/ui';
import { isDevelopment } from '../../src/lib/config';

export default function OwnerAccountScreen() {
  const { user, profile, logout } = useAuth();
  const router = useRouter();

  return (
    <Screen title="Owner Account" subtitle="Your DormioStay account" safeBottom={false}>
      <Card>
        <Badge label="Owner account" tone="info" />
        <Heading>{profile?.full_name ?? user?.email}</Heading>
        <Body>{user?.email}</Body>
        <Button label="Sign Out" onPress={() => void logout()} />
      </Card>

      <Card>
        <Heading>Navigation Shortcuts</Heading>
        <View style={{ gap: 12 }}>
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
