import { StyleSheet, Text, View, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Bell, CheckCircle2, ArrowRight } from 'lucide-react-native';
import { Screen } from '../../src/components/screen';
import { tenantCard } from '../../src/components/tenant-ui';
import { Button, Card } from '../../src/components/ui';
import { BottomTabBar } from '../../src/components/bottom-tab-bar';
import { NotificationInbox } from '../../src/components/notifications/NotificationInbox';
import { useOptionalAuth } from '../../src/providers/auth-context';
import { useSession } from '../../src/providers/session-context';
import { tokens as t } from '../../src/theme';

const CANVAS_BG = '#f5f4fa';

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
      <View style={[styles.screenWrapper, { backgroundColor: CANVAS_BG }]}>
        <Screen backgroundColor={CANVAS_BG} safeBottom={false} noPadding>
          <View style={styles.guestContainer}>
            <View style={styles.guestHeader}>
              <Text accessibilityRole="header" style={styles.guestPageTitle}>
                Alerts
              </Text>
              <Text style={styles.guestPageSubtitle}>Visit updates and account alerts</Text>
            </View>
            <Card style={styles.guestHeroCard}>
              <View style={styles.guestIconBadge}>
                <Bell size={28} color={t.colors.violet} accessible={false} />
              </View>

              <Text style={styles.guestTitle}>Stay Updated on Sikkim Stays</Text>
              <Text style={styles.guestDescription}>
                Sign in to receive in-app notifications when your visit requests are accepted,
                rescheduled, or updated by property owners.
              </Text>

              <View style={styles.benefitList}>
                <View style={styles.benefitRow}>
                  <CheckCircle2 size={18} color={t.colors.success} accessible={false} />
                  <Text style={styles.benefitText}>
                    In-app inbox updates for every visit request decision
                  </Text>
                </View>
                <View style={styles.benefitRow}>
                  <CheckCircle2 size={18} color={t.colors.success} accessible={false} />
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
                <ArrowRight size={16} color={t.colors.violet} accessible={false} />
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
      variant="tenant"
      title="Alerts"
      subtitle="Visit updates and account alerts"
    />
  );
}

const styles = StyleSheet.create({
  screenWrapper: {
    flex: 1,
    backgroundColor: t.colors.surface,
  },
  guestContainer: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 20,
    gap: 14,
  },
  guestHeader: {
    gap: 2,
    paddingHorizontal: 2,
  },
  guestPageTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 26,
    lineHeight: 32,
    color: t.colors.navy,
    letterSpacing: -0.3,
  },
  guestPageSubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: t.colors.slate,
  },
  guestHeroCard: {
    ...tenantCard,
    padding: t.spacing.xxl,
    alignItems: 'center',
  },
  guestIconBadge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  guestTitle: {
    fontFamily: t.fonts.heading,
    fontSize: 20,
    lineHeight: 28,
    color: t.colors.navy,
    textAlign: 'center',
    marginBottom: 8,
  },
  guestDescription: {
    fontFamily: t.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: t.colors.slate,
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
    fontFamily: t.fonts.medium,
    fontSize: 14,
    color: t.colors.charcoal,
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
    minHeight: t.target,
    paddingVertical: 8,
  },
  exploreLinkText: {
    flexShrink: 1,
    fontFamily: t.fonts.bold,
    fontSize: 15,
    color: t.colors.violet,
  },
});
