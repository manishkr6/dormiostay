import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { AlertCircle, ArrowRight, Lock, Mail, ShieldAlert } from 'lucide-react-native';
import { AuthMobileLayout } from '../../src/components/auth-mobile-layout';
import { AuthInput } from '../../src/components/auth-input';
import { LegalFooterLinks, legalRoute } from '../../src/components/legal-document';
import { BrandWordmark } from '../../src/components/brand-wordmark';
import { useAuth } from '../../src/providers/auth-context';
import {
  formatAuthError,
  loginSchema,
  roleHomePath,
  type LoginFormValues,
} from '../../src/lib/auth-api';
import { useSession } from '../../src/providers/session-context';
import { propertyLinkTarget, propertyRoute, safeIncomingPath } from '../../src/lib/linking';
import { tokens as t } from '../../src/theme';

export default function LoginScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ returnTo?: string }>();
  const { status, user, login, logout, sessionNotice, clearSessionNotice } = useAuth();
  const passwordInput = useRef<TextInput>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const { intendedDestination } = useSession();
  const [previousDestination] = useState(intendedDestination);
  const rawReturn =
    typeof params.returnTo === 'string' ? params.returnTo : (previousDestination ?? '');
  const safeReturn = rawReturn.startsWith('/') ? safeIncomingPath(rawReturn) : '/';

  useEffect(() => {
    if (status === 'authenticated' && user) {
      // T-27M / T-28M: a verified user (any role) or an active tenant (verified or not, D1)
      // may return to a validated property route; active tenants may also return to explicit
      // Home (/), Search (/search?...) or /tenant/saved. No Save action is replayed.
      const property =
        user.email_verified || user.role === 'tenant' ? propertyLinkTarget(safeReturn) : null;
      if (property) {
        router.dismissTo(propertyRoute(property) as Href);
        return;
      }
      const isExplicitHome = rawReturn === '/';
      const isSearch = safeReturn === '/search' || safeReturn.startsWith('/search?');
      if (
        user.role === 'tenant' &&
        (isExplicitHome || isSearch || safeReturn === '/tenant/saved')
      ) {
        router.replace(safeReturn as Href);
        return;
      }
      // T-32M D3: an active account may return to its own reports, verified or not.
      const isOwnReports = user.status === 'active' && safeReturn === `/${user.role}/reports`;
      const target =
        isOwnReports || (safeReturn.startsWith('/' + user.role + '/') && user.email_verified)
          ? safeReturn
          : roleHomePath(user);
      router.replace(target as Href);
    }
  }, [rawReturn, router, safeReturn, status, user]);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    mode: 'onTouched',
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    clearSessionNotice();
    try {
      await login(values.email.trim(), values.password);
    } catch (error: unknown) {
      setServerError(formatAuthError(error));
    }
  };

  return (
    <AuthMobileLayout
      variant="login"
      heading={
        <Text accessibilityRole="header" style={styles.heading}>
          Welcome to{'\n'}
          <BrandWordmark variant="light" size="lg" />
          <Text style={styles.headingDot}>.</Text>
        </Text>
      }
      subtitle="Sign in to your account"
    >
      {sessionNotice && !serverError && (
        <View accessibilityRole="alert" style={styles.noticeBanner}>
          <ShieldAlert size={16} color={t.colors.warningText} accessible={false} />
          <Text style={styles.noticeText}>{sessionNotice}</Text>
          {sessionNotice.includes('removal failed') && (
            <Pressable accessibilityRole="button" onPress={() => void logout()}>
              <Text>Retry sign-out</Text>
            </Pressable>
          )}
        </View>
      )}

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
            returnKeyType="next"
            submitBehavior="submit" // keeps the keyboard open while the focus moves
            onSubmitEditing={() => passwordInput.current?.focus()}
            leftIcon={<Mail size={18} color={t.colors.slate} accessible={false} />}
            error={errors.email?.message}
          />
        )}
      />

      <Controller
        control={control}
        name="password"
        render={({ field: { onChange, onBlur, value } }) => (
          <AuthInput
            ref={passwordInput}
            label="Password"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            placeholder="Enter your password"
            isPassword
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="password"
            textContentType="password"
            returnKeyType="done"
            onSubmitEditing={handleSubmit(onSubmit)}
            leftIcon={<Lock size={18} color={t.colors.slate} accessible={false} />}
            error={errors.password?.message}
          />
        )}
      />

      <View style={styles.forgotRow}>
        <Pressable
          onPress={() => router.push('/auth/forgot-password')}
          accessibilityRole="button"
          accessibilityLabel="Forgot password?"
          hitSlop={8}
          style={styles.forgotBtn}
        >
          <Text style={styles.forgotText}>Forgot password?</Text>
        </Pressable>
      </View>

      <Pressable
        onPress={handleSubmit(onSubmit)}
        disabled={isSubmitting}
        accessibilityRole="button"
        accessibilityLabel="Sign in to DormioStay"
        accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}
        style={[styles.primaryBtn, isSubmitting && styles.btnDisabled]}
      >
        {isSubmitting ? (
          <ActivityIndicator color={t.colors.surface} />
        ) : (
          <View style={styles.btnInner}>
            <Text style={styles.primaryBtnText}>Sign in to DormioStay</Text>
            <ArrowRight size={18} color={t.colors.surface} accessible={false} />
          </View>
        )}
      </Pressable>

      <View style={styles.footerRow}>
        <Text style={styles.footerLabel}>New to DormioStay? </Text>
        <Pressable
          onPress={() => router.push('/auth/signup')}
          accessibilityRole="button"
          accessibilityLabel="Create an account"
          hitSlop={8}
        >
          <Text style={styles.footerLink}>Create an account</Text>
        </Pressable>
      </View>

      <LegalFooterLinks onOpen={(id) => router.push(legalRoute(id))} />
    </AuthMobileLayout>
  );
}

const styles = StyleSheet.create({
  heading: {
    fontFamily: t.fonts.heading,
    fontSize: 30,
    lineHeight: 36,
    color: t.colors.charcoal,
    textAlign: 'center',
  },
  headingDot: {
    color: t.colors.violet,
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(146, 64, 14, 0.25)',
    backgroundColor: t.colors.warningBg,
    padding: 12,
    marginBottom: 14,
  },
  noticeText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 13,
    color: t.colors.warningText,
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
  forgotRow: {
    alignItems: 'flex-end',
    marginTop: -4,
    marginBottom: 18,
  },
  forgotBtn: {
    minHeight: 36,
    justifyContent: 'center',
    paddingVertical: 4,
  },
  forgotText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.violet,
  },
  primaryBtn: {
    height: 56,
    borderRadius: 14,
    backgroundColor: t.colors.violet,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: t.colors.indigo,
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  btnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  primaryBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    color: t.colors.surface,
  },
  btnDisabled: {
    opacity: 0.65,
  },
  btnPressed: {
    backgroundColor: t.colors.violetPressed,
  },
  pressed: {
    opacity: 0.72,
  },
  footerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 22,
    minHeight: 44,
  },
  footerLabel: {
    fontFamily: t.fonts.body,
    fontSize: 14,
    color: t.colors.slate,
  },
  footerLink: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    color: t.colors.violet,
  },
});
