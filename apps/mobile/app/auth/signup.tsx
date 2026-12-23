import React, { useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Check,
  Lock,
  Mail,
  Phone,
  User,
  X,
} from 'lucide-react-native';
import {
  LEGAL_DOCUMENTS,
  PRIVACY_VERSION,
  TERMS_VERSION,
  type LegalDocumentId,
} from '../../../legal-content';
import { AuthMobileLayout } from '../../src/components/auth-mobile-layout';
import { AuthInput } from '../../src/components/auth-input';
import { LegalDocumentContent, LegalDocumentLinks } from '../../src/components/legal-document';
import {
  passwordLength,
  formatAuthError,
  signupApi,
  signupSchema,
  type PublicSignupRole,
  type SignupFormValues,
} from '../../src/lib/auth-api';
import { ApiError } from '../../src/lib/api-client';
import { tokens as t } from '../../src/theme';

const CONSENTS = [
  { name: 'termsAccepted', id: 'terms' },
  { name: 'privacyAccepted', id: 'privacy' },
] as const;

export default function SignupScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ role?: string }>();
  const initialRole: PublicSignupRole = params.role === 'owner' ? 'owner' : 'tenant';
  const [serverError, setServerError] = useState<string | null>(null);
  /** The document open in the modal, or 'all' for the list of them. */
  const [openDocument, setOpenDocument] = useState<LegalDocumentId | 'all' | null>(null);
  const closeDocument = () => setOpenDocument(null);
  const documentTitle =
    openDocument === null || openDocument === 'all'
      ? 'Policies and help'
      : LEGAL_DOCUMENTS[openDocument].title;
  const openFromList = (id: LegalDocumentId) => {
    setOpenDocument(id);
    AccessibilityInfo.announceForAccessibility(LEGAL_DOCUMENTS[id].title);
  };

  const {
    control,
    setValue,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupFormValues>({
    resolver: zodResolver(signupSchema),
    mode: 'onTouched',
    defaultValues: {
      role: initialRole,
      fullName: '',
      email: '',
      phone: '',
      password: '',
      confirmPassword: '',
      termsAccepted: false,
      privacyAccepted: false,
    },
  });

  const role = useWatch({ control, name: 'role' });
  const password = useWatch({ control, name: 'password' }) ?? '';
  const confirmPassword = useWatch({ control, name: 'confirmPassword' }) ?? '';

  const length = passwordLength(password);
  const hasMinLength = length >= 10 && length <= 128;
  const hasMatch = password.length > 0 && password === confirmPassword;

  const onSubmit = async (values: SignupFormValues) => {
    setServerError(null);
    try {
      const created = await signupApi({
        role: values.role,
        full_name: values.fullName.trim(),
        email: values.email.trim(),
        ...(values.phone?.trim() ? { phone: values.phone.trim() } : {}),
        password: values.password,
        terms_version: TERMS_VERSION,
        privacy_version: PRIVACY_VERSION,
      });
      router.replace({
        pathname: '/auth/verify-email',
        params: { email: created.email },
      });
    } catch (error: unknown) {
      setServerError(formatAuthError(error));
      if (error instanceof ApiError && error.code === 'POLICY_VERSION_OUTDATED') {
        // The ticks were for the old text.
        setValue('termsAccepted', false);
        setValue('privacyAccepted', false);
      }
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
      variant="signup"
      title="Create your account"
      subtitle="Find your next home with us"
    >
      {/* Student / Guest vs Property Owner Segmented Selector */}
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Account role"
        style={styles.roleTabs}
      >
        <Pressable
          onPress={() => setValue('role', 'tenant', { shouldValidate: true })}
          accessibilityRole="radio"
          accessibilityLabel="Student / Guest"
          accessibilityState={{ checked: role === 'tenant' }}
          style={[styles.roleTab, role === 'tenant' && styles.roleTabActive]}
        >
          <User size={16} color={t.colors.violet} accessible={false} />
          <Text style={[styles.roleTabText, role === 'tenant' && styles.roleTabTextActive]}>
            Student / Guest
          </Text>
        </Pressable>

        <Pressable
          onPress={() => setValue('role', 'owner', { shouldValidate: true })}
          accessibilityRole="radio"
          accessibilityLabel="Property Owner"
          accessibilityState={{ checked: role === 'owner' }}
          style={[styles.roleTab, role === 'owner' && styles.roleTabActive]}
        >
          <Building2 size={16} color={t.colors.coral} accessible={false} />
          <Text style={[styles.roleTabText, role === 'owner' && styles.roleTabTextActive]}>
            Property Owner
          </Text>
        </Pressable>
      </View>

      {serverError && (
        <View
          accessible
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={styles.errorBanner}
        >
          <AlertCircle size={16} color={t.colors.errorText} accessible={false} />
          <Text style={styles.errorText}>{serverError}</Text>
        </View>
      )}

      <Controller
        control={control}
        name="fullName"
        render={({ field: { onChange, onBlur, value } }) => (
          <AuthInput
            label="Full name"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            placeholder="Enter your full name"
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            leftIcon={<User size={18} color={t.colors.slate} accessible={false} />}
            error={errors.fullName?.message}
          />
        )}
      />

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

      <Controller
        control={control}
        name="phone"
        render={({ field: { onChange, onBlur, value } }) => (
          <AuthInput
            label="Mobile phone (optional)"
            value={value ?? ''}
            onChangeText={onChange}
            onBlur={onBlur}
            placeholder="+91 98320 12345"
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            leftIcon={<Phone size={18} color={t.colors.slate} accessible={false} />}
            error={errors.phone?.message}
          />
        )}
      />

      <Controller
        control={control}
        name="password"
        render={({ field: { onChange, onBlur, value } }) => (
          <AuthInput
            label="Password"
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
            label="Confirm password"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            placeholder="Re-enter your password"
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
                  <Text style={[styles.helperText, styles.helperTextValid]}>Passwords match</Text>
                </View>
              ) : undefined
            }
          />
        )}
      />

      <View style={styles.termsBlock}>
        {CONSENTS.map(({ name, id }) => {
          const { title } = LEGAL_DOCUMENTS[id];
          const message = errors[name]?.message;
          return (
            <Controller
              key={name}
              control={control}
              name={name}
              render={({ field: { onChange, value } }) => (
                <View>
                  <View style={styles.termsRow}>
                    <Pressable
                      onPress={() => onChange(!value)}
                      accessibilityRole="checkbox"
                      accessibilityLabel={`I agree to the ${title}`}
                      accessibilityHint={message}
                      accessibilityState={{ checked: value }}
                      style={styles.checkboxTarget}
                    >
                      <View style={[styles.checkboxBox, value && styles.checkboxBoxChecked]}>
                        {value ? (
                          <Check size={14} color={t.colors.surface} accessible={false} />
                        ) : null}
                      </View>
                      <Text style={styles.termsText}>I agree to the {title}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="link"
                      accessibilityLabel={`Read the ${title}`}
                      onPress={() => setOpenDocument(id)}
                      style={styles.termsLinkTarget}
                    >
                      <Text style={styles.termsLink}>Read</Text>
                    </Pressable>
                  </View>
                  {message ? (
                    <Text accessibilityLiveRegion="polite" style={styles.termsError}>
                      {message}
                    </Text>
                  ) : null}
                </View>
              )}
            />
          );
        })}
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="All policies and help"
          onPress={() => setOpenDocument('all')}
          style={styles.termsLinkTarget}
        >
          <Text style={styles.termsLink}>All policies and help</Text>
        </Pressable>
      </View>

      <Pressable
        onPress={handleSubmit(onSubmit)}
        disabled={isSubmitting}
        accessibilityRole="button"
        accessibilityLabel="Create account"
        accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}
        style={[styles.primaryBtn, isSubmitting && styles.btnDisabled]}
      >
        {isSubmitting ? (
          <ActivityIndicator color={t.colors.surface} />
        ) : (
          <View style={styles.btnInner}>
            <Text style={styles.primaryBtnText}>Create account</Text>
            <ArrowRight size={18} color={t.colors.surface} accessible={false} />
          </View>
        )}
      </Pressable>

      <View style={styles.footerRow}>
        <Text style={styles.footerLabel}>Already registered? </Text>
        <Pressable
          onPress={() => router.push('/auth/login')}
          accessibilityRole="button"
          accessibilityLabel="Sign in"
          hitSlop={8}
        >
          <Text style={styles.footerLink}>Sign in</Text>
        </Pressable>
      </View>

      {/* A modal, not a screen, so that reading a policy never loses what was typed. */}
      <Modal
        visible={openDocument !== null}
        animationType="slide"
        transparent
        onRequestClose={closeDocument}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={styles.modalSheet}
            accessibilityViewIsModal
            accessibilityLabel={documentTitle}
          >
            <View style={styles.modalHeader}>
              <Text accessibilityRole="header" style={styles.modalTitle}>
                {documentTitle}
              </Text>
              <Pressable
                onPress={closeDocument}
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={styles.modalCloseBtn}
              >
                <X size={20} color={t.colors.charcoal} accessible={false} />
              </Pressable>
            </View>

            {/* The key returns to the top when another document opens. */}
            <ScrollView
              key={openDocument}
              style={styles.modalScroll}
              contentContainerStyle={styles.modalContent}
              showsVerticalScrollIndicator
            >
              {openDocument !== null && openDocument !== 'all' ? (
                <>
                  <LegalDocumentContent id={openDocument} />
                  <Text accessibilityRole="header" style={styles.modalSubheading}>
                    All policies and help
                  </Text>
                </>
              ) : null}
              <LegalDocumentLinks
                exclude={openDocument === null || openDocument === 'all' ? undefined : openDocument}
                onOpen={openFromList}
              />
            </ScrollView>

            <Pressable
              onPress={closeDocument}
              accessibilityRole="button"
              accessibilityLabel="Done reading"
              style={styles.modalDoneBtn}
            >
              <Text style={styles.modalDoneBtnText}>Done reading</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </AuthMobileLayout>
  );
}

const styles = StyleSheet.create({
  roleTabs: {
    flexDirection: 'row',
    backgroundColor: t.colors.surfaceMuted,
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: t.colors.border,
    padding: 4,
    marginBottom: 18,
  },
  roleTab: {
    flex: 1,
    minHeight: 44,
    borderRadius: 9999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  roleTabActive: {
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: 'rgba(235, 233, 245, 0.9)',
    shadowColor: t.colors.indigo,
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  roleTabText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.slate,
  },
  roleTabTextActive: {
    color: t.colors.indigo,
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
  termsBlock: {
    marginTop: 2,
    marginBottom: 16,
  },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: t.colors.border,
    backgroundColor: t.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxBoxChecked: {
    backgroundColor: t.colors.violet,
    borderColor: t.colors.violet,
  },
  checkboxTarget: {
    flex: 1,
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  termsLinkTarget: {
    minHeight: t.target,
    minWidth: t.target,
    justifyContent: 'center',
  },
  termsText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.slate,
  },
  termsLink: {
    fontFamily: t.fonts.bold,
    color: t.colors.violet,
    textDecorationLine: 'underline',
  },
  termsError: {
    marginTop: 4,
    fontFamily: t.fonts.medium,
    fontSize: 12,
    color: t.colors.errorText,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    maxHeight: '82%',
    backgroundColor: t.colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 24,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border,
  },
  modalTitle: {
    flex: 1,
    fontFamily: t.fonts.heading,
    fontSize: 20,
    color: t.colors.indigo,
  },
  modalCloseBtn: {
    minWidth: t.target,
    minHeight: t.target,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalScroll: {
    flexShrink: 1,
    marginTop: 12,
    marginBottom: 16,
  },
  modalContent: {
    gap: 10,
    paddingBottom: 8,
  },
  modalSubheading: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    color: t.colors.charcoal,
    marginTop: 4,
  },
  modalDoneBtn: {
    minHeight: t.target,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: t.colors.violet,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalDoneBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    color: t.colors.surface,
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
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 20,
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
