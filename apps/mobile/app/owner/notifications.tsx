import { NotificationInbox } from '../../src/components/notifications/NotificationInbox';
import { useAuth } from '../../src/providers/auth-context';

export default function OwnerNotificationsScreen() {
  const { user } = useAuth();
  if (user?.role !== 'owner') return null;

  return (
    <NotificationInbox
      role="owner"
      variant="owner"
      title="Notifications"
      subtitle="Host application, listing, and visit updates"
    />
  );
}
