import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Eye, EyeOff, Sparkles } from 'lucide-react-native';
import { Screen } from '../../src/components/screen';
import { Badge, Body, Button, Card, Heading, Input, Tabs } from '../../src/components/ui';
import { useFeedback } from '../../src/providers/feedback';
import { tokens as t } from '../../src/theme';

export default function LoginScreen() {
  const router = useRouter();
  const showFeedback = useFeedback();

  const [role, setRole] = useState<'Student' | 'Owner'>('Student');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const fillDemo = (userRole: 'Student' | 'Owner') => {
    setRole(userRole);
    if (userRole === 'Student') {
      setEmail('student@icfai.edu.in');
      setPassword('DormioStay2026!');
    } else {
      setEmail('owner.pemba@dormiostay.com');
      setPassword('OwnerSikkim2026#');
    }
  };

  const handleLogin = () => {
    if (!email || !password) {
      showFeedback({
        message: 'Please enter both email and password to preview sign-in.',
        tone: 'error',
      });
      return;
    }

    showFeedback({
      message: `Signed in as ${role === 'Student' ? 'Student Tenant' : 'Property Owner'} (Prototype Mode). Server auth activates in T-06.`,
      tone: 'success',
    });

    if (role === 'Student') {
      router.push('/tenant');
    } else {
      router.push('/owner');
    }
  };

  return (
    <Screen
      title="Welcome to DormioStay"
      subtitle="Sign in to browse verified accommodations or manage your properties"
    >
      {/* Notice Banner */}
      <View style={styles.banner}>
        <Sparkles size={18} color={t.colors.indigo} />
        <Text style={styles.bannerText}>
          UI Prototype Preview — Real server authentication is inactive until ticket T-06.
        </Text>
      </View>

      <Card>
        <Badge label="Secure Sign In" tone="info" />
        <Heading>Account Access</Heading>
        <Body muted>Select your role and enter your registered credentials:</Body>

        <Tabs
          options={['Student Tenant', 'Property Owner']}
          value={role === 'Student' ? 'Student Tenant' : 'Property Owner'}
          onChange={(val) => setRole(val === 'Student Tenant' ? 'Student' : 'Owner')}
        />

        {/* Quick Demo Pre-fills */}
        <View style={styles.quickFillContainer}>
          <Text style={styles.quickFillLabel}>Fill Demo Credentials:</Text>
          <View style={styles.quickFillRow}>
            <TouchableOpacity
              style={styles.quickFillChip}
              onPress={() => fillDemo('Student')}
              accessibilityRole="button"
              accessibilityLabel="Autofill student credentials"
            >
              <Text style={styles.quickFillChipText}>ICFAI Student</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.quickFillChip}
              onPress={() => fillDemo('Owner')}
              accessibilityRole="button"
              accessibilityLabel="Autofill property owner credentials"
            >
              <Text style={styles.quickFillChipText}>Verified Host</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Input
          label="Email Address"
          value={email}
          onChangeText={setEmail}
          placeholder={role === 'Student' ? 'student@icfai.edu.in' : 'host@dormiostay.com'}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
        />

        <View>
          <Input
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="Enter password"
            secureTextEntry={!showPassword}
          />
          <TouchableOpacity
            style={styles.eyeToggle}
            onPress={() => setShowPassword((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? (
              <EyeOff size={20} color={t.colors.slate} />
            ) : (
              <Eye size={20} color={t.colors.slate} />
            )}
          </TouchableOpacity>
        </View>

        {/* Forgot Password Link */}
        <View style={styles.actionRow}>
          <TouchableOpacity
            onPress={() => router.push('/auth/forgot-password')}
            accessibilityRole="button"
            accessibilityLabel="Forgot password"
          >
            <Text style={styles.forgotLink}>Forgot password?</Text>
          </TouchableOpacity>
        </View>

        <Button
          label={`Sign In as ${role === 'Student' ? 'Student' : 'Owner'}`}
          variant="primary"
          onPress={handleLogin}
        />

        <View style={{ gap: 8, marginTop: 12 }}>
          <Button
            label="Need an account? Sign Up"
            variant="ghost"
            onPress={() => router.push('/auth/signup')}
          />
          <Button label="Back to Explore" variant="secondary" onPress={() => router.replace('/')} />
        </View>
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
  quickFillContainer: {
    marginVertical: 4,
  },
  quickFillLabel: {
    fontSize: 12,
    color: t.colors.slate,
    fontFamily: t.fonts.medium,
    marginBottom: 6,
  },
  quickFillRow: {
    flexDirection: 'row',
    gap: 8,
  },
  quickFillChip: {
    backgroundColor: t.colors.surface,
    borderColor: t.colors.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  quickFillChipText: {
    fontSize: 12,
    color: t.colors.violet,
    fontFamily: t.fonts.medium,
  },
  eyeToggle: {
    position: 'absolute',
    right: 12,
    top: 36,
    padding: 6,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginVertical: 8,
  },
  forgotLink: {
    fontSize: 13,
    color: t.colors.violet,
    fontFamily: t.fonts.medium,
  },
});
