import { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Check, CheckCircle2, ShieldCheck, Sparkles, X } from 'lucide-react-native';
import { Screen } from '../../src/components/screen';
import { Badge, Body, Button, Card, Heading, Input, Tabs } from '../../src/components/ui';
import { useFeedback } from '../../src/providers/feedback';
import { tokens as t } from '../../src/theme';

export default function SignupScreen() {
  const router = useRouter();
  const showFeedback = useFeedback();

  const [role, setRole] = useState<'Student Tenant' | 'Property Owner'>('Student Tenant');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [agreeTerms, setAgreeTerms] = useState(false);

  // Validation indicators
  const isEightChars = password.length >= 8;
  const hasNumberOrSymbol = /[0-9!@#$%^&*]/.test(password);
  const passwordsMatch = password.length > 0 && password === confirmPassword;
  const isIcfaiEmail = email.toLowerCase().includes('@icfai.edu.in');

  const handleSignup = () => {
    if (!name.trim()) {
      showFeedback({ message: 'Please provide your full name.', tone: 'error' });
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      showFeedback({ message: 'Please provide a valid email address.', tone: 'error' });
      return;
    }
    if (!isEightChars || !hasNumberOrSymbol) {
      showFeedback({
        message: 'Password must be at least 8 characters with numbers or symbols.',
        tone: 'error',
      });
      return;
    }
    if (!passwordsMatch) {
      showFeedback({ message: 'Passwords do not match.', tone: 'error' });
      return;
    }
    if (!agreeTerms) {
      showFeedback({ message: 'Please agree to the housing community guidelines.', tone: 'error' });
      return;
    }

    showFeedback({
      message: 'Account preview created! Redirecting to email verification...',
      tone: 'success',
    });

    router.push({
      pathname: '/auth/verify-email',
      params: { email, role },
    });
  };

  return (
    <Screen
      title="Create Account"
      subtitle="Join DormioStay to discover verified student accommodations in Sikkim"
    >
      <Card>
        <Badge label="New Account" tone="info" />
        <Heading>Join DormioStay</Heading>
        <Body muted>Select your account type to personalize your experience:</Body>

        <Tabs
          options={['Student Tenant', 'Property Owner']}
          value={role}
          onChange={(val) => setRole(val as 'Student Tenant' | 'Property Owner')}
        />

        {role === 'Student Tenant' ? (
          <View style={styles.campusBanner}>
            <Sparkles size={16} color={t.colors.indigo} />
            <Text style={styles.campusBannerText}>
              💡 Use your official <Text style={{ fontFamily: t.fonts.bold }}>@icfai.edu.in</Text>{' '}
              email for an instant Verified Student badge!
            </Text>
          </View>
        ) : (
          <View style={styles.ownerBanner}>
            <ShieldCheck size={16} color={t.colors.success} />
            <Text style={styles.ownerBannerText}>
              🛡️ Property Owners get verified via trade license / municipal registration in East
              Sikkim.
            </Text>
          </View>
        )}

        <Input
          label="Full Legal Name"
          value={name}
          onChangeText={setName}
          placeholder={role === 'Student Tenant' ? 'e.g. Tenzing Norbu' : 'e.g. Pemba Lepcha'}
        />

        <Input
          label="Email Address"
          value={email}
          onChangeText={setEmail}
          placeholder={role === 'Student Tenant' ? 'student@icfai.edu.in' : 'owner@dormiostay.com'}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
        />
        {role === 'Student Tenant' && isIcfaiEmail && (
          <View style={styles.verifiedTagRow}>
            <CheckCircle2 size={14} color={t.colors.success} />
            <Text style={styles.verifiedTagText}>Eligible for ICFAI Verified Student badge</Text>
          </View>
        )}

        <Input
          label="Mobile Phone (+91)"
          value={phone}
          onChangeText={setPhone}
          placeholder="+91 98000 00000"
          keyboardType="phone-pad"
        />

        <Input
          label="Password"
          value={password}
          onChangeText={setPassword}
          placeholder="Min. 8 characters"
          secureTextEntry
        />

        <Input
          label="Confirm Password"
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          placeholder="Repeat password"
          secureTextEntry
        />

        {/* Real-time Checklist */}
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

        {/* Terms Agreement Switch */}
        <View style={styles.termsRow}>
          <Switch
            value={agreeTerms}
            onValueChange={setAgreeTerms}
            trackColor={{ false: t.colors.border, true: t.colors.violet }}
            accessibilityLabel="Agree to housing community guidelines"
          />
          <Text style={styles.termsText}>
            I agree to the DormioStay Code of Conduct & Sikkim Student Housing Safety Guidelines.
          </Text>
        </View>

        <Button
          label={`Register as ${role === 'Student Tenant' ? 'Student' : 'Owner'}`}
          variant="primary"
          onPress={handleSignup}
        />

        <View style={{ gap: 8, marginTop: 12 }}>
          <Button
            label="Already have an account? Sign In"
            variant="ghost"
            onPress={() => router.push('/auth/login')}
          />
          <Button label="Back to Explore" variant="secondary" onPress={() => router.replace('/')} />
        </View>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  campusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EEF2FF',
    borderColor: '#C7D2FE',
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginVertical: 4,
  },
  campusBannerText: {
    flex: 1,
    fontSize: 12,
    color: t.colors.indigo,
    fontFamily: t.fonts.body,
    lineHeight: 16,
  },
  ownerBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ECFDF5',
    borderColor: '#A7F3D0',
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginVertical: 4,
  },
  ownerBannerText: {
    flex: 1,
    fontSize: 12,
    color: '#065F46',
    fontFamily: t.fonts.body,
    lineHeight: 16,
  },
  verifiedTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: -4,
    marginBottom: 6,
    paddingLeft: 4,
  },
  verifiedTagText: {
    fontSize: 12,
    color: t.colors.success,
    fontFamily: t.fonts.medium,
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
  termsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginVertical: 8,
  },
  termsText: {
    flex: 1,
    fontSize: 12,
    color: t.colors.charcoal,
    fontFamily: t.fonts.body,
    lineHeight: 16,
  },
});
