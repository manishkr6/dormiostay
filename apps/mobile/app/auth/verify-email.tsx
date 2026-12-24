import { ApiError } from '../../src/lib/api-client';
import {
  useActionRevision,
  useActionLink,
  submitAction,
  consumeAction,
} from '../../src/lib/action-link';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { type Href, useLocalSearchParams, useRouter } from 'expo-router';
import { AlertCircle, CheckCircle2, Mail, RotateCcw } from 'lucide-react-native';
import { AuthMobileLayout } from '../../src/components/auth-mobile-layout';
import { AuthInput } from '../../src/components/auth-input';
import { Button } from '../../src/components/ui';
import { useAuth } from '../../src/providers/auth-context';
import {
  emailFieldSchema,
  formatAuthError,
  resendVerificationApi,
  type UserResponse,
  verifyEmailApi,
} from '../../src/lib/auth-api';
import { tokens as t } from '../../src/theme';

/** The link verified the signed-in account: that same account was unverified and now is not. */
function becameVerified(before: UserResponse | null, user: UserResponse): boolean {
  return before?.id === user.id && !before.email_verified && user.email_verified;
}

export default function VerifyEmailScreen() {
  const revision = useActionRevision('/auth/verify-email');
  return <VerifyEmailForm key={revision} />;
}

function VerifyEmailForm() {
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string }>();
  const { status, user, logout, refreshSession } = useAuth();

  const initialEmail =
    typeof params.email === 'string' && params.email ? params.email : (user?.email ?? '');
  const action = useActionLink('/auth/verify-email');
  const actionToken = action?.token;
  const [resendEmail, setResendEmail] = useState(initialEmail);
  const [verifying, setVerifying] = useState(false);
  // The API does not say whose email a link verified, so the account signed in when Verify was
  // pressed is compared with the same account afterwards.
  const sessionKnown = status !== 'loading';
  const [before, setBefore] = useState<UserResponse | null>(null);
  // Signing out clears the account at once, even if the device keeps its credential. This keeps
  // the message, and any failure, on screen until sign-out has really finished.
  const [signOut, setSignOut] = useState<{
    email: string;
    busy: boolean;
    error: string | null;
  } | null>(null);
  const [resending, setResending] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleConfirmVerify = async () => {
    if (!action || verifying || !sessionKnown) return;
    setBefore(user);
    setVerifying(true);
    setErrorMessage(null);
    try {
      const res = await submitAction(action, () => verifyEmailApi(action.token));
      if (!res) return;
      setSuccessMessage(res.message || 'Email verified successfully!');
      await refreshSession({ silent: true });
    } catch (error: unknown) {
      if (
        error instanceof ApiError &&
        ['TOKEN_EXPIRED', 'TOKEN_ALREADY_USED', 'TOKEN_INVALID'].includes(error.code)
      )
        consumeAction(action);
      setErrorMessage(formatAuthError(error));
    } finally {
      setVerifying(false);
    }
  };

  const handleMismatchSignOut = async (email: string) => {
    if (signOut?.busy) return;
    setSignOut({ email, busy: true, error: null });
    try {
      const { warning } = await logout();
      // Same rule as the sign-in screen, which shows any other warning itself.
      if (warning?.includes('removal failed')) {
        setSignOut({ email, busy: false, error: warning });
        return;
      }
      router.replace('/auth/login');
    } catch (error: unknown) {
      setSignOut({ email, busy: false, error: formatAuthError(error) });
    }
  };

  const mismatchEmail =
    signOut?.email ??
    (user && (user.role === 'admin' || !becameVerified(before, user)) ? user.email : null);

  const renderNextStep = () => {
    if (!signOut && (verifying || !sessionKnown))
      return (
        <View style={styles.successRow} accessible accessibilityLabel="Checking your session">
          <ActivityIndicator color={t.colors.violet} />
          <Text style={styles.nextText}>Checking your session…</Text>
        </View>
      );
    if (mismatchEmail)
      return (
        <>
          <Text style={styles.nextText}>
            This link may belong to another account. You’re signed in as {mismatchEmail}. To use the
            account you just verified, sign out and sign in with its email address.
          </Text>
          {signOut?.error ? (
            <View accessibilityRole="alert" style={styles.errorBanner}>
              <AlertCircle size={16} color={t.colors.errorText} accessible={false} />
              <Text style={styles.errorText}>{signOut.error}</Text>
            </View>
          ) : null}
          <Button
            label="Sign out"
            accessibilityLabel={`Sign out of ${mismatchEmail}`}
            loading={signOut?.busy ?? false}
            onPress={() => void handleMismatchSignOut(mismatchEmail)}
          />
        </>
      );
    if (user) {
      const owner = user.role === 'owner';
      return (
        <Button
          label={owner ? 'Continue to host application' : 'Find a stay'}
          onPress={() => router.replace((owner ? '/owner/application' : '/tenant') as Href)}
        />
      );
    }
    return <Button label="Continue to Sign In" onPress={() => router.replace('/auth/login')} />;
  };

  const handleResend = async () => {
    const parsed = emailFieldSchema.safeParse(resendEmail);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Please enter a valid email address.');
      return;
    }
    if (resending) return;
    setResending(true);
    setErrorMessage(null);
    setResendStatus(null);
    try {
      const res = await resendVerificationApi(parsed.data);
      setResendStatus(
        res.message || 'If the account is eligible, a verification link has been sent.',
      );
    } catch (error: unknown) {
      setErrorMessage(formatAuthError(error));
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthMobileLayout
      variant="compact"
      title={
        successMessage ? 'Email confirmed' : actionToken ? 'Confirm your email' : 'Check your inbox'
      }
      subtitle={
        successMessage
          ? 'Choose what to do next.'
          : actionToken
            ? 'Tap below to confirm your email address and activate your account.'
            : initialEmail
              ? `Check for a verification link at ${initialEmail}.`
              : 'Open the verification link from your email or request a new link below.'
      }
    >
      {user && !successMessage && (
        <Pressable
          accessibilityRole="button"
          onPress={async () => {
            await logout();
            router.replace('/auth/login');
          }}
        >
          <Text>Sign out</Text>
        </Pressable>
      )}
      {errorMessage && (
        <View accessibilityRole="alert" style={styles.errorBanner}>
          <AlertCircle size={16} color={t.colors.errorText} accessible={false} />
          <Text style={styles.errorText}>{errorMessage}</Text>
        </View>
      )}

      {resendStatus && (
        <View accessibilityRole="alert" style={styles.infoBanner}>
          <Text style={styles.infoText}>{resendStatus}</Text>
        </View>
      )}

      {successMessage ? (
        <View accessibilityRole="alert" style={styles.successCard}>
          <View style={styles.successRow}>
            <CheckCircle2 size={20} color={t.colors.successText} accessible={false} />
            <Text style={styles.successTitle}>{successMessage}</Text>
          </View>
          {renderNextStep()}
        </View>
      ) : (
        <View style={styles.stack}>
          {actionToken && (
            <Pressable
              onPress={() => void handleConfirmVerify()}
              disabled={verifying || !sessionKnown}
              accessibilityRole="button"
              accessibilityLabel="Verify Email Address"
              accessibilityState={{ disabled: verifying || !sessionKnown, busy: verifying }}
              style={[styles.primaryBtn, (verifying || !sessionKnown) && styles.btnDisabled]}
            >
              {verifying ? (
                <ActivityIndicator color={t.colors.surface} />
              ) : (
                <Text style={styles.primaryBtnText}>Verify Email Address</Text>
              )}
            </Pressable>
          )}

          <AuthInput
            label="Email address"
            value={resendEmail}
            onChangeText={setResendEmail}
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            leftIcon={<Mail size={18} color={t.colors.slate} accessible={false} />}
          />

          <Pressable
            onPress={handleResend}
            disabled={resending}
            accessibilityRole="button"
            accessibilityLabel="Resend verification email"
            accessibilityState={{ disabled: resending, busy: resending }}
            style={[styles.secondaryBtn, resending && styles.btnDisabled]}
          >
            {resending ? (
              <ActivityIndicator color={t.colors.violet} />
            ) : (
              <View style={styles.btnInner}>
                <RotateCcw size={16} color={t.colors.violet} accessible={false} />
                <Text style={styles.secondaryBtnText}>Resend Verification Email</Text>
              </View>
            )}
          </Pressable>

          <Pressable
            onPress={() => router.replace('/auth/login')}
            accessibilityRole="button"
            accessibilityLabel="Return to sign in"
            style={styles.linkBtn}
          >
            <Text style={styles.linkText}>Return to sign in</Text>
          </Pressable>
        </View>
      )}
    </AuthMobileLayout>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 12,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(220, 38, 38, 0.28)',
    backgroundColor: t.colors.errorBg,
    padding: 12,
    marginBottom: 14,
  },
  errorText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 13,
    color: t.colors.errorText,
  },
  infoBanner: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(37, 99, 235, 0.25)',
    backgroundColor: t.colors.infoBg,
    padding: 12,
    marginBottom: 14,
  },
  infoText: {
    fontFamily: t.fonts.medium,
    fontSize: 13,
    color: t.colors.infoText,
  },
  successCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(22, 134, 91, 0.3)',
    backgroundColor: t.colors.successBg,
    padding: 16,
    gap: 14,
  },
  successRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  nextText: {
    flexShrink: 1,
    fontFamily: t.fonts.body,
    fontSize: 14,
    lineHeight: 21,
    color: t.colors.charcoal,
  },
  successTitle: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 14,
    color: t.colors.successText,
  },
  primaryBtn: {
    height: 54,
    borderRadius: 14,
    backgroundColor: t.colors.violet,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    color: t.colors.surface,
  },
  secondaryBtn: {
    height: 52,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: t.colors.violet,
    backgroundColor: t.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    color: t.colors.violet,
  },
  btnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  btnDisabled: {
    opacity: 0.65,
  },
  linkBtn: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkText: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    color: t.colors.violet,
  },
});
