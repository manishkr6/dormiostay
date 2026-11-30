import { useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View, Pressable } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Calendar,
  Clock,
  MapPin,
  Sparkles,
  User,
  XCircle,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react-native';
import { Screen } from '../../src/components/screen';
import { Badge, Button, Card, EmptyState, Heading, Tabs } from '../../src/components/ui';
import { BottomTabBar } from '../../src/components/bottom-tab-bar';
import { MOCK_VISITS, MockVisit } from '../../src/fixtures/mock-listings';
import { useFeedback } from '../../src/providers/feedback';
import { useSession } from '../../src/providers/session-context';
import { tokens as t } from '../../src/theme';

export default function TenantVisitsScreen() {
  const router = useRouter();
  const showFeedback = useFeedback();
  const { isGuest, setIntendedDestination } = useSession();

  const [activeTab, setActiveTab] = useState<'Upcoming' | 'Past'>('Upcoming');
  const [visits, setVisits] = useState<MockVisit[]>(MOCK_VISITS);
  const [selectedVisitForCancel, setSelectedVisitForCancel] = useState<MockVisit | null>(null);
  const [rescheduleVisit, setRescheduleVisit] = useState<MockVisit | null>(null);

  const handleSignIn = () => {
    setIntendedDestination('/tenant/visits');
    router.push('/auth/login');
  };

  const handleSignUp = () => {
    setIntendedDestination('/tenant/visits');
    router.push('/auth/signup');
  };

  const upcomingVisits = visits.filter((v) => v.status === 'confirmed' || v.status === 'pending');
  const pastVisits = visits.filter((v) => v.status === 'completed' || v.status === 'cancelled');

  const displayedVisits = activeTab === 'Upcoming' ? upcomingVisits : pastVisits;

  const handleCancelVisit = (id: string) => {
    setVisits((prev) =>
      prev.map((v) => (v.id === id ? { ...v, status: 'cancelled' as const } : v)),
    );
    setSelectedVisitForCancel(null);
    showFeedback({
      message: 'Visit appointment has been cancelled (Prototype simulated).',
      tone: 'info',
    });
  };

  const handleReschedule = (id: string, newSlot: string) => {
    setVisits((prev) =>
      prev.map((v) =>
        v.id === id ? { ...v, timeSlot: newSlot, dateIST: 'Next Monday, 7 Dec 2026' } : v,
      ),
    );
    setRescheduleVisit(null);
    showFeedback({
      message: 'Visit appointment rescheduled! Owner notified (Simulated).',
      tone: 'success',
    });
  };

  const getStatusBadge = (status: MockVisit['status']) => {
    switch (status) {
      case 'confirmed':
        return <Badge label="Visit Confirmed" tone="success" />;
      case 'pending':
        return <Badge label="Pending Owner Approval" tone="warning" />;
      case 'completed':
        return <Badge label="Visit Completed" tone="info" />;
      case 'cancelled':
        return <Badge label="Cancelled" tone="error" />;
    }
  };

  return (
    <View style={styles.screenWrapper}>
      <Screen
        title="Scheduled Visits"
        subtitle="Manage upcoming room visits and physical property tours"
        safeBottom={false}
      >
        {isGuest ? (
          /* Premium Guest Sign-In Presentation */
          <View style={styles.guestCard}>
            <View style={styles.iconCircle}>
              <Calendar size={28} color={t.colors.violet} />
            </View>
            <Text style={styles.guestTitle}>Schedule & manage campus visits</Text>
            <Text style={styles.guestDescription}>
              Sign in to book in-person room inspections, verify accommodation amenities, and track
              confirmation status directly with property owners.
            </Text>

            {/* Benefit Bullets */}
            <View style={styles.benefitsList}>
              <View style={styles.benefitItem}>
                <CheckCircle2 size={16} color="#059669" />
                <Text style={styles.benefitText}>
                  Pick convenient morning or evening visit slots near campus
                </Text>
              </View>
              <View style={styles.benefitItem}>
                <CheckCircle2 size={16} color="#059669" />
                <Text style={styles.benefitText}>
                  Direct contact with verified PG wardens and house owners
                </Text>
              </View>
              <View style={styles.benefitItem}>
                <CheckCircle2 size={16} color="#059669" />
                <Text style={styles.benefitText}>
                  Automated visit reminders and rescheduling options
                </Text>
              </View>
            </View>

            {/* Action Buttons */}
            <View style={styles.guestActionBlock}>
              <Button label="Sign in to your account" variant="primary" onPress={handleSignIn} />
              <Button label="Create student account" variant="secondary" onPress={handleSignUp} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Browse available Sikkim stays"
                onPress={() => router.replace('/')}
                style={styles.continueExploringBtn}
              >
                <Text style={styles.continueExploringText}>Browse available stays</Text>
                <ArrowRight size={14} color={t.colors.slate} />
              </Pressable>
            </View>
          </View>
        ) : (
          /* Authenticated Visits Management */
          <>
            <View style={styles.banner}>
              <Sparkles size={16} color={t.colors.indigo} />
              <Text style={styles.bannerText}>
                Visits Hub: Synchronized with verified Sikkim residence owners.
              </Text>
            </View>

            <Tabs
              options={['Upcoming', 'Past']}
              value={activeTab}
              onChange={(t) => setActiveTab(t as 'Upcoming' | 'Past')}
            />

            {displayedVisits.length > 0 ? (
              <View style={{ gap: 14, marginTop: 12 }}>
                {displayedVisits.map((visit) => (
                  <Card key={visit.id} style={styles.visitCard}>
                    <View style={styles.cardHeader}>
                      <View style={{ flex: 1 }}>
                        <Heading>{visit.propertyName}</Heading>
                        <View style={styles.locationRow}>
                          <MapPin size={14} color={t.colors.coral} />
                          <Text style={styles.locationText}>
                            {visit.propertyArea} • {visit.propertyDistance}
                          </Text>
                        </View>
                      </View>
                      {getStatusBadge(visit.status)}
                    </View>

                    <View style={styles.detailsRow}>
                      <View style={styles.detailItem}>
                        <Calendar size={14} color={t.colors.slate} />
                        <Text style={styles.detailText}>{visit.dateIST}</Text>
                      </View>
                      <View style={styles.detailItem}>
                        <Clock size={14} color={t.colors.slate} />
                        <Text style={styles.detailText}>{visit.timeSlot}</Text>
                      </View>
                    </View>

                    <View style={styles.ownerContactBox}>
                      <User size={14} color={t.colors.slate} />
                      <Text style={styles.ownerText}>
                        Owner: <Text style={{ fontFamily: t.fonts.medium }}>{visit.ownerName}</Text>{' '}
                        ({visit.ownerPhone})
                      </Text>
                    </View>

                    {activeTab === 'Upcoming' &&
                      (visit.status === 'confirmed' || visit.status === 'pending') && (
                        <View style={styles.actionsRow}>
                          <Button
                            label="Reschedule"
                            variant="secondary"
                            onPress={() => setRescheduleVisit(visit)}
                          />
                          <Button
                            label="Cancel Visit"
                            variant="ghost"
                            onPress={() => setSelectedVisitForCancel(visit)}
                          />
                        </View>
                      )}
                  </Card>
                ))}
              </View>
            ) : (
              <Card style={{ marginTop: 12 }}>
                <EmptyState
                  title={activeTab === 'Upcoming' ? 'No Upcoming Visits' : 'No Past Visits'}
                  message={
                    activeTab === 'Upcoming'
                      ? 'You have no scheduled visits. Browse student listings on Explore and tap "Request Visit" to schedule an inspection.'
                      : 'Past completed or cancelled property visits will be archived here.'
                  }
                />
              </Card>
            )}

            {/* Cancel Visit Dialog */}
            <Modal
              visible={selectedVisitForCancel !== null}
              transparent
              animationType="fade"
              onRequestClose={() => setSelectedVisitForCancel(null)}
            >
              <View style={styles.modalBackdrop}>
                <View style={styles.modalDialog}>
                  <View style={styles.modalIconCircle}>
                    <XCircle size={28} color={t.colors.coral} />
                  </View>
                  <Text style={styles.modalTitle}>Cancel Property Visit?</Text>
                  <Text style={styles.modalBody}>
                    Are you sure you want to cancel your visit to{' '}
                    <Text style={{ fontFamily: t.fonts.bold }}>
                      {selectedVisitForCancel?.propertyName}
                    </Text>
                    ?
                  </Text>
                  <View style={styles.modalActions}>
                    <Button
                      label="Confirm Cancellation"
                      variant="primary"
                      onPress={() =>
                        selectedVisitForCancel && handleCancelVisit(selectedVisitForCancel.id)
                      }
                    />
                    <Button
                      label="Keep Visit"
                      variant="ghost"
                      onPress={() => setSelectedVisitForCancel(null)}
                    />
                  </View>
                </View>
              </View>
            </Modal>

            {/* Reschedule Visit Dialog */}
            <Modal
              visible={rescheduleVisit !== null}
              transparent
              animationType="fade"
              onRequestClose={() => setRescheduleVisit(null)}
            >
              <View style={styles.modalBackdrop}>
                <View style={styles.modalDialog}>
                  <View style={styles.modalIconCircle}>
                    <Clock size={28} color={t.colors.violet} />
                  </View>
                  <Text style={styles.modalTitle}>Choose New Visit Slot</Text>
                  <Text style={styles.modalBody}>
                    Select an alternative inspection time for {rescheduleVisit?.propertyName}:
                  </Text>
                  <View style={{ gap: 8, width: '100%', marginVertical: 12 }}>
                    {[
                      '10:30 AM – 11:30 AM (Morning)',
                      '02:30 PM – 03:30 PM (Afternoon)',
                      '05:00 PM – 06:00 PM (Evening)',
                    ].map((slot) => (
                      <TouchableOpacity
                        key={slot}
                        style={styles.slotOption}
                        onPress={() =>
                          rescheduleVisit && handleReschedule(rescheduleVisit.id, slot)
                        }
                      >
                        <Text style={styles.slotText}>{slot}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <Button label="Cancel" variant="ghost" onPress={() => setRescheduleVisit(null)} />
                </View>
              </View>
            </Modal>
          </>
        )}
      </Screen>

      {/* Docked Persistent Bottom Navigation Bar */}
      <BottomTabBar activeTab="visits" />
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
  visitCard: {
    gap: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  locationText: {
    fontSize: 12,
    color: t.colors.slate,
    fontFamily: t.fonts.body,
  },
  detailsRow: {
    flexDirection: 'row',
    gap: 16,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#F1F5F9',
  },
  detailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  detailText: {
    fontSize: 12,
    color: t.colors.charcoal,
    fontFamily: t.fonts.medium,
  },
  ownerContactBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F8FAFC',
    padding: 8,
    borderRadius: 6,
  },
  ownerText: {
    fontSize: 12,
    color: t.colors.slate,
    fontFamily: t.fonts.body,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalDialog: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 20,
    alignItems: 'center',
    gap: 12,
  },
  modalIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 18,
    fontFamily: t.fonts.heading,
    color: t.colors.charcoal,
    textAlign: 'center',
  },
  modalBody: {
    fontSize: 13,
    color: t.colors.slate,
    fontFamily: t.fonts.body,
    textAlign: 'center',
    lineHeight: 18,
  },
  modalActions: {
    width: '100%',
    gap: 8,
    marginTop: 6,
  },
  slotOption: {
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: t.colors.border,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
  },
  slotText: {
    fontSize: 13,
    fontFamily: t.fonts.medium,
    color: t.colors.charcoal,
  },
});
