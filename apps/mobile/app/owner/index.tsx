import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Calendar, Sparkles } from 'lucide-react-native';
import { Screen } from '../../src/components/screen';
import { Badge, Button, Card, Heading } from '../../src/components/ui';
import { useFeedback } from '../../src/providers/feedback';
import { tokens as t } from '../../src/theme';

export default function OwnerOverviewScreen() {
  const router = useRouter();
  const showFeedback = useFeedback();

  const [pendingVisits, setPendingVisits] = useState([
    {
      id: 'visit-req-1',
      studentName: 'Tenzing Norbu',
      university: 'ICFAI University (BCA 2nd Yr)',
      requestedDate: 'Tomorrow, 30 Nov 2026',
      slot: '2:30 PM – 3:30 PM',
      roomInterest: 'Pine Ridge Residency (Single Room)',
    },
    {
      id: 'visit-req-2',
      studentName: 'Ananya Sharma',
      university: 'ICFAI University (MBA 1st Yr)',
      requestedDate: 'Friday, 4 Dec 2026',
      slot: '11:00 AM – 12:00 PM',
      roomInterest: 'Pine Ridge Residency (Double Room)',
    },
  ]);

  const handleAccept = (id: string, name: string) => {
    setPendingVisits((prev) => prev.filter((v) => v.id !== id));
    showFeedback({
      message: `Confirmed visit appointment for ${name}. Notification sent to student!`,
      tone: 'success',
    });
  };

  const handleDecline = (id: string, name: string) => {
    setPendingVisits((prev) => prev.filter((v) => v.id !== id));
    showFeedback({
      message: `Declined visit appointment for ${name}.`,
      tone: 'info',
    });
  };

  return (
    <Screen
      title="Owner Dashboard"
      subtitle="Overview of your student accommodations and inquiries in Sikkim"
      safeBottom={false}
    >
      <View style={styles.banner}>
        <Sparkles size={16} color={t.colors.indigo} />
        <Text style={styles.bannerText}>
          Host Command Center: Live inquiries, occupancy metrics, and quick actions.
        </Text>
      </View>

      {/* KPI Stat Cards */}
      <View style={styles.kpiGrid}>
        <Card style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Total Beds</Text>
          <Text style={styles.kpiNumber}>24</Text>
          <Text style={styles.kpiSub}>Across 2 properties</Text>
        </Card>

        <Card style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Occupancy</Text>
          <Text style={[styles.kpiNumber, { color: t.colors.success }]}>92%</Text>
          <Text style={styles.kpiSub}>22 occupied, 2 vacant</Text>
        </Card>

        <Card style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Est. Revenue</Text>
          <Text style={styles.kpiNumber}>₹1.65L</Text>
          <Text style={styles.kpiSub}>This month</Text>
        </Card>

        <Card style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Visit Inquiries</Text>
          <Text style={[styles.kpiNumber, { color: t.colors.violet }]}>{pendingVisits.length}</Text>
          <Text style={styles.kpiSub}>Pending review</Text>
        </Card>
      </View>

      {/* Incoming Visit Requests */}
      <Heading>Incoming Student Visit Requests</Heading>

      {pendingVisits.length > 0 ? (
        <View style={{ gap: 10 }}>
          {pendingVisits.map((visit) => (
            <Card key={visit.id} style={styles.inquiryCard}>
              <View style={styles.inquiryHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.studentName}>{visit.studentName}</Text>
                  <Text style={styles.studentUni}>{visit.university}</Text>
                </View>
                <Badge label="New Request" tone="info" />
              </View>

              <Text style={styles.inquiryRoom}>{visit.roomInterest}</Text>

              <View style={styles.inquiryTimeRow}>
                <Calendar size={14} color={t.colors.slate} />
                <Text style={styles.inquiryTime}>
                  {visit.requestedDate} • {visit.slot}
                </Text>
              </View>

              <View style={styles.inquiryActionRow}>
                <Button
                  label="Accept Visit"
                  variant="primary"
                  onPress={() => handleAccept(visit.id, visit.studentName)}
                />
                <Button
                  label="Decline"
                  variant="ghost"
                  onPress={() => handleDecline(visit.id, visit.studentName)}
                />
              </View>
            </Card>
          ))}
        </View>
      ) : (
        <Card style={{ padding: 14 }}>
          <Text style={{ fontSize: 13, color: t.colors.slate, fontFamily: t.fonts.body }}>
            All incoming visit requests have been responded to.
          </Text>
        </Card>
      )}

      {/* Quick Actions */}
      <Heading>Quick Management</Heading>

      <Card style={{ gap: 8 }}>
        <Button
          label="Manage Bed Availability"
          variant="secondary"
          onPress={() => router.push('/owner/availability')}
        />
        <Button
          label="View & Edit Properties"
          variant="secondary"
          onPress={() => router.push('/owner/properties')}
        />
        <Button
          label="Switch to Student Explorer View"
          variant="ghost"
          onPress={() => router.replace('/')}
        />
      </Card>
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
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  kpiCard: {
    width: '48%',
    padding: 12,
  },
  kpiLabel: {
    fontSize: 11,
    color: t.colors.slate,
    fontFamily: t.fonts.body,
  },
  kpiNumber: {
    fontSize: 20,
    fontFamily: t.fonts.bold,
    color: t.colors.charcoal,
    marginTop: 2,
  },
  kpiSub: {
    fontSize: 10,
    color: t.colors.slate,
    fontFamily: t.fonts.body,
    marginTop: 2,
  },
  inquiryCard: {
    padding: 12,
    gap: 8,
  },
  inquiryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  studentName: {
    fontSize: 14,
    fontFamily: t.fonts.bold,
    color: t.colors.indigo,
  },
  studentUni: {
    fontSize: 12,
    color: t.colors.slate,
    fontFamily: t.fonts.body,
  },
  inquiryRoom: {
    fontSize: 12,
    color: t.colors.charcoal,
    fontFamily: t.fonts.medium,
  },
  inquiryTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  inquiryTime: {
    fontSize: 12,
    color: t.colors.slate,
    fontFamily: t.fonts.body,
  },
  inquiryActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
});
