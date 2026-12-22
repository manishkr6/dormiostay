import { StyleSheet, Text, View, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Bell, CheckCircle2, ArrowRight } from 'lucide-react-native';
import { Screen } from '../../src/components/screen';
import { Button, Card } from '../../src/components/ui';
import { BottomTabBar } from '../../src/components/bottom-tab-bar';
import { NotificationInbox } from '../../src/components/notifications/NotificationInbox';
import { useOptionalAuth } from '../../src/providers/auth-context';
import { useSession } from '../../src/providers/session-context';

export default function TenantNotificationsScreen() {
  const router = useRouter();
  const auth = useOptionalAuth();
  const { isGuest, setIntendedDestination } = useSession();

  const handleSignIn = () => {
    setIntendedDestination('/tenant/notifications');
    router.push('/auth/login');
  };

  const handleSignUp = () => {
    setIntendedDestination('/tenant/notifications');
    router.push('/auth/signup');
  };

  if (isGuest || !auth || auth.status !== 'authenticated' || auth.user?.role !== 'tenant') {
    return (
      <View style={styles.screenWrapper}>
        <Screen
          title="Notifications"
          subtitle="Visit updates and account alerts"
          safeBottom={false}
        >
          <View style={styles.guestContainer}>
            <Card style={styles.guestHeroCard}>
              <View style={styles.guestIconBadge}>
                <Bell size={28} color="#7C3AED" accessible={false} />
              </View>

              <Text style={styles.guestTitle}>Stay Updated on Sikkim Stays</Text>
              <Text style={styles.guestDescription}>
                Sign in to receive in-app notifications when your visit requests are accepted,
                rescheduled, or updated by property owners.
              </Text>

              <View style={styles.benefitList}>
                <View style={styles.benefitRow}>
                  <CheckCircle2 size={18} color="#16A34A" accessible={false} />
                  <Text style={styles.benefitText}>
                    In-app inbox updates for every visit request decision
                  </Text>
                </View>
                <View style={styles.benefitRow}>
                  <CheckCircle2 size={18} color="#16A34A" accessible={false} />
                  <Text style={styles.benefitText}>
                    Clear unread tracking across your stays and visits
                  </Text>
                </View>
              </View>

              <View style={styles.actionButtons}>
                <Button label="Sign In to View Alerts" variant="primary" onPress={handleSignIn} />
                <Button label="Create Student Account" variant="secondary" onPress={handleSignUp} />
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Continue exploring Sikkim stays"
                onPress={() => router.push('/')}
                style={styles.exploreLink}
              >
                <Text style={styles.exploreLinkText}>Continue Exploring Stays</Text>
                <ArrowRight size={16} color="#7C3AED" accessible={false} />
              </Pressable>
            </Card>
          </View>
        </Screen>

        <BottomTabBar activeTab="notifications" />
      </View>
    );
  }

  return (
    <NotificationInbox
      role="tenant"
      title="Notifications"
      subtitle="Visit updates and account alerts"
    />
  );
}

const styles = StyleSheet.create({
  screenWrapper: {
    flex: 1,
    backgroundColor: '#FAF9F6',
  },
  guestContainer: {
    paddingTop: 12,
  },
  guestHeroCard: {
    padding: 24,
    alignItems: 'center',
  },
  guestIconBadge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#F3E8FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  guestTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#1E1B4B',
    textAlign: 'center',
    marginBottom: 8,
  },
  guestDescription: {
    fontSize: 15,
    lineHeight: 22,
    color: '#64748B',
    textAlign: 'center',
    marginBottom: 20,
  },
  benefitList: {
    width: '100%',
    gap: 12,
    marginBottom: 24,
  },
  benefitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  benefitText: {
    flex: 1,
    fontSize: 14,
    color: '#334155',
    lineHeight: 20,
  },
  actionButtons: {
    width: '100%',
    gap: 12,
    marginBottom: 16,
  },
  exploreLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  exploreLinkText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#7C3AED',
  },
});
