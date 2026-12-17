import { useState } from 'react';
import { StyleSheet, Text, View, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import { Bookmark, Sparkles, CheckCircle2, ArrowRight } from 'lucide-react-native';
import { Screen } from '../../src/components/screen';
import { PropertyCard } from '../../src/components/property-card';
import { Button, Card, EmptyState } from '../../src/components/ui';
import { BottomTabBar } from '../../src/components/bottom-tab-bar';
import { MOCK_LISTINGS, PropertyListing } from '../../src/fixtures/mock-listings';
import { useFeedback } from '../../src/providers/feedback';
import { useSession } from '../../src/providers/session-context';
import { tokens as t } from '../../src/theme';

export default function TenantSavedScreen() {
  const router = useRouter();
  const showFeedback = useFeedback();
  const { isGuest, setIntendedDestination } = useSession();

  // For authenticated preview: sample saved listings
  const [savedListings, setSavedListings] = useState<PropertyListing[]>(() =>
    MOCK_LISTINGS.slice(0, 2),
  );

  const handleSignIn = () => {
    setIntendedDestination('/tenant/saved');
    router.push('/auth/login');
  };

  const handleSignUp = () => {
    setIntendedDestination('/tenant/saved');
    router.push('/auth/signup');
  };

  const handleToggleFavorite = (propertyId: string) => {
    setSavedListings((prev) => {
      const exists = prev.some((p) => p.id === propertyId);
      if (exists) {
        showFeedback({
          message: 'Removed accommodation from your saved shortlist.',
          tone: 'info',
        });
        return prev.filter((p) => p.id !== propertyId);
      } else {
        const item = MOCK_LISTINGS.find((p) => p.id === propertyId);
        if (item) {
          showFeedback({
            message: 'Saved accommodation to shortlist!',
            tone: 'success',
          });
          return [...prev, item];
        }
        return prev;
      }
    });
  };

  return (
    <View style={styles.screenWrapper}>
      <Screen
        title="Saved Stays"
        subtitle="Your shortlisted student PGs and hostels near campus"
        safeBottom={false}
      >
        {isGuest ? (
          /* Premium Guest Sign-In Presentation */
          <View style={styles.guestCard}>
            <View style={styles.iconCircle}>
              <Bookmark size={28} color={t.colors.violet} />
            </View>
            <Text style={styles.guestTitle}>Save your favourite stays</Text>
            <Text style={styles.guestDescription}>
              Sign in to keep track of student PGs near your campus, compare room sharing options,
              and receive live availability alerts.
            </Text>

            {/* Benefit Bullets */}
            <View style={styles.benefitsList}>
              <View style={styles.benefitItem}>
                <CheckCircle2 size={16} color="#059669" />
                <Text style={styles.benefitText}>
                  Keep a curated shortlist for Tadong, Majhitar, and 5th Mile
                </Text>
              </View>
              <View style={styles.benefitItem}>
                <CheckCircle2 size={16} color="#059669" />
                <Text style={styles.benefitText}>
                  Compare rents, deposits, food plans, and student amenities
                </Text>
              </View>
              <View style={styles.benefitItem}>
                <CheckCircle2 size={16} color="#059669" />
                <Text style={styles.benefitText}>Seamless access across your phone and laptop</Text>
              </View>
            </View>

            {/* CTAs */}
            <View style={styles.guestActionBlock}>
              <Button label="Sign in to your account" variant="primary" onPress={handleSignIn} />
              <Button label="Create student account" variant="secondary" onPress={handleSignUp} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Continue exploring Sikkim stays"
                onPress={() => router.replace('/')}
                style={styles.continueExploringBtn}
              >
                <Text style={styles.continueExploringText}>Continue exploring</Text>
                <ArrowRight size={14} color={t.colors.slate} />
              </Pressable>
            </View>
          </View>
        ) : (
          /* Authenticated User Shortlist */
          <>
            <View style={styles.banner}>
              <Sparkles size={16} color={t.colors.indigo} />
              <Text style={styles.bannerText}>Saved List: Synced to your student account.</Text>
            </View>

            {savedListings.length > 0 ? (
              <View style={styles.container}>
                <View style={styles.headerRow}>
                  <Text style={styles.countText}>
                    {savedListings.length} {savedListings.length === 1 ? 'Stay' : 'Stays'}{' '}
                    Shortlisted
                  </Text>
                  <Button
                    label="Clear All"
                    variant="ghost"
                    onPress={() => {
                      setSavedListings([]);
                      showFeedback({ message: 'Shortlist cleared.', tone: 'info' });
                    }}
                  />
                </View>

                {savedListings.map((listing) => (
                  <PropertyCard
                    key={listing.id}
                    listing={listing}
                    isFavorite={true}
                    onToggleFavorite={() => handleToggleFavorite(listing.id)}
                    // T-27M retired the mock preview. These are sample stays with no public
                    // listing behind them; real saved properties arrive in T-28M.
                    onPress={() =>
                      showFeedback({
                        message:
                          'Details aren’t available for these sample stays. Saved properties are coming soon in T-28M.',
                        tone: 'info',
                      })
                    }
                  />
                ))}
              </View>
            ) : (
              <Card>
                <EmptyState
                  title="No Saved Accommodations"
                  message="When you tap the heart icon on any PG or hostel in the Explore feed, it will be saved here for quick comparison."
                />
                <View style={{ marginTop: 12 }}>
                  <Button
                    label="Explore Accommodations"
                    variant="primary"
                    onPress={() => router.replace('/')}
                  />
                </View>
              </Card>
            )}
          </>
        )}
      </Screen>

      {/* Docked Persistent Bottom Navigation Bar */}
      <BottomTabBar activeTab="saved" />
    </View>
  );
}

const styles = StyleSheet.create({
  screenWrapper: {
    flex: 1,
    backgroundColor: t.colors.ivory,
  },
  guestCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 3,
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(109, 74, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  guestTitle: {
    fontFamily: t.fonts.heading,
    fontSize: 22,
    lineHeight: 28,
    color: t.colors.charcoal,
    textAlign: 'center',
    marginBottom: 8,
  },
  guestDescription: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 20,
    color: t.colors.slate,
    textAlign: 'center',
    marginBottom: 20,
  },
  benefitsList: {
    width: '100%',
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    padding: 14,
    gap: 10,
    marginBottom: 20,
  },
  benefitItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  benefitText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 12,
    color: t.colors.charcoal,
    lineHeight: 16,
  },
  guestActionBlock: {
    width: '100%',
    gap: 10,
  },
  continueExploringBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 10,
  },
  continueExploringText: {
    fontFamily: t.fonts.medium,
    fontSize: 13,
    color: t.colors.slate,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EEF2FF',
    borderColor: '#C7D2FE',
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginBottom: 12,
  },
  bannerText: {
    flex: 1,
    fontSize: 12,
    color: t.colors.indigo,
    fontFamily: t.fonts.body,
    lineHeight: 16,
  },
  container: {
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
    marginBottom: 4,
  },
  countText: {
    fontSize: 14,
    color: t.colors.charcoal,
    fontFamily: t.fonts.medium,
  },
});
