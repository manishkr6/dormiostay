import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { CheckCircle2, Sparkles } from 'lucide-react-native';
import { Screen } from '../../src/components/screen';
import { Badge, Body, Button, Card, Heading, Input } from '../../src/components/ui';
import { useFeedback } from '../../src/providers/feedback';
import { tokens as t } from '../../src/theme';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const showFeedback = useFeedback();

  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = () => {
    if (!email || !email.includes('@')) {
      showFeedback({
        message: 'Please provide a valid registered email address.',
        tone: 'error',
      });
      return;
    }

    setSubmitted(true);
    showFeedback({
      message: 'Password reset link sent (Simulated).',
      tone: 'success',
    });
  };

  return (
    <Screen title="Reset Password" subtitle="Recover access to your DormioStay account">
      <View style={styles.banner}>
        <Sparkles size={18} color={t.colors.indigo} />
        <Text style={styles.bannerText}>
          Prototype Flow: In T-07, this sends a signed, time-limited reset link to your inbox.
        </Text>
      </View>

      <Card>
        <Badge label="Account Recovery" tone="info" />
        <Heading>Forgot Password?</Heading>

        {submitted ? (
          <View style={styles.successBox}>
            <CheckCircle2 size={36} color={t.colors.success} />
            <Text style={styles.successTitle}>Reset Email Sent</Text>
            <Text style={styles.successDesc}>
              We sent password reset instructions to{' '}
              <Text style={{ fontFamily: t.fonts.bold }}>{email}</Text>. Check your inbox or click
              below to simulate completing the reset:
            </Text>
            <Button
              label="Simulate Setting New Password"
              variant="primary"
              onPress={() => router.push('/auth/reset-password')}
            />
            <Button
              label="Back to Sign In"
              variant="ghost"
              onPress={() => router.push('/auth/login')}
            />
          </View>
        ) : (
          <>
            <Body muted>
              Enter your registered student or host email. We will send you instructions to create a
              new password.
            </Body>

            <Input
              label="Registered Email"
              value={email}
              onChangeText={setEmail}
              placeholder="student@icfai.edu.in"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <Button label="Send Reset Instructions" variant="primary" onPress={handleSubmit} />

            <View style={{ marginTop: 8 }}>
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
