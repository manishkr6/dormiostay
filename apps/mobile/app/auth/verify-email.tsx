import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CheckCircle2, Mail, RefreshCw, Sparkles } from 'lucide-react-native';
import { Screen } from '../../src/components/screen';
import { Badge, Body, Button, Card, Heading } from '../../src/components/ui';
import { useFeedback } from '../../src/providers/feedback';
import { tokens as t } from '../../src/theme';

export default function VerifyEmailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string; role?: string }>();
  const showFeedback = useFeedback();

  const [resendCooldown, setResendCooldown] = useState(0);
  const [isVerified, setIsVerified] = useState(false);

  const targetEmail = params.email || 'student@icfai.edu.in';
  const role = params.role || 'Student Tenant';

  const handleSimulateLinkClick = () => {
    setIsVerified(true);
    showFeedback({
      message: 'Email successfully verified via simulation link!',
      tone: 'success',
    });
  };

  const handleResend = () => {
    if (resendCooldown > 0) return;
    setResendCooldown(30);
    showFeedback({
      message: `A new verification link was sent to ${targetEmail} (Simulated).`,
      tone: 'info',
    });
  };

  return (
    <Screen
      title="Verify Your Email"
      subtitle="Complete email verification to activate your student housing account"
    >
      <View style={styles.banner}>
        <Sparkles size={18} color={t.colors.indigo} />
        <Text style={styles.bannerText}>
          Backend Contract (T-10 / T-11): Verification uses secure email magic links rather than
          manual OTP entry.
        </Text>
      </View>

      <Card>
        <Badge label="Verification Step" tone="info" />
        <Heading>Confirm Email Address</Heading>

        <View style={styles.emailContainer}>
          <Mail size={20} color={t.colors.violet} />
          <Text style={styles.emailText}>{targetEmail}</Text>
        </View>

        {isVerified ? (
          <View style={styles.successBox}>
            <CheckCircle2 size={36} color={t.colors.success} />
            <Text style={styles.successTitle}>Email Verified!</Text>
            <Text style={styles.successDesc}>
              Your account has been verified. You can now access your personalized student
              dashboard.
            </Text>
            <Button
              label={role.includes('Owner') ? 'Go to Owner Dashboard' : 'Explore Accommodations'}
              variant="primary"
              onPress={() => router.push(role.includes('Owner') ? '/owner' : '/tenant')}
            />
          </View>
        ) : (
          <>
            <Body muted>
              We sent a secure verification link to your inbox. Tap the button below to simulate
              opening the verification link:
            </Body>

            <View style={{ marginTop: 12, gap: 10 }}>
              <Button
                label="Simulate Opening Verification Link"
                variant="primary"
                onPress={handleSimulateLinkClick}
              />

              <View style={styles.actionRow}>
                <TouchableOpacity
                  onPress={handleResend}
                  disabled={resendCooldown > 0}
                  style={styles.resendBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Resend verification email"
                >
                  <RefreshCw
                    size={14}
                    color={resendCooldown > 0 ? t.colors.slate : t.colors.violet}
                  />
                  <Text
                    style={[styles.resendText, resendCooldown > 0 && { color: t.colors.slate }]}
                  >
                    {resendCooldown > 0 ? `Resend (${resendCooldown}s)` : 'Resend Email'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={{ gap: 8, marginTop: 12 }}>
              <Button
                label="Back to Sign In"
                variant="ghost"
                onPress={() => router.push('/auth/login')}
              />
            </View>
          </>
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#EEF2FF',
    borderColor: '#C7D2FE',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
  },
  bannerText: {
    flex: 1,
    fontSize: 13,
    color: t.colors.indigo,
    fontFamily: t.fonts.medium,
    lineHeight: 18,
  },
  emailContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F3F4F6',
    borderRadius: 8,
    padding: 10,
    marginVertical: 8,
  },
  emailText: {
    fontSize: 14,
    color: t.colors.charcoal,
    fontFamily: t.fonts.medium,
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginVertical: 6,
  },
  resendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 8,
  },
  resendText: {
    fontSize: 13,
    color: t.colors.violet,
    fontFamily: t.fonts.medium,
  },
  successBox: {
    alignItems: 'center',
    padding: 20,
    gap: 12,
    backgroundColor: '#ECFDF5',
    borderRadius: 12,
    marginVertical: 12,
  },
  successTitle: {
    fontSize: 18,
    fontFamily: t.fonts.bold,
    color: '#065F46',
  },
  successDesc: {
    fontSize: 13,
    fontFamily: t.fonts.body,
    color: '#047857',
    textAlign: 'center',
    lineHeight: 18,
  },
});
