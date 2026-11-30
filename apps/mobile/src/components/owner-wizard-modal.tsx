import { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Image as ImageIcon, Shield, X } from 'lucide-react-native';
import { Badge, Body, Button, Card, Heading, Input, Tabs } from './ui';
import { MockOwnerProperty } from '../fixtures/mock-listings';
import { tokens as t } from '../theme';

interface OwnerWizardModalProps {
  visible: boolean;
  onClose: () => void;
  onSubmit: (property: MockOwnerProperty) => void;
}

const TOTAL_STEPS = 7;

export function OwnerWizardModal({ visible, onClose, onSubmit }: OwnerWizardModalProps) {
  const [step, setStep] = useState(1);

  // Form State
  const [name, setName] = useState('Ridgeview Student Villa');
  const [propertyType, setPropertyType] = useState('Student PG');
  const [gender, setGender] = useState('Co-ed');
  const [locality, setLocality] = useState('Tadong');
  const [address, setAddress] = useState('Near ICFAI 5th Mile Campus, Gangtok');
  const [distanceMeters, setDistanceMeters] = useState('350');
  const [singleRent, setSingleRent] = useState('8500');
  const [doubleRent, setDoubleRent] = useState('6500');
  const [singleBeds, setSingleBeds] = useState('4');
  const [doubleBeds, setDoubleBeds] = useState('8');
  const [wifi, setWifi] = useState(true);
  const [meals, setMeals] = useState(true);
  const [powerBackup, setPowerBackup] = useState(true);
  const [geyser, setGeyser] = useState(true);
  const [curfew, setCurfew] = useState('9:30 PM (Campus Security Guidelines)');
  const [visitors, setVisitors] = useState('Permitted in common areas until 7:00 PM');
  const [simulatedPhotosCount, setSimulatedPhotosCount] = useState(4);

  const handleNext = () => {
    if (step < TOTAL_STEPS) {
      setStep((s) => s + 1);
    }
  };

  const handleBack = () => {
    if (step > 1) {
      setStep((s) => s - 1);
    }
  };

  const handleSubmit = () => {
    const totalRooms = 6;
    const totalBeds = parseInt(singleBeds, 10) + parseInt(doubleBeds, 10);
    const newProp: MockOwnerProperty = {
      id: `owner-prop-${Date.now()}`,
      name: name.trim() || 'New Student Residence',
      area: locality,
      totalRooms,
      totalBeds: isNaN(totalBeds) ? 12 : totalBeds,
      availableBeds: 2,
      monthlyRent: parseInt(doubleRent, 10) || 6500,
      status: 'under_review',
      isVerified: false,
    };
    onSubmit(newProp);
    setStep(1);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityLabel="Close listing wizard"
          >
            <X size={20} color={t.colors.charcoal} />
          </TouchableOpacity>
          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerTitle}>Add New Property</Text>
            <Text style={styles.stepCounter}>{`Step ${step} of ${TOTAL_STEPS}`}</Text>
          </View>
          <View style={{ width: 36 }} />
        </View>

        {/* Progress Bar */}
        <View style={styles.progressBarTrack}>
          <View style={[styles.progressBarFill, { width: `${(step / TOTAL_STEPS) * 100}%` }]} />
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Step 1: Basic Information */}
          {step === 1 && (
            <View style={styles.stepSection}>
              <Heading>Step 1: Basic Details</Heading>
              <Body muted>Enter the basic information about your accommodation:</Body>

              <Input
                label="Property Name"
                value={name}
                onChangeText={setName}
                placeholder="e.g. Pine Ridge Residency"
              />

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Accommodation Type</Text>
                <Tabs
                  options={['Student PG', 'Hostel', 'Shared Flat']}
                  value={propertyType}
                  onChange={setPropertyType}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Gender Policy</Text>
                <Tabs
                  options={['Boys Only', 'Girls Only', 'Co-ed']}
                  value={gender}
                  onChange={setGender}
                />
              </View>
            </View>
          )}

          {/* Step 2: Location & Proximity */}
          {step === 2 && (
            <View style={styles.stepSection}>
              <Heading>Step 2: Campus Proximity</Heading>
              <Body muted>Students prioritize walking distance to universities in Sikkim:</Body>

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>Campus Hub / Locality</Text>
                <Tabs
                  options={['Tadong', '5th Mile', 'Majhitar', 'Ranipool']}
                  value={locality}
                  onChange={setLocality}
                />
              </View>

              <Input
                label="Street Address"
                value={address}
                onChangeText={setAddress}
                placeholder="House No, Road, Landmark"
              />

              <Input
                label="Walking Distance to ICFAI University (in meters)"
                value={distanceMeters}
                onChangeText={setDistanceMeters}
                placeholder="e.g. 350"
                keyboardType="numeric"
              />
            </View>
          )}

          {/* Step 3: Room Configurations */}
          {step === 3 && (
            <View style={styles.stepSection}>
              <Heading>Step 3: Room Pricing & Inventory</Heading>
              <Body muted>Configure monthly rent and bed counts for students:</Body>

              <Card style={{ gap: 8, padding: 12 }}>
                <Heading>Single Sharing Room</Heading>
                <Input
                  label="Monthly Rent per Bed (₹)"
                  value={singleRent}
                  onChangeText={setSingleRent}
                  keyboardType="numeric"
                />
                <Input
                  label="Total Single Beds"
                  value={singleBeds}
                  onChangeText={setSingleBeds}
                  keyboardType="numeric"
                />
              </Card>

              <Card style={{ gap: 8, padding: 12 }}>
                <Heading>Double Sharing Room</Heading>
                <Input
                  label="Monthly Rent per Bed (₹)"
                  value={doubleRent}
                  onChangeText={setDoubleRent}
                  keyboardType="numeric"
                />
                <Input
                  label="Total Double Beds"
                  value={doubleBeds}
                  onChangeText={setDoubleBeds}
                  keyboardType="numeric"
                />
              </Card>
            </View>
          )}

          {/* Step 4: Amenities Checklist */}
          {step === 4 && (
            <View style={styles.stepSection}>
              <Heading>Step 4: Amenities & Facilities</Heading>
              <Body muted>Select standard facilities provided at your residence:</Body>

              <View style={styles.toggleRow}>
                <Text style={styles.toggleText}>High-speed WiFi (Fiber)</Text>
                <Switch
                  value={wifi}
                  onValueChange={setWifi}
                  trackColor={{ false: t.colors.border, true: t.colors.violet }}
                />
              </View>

              <View style={styles.toggleRow}>
                <Text style={styles.toggleText}>3 Meals / Food Included</Text>
                <Switch
                  value={meals}
                  onValueChange={setMeals}
                  trackColor={{ false: t.colors.border, true: t.colors.violet }}
                />
              </View>

              <View style={styles.toggleRow}>
                <Text style={styles.toggleText}>Power Backup / Inverter</Text>
                <Switch
                  value={powerBackup}
                  onValueChange={setPowerBackup}
                  trackColor={{ false: t.colors.border, true: t.colors.violet }}
                />
              </View>

              <View style={styles.toggleRow}>
                <Text style={styles.toggleText}>Geyser / 24x7 Hot Water</Text>
                <Switch
                  value={geyser}
                  onValueChange={setGeyser}
                  trackColor={{ false: t.colors.border, true: t.colors.violet }}
                />
              </View>
            </View>
          )}

          {/* Step 5: House Rules */}
          {step === 5 && (
            <View style={styles.stepSection}>
              <Heading>Step 5: House Rules & Guidelines</Heading>
              <Body muted>Set expectations for student living:</Body>

              <Input
                label="Night Gate Curfew"
                value={curfew}
                onChangeText={setCurfew}
                placeholder="e.g. 9:30 PM"
              />

              <Input
                label="Visitor Policy"
                value={visitors}
                onChangeText={setVisitors}
                placeholder="e.g. Guests permitted until 7:00 PM"
              />

              <Card style={{ backgroundColor: '#F8FAFC', padding: 12 }}>
                <Text
                  style={{ fontSize: 13, color: t.colors.charcoal, fontFamily: t.fonts.medium }}
                >
                  Standard Campus Safety Inclusions:
                </Text>
                <Text style={{ fontSize: 12, color: t.colors.slate, marginTop: 4 }}>
                  • Strictly non-smoking indoor premises{'\n'}• Quiet study hours after 10:00 PM
                </Text>
              </Card>
            </View>
          )}

          {/* Step 6: Photo Upload */}
          {step === 6 && (
            <View style={styles.stepSection}>
              <Heading>Step 6: Property Photos</Heading>
              <Body muted>High-quality photos increase student visit inquiries by 3x:</Body>

              <View style={styles.photoGrid}>
                {Array.from({ length: simulatedPhotosCount }).map((_, idx) => (
                  <View key={idx} style={styles.photoThumbnail}>
                    <ImageIcon size={28} color={t.colors.violet} />
                    <Text style={styles.photoTag}>
                      {idx === 0 ? 'Cover Photo' : `Photo ${idx + 1}`}
                    </Text>
                  </View>
                ))}
              </View>

              <Button
                label="+ Add Another Photo (Simulation)"
                variant="secondary"
                onPress={() => setSimulatedPhotosCount((c) => Math.min(c + 1, 8))}
              />
            </View>
          )}

          {/* Step 7: Review & Submit */}
          {step === 7 && (
            <View style={styles.stepSection}>
              <Heading>Step 7: Verification Review</Heading>
              <Body muted>Review your listing summary before submitting for verification:</Body>

              <Card style={styles.reviewCard}>
                <Badge label="Ready to Submit" tone="info" />
                <Heading>{name}</Heading>
                <Text style={styles.reviewText}>
                  📍 {locality} • {distanceMeters}m to ICFAI Sikkim{'\n'}
                  🏢 {propertyType} • {gender}
                  {'\n'}
                  🛏️ {parseInt(singleBeds, 10) + parseInt(doubleBeds, 10)} total beds across single
                  & double configs{'\n'}
                  💰 Rent starting from ₹{doubleRent} / month{'\n'}
                  📸 {simulatedPhotosCount} verified photos attached
                </Text>

                <View style={styles.verificationNote}>
                  <Shield size={16} color={t.colors.success} />
                  <Text style={styles.verificationNoteText}>
                    Our local Sikkim inspection team will verify your property within 24 hours of
                    submission.
                  </Text>
                </View>
              </Card>
            </View>
          )}
        </ScrollView>

        {/* Footer Navigation */}
        <View style={styles.footer}>
          {step > 1 ? (
            <Button label="Back" variant="secondary" onPress={handleBack} />
          ) : (
            <Button label="Cancel" variant="ghost" onPress={onClose} />
          )}

          {step < TOTAL_STEPS ? (
            <Button label="Next Step" variant="primary" onPress={handleNext} />
          ) : (
            <Button label="Submit Listing" variant="primary" onPress={handleSubmit} />
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: t.colors.ivory,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F3F4F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleContainer: {
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontFamily: t.fonts.bold,
    color: t.colors.indigo,
  },
  stepCounter: {
    fontSize: 12,
    fontFamily: t.fonts.body,
    color: t.colors.slate,
  },
  progressBarTrack: {
    height: 4,
    backgroundColor: '#E5E7EB',
    width: '100%',
  },
  progressBarFill: {
    height: 4,
    backgroundColor: t.colors.violet,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  stepSection: {
    gap: 12,
  },
  fieldGroup: {
    gap: 6,
    marginVertical: 4,
  },
  fieldLabel: {
    fontSize: 13,
    color: t.colors.charcoal,
    fontFamily: t.fonts.medium,
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
  },
  toggleText: {
    fontSize: 14,
    color: t.colors.charcoal,
    fontFamily: t.fonts.body,
  },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginVertical: 8,
  },
  photoThumbnail: {
    width: '47%',
    height: 100,
    backgroundColor: '#EEF2FF',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    gap: 6,
  },
  photoTag: {
    fontSize: 11,
    color: t.colors.indigo,
    fontFamily: t.fonts.medium,
  },
  reviewCard: {
    padding: 16,
    gap: 10,
  },
  reviewText: {
    fontSize: 13,
    color: t.colors.charcoal,
    fontFamily: t.fonts.body,
    lineHeight: 20,
  },
  verificationNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    padding: 10,
    borderRadius: 8,
  },
  verificationNoteText: {
    flex: 1,
    fontSize: 12,
    color: '#065F46',
    fontFamily: t.fonts.body,
    lineHeight: 16,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: t.colors.border,
    backgroundColor: t.colors.surface,
  },
});
