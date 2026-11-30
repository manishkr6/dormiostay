import { StyleSheet, Text, View, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Bell, CheckCircle2, ArrowRight } from 'lucide-react-native';
import { Screen } from '../../src/components/screen';
import { Button, Card, EmptyState } from '../../src/components/ui';
import { BottomTabBar } from '../../src/components/bottom-tab-bar';
import { useSession } from '../../src/providers/session-context';
import { tokens as t } from '../../src/theme';

export default function TenantNotificationsScreen() {
  const router = useRouter();
  const { isGuest, setIntendedDestination } = useSession();

  const handleSignIn = () => {
    setIntendedDestination('/tenant/notifications');
    router.push('/auth/login');
  };

  const handleSignUp = () => {
    setIntendedDestination('/tenant/notifications');
    router.push('/auth/signup');
  };

  return (
    <View style={styles.screenWrapper}>
      <Screen
        title="Notifications"
        subtitle="Visit updates, price drops, and owner messages"
        safeBottom={false}
      >
        {isGuest ? (
          <View style={styles.guestContainer}>
            <Card style={styles.guestHeroCard}>
              <View style={styles.guestIconBadge}>
                <Bell size={28} color="#7C3AED" />
              </View>

              <Text style={styles.guestTitle}>Stay Updated on Sikkim Stays</Text>
              <Text style={styles.guestDescription}>
                Sign in to receive instant alerts when your visit requests are accepted, rents drop,
                or new student rooms open near your campus.
              </Text>

              <View style={styles.benefitList}>
                <View style={styles.benefitRow}>
                  <CheckCircle2 size={18} color="#16A34A" />
                  <Text style={styles.benefitText}>
                    Instant WhatsApp & push notifications for visit confirmations
                  </Text>
                </View>
                <View style={styles.benefitRow}>
                  <CheckCircle2 size={18} color="#16A34A" />
                  <Text style={styles.benefitText}>
                    Real-time alerts when bed availability changes near ICFAI/SMU
                  </Text>
                </View>
                <View style={styles.benefitRow}>
                  <CheckCircle2 size={18} color="#16A34A" />
                  <Text style={styles.benefitText}>
                    Direct messaging with verified property owners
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
                <ArrowRight size={16} color="#7C3AED" />
              </Pressable>
            </Card>
          </View>
        ) : (
          <View style={styles.contentContainer}>
            <EmptyState
              title="No new notifications"
              message="Important updates about your visit bookings and property alerts will appear here."
            />
          </View>
        )}
      </Screen>

      {/* Docked Persistent Bottom Navigation Bar */}
      <BottomTabBar activeTab="notifications" />
    </View>
  );
}

const styles = StyleSheet.create({
  screenWrapper: {
    flex: 1,
    backgroundColor: '#FAF9F6',
  },
  guestContainer: {
    paddingHorizontal: 4,
    paddingTop: 8,
  },
  contentContainer: {
    paddingTop: 16,
  },
  guestHeroCard: {
    padding: 24,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F1F5F9',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 3,
  },
  guestIconBadge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#F3F0FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  guestTitle: {
    fontSize: 20,
    fontFamily: t.fonts.bold,
    color: '#111827',
    textAlign: 'center',
    marginBottom: 8,
  },
  guestDescription: {
    fontSize: 14,
    fontFamily: t.fonts.body,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  benefitList: {
    width: '100%',
    gap: 12,
    marginBottom: 24,
    paddingHorizontal: 4,
  },
  benefitRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  benefitText: {
    flex: 1,
    fontSize: 13,
    fontFamily: t.fonts.body,
    color: '#334155',
    lineHeight: 18,
  },
  actionButtons: {
    width: '100%',
    gap: 10,
    marginBottom: 16,
  },
  exploreLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  exploreLinkText: {
    fontSize: 14,
    fontFamily: t.fonts.bold,
    color: '#7C3AED',
  },
});
