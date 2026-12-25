import { View } from 'react-native';
import { type Href, useRouter } from 'expo-router';
import { Screen } from '../../src/components/screen';
import { Button, Card, Heading } from '../../src/components/ui';
import { LegalDocumentLinks, legalRoute } from '../../src/components/legal-document';
import { OwnProfileSection } from '../../src/components/own-profile-section';
import { isDevelopment } from '../../src/lib/config';
import { useOptionalNotifications } from '../../src/providers/notifications-context';

export default function OwnerAccountScreen() {
  const router = useRouter();
  const notifications = useOptionalNotifications();
  const unreadCount = notifications?.unreadCount ?? null;
  const showUnread = unreadCount !== null && unreadCount > 0;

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
          <Button
            label={showUnread ? `Notifications (${unreadCount})` : 'Notifications'}
            accessibilityLabel={
              showUnread ? `Notifications, ${unreadCount} unread` : 'Notifications'
            }
            variant="secondary"
            onPress={() => router.push('/owner/notifications' as Href)}
          />
          <Button
            label="My reports"
            variant="secondary"
            onPress={() => router.push('/owner/reports' as Href)}
          />
          {__DEV__ && isDevelopment() && (
            <Button
              label="Component Showcase"
              variant="secondary"
              onPress={() => router.push('/showcase')}
            />
          )}
          <Button label="Explore stays" variant="ghost" onPress={() => router.push('/')} />
          <Button
            label="Search stays"
            variant="ghost"
            onPress={() => router.push('/search' as Href)}
          />
        </View>
      </Card>

      <Card>
        <Heading>Policies and help</Heading>
        <LegalDocumentLinks onOpen={(id) => router.push(legalRoute(id))} />
      </Card>
    </Screen>
  );
}
