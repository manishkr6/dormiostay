import { ApiError } from '../../src/lib/api-client';
import {
  useActionRevision,
  useActionLink,
  submitAction,
  consumeAction,
} from '../../src/lib/action-link';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { AlertCircle, Check, CheckCircle2, Lock } from 'lucide-react-native';
import { AuthMobileLayout } from '../../src/components/auth-mobile-layout';
import { AuthInput } from '../../src/components/auth-input';
import { useAuth } from '../../src/providers/auth-context';
import {
  passwordLength,
  formatAuthError,
  resetPasswordApi,
  resetPasswordSchema,
  type ResetPasswordFormValues,
} from '../../src/lib/auth-api';
import { tokens as t } from '../../src/theme';

export default function ResetPasswordScreen() {
  const revision = useActionRevision('/auth/reset-password');
  return <ResetPasswordForm key={revision} />;
}

function ResetPasswordForm() {
  const router = useRouter();
  const { refreshSession } = useAuth();

  const action = useActionLink('/auth/reset-password');
  const actionToken = action?.token;
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    mode: 'onTouched',
    defaultValues: { password: '', confirmPassword: '' },
  });

  const password = useWatch({ control, name: 'password' }) ?? '';
  const confirmPassword = useWatch({ control, name: 'confirmPassword' }) ?? '';
  const length = passwordLength(password);
  const hasMinLength = length >= 10 && length <= 128;
  const hasMatch = password.length > 0 && password === confirmPassword;

  const onSubmit = async (values: ResetPasswordFormValues) => {
    if (!action) {
      setServerError('Password reset token is missing or invalid.');
      return;
    }
    setServerError(null);
    try {
      const result = await submitAction(action, () =>
        resetPasswordApi(action.token, values.password),
      );
      if (!result) return;
      setSubmitted(true);
      await refreshSession();
    } catch (error: unknown) {
      if (
        error instanceof ApiError &&
        ['TOKEN_EXPIRED', 'TOKEN_ALREADY_USED', 'TOKEN_INVALID'].includes(error.code)
      )
        consumeAction(action);
      setServerError(formatAuthError(error));
    }
  };

  const passwordError =
    errors.password?.message ??
    (length > 128 ? 'Password must be at most 128 characters.' : undefined);
  const confirmError =
    errors.confirmPassword?.message ??
    (confirmPassword.length > 0 && password !== confirmPassword
      ? 'Passwords do not match.'
      : undefined);

  return (
    <AuthMobileLayout
      variant="compact"
      title="Create new password"
      subtitle="Choose a strong password of at least 10 characters. Prior sessions will be signed out."
    >
      {!actionToken && !submitted ? (
        <View accessibilityRole="alert" style={styles.errorCard}>
          <View style={styles.errorHeader}>
            <AlertCircle size={18} color={t.colors.errorText} accessible={false} />
            <Text style={styles.errorTitle}>Reset link is missing or invalid</Text>
          </View>
          <Text style={styles.errorBody}>
            {serverError ??
              'Open the full reset link from your email or request a new password reset link.'}
          </Text>
          <Pressable
            onPress={() => router.replace('/auth/forgot-password')}
            accessibilityRole="button"
            accessibilityLabel="Request a new reset link"
            style={styles.primaryBtn}
          >
            <Text style={styles.primaryBtnText}>Request a new reset link</Text>
          </Pressable>
        </View>
      ) : submitted ? (
        <View accessibilityRole="alert" style={styles.successCard}>
          <View style={styles.successRow}>
            <CheckCircle2 size={20} color={t.colors.successText} accessible={false} />
            <Text style={styles.successTitle}>Password updated successfully!</Text>
          </View>
          <Text style={styles.successBody}>
            Previous sessions for the account whose password you reset have been signed out. You can
            now sign in with your new password.
          </Text>
          <Pressable
            onPress={() => router.replace('/auth/login')}
            accessibilityRole="button"
            accessibilityLabel="Sign in now"
            style={styles.primaryBtn}
          >
            <Text style={styles.primaryBtnText}>Sign in now</Text>
          </Pressable>
        </View>
      ) : (
        <View>
          {serverError && (
            <View accessibilityRole="alert" style={styles.errorBanner}>
              <AlertCircle size={16} color={t.colors.errorText} accessible={false} />
              <Text style={styles.errorText}>{serverError}</Text>
            </View>
          )}

          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, onBlur, value } }) => (
              <AuthInput
                label="New password"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                placeholder="Create a password"
                isPassword
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="new-password"
                textContentType="newPassword"
                leftIcon={<Lock size={18} color={t.colors.slate} accessible={false} />}
                error={passwordError}
                helper={
                  <View style={styles.helperRow}>
                    {hasMinLength && (
                      <Check
                        size={14}
                        color={t.colors.successText}
                        accessibilityLabel="Password length valid"
                      />
                    )}
                    <Text style={[styles.helperText, hasMinLength && styles.helperTextValid]}>
                      Minimum 10 characters
                    </Text>
                  </View>
                }
              />
            )}
          />

          <Controller
            control={control}
            name="confirmPassword"
            render={({ field: { onChange, onBlur, value } }) => (
              <AuthInput
                label="Confirm new password"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                placeholder="Repeat new password"
                isPassword
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="new-password"
                textContentType="newPassword"
                leftIcon={<Lock size={18} color={t.colors.slate} accessible={false} />}
                error={confirmError}
                helper={
                  confirmPassword.length > 0 && hasMatch ? (
                    <View style={styles.helperRow}>
                      <Check
                        size={14}
                        color={t.colors.successText}
                        accessibilityLabel="Passwords match"
                      />
                      <Text style={[styles.helperText, styles.helperTextValid]}>
                        Passwords match
                      </Text>
                    </View>
                  ) : undefined
                }
              />
            )}
          />

          <Pressable
            onPress={handleSubmit(onSubmit)}
            disabled={isSubmitting}
            accessibilityRole="button"
            accessibilityLabel="Update password"
            accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}
            style={[styles.primaryBtn, isSubmitting && styles.btnDisabled]}
          >
            {isSubmitting ? (
              <ActivityIndicator color={t.colors.surface} />
            ) : (
              <Text style={styles.primaryBtnText}>Update Password</Text>
            )}
          </Pressable>
        </View>
      )}
    </AuthMobileLayout>
  );
}

const styles = StyleSheet.create({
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
  errorCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(220, 38, 38, 0.28)',
    backgroundColor: t.colors.errorBg,
    padding: 16,
    gap: 10,
  },
  errorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  errorTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    color: t.colors.errorText,
  },
  errorBody: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: t.colors.charcoal,
  },
  successCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(22, 134, 91, 0.3)',
    backgroundColor: t.colors.successBg,
    padding: 16,
    gap: 12,
  },
  successRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  successTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    color: t.colors.successText,
  },
  successBody: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: t.colors.charcoal,
  },
  helperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 5,
  },
  helperText: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    color: t.colors.slate,
  },
  helperTextValid: {
    fontFamily: t.fonts.bold,
    color: t.colors.successText,
  },
  primaryBtn: {
    marginTop: 4,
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
  btnDisabled: {
    opacity: 0.65,
  },
});
