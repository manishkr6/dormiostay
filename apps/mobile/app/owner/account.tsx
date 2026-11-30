import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { CheckCircle2, FileText, ShieldCheck, Sparkles } from 'lucide-react-native';
import { Screen } from '../../src/components/screen';
import { Badge, Body, Button, Card, Heading } from '../../src/components/ui';
import { isDevelopment } from '../../src/lib/config';
import { useFeedback } from '../../src/providers/feedback';
import { tokens as t } from '../../src/theme';

export default function OwnerAccountScreen() {
  const router = useRouter();
  const showFeedback = useFeedback();

  const [kycProgress, setKycProgress] = useState(100); // Simulated verified
  const [isSimulatingUpload, setIsSimulatingUpload] = useState(false);

  const simulateKycUpload = () => {
    setIsSimulatingUpload(true);
    setKycProgress(35);
    setTimeout(() => {
      setKycProgress(80);
      setTimeout(() => {
        setKycProgress(100);
        setIsSimulatingUpload(false);
        showFeedback({
          message: 'Document uploaded to secure presigned R2 storage (Simulated)!',
          tone: 'success',
        });
      }, 600);
    }, 400);
  };

  return (
    <Screen
      title="Host Account"
      subtitle="Identity verification and property compliance"
      safeBottom={false}
    >
      <View style={styles.banner}>
        <Sparkles size={16} color={t.colors.indigo} />
        <Text style={styles.bannerText}>
          Host Verification Preview: Local municipality accommodation registration.
        </Text>
      </View>

      {/* Host Profile Header */}
      <Card>
        <View style={styles.profileHeader}>
          <View style={{ flex: 1 }}>
            <Badge label="Verified Property Host" tone="success" />
            <Heading>Pemba Lepcha</Heading>
            <Body muted>Registered PG Operator • Tadong, East Sikkim</Body>
            <Body muted>pemba.lepcha@gmail.com • +91 94340 54321</Body>
          </View>
          <View style={styles.shieldIcon}>
            <ShieldCheck size={32} color={t.colors.success} />
          </View>
        </View>
      </Card>

      {/* Local Verification Documentation */}
      <Card style={{ gap: 10 }}>
        <Heading>Local Compliance Verification</Heading>
        <Body muted>Required by Sikkim Municipal Corporation for student hostel compliance:</Body>

        <View style={styles.docItem}>
          <FileText size={20} color={t.colors.violet} />
          <View style={{ flex: 1 }}>
            <Text style={styles.docName}>Municipal Trade License / Registration</Text>
            <Text style={styles.docStatus}>Verified (Reg # SK-GTK-2024-8841)</Text>
          </View>
          <CheckCircle2 size={18} color={t.colors.success} />
        </View>

        <Button
          label={
            isSimulatingUpload ? `Uploading (${kycProgress}%)...` : 'Simulate Compliance Update'
          }
          variant="secondary"
          onPress={simulateKycUpload}
        />
      </Card>

      {/* Navigation Shortcuts - Preserving isDevelopment showcase check for showcase.test.tsx */}
      <Card>
        <Heading>Developer & Navigation Shortcuts</Heading>
        <View style={{ gap: 10, marginTop: 4 }}>
          {isDevelopment() && (
            <Button
              label="Component Showcase"
              variant="secondary"
              onPress={() => router.push('/showcase')}
            />
          )}
          <Button
            label="Switch to Student Explorer View"
            variant="ghost"
            onPress={() => router.replace('/')}
          />
        </View>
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
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  shieldIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#ECFDF5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  docItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 10,
  },
  docName: {
    fontSize: 13,
    color: t.colors.charcoal,
    fontFamily: t.fonts.medium,
  },
  docStatus: {
    fontSize: 11,
    color: t.colors.success,
    fontFamily: t.fonts.body,
    marginTop: 2,
  },
});
