import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Sparkles } from 'lucide-react-native';
import { Screen } from '../../src/components/screen';
import { OwnerWizardModal } from '../../src/components/owner-wizard-modal';
import { PriceDisplay } from '../../src/components/price-display';
import { Badge, Body, Button, Card, Heading } from '../../src/components/ui';
import { MOCK_OWNER_PROPERTIES, MockOwnerProperty } from '../../src/fixtures/mock-listings';
import { useFeedback } from '../../src/providers/feedback';
import { tokens as t } from '../../src/theme';

export default function OwnerPropertiesScreen() {
  const router = useRouter();
  const showFeedback = useFeedback();

  const [properties, setProperties] = useState<MockOwnerProperty[]>(MOCK_OWNER_PROPERTIES);
  const [wizardOpen, setWizardOpen] = useState(false);

  const handleAddProperty = (newProp: MockOwnerProperty) => {
    setProperties((prev) => [newProp, ...prev]);
    showFeedback({
      message: `Property "${newProp.name}" submitted for verification (Prototype mode)!`,
      tone: 'success',
    });
  };

  const getStatusBadge = (status: MockOwnerProperty['status']) => {
    switch (status) {
      case 'published':
        return <Badge label="Published & Active" tone="success" />;
      case 'under_review':
        return <Badge label="In Local Review" tone="warning" />;
      case 'draft':
        return <Badge label="Draft Listing" tone="info" />;
    }
  };

  return (
    <Screen
      title="My Properties"
      subtitle="Manage your PG inventory and listing status in East Sikkim"
      safeBottom={false}
    >
      <View style={styles.banner}>
        <Sparkles size={16} color={t.colors.indigo} />
        <Text style={styles.bannerText}>
          Owner Portfolio Preview: Add listings with the 7-step onboarding wizard.
        </Text>
      </View>

      <View style={styles.actionHeader}>
        <Text style={styles.countText}>{properties.length} Listed Properties</Text>
        <Button label="+ Add New Property" variant="primary" onPress={() => setWizardOpen(true)} />
      </View>

      <View style={{ gap: 12 }}>
        {properties.map((prop) => (
          <Card key={prop.id} style={styles.propertyCard}>
            <View style={styles.cardHeader}>
              <View style={{ flex: 1 }}>
                <Heading>{prop.name}</Heading>
                <Body muted>{prop.area}</Body>
              </View>
              {getStatusBadge(prop.status)}
            </View>

            <View style={styles.metricsRow}>
              <View style={styles.metricItem}>
                <Text style={styles.metricLabel}>Total Rooms</Text>
                <Text style={styles.metricVal}>{prop.totalRooms}</Text>
              </View>
              <View style={styles.metricItem}>
                <Text style={styles.metricLabel}>Total Beds</Text>
                <Text style={styles.metricVal}>{prop.totalBeds}</Text>
              </View>
              <View style={styles.metricItem}>
                <Text style={styles.metricLabel}>Vacant Beds</Text>
                <Text style={[styles.metricVal, { color: t.colors.violet }]}>
                  {prop.availableBeds}
                </Text>
              </View>
            </View>

            <View style={styles.rentRow}>
              <Text style={styles.rentLabel}>Starting Monthly Rent:</Text>
              <PriceDisplay amount={prop.monthlyRent} period="month" size="small" />
            </View>

            <View style={styles.buttonRow}>
              <Button
                label="Manage Beds"
                variant="secondary"
                onPress={() => router.push('/owner/availability')}
              />
              <Button
                label="View Listing"
                variant="ghost"
                onPress={() => router.push('/property-preview')}
              />
            </View>
          </Card>
        ))}
      </View>

      <OwnerWizardModal
        visible={wizardOpen}
        onClose={() => setWizardOpen(false)}
        onSubmit={handleAddProperty}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EEF2FF',
    borderColor: '#C7D2FE',
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  bannerText: {
    flex: 1,
    fontSize: 12,
    color: t.colors.indigo,
    fontFamily: t.fonts.body,
    lineHeight: 16,
  },
  actionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
    paddingHorizontal: 4,
  },
  countText: {
    fontSize: 14,
    color: t.colors.charcoal,
    fontFamily: t.fonts.medium,
  },
  propertyCard: {
    padding: 14,
    gap: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    paddingVertical: 8,
  },
  metricItem: {
    alignItems: 'center',
  },
  metricLabel: {
    fontSize: 11,
    color: t.colors.slate,
    fontFamily: t.fonts.body,
  },
  metricVal: {
    fontSize: 15,
    color: t.colors.charcoal,
    fontFamily: t.fonts.bold,
    marginTop: 2,
  },
  rentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rentLabel: {
    fontSize: 13,
    color: t.colors.slate,
    fontFamily: t.fonts.body,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
});
