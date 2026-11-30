import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Check, CheckCircle2, Sparkles, X } from 'lucide-react-native';
import { Screen } from '../../src/components/screen';
import { Badge, Body, Button, Card, Heading, Input } from '../../src/components/ui';
import { useFeedback } from '../../src/providers/feedback';
import { tokens as t } from '../../src/theme';

export default function ResetPasswordScreen() {
  const router = useRouter();
  const showFeedback = useFeedback();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isResetDone, setIsResetDone] = useState(false);

  const isEightChars = newPassword.length >= 8;
  const hasNumberOrSymbol = /[0-9!@#$%^&*]/.test(newPassword);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;

  const handleReset = () => {
    if (!isEightChars || !hasNumberOrSymbol) {
      showFeedback({
        message: 'Password must have at least 8 characters and a number/symbol.',
        tone: 'error',
      });
      return;
    }
    if (!passwordsMatch) {
      showFeedback({ message: 'Passwords do not match.', tone: 'error' });
      return;
    }

    setIsResetDone(true);
    showFeedback({
      message: 'Password updated successfully (Simulated)!',
      tone: 'success',
    });
  };

  return (
    <Screen
      title="Create New Password"
      subtitle="Choose a secure new password for your DormioStay account"
    >
      <View style={styles.banner}>
        <Sparkles size={18} color={t.colors.indigo} />
        <Text style={styles.bannerText}>
          Prototype Flow: In T-07, your session tokens are updated and previous sessions
          invalidated.
        </Text>
      </View>

      <Card>
        <Badge label="Security" tone="info" />
        <Heading>Set New Password</Heading>

        {isResetDone ? (
          <View style={styles.successBox}>
            <CheckCircle2 size={36} color={t.colors.success} />
            <Text style={styles.successTitle}>Password Updated</Text>
            <Text style={styles.successDesc}>
              Your password has been changed. You can now sign in with your new credentials.
            </Text>
            <Button
              label="Sign In Now"
              variant="primary"
              onPress={() => router.push('/auth/login')}
            />
          </View>
        ) : (
          <>
            <Body muted>Enter your new password below:</Body>

            <Input
              label="New Password"
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder="Min. 8 characters"
              secureTextEntry
            />

            <Input
              label="Confirm New Password"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder="Repeat new password"
              secureTextEntry
            />

            {/* Live checklist */}
            <View style={styles.checklist}>
              <View style={styles.checkItem}>
                {isEightChars ? (
                  <Check size={14} color={t.colors.success} />
                ) : (
                  <X size={14} color={t.colors.slate} />
                )}
                <Text style={[styles.checkText, isEightChars && styles.checkTextActive]}>
                  At least 8 characters
                </Text>
              </View>
              <View style={styles.checkItem}>
                {hasNumberOrSymbol ? (
                  <Check size={14} color={t.colors.success} />
                ) : (
                  <X size={14} color={t.colors.slate} />
                )}
                <Text style={[styles.checkText, hasNumberOrSymbol && styles.checkTextActive]}>
                  Contains number or symbol
                </Text>
              </View>
              <View style={styles.checkItem}>
                {passwordsMatch ? (
                  <Check size={14} color={t.colors.success} />
                ) : (
                  <X size={14} color={t.colors.slate} />
                )}
                <Text style={[styles.checkText, passwordsMatch && styles.checkTextActive]}>
                  Passwords match
                </Text>
              </View>
            </View>

            <Button label="Update Password" variant="primary" onPress={handleReset} />

            <View style={{ marginTop: 8 }}>
              <Button
                label="Cancel & Back to Sign In"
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
  checklist: {
    backgroundColor: '#F8FAFC',
    borderRadius: 8,
    padding: 10,
    gap: 6,
    marginVertical: 6,
  },
  checkItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checkText: {
    fontSize: 12,
    color: t.colors.slate,
    fontFamily: t.fonts.body,
  },
  checkTextActive: {
    color: t.colors.charcoal,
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
