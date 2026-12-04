import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { AlertCircle, CheckCircle2, Mail } from 'lucide-react-native';
import { AuthMobileLayout } from '../../src/components/auth-mobile-layout';
import { AuthInput } from '../../src/components/auth-input';
import {
  forgotPasswordApi,
  forgotPasswordSchema,
  formatAuthError,
  type ForgotPasswordFormValues,
} from '../../src/lib/auth-api';
import { tokens as t } from '../../src/theme';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    mode: 'onTouched',
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: ForgotPasswordFormValues) => {
    setServerError(null);
    const normalized = values.email.trim();
    try {
      await forgotPasswordApi(normalized);
      setSubmittedEmail(normalized);
    } catch (error: unknown) {
      setServerError(formatAuthError(error));
    }
  };

  return (
    <AuthMobileLayout
      variant="compact"
      title="Reset your password"
      subtitle="Enter your registered email address and we will send you reset instructions."
    >
      {submittedEmail ? (
        <View accessibilityRole="alert" style={styles.successCard}>
          <View style={styles.successRow}>
            <CheckCircle2 size={20} color={t.colors.successText} accessible={false} />
            <Text style={styles.successTitle}>Reset request received</Text>
          </View>
          <Text style={styles.successCopy}>
            If an account exists for {submittedEmail}, you can check your inbox for a reset link.
          </Text>
          <Pressable
            onPress={() => router.replace('/auth/login')}
            accessibilityRole="button"
            accessibilityLabel="Return to sign in"
            style={styles.primaryBtn}
          >
            <Text style={styles.primaryBtnText}>Return to sign in</Text>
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
            name="email"
            render={({ field: { onChange, onBlur, value } }) => (
              <AuthInput
                label="Email address"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                placeholder="you@example.com"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                leftIcon={<Mail size={18} color={t.colors.slate} accessible={false} />}
                error={errors.email?.message}
              />
            )}
          />

          <Pressable
            onPress={handleSubmit(onSubmit)}
            disabled={isSubmitting}
            accessibilityRole="button"
            accessibilityLabel="Send reset instructions"
            accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}
            style={[styles.primaryBtn, isSubmitting && styles.btnDisabled]}
          >
            {isSubmitting ? (
              <ActivityIndicator color={t.colors.surface} />
            ) : (
              <Text style={styles.primaryBtnText}>Send Reset Instructions</Text>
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
  successCopy: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: t.colors.charcoal,
  },
  primaryBtn: {
    marginTop: 6,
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
  linkBtn: {
    marginTop: 12,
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
