import { useState } from 'react';
import { Image, Pressable, Text, View, StyleSheet, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import {
  MapPin,
  CheckCircle2,
  Calendar,
  Clock,
  ShieldCheck,
  User,
  Heart,
  Share2,
  ArrowLeft,
} from 'lucide-react-native';
import { Screen } from '../src/components/screen';
import { Badge, Body, Button, Card, Heading } from '../src/components/ui';
import { TrustBadge } from '../src/components/trust-badge';
import { RoomConfigCard } from '../src/components/room-config-card';
import { PriceDisplay } from '../src/components/price-display';
import { Modal } from '../src/components/overlay';
import { BottomTabBar } from '../src/components/bottom-tab-bar';
import { AuthGateModal } from '../src/components/auth-gate-modal';
import { useFeedback } from '../src/providers/feedback';
import { useSession } from '../src/providers/session-context';
import { MOCK_LISTINGS, type RoomConfiguration } from '../src/fixtures/mock-listings';
import { tokens as t } from '../src/theme';

export default function PropertyPreviewScreen() {
  const router = useRouter();
  const showFeedback = useFeedback();
  const { isGuest, savedIds, toggleSave } = useSession();

  const property = MOCK_LISTINGS[0]!; // Pine Ridge Student Residency
  const [selectedRoom, setSelectedRoom] = useState<RoomConfiguration>(
    property.roomConfigurations[0]!,
  );
  const [galleryModalVisible, setGalleryModalVisible] = useState(false);
  const [visitModalVisible, setVisitModalVisible] = useState(false);
  const [authGateVisible, setAuthGateVisible] = useState(false);
  const [authGateContext, setAuthGateContext] = useState<'saved' | 'visits'>('saved');

  const visitDate = 'Tomorrow (Saturday)';
  const visitSlot = '2:30 PM – 3:30 PM';
  const [visitConfirmed, setVisitConfirmed] = useState(false);

  const isSaved = savedIds.has(property.id);

  const handleToggleSave = () => {
    if (isGuest) {
      setAuthGateContext('saved');
      setAuthGateVisible(true);
      return;
    }
    const nowSaved = toggleSave(property.id);
    showFeedback({
      message: nowSaved ? 'Saved to your favorites' : 'Removed from saved stays',
      tone: nowSaved ? 'success' : 'info',
    });
  };

  const handleRequestVisit = () => {
    if (isGuest) {
      setAuthGateContext('visits');
      setAuthGateVisible(true);
      return;
    }
    setVisitModalVisible(true);
  };

  const handleBookVisit = () => {
    setVisitConfirmed(true);
    showFeedback({
      message: 'Simulated visit requested for Saturday, 2:30 PM',
      tone: 'success',
    });
  };

  return (
    <View style={styles.screenWrapper}>
      <Screen safeBottom={false}>
        {/* Custom Clean Header Navigation */}
        <View style={styles.topNavRow}>
          <Pressable
            accessible={true}
            accessibilityRole="button"
            accessibilityLabel="Back to Explore"
            hitSlop={8}
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
          >
            <ArrowLeft size={18} color={t.colors.indigo} />
            <Text style={styles.backBtnText}>Explore</Text>
          </Pressable>

          <View style={styles.headerRightActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Share property"
              hitSlop={8}
              onPress={() => {
                showFeedback({
                  message: 'Shared link: https://dormiostay.com/properties/pine-ridge',
                  tone: 'info',
                });
              }}
              style={styles.navActionCircle}
            >
              <Share2 size={16} color={t.colors.charcoal} />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isSaved ? 'Remove from saved' : 'Save property'}
              hitSlop={8}
              onPress={handleToggleSave}
              style={styles.navActionCircle}
            >
              <Heart
                size={16}
                color={isSaved ? t.colors.coral : t.colors.charcoal}
                fill={isSaved ? t.colors.coral : 'transparent'}
              />
            </Pressable>
          </View>
        </View>

        {/* 16:9 Cover Photo Gallery */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open photo gallery"
          onPress={() => setGalleryModalVisible(true)}
          style={styles.galleryFrame}
        >
          <Image
            source={{ uri: property.coverImage }}
            style={styles.galleryImage}
            resizeMode="cover"
            accessibilityLabel={property.coverImageAlt}
          />
          <View style={styles.galleryOverlay}>
            <TrustBadge kind="verified" />
            <View style={styles.photoCountPill}>
              <Text style={styles.photoCountText}>View 6 Photos</Text>
            </View>
          </View>
        </Pressable>

        {/* Identity & Location Card */}
        <Card>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Badge label="Verified Listing" tone="success" />
            <Badge label="Boys & Girls Wings" tone="info" />
            <Badge label="Fast Wi-Fi" tone="info" />
          </View>

          <View style={styles.titleRow}>
            <Heading>{property.name}</Heading>
          </View>

          <View style={styles.addressRow}>
            <MapPin size={14} color={t.colors.coral} />
            <Body muted>{property.address}</Body>
          </View>

          <Body>{property.tagline}</Body>

          <View style={styles.priceRow}>
            <PriceDisplay amount={property.monthlyRent} size="large" />
            <Badge label={property.availability} tone="warning" />
          </View>
        </Card>

        {/* Room Configurations Breakdown */}
        <Card>
          <Heading>Available Room Sharing</Heading>
          <Body muted>Select your preferred room type to request a visit:</Body>

          <View style={{ gap: 10, marginTop: 4 }}>
            {property.roomConfigurations.map((room) => (
              <RoomConfigCard
                key={room.id}
                room={room}
                isSelected={selectedRoom.id === room.id}
                onSelect={setSelectedRoom}
              />
            ))}
          </View>
        </Card>

        {/* Amenities & House Rules */}
        <Card>
          <Heading>Amenities & House Rules</Heading>
          <View style={{ gap: 8, marginTop: 4 }}>
            {property.amenities.map((am) => (
              <View key={am} style={styles.bulletRow}>
                <CheckCircle2 size={14} color={t.colors.successText} />
                <Body>{am}</Body>
              </View>
            ))}
          </View>

          <View style={styles.divider} />

          <Text style={styles.subheading}>Student Guidelines & Rules</Text>
          <View style={{ gap: 6, marginTop: 4 }}>
            {property.houseRules.map((rule) => (
              <Body key={rule} muted>
                • {rule}
              </Body>
            ))}
          </View>
        </Card>

        {/* Verified Host Card */}
        <Card>
          <View style={styles.hostRow}>
            <View style={styles.avatar}>
              <User size={20} color={t.colors.violet} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.hostName}>{property.ownerName}</Text>
              <Text style={styles.hostRole}>Verified Property Host • Fast Responder</Text>
            </View>
          </View>
          <Body muted>
            Direct contact with the host is available upon scheduling a campus visit. No middlemen
            markups.
          </Body>
        </Card>

        {/* Visit Scheduling Action Card */}
        <Card>
          <Heading>Schedule an In-Person Inspection</Heading>
          <Body muted>
            Visit the property in person near ICFAI before making any financial commitment.
          </Body>
          <View style={{ gap: 10, marginTop: 6 }}>
            <Button label="Request a Free Visit" variant="primary" onPress={handleRequestVisit} />
            <Button
              label="Back to Explore Stays"
              variant="secondary"
              onPress={() => router.back()}
            />
          </View>
        </Card>

        {/* Scheduling Bottom Sheet Modal */}
        <Modal
          visible={visitModalVisible}
          title="Schedule a Free Campus Visit"
          onClose={() => {
            setVisitModalVisible(false);
            setVisitConfirmed(false);
          }}
          sheet
        >
          <View style={styles.modalContent}>
            {visitConfirmed ? (
              <View style={styles.confirmBox}>
                <View style={styles.confirmIcon}>
                  <CheckCircle2 size={32} color={t.colors.successText} />
                </View>
                <Text style={styles.confirmTitle}>Visit Request Simulated!</Text>
                <Text style={styles.confirmDesc}>
                  Appointment booked for {visitDate} at {visitSlot} for {selectedRoom.sharingType}{' '}
                  sharing.
                </Text>
                <Text style={styles.disclaimerText}>
                  UI Prototype Preview mode • No server appointment created (T-30M).
                </Text>
                <Button
                  label="Done"
                  variant="primary"
                  onPress={() => {
                    setVisitModalVisible(false);
                    setVisitConfirmed(false);
                  }}
                />
              </View>
            ) : (
              <View style={{ gap: 14 }}>
                <Text style={styles.modalSub}>
                  Meet {property.ownerName} at {property.name} and inspect the room before paying
                  anything.
                </Text>

                <View style={styles.slotBox}>
                  <Calendar size={16} color={t.colors.violet} />
                  <Text style={styles.slotText}>{visitDate}</Text>
                </View>

                <View style={styles.slotBox}>
                  <Clock size={16} color={t.colors.violet} />
                  <Text style={styles.slotText}>{visitSlot}</Text>
                </View>

                <View style={styles.depositNote}>
                  <ShieldCheck size={16} color={t.colors.successText} />
                  <Text style={styles.depositNoteText}>
                    Zero visit charges. Security deposits are paid directly to verified owners upon
                    move-in.
                  </Text>
                </View>

                <Button label="Confirm Visit Time" variant="primary" onPress={handleBookVisit} />
              </View>
            )}
          </View>
        </Modal>

        {/* Full Gallery Modal */}
        <Modal
          visible={galleryModalVisible}
          title={`${property.name} – Gallery`}
          onClose={() => setGalleryModalVisible(false)}
        >
          <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 20 }}>
            <Image
              source={{ uri: property.coverImage }}
              style={styles.modalGalleryImg}
              resizeMode="cover"
            />
            <Body muted>{property.coverImageAlt}</Body>
            <Image
              source={{
                uri: 'https://images.unsplash.com/photo-1595526114035-0d45ed16cfbf?auto=format&fit=crop&w=800&q=80',
              }}
              style={styles.modalGalleryImg}
              resizeMode="cover"
            />
            <Body muted>Study desk and natural valley balcony view</Body>
          </ScrollView>
        </Modal>
      </Screen>

      {/* Docked Persistent Bottom Navigation Bar */}
      <BottomTabBar activeTab="explore" />

      {/* Guest Auth Gate Modal */}
      <AuthGateModal
        visible={authGateVisible}
        onClose={() => setAuthGateVisible(false)}
        title={
          authGateContext === 'saved' ? 'Sign in to save this stay' : 'Sign in to request a visit'
        }
        subtitle={
          authGateContext === 'saved'
            ? 'Create a free student account to save this PG to your favorites shortlist and receive instant bed updates.'
            : 'Sign in to schedule an in-person room inspection with the owner of this property.'
        }
        featureContext={authGateContext}
        property={property}
        intendedAction="/property-preview"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screenWrapper: {
    flex: 1,
    backgroundColor: t.colors.ivory,
  },
  topNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  backBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.indigo,
  },
  headerRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  navActionCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryFrame: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: 16,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  galleryImage: {
    width: '100%',
    height: '100%',
  },
  galleryOverlay: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  photoCountPill: {
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  photoCountText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: t.fonts.medium,
  },
  titleRow: {
    gap: 4,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  priceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderColor: '#F1F5F9',
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 4,
  },
  subheading: {
    fontSize: 14,
    fontFamily: t.fonts.bold,
    color: t.colors.charcoal,
  },
  hostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(109, 74, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hostName: {
    fontSize: 15,
    fontFamily: t.fonts.bold,
    color: t.colors.charcoal,
  },
  hostRole: {
    fontSize: 12,
    fontFamily: t.fonts.body,
    color: t.colors.slate,
  },
  modalContent: {
    paddingVertical: 8,
  },
  modalSub: {
    fontSize: 13,
    color: t.colors.slate,
    fontFamily: t.fonts.body,
    lineHeight: 18,
  },
  slotBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  slotText: {
    fontSize: 13,
    fontFamily: t.fonts.medium,
    color: t.colors.charcoal,
  },
  depositNote: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: '#F0FDF4',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#DCFCE7',
  },
  depositNoteText: {
    flex: 1,
    fontSize: 11,
    color: '#15803D',
    lineHeight: 16,
    fontFamily: t.fonts.body,
  },
  confirmBox: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 16,
  },
  confirmIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmTitle: {
    fontSize: 18,
    fontFamily: t.fonts.heading,
    color: t.colors.charcoal,
  },
  confirmDesc: {
    fontSize: 13,
    fontFamily: t.fonts.body,
    color: t.colors.slate,
    textAlign: 'center',
  },
  disclaimerText: {
    fontSize: 11,
    color: t.colors.slate,
    fontFamily: t.fonts.body,
    textAlign: 'center',
  },
  modalGalleryImg: {
    width: '100%',
    height: 200,
    borderRadius: 8,
  },
  pressed: {
    opacity: 0.8,
  },
});
