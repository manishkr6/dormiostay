import React, { useState } from 'react';
import {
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
import { AuthMobileLayout } from '../../src/components/auth-mobile-layout';
import { AuthInput } from '../../src/components/auth-input';
import {
  passwordLength,
  formatAuthError,
  signupApi,
  signupSchema,
  type PublicSignupRole,
  type SignupFormValues,
} from '../../src/lib/auth-api';
import { tokens as t } from '../../src/theme';

export default function SignupScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ role?: string }>();
  const initialRole: PublicSignupRole = params.role === 'owner' ? 'owner' : 'tenant';
  const [serverError, setServerError] = useState<string | null>(null);
  const [activeLegalDoc, setActiveLegalDoc] = useState<'terms' | 'privacy' | null>(null);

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
      });
      router.replace({
        pathname: '/auth/verify-email',
        params: { email: created.email },
      });
    } catch (error: unknown) {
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
        <View accessibilityRole="alert" style={styles.errorBanner}>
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

      <Controller
        control={control}
        name="termsAccepted"
        render={({ field: { onChange, value } }) => (
          <View style={styles.termsBlock}>
            <View style={styles.termsRow}>
              <Pressable
                onPress={() => onChange(!value)}
                accessibilityRole="checkbox"
                accessibilityLabel="I acknowledge the Terms and Privacy previews. Final documents are pending."
                accessibilityState={{ checked: Boolean(value) }}
                hitSlop={10}
                style={[styles.checkboxBox, value && styles.checkboxBoxChecked]}
              >
                {value ? <Check size={14} color={t.colors.surface} accessible={false} /> : null}
              </Pressable>

              <View style={styles.termsTextWrap}>
                <Text style={styles.termsText}>
                  I acknowledge the Terms and Privacy previews. Final documents are pending.
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel="Terms of Service"
                    onPress={() => setActiveLegalDoc('terms')}
                  >
                    <Text style={styles.termsLink}>Terms preview</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel="Privacy Policy"
                    onPress={() => setActiveLegalDoc('privacy')}
                  >
                    <Text style={styles.termsLink}>Privacy preview</Text>
                  </Pressable>
                </View>
              </View>
            </View>

            {errors.termsAccepted?.message ? (
              <Text accessibilityLiveRegion="polite" style={styles.termsError}>
                {errors.termsAccepted.message}
              </Text>
            ) : null}
          </View>
        )}
      />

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

      <Modal
        visible={activeLegalDoc !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setActiveLegalDoc(null)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={styles.modalSheet}
            accessibilityViewIsModal
            accessibilityLabel={activeLegalDoc === 'terms' ? 'Terms of Service' : 'Privacy Policy'}
          >
            <View style={styles.modalHeader}>
              <Text accessibilityRole="header" style={styles.modalTitle}>
                {activeLegalDoc === 'terms' ? 'Terms of Service' : 'Privacy Policy'}
              </Text>
              <Pressable
                onPress={() => setActiveLegalDoc(null)}
                accessibilityRole="button"
                accessibilityLabel="Close legal document"
                hitSlop={8}
                style={styles.modalCloseBtn}
              >
                <X size={20} color={t.colors.charcoal} accessible={false} />
              </Pressable>
            </View>

            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={styles.modalContent}
              showsVerticalScrollIndicator
            >
              {activeLegalDoc === 'terms' ? (
                <>
                  <Text style={styles.modalBadge}>
                    Preview only. Final Terms of Service are pending legal review.
                  </Text>
                  <Text style={styles.modalParagraph}>
                    DormioStay connects students and young professionals with PG, hostel, and
                    co-living property owners in Gangtok and near ICFAI University Sikkim.
                  </Text>
                  <Text style={styles.modalSubheading}>Account &amp; Role Responsibilities</Text>
                  <Text style={styles.modalParagraph}>
                    The registration form offers Tenant and Owner accounts. The final terms will
                    explain the responsibilities that apply to each role.
                  </Text>
                  <Text style={styles.modalSubheading}>Verification &amp; Inquiries</Text>
                  <Text style={styles.modalParagraph}>
                    Platform verification status reflects moderation review and cannot be purchased.
                    DormioStay does not process rent payments or tenancy contracts in v1.
                  </Text>
                  <Text style={styles.modalSubheading}>Contact &amp; Legal Review</Text>
                  <Text style={styles.modalParagraph}>
                    Full legal Terms of Use are scheduled in T-44/T-44M for qualified legal review
                    before public launch. Questions: dormiostay@gmail.com.
                  </Text>
                </>
              ) : (
                <>
                  <Text style={styles.modalBadge}>
                    Preview only. The final Privacy Policy is pending legal review.
                  </Text>
                  <Text style={styles.modalParagraph}>
                    At account registration, DormioStay collects your selected role (Tenant or
                    Owner), full name, email address, optional phone number, and password (stored on
                    the server only as a cryptographic hash).
                  </Text>
                  <Text style={styles.modalSubheading}>Session &amp; Device Storage</Text>
                  <Text style={styles.modalParagraph}>
                    On native mobile, your active session token is stored in device SecureStore
                    (WHEN_UNLOCKED_THIS_DEVICE_ONLY) and is never written to AsyncStorage, logs, or
                    crash telemetry.
                  </Text>
                  <Text style={styles.modalSubheading}>Your Rights &amp; Contact</Text>
                  <Text style={styles.modalParagraph}>
                    Full Digital Personal Data Protection (DPDP) Act notices, versioned consent
                    records, data-principal rights workflows, and grievance redressal are scheduled
                    before public launch. Contact: dormiostay@gmail.com.
                  </Text>
                </>
              )}
            </ScrollView>

            <Pressable
              onPress={() => setActiveLegalDoc(null)}
              accessibilityRole="button"
              accessibilityLabel="Done reading"
              style={styles.modalDoneBtn}
            >
              <Text style={styles.modalDoneBtnText}>Close</Text>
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
    alignItems: 'flex-start',
    gap: 12,
    minHeight: 44,
    paddingVertical: 4,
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
    marginTop: 2,
  },
  checkboxBoxChecked: {
    backgroundColor: t.colors.violet,
    borderColor: t.colors.violet,
  },
  termsTextWrap: {
    flex: 1,
  },
  termsText: {
    fontFamily: t.fonts.body,
    fontSize: 13,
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
    fontFamily: t.fonts.heading,
    fontSize: 20,
    color: t.colors.indigo,
  },
  modalCloseBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalScroll: {
    marginTop: 12,
    marginBottom: 16,
  },
  modalContent: {
    gap: 10,
    paddingBottom: 8,
  },
  modalBadge: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    color: t.colors.violet,
    backgroundColor: t.colors.lavender,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9999,
    overflow: 'hidden',
  },
  modalSubheading: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    color: t.colors.charcoal,
    marginTop: 4,
  },
  modalParagraph: {
    fontFamily: t.fonts.body,
    fontSize: 14,
    lineHeight: 21,
    color: t.colors.slate,
  },
  modalDoneBtn: {
    height: 48,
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
