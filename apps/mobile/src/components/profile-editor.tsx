import { zodResolver } from '@hookform/resolvers/zod';
import { forwardRef, useEffect, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  TextInput,
  type TextInputProps,
} from 'react-native';
import {
  AlertCircle,
  BadgeCheck,
  Check,
  CircleDashed,
  EyeOff,
  KeyRound,
  LifeBuoy,
  LogOut,
  Mail,
  MapPin,
  Mars,
  NonBinary,
  SlidersHorizontal,
  UserRound,
  Venus,
  type LucideIcon,
} from 'lucide-react-native';
import { SUPPORT_EMAIL } from '../../../legal-content';
import {
  HousingAnchor,
  ProfileEditorModal,
  type ProfileEditorTarget,
} from './profile-editor-modal';
import { StyledPressable } from './styled-pressable';
import { InfoRow, MenuRow, RowDivider, RowGroup, tenantCard } from './tenant-ui';
import { Badge, Body, Button, Card, Heading, Input } from './ui';
import {
  formatProfileError,
  parsePreferredAreas,
  tenantProfileFormSchema,
  type OwnerApplicationStatus,
  type OwnProfileAccount,
  type OwnProfileData,
  type OwnProfileResponse,
  type ProfileGender,
  type TenantProfileFormValues,
  type UpdateProfilePayload,
} from '../lib/profile-api';
import { tokens as t } from '../theme';

export type ProfileVariant = 'default' | 'tenant' | 'owner';

const PALE_BORDER = '#d8d4e8';
const DISABLED_FILL = '#e2e8f0';

const GENDER_OPTIONS: Array<{ value: '' | ProfileGender; label: string }> = [
  { value: '', label: 'Not specified' },
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'non_binary', label: 'Non-binary' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
];

const GENDER_ICONS: Record<'' | ProfileGender, LucideIcon> = {
  '': CircleDashed,
  female: Venus,
  male: Mars,
  non_binary: NonBinary,
  prefer_not_to_say: EyeOff,
};

export const OWNER_APPLICATION_LABELS: Record<OwnerApplicationStatus, string> = {
  not_available: 'No host application yet',
  draft: 'Host application not sent yet',
  submitted: 'Host application waiting for review',
  needs_info: 'Host application needs more information',
  approved: 'Host application approved',
  rejected: 'Host application rejected',
};

function statusTone(status: OwnProfileAccount['status']): 'success' | 'warning' | 'error' {
  if (status === 'active') return 'success';
  if (status === 'suspended') return 'warning';
  return 'error';
}

function toFormDefaults(profile: OwnProfileData): TenantProfileFormValues {
  return {
    fullName: profile.full_name,
    phone: profile.phone ?? '',
    gender: profile.gender ?? '',
    budgetMin:
      profile.preferred_budget_min !== null && profile.preferred_budget_min !== undefined
        ? String(profile.preferred_budget_min)
        : '',
    budgetMax:
      profile.preferred_budget_max !== null && profile.preferred_budget_max !== undefined
        ? String(profile.preferred_budget_max)
        : '',
    preferredAreasText: profile.preferred_areas.join(', '),
  };
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const picked = words.length > 1 ? [words[0]!, words[words.length - 1]!] : words;
  return picked.map((word) => Array.from(word)[0]!.toUpperCase()).join('');
}

const QUICK_AREAS = ['Tadong', 'Majitar', 'Deorali', 'Sichey', 'Rangpo'] as const;

function formatCompactInr(amount: number): string {
  if (amount >= 1000) {
    const k = amount / 1000;
    return `₹${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `₹${amount}`;
}

function formatBudgetSummary(profile?: OwnProfileData): string {
  const min = profile?.preferred_budget_min;
  const max = profile?.preferred_budget_max;
  if (min != null && max != null) return `${formatCompactInr(min)}–${formatCompactInr(max)}`;
  if (max != null) return `Up to ${formatCompactInr(max)}`;
  if (min != null) return `From ${formatCompactInr(min)}`;
  return 'Not set';
}

function formatAreasSummary(profile?: OwnProfileData): string {
  const areas = profile?.preferred_areas ?? [];
  if (areas.length === 0) return 'Anywhere';
  if (areas.length === 1) return areas[0]!;
  return `${areas.length} areas`;
}

/** The saved housing preferences in one line, or null when none are set. */
export function housingSummary(profile: OwnProfileData): string | null {
  const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN')}`;
  const { preferred_budget_min: min, preferred_budget_max: max, preferred_areas: areas } = profile;
  const budget =
    min != null && max != null
      ? `${rupees(min)}–${rupees(max)}`
      : max != null
        ? `Up to ${rupees(max)}`
        : min != null
          ? `From ${rupees(min)}`
          : null;
  const shown = areas.slice(0, 3).join(', ');
  const places = areas.length > 3 ? `${shown} +${areas.length - 3}` : shown;
  return [budget, places].filter(Boolean).join(' · ') || null;
}

export interface TenantEditorControls {
  /** Null while the editor is closed. */
  target: ProfileEditorTarget | null;
  onClose: () => void;
  /** Everything typed has been saved. */
  onSaved: () => void;
}

export function AccountSummaryCard({
  account,
  fullName,
  profile,
  variant = 'default',
  onResetPassword,
  onOpenHelp,
  onSignOut,
  signingOut,
}: {
  account: OwnProfileAccount;
  fullName: string;
  profile?: OwnProfileData;
  variant?: ProfileVariant;
  onResetPassword: () => void;
  onOpenHelp: () => void;
  onSignOut: () => void;
  signingOut: boolean;
}) {
  const { fontScale } = useWindowDimensions();
  if (variant === 'tenant') {
    const hasPhone = Boolean(profile?.phone?.trim());
    return (
      <View key={fontScale} style={styles.tenantStack}>
        <View style={styles.heroCard}>
          <View style={styles.heroGlow} pointerEvents="none" />
          <View style={styles.heroGlowSecondary} pointerEvents="none" />
          <View style={styles.heroTopRow}>
            <View
              style={styles.heroAvatarRing}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <View style={styles.heroAvatar}>
                <Text style={styles.heroAvatarText} allowFontScaling={false}>
                  {initials(fullName)}
                </Text>
              </View>
              <View
                style={[
                  styles.heroAvatarDot,
                  {
                    backgroundColor: account.email_verified
                      ? t.colors.verifiedGreen
                      : t.colors.amber,
                  },
                ]}
              />
            </View>
            <View style={styles.heroIdentity}>
              <Text accessibilityRole="header" style={styles.heroName}>
                {fullName}
              </Text>
              <Text
                style={styles.heroEmail}
                selectable
                accessibilityLabel={`Email address: ${account.email}, read-only`}
              >
                {account.email}
              </Text>
              <View style={styles.badgeRow}>
                <View accessible accessibilityLabel="Student" style={styles.heroPillViolet}>
                  <View style={styles.heroPillDotViolet} />
                  <Text style={styles.heroPillTextViolet}>Student</Text>
                </View>
                {account.email_verified ? (
                  <View
                    accessible
                    accessibilityLabel="Email verified"
                    style={styles.heroPillEmerald}
                  >
                    <BadgeCheck size={13} color="#6ee7b7" accessible={false} />
                    <Text style={styles.heroPillTextEmerald}>Email verified</Text>
                  </View>
                ) : (
                  <View
                    accessible
                    accessibilityLabel="Email unverified"
                    style={styles.heroPillAmber}
                  >
                    <View style={styles.heroPillDotAmber} />
                    <Text style={styles.heroPillTextAmber}>Email unverified</Text>
                  </View>
                )}
              </View>
            </View>
          </View>

          {profile ? (
            <View style={styles.snapshotBar}>
              <View style={styles.snapshotItem}>
                <Text style={styles.snapshotLabel}>Budget</Text>
                <Text style={styles.snapshotValue} numberOfLines={1}>
                  {formatBudgetSummary(profile)}
                </Text>
              </View>
              <View style={styles.snapshotDivider} />
              <View style={styles.snapshotItem}>
                <Text style={styles.snapshotLabel}>Areas</Text>
                <Text style={styles.snapshotValue} numberOfLines={1}>
                  {formatAreasSummary(profile)}
                </Text>
              </View>
              <View style={styles.snapshotDivider} />
              <View style={styles.snapshotItem}>
                <Text style={styles.snapshotLabel}>Phone</Text>
                <Text style={styles.snapshotValue} numberOfLines={1}>
                  {hasPhone ? 'Added' : 'Optional'}
                </Text>
              </View>
            </View>
          ) : null}
        </View>

        <View style={styles.sectionBlock}>
          <Text style={styles.iosSectionLabel}>ACCOUNT & SECURITY</Text>
          <RowGroup>
            <MenuRow
              icon={<KeyRound size={18} color={t.colors.violet} accessible={false} />}
              label="Change or Reset Password"
              description="Send a reset link to your email"
              onPress={onResetPassword}
            />
            <RowDivider />
            <MenuRow
              icon={<LifeBuoy size={18} color={t.colors.violet} accessible={false} />}
              label="Help & Safety Guides"
              description="Support resources and student tips"
              onPress={onOpenHelp}
            />
            <RowDivider />
            <InfoRow
              icon={<Mail size={18} color={t.colors.violet} accessible={false} />}
              label="Support contact"
              value={SUPPORT_EMAIL}
            />
            <RowDivider />
            <StyledPressable
              accessibilityRole="button"
              accessibilityLabel={signingOut ? 'Signing out…' : 'Sign Out'}
              accessibilityState={{ disabled: signingOut, busy: signingOut }}
              disabled={signingOut}
              onPress={onSignOut}
              style={[styles.tenantSignOut, signingOut ? styles.tenantDimmed : null]}
              pressedStyle={styles.tenantSignOutPressed}
            >
              <View style={styles.tenantSignOutIcon}>
                <LogOut size={18} color={t.colors.errorText} accessible={false} />
              </View>
              <Text style={styles.tenantSignOutText}>
                {signingOut ? 'Signing out…' : 'Sign Out'}
              </Text>
            </StyledPressable>
          </RowGroup>
        </View>
      </View>
    );
  }
  return (
    <Card key={fontScale}>
      <Heading>Account Summary</Heading>
      <Text style={styles.accountDescription}>
        Account identity, role, and verification state are server-managed and read-only.
      </Text>

      <View style={styles.badgeRow}>
        <Badge label={account.role === 'owner' ? 'Owner' : 'Tenant'} tone="info" />
        <Badge
          label={account.email_verified ? 'Email verified' : 'Email unverified'}
          tone={account.email_verified ? 'success' : 'warning'}
        />
        <Badge label={`Status: ${account.status}`} tone={statusTone(account.status)} />
      </View>

      <View style={styles.readOnlyBox}>
        <Text style={styles.readOnlyLabel}>Email address</Text>
        <Text
          style={styles.readOnlyValue}
          selectable
          accessibilityLabel={`Email address: ${account.email}, read-only`}
        >
          {account.email}
        </Text>
      </View>

      {account.role === 'owner' && (
        <View style={styles.readOnlyBox}>
          <Text style={styles.readOnlyLabel}>Owner verification status</Text>
          <Text style={styles.readOnlyValue}>
            {OWNER_APPLICATION_LABELS[account.owner_application_status ?? 'not_available']}
          </Text>
        </View>
      )}

      <View style={styles.readOnlyBox}>
        <Text style={styles.readOnlyLabel}>Support contact</Text>
        <Text style={styles.readOnlyValue} selectable>
          {SUPPORT_EMAIL}
        </Text>
      </View>

      <View style={styles.actionsColumn}>
        <Button label="Change or Reset Password" variant="secondary" onPress={onResetPassword} />
        <Button label="Help & Safety Guides" variant="ghost" onPress={onOpenHelp} />
        <Button
          label={signingOut ? 'Signing out…' : 'Sign Out'}
          variant="destructive"
          loading={signingOut}
          onPress={onSignOut}
        />
      </View>
    </Card>
  );
}

/**
 * The shared `Input` always announces its visible label. This one shows a label short enough for
 * half a row and keeps the full name for screen readers.
 */
const BudgetInput = forwardRef<
  TextInput,
  Omit<TextInputProps, 'style'> & {
    label: string;
    accessibilityLabel: string;
    error?: string | undefined;
  }
>(function BudgetInput({ label, error, onBlur, ...props }, ref) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.budgetLabel} accessible={false}>
        {label}
      </Text>
      <TextInput
        {...props}
        ref={ref}
        accessibilityHint={error}
        placeholderTextColor={t.colors.slate}
        onFocus={() => setFocused(true)}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[
          styles.budgetInput,
          focused ? styles.budgetInputFocused : null,
          error ? styles.budgetInputError : null,
        ]}
      />
      {error ? (
        <View style={styles.budgetErrorRow} accessibilityLiveRegion="polite">
          <AlertCircle size={16} color={t.colors.errorText} accessible={false} />
          <Text style={styles.budgetErrorText}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
});

export function ProfileFormCard({
  data,
  variant = 'default',
  editor,
  isSaving,
  onSave,
  onFocusNameReady,
}: {
  data: OwnProfileResponse;
  variant?: ProfileVariant;
  /** With the Tenant look, the form lives in a full-screen editor that this opens and closes. */
  editor?: TenantEditorControls | undefined;
  isSaving: boolean;
  onSave: (payload: UpdateProfilePayload) => Promise<OwnProfileData | undefined>;
  /** Receives a callback to focus the Full name field (used by the Owner hero Edit pill). */
  onFocusNameReady?: ((focus: () => void) => void) | undefined;
}) {
  const isTenant = data.account.role === 'tenant';
  const { fontScale } = useWindowDimensions();
  const stackBudgets = fontScale > 1.3;
  const [serverError, setServerError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const fullNameFocusRef = useRef<TextInput | null>(null);

  useEffect(() => {
    onFocusNameReady?.(() => fullNameFocusRef.current?.focus());
  }, [onFocusNameReady]);

  const {
    control,
    handleSubmit,
    getValues,
    getFieldState,
    setValue,
    reset,
    formState: { dirtyFields, errors, isDirty },
  } = useForm<TenantProfileFormValues>({
    resolver: zodResolver(tenantProfileFormSchema),
    defaultValues: toFormDefaults(data.profile),
  });
  const watchedAreasText = useWatch({ control, name: 'preferredAreasText' }) ?? '';

  type Field = keyof TenantProfileFormValues;
  const editsDuringSave = useRef<Set<Field> | null>(null);
  useEffect(() => {
    const current = getValues();
    const preserve = (Object.keys(current) as Field[]).filter(
      (field) => getFieldState(field).isDirty || editsDuringSave.current?.has(field),
    );
    reset(toFormDefaults(data.profile));
    for (const field of preserve) setValue(field, current[field], { shouldDirty: true });
  }, [data.profile, getFieldState, getValues, reset, setValue]);

  const handleSavePress = () => {
    if (editsDuringSave.current) return;
    const edited = new Set<Field>();
    editsDuringSave.current = edited;
    const submittedFields = { ...dirtyFields };
    void handleSubmit(async (values) => {
      setServerError(null);
      setSavedNotice(null);

      const payload: UpdateProfilePayload = {
        ...(submittedFields.fullName && { full_name: values.fullName.trim() }),
        ...(submittedFields.phone && { phone: values.phone.trim() || null }),
      };

      if (isTenant) {
        if (submittedFields.gender) payload.gender = values.gender ? values.gender : null;
        if (submittedFields.budgetMin)
          payload.preferred_budget_min = values.budgetMin.trim()
            ? Number(values.budgetMin.trim())
            : null;
        if (submittedFields.budgetMax)
          payload.preferred_budget_max = values.budgetMax.trim()
            ? Number(values.budgetMax.trim())
            : null;
        if (submittedFields.preferredAreasText)
          payload.preferred_areas = parsePreferredAreas(values.preferredAreasText);
      }

      try {
        const saved = await onSave(payload);
        if (!saved) return;
        const current = getValues();
        reset(toFormDefaults(saved));
        for (const field of edited) setValue(field, current[field], { shouldDirty: true });
        // Anything typed while saving is not saved yet, so the editor stays open for it.
        if (edited.size) return;
        if (editor) editor.onSaved();
        else setSavedNotice('Profile updated successfully.');
      } catch (error) {
        setServerError(formatProfileError(error));
      }
    })().finally(() => {
      editsDuringSave.current = null;
    });
  };

  if (variant === 'tenant' && editor) {
    const actionsDisabled = !isDirty || isSaving;
    const selectedAreasLower = new Set(
      parsePreferredAreas(watchedAreasText).map((a) => a.toLowerCase()),
    );
    const toggleQuickArea = (area: string) => {
      const current = parsePreferredAreas(getValues('preferredAreasText'));
      const lower = area.toLowerCase();
      const exists = current.some((item) => item.toLowerCase() === lower);
      const next = exists
        ? current.filter((item) => item.toLowerCase() !== lower)
        : current.length < 10
          ? [...current, area]
          : current;
      setSavedNotice(null);
      editsDuringSave.current?.add('preferredAreasText');
      setValue('preferredAreasText', next.join(', '), { shouldDirty: true });
    };

    const discard = () => {
      setServerError(null);
      setSavedNotice(null);
      reset();
    };
    const closeEditor = () => {
      // Also covers the moment between the tap on Save and the request.
      if (editsDuringSave.current) return;
      discard();
      editor.onClose();
    };

    return (
      <ProfileEditorModal
        target={editor.target}
        dirty={isDirty}
        saving={isSaving}
        error={serverError}
        onClose={closeEditor}
      >
        {serverError ? (
          <View style={styles.tenantErrorBanner} accessibilityLiveRegion="polite">
            <AlertCircle size={18} color={t.colors.errorText} accessible={false} />
            <Text style={styles.errorBannerText}>{serverError}</Text>
          </View>
        ) : null}

        <View style={styles.mobileCard}>
          <View style={styles.mobileCardHeader}>
            <View style={styles.mobileCardIcon}>
              <UserRound size={16} color={t.colors.violet} accessible={false} />
            </View>
            <View style={styles.mobileCardHeaderText}>
              <Text accessibilityRole="header" style={styles.mobileCardTitle}>
                Contact details
              </Text>
              <Text style={styles.mobileCardSub}>
                Keep your contact details and housing preferences current.
              </Text>
            </View>
          </View>

          <Controller
            control={control}
            name="fullName"
            render={({ field: { onChange, onBlur, value, ref } }) => (
              <Input
                label="Full name"
                value={value}
                onChangeText={(text) => {
                  setSavedNotice(null);
                  editsDuringSave.current?.add('fullName');
                  onChange(text);
                }}
                ref={ref}
                onBlur={onBlur}
                autoCapitalize="words"
                autoComplete="name"
                textContentType="name"
                error={errors.fullName?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="phone"
            render={({ field: { onChange, onBlur, value, ref } }) => (
              <Input
                label="Phone number"
                value={value}
                onChangeText={(text) => {
                  setSavedNotice(null);
                  editsDuringSave.current?.add('phone');
                  onChange(text);
                }}
                ref={ref}
                onBlur={onBlur}
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                placeholder="+91 98765 43210"
                helper="Optional. Leave blank to clear."
                error={errors.phone?.message}
              />
            )}
          />
        </View>

        {isTenant && (
          <HousingAnchor style={styles.mobileCard}>
            <View style={styles.mobileCardHeader}>
              <View style={styles.mobileCardIcon}>
                <SlidersHorizontal size={16} color={t.colors.violet} accessible={false} />
              </View>
              <View style={styles.mobileCardHeaderText}>
                <Text accessibilityRole="header" style={styles.mobileCardTitle}>
                  Housing preferences
                </Text>
                <Text style={styles.mobileCardSub}>
                  Tap areas or adjust your monthly budget anytime.
                </Text>
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.groupLabel}>Gender preference (optional)</Text>
              <Controller
                control={control}
                name="gender"
                render={({ field: { value, onChange } }) => (
                  <View style={styles.chipWrap} accessibilityRole="radiogroup">
                    {GENDER_OPTIONS.map((option) => {
                      const selected = value === option.value;
                      const GenderIcon = GENDER_ICONS[option.value];
                      return (
                        <StyledPressable
                          key={option.label}
                          accessibilityRole="radio"
                          accessibilityLabel={`Gender: ${option.label}`}
                          accessibilityState={{ checked: selected, selected }}
                          onPress={() => {
                            setSavedNotice(null);
                            editsDuringSave.current?.add('gender');
                            onChange(option.value);
                          }}
                          hitSlop={4}
                          style={[styles.tenantChip, selected && styles.tenantChipSelected]}
                          pressedStyle={styles.tenantChipPressed}
                        >
                          <GenderIcon
                            size={15}
                            color={selected ? t.colors.surface : t.colors.violet}
                            accessible={false}
                          />
                          <Text
                            style={[
                              styles.tenantChipText,
                              selected && styles.tenantChipTextSelected,
                            ]}
                          >
                            {option.label}
                          </Text>
                          {selected ? (
                            <Check size={14} color={t.colors.surface} accessible={false} />
                          ) : null}
                        </StyledPressable>
                      );
                    })}
                  </View>
                )}
              />
            </View>

            <View style={stackBudgets ? styles.budgetStack : styles.budgetRow}>
              <View style={stackBudgets ? undefined : styles.halfField}>
                <Controller
                  control={control}
                  name="budgetMin"
                  render={({ field: { onChange, onBlur, value, ref } }) => (
                    <BudgetInput
                      label="Min budget (₹/mo)"
                      accessibilityLabel="Minimum monthly budget (INR)"
                      value={value}
                      onChangeText={(text) => {
                        setSavedNotice(null);
                        editsDuringSave.current?.add('budgetMin');
                        onChange(text);
                      }}
                      ref={ref}
                      onBlur={onBlur}
                      keyboardType="number-pad"
                      placeholder="e.g. 5000"
                      error={errors.budgetMin?.message}
                    />
                  )}
                />
              </View>
              <View style={stackBudgets ? undefined : styles.halfField}>
                <Controller
                  control={control}
                  name="budgetMax"
                  render={({ field: { onChange, onBlur, value, ref } }) => (
                    <BudgetInput
                      label="Max budget (₹/mo)"
                      accessibilityLabel="Maximum monthly budget (INR)"
                      value={value}
                      onChangeText={(text) => {
                        setSavedNotice(null);
                        editsDuringSave.current?.add('budgetMax');
                        onChange(text);
                      }}
                      ref={ref}
                      onBlur={onBlur}
                      keyboardType="number-pad"
                      placeholder="e.g. 12000"
                      error={errors.budgetMax?.message}
                    />
                  )}
                />
              </View>
            </View>

            <Controller
              control={control}
              name="preferredAreasText"
              render={({ field: { onChange, onBlur, value, ref } }) => (
                <Input
                  label="Preferred areas"
                  value={value}
                  onChangeText={(text) => {
                    setSavedNotice(null);
                    editsDuringSave.current?.add('preferredAreasText');
                    onChange(text);
                  }}
                  ref={ref}
                  onBlur={onBlur}
                  placeholder="Tadong, 5th Mile, Majhitar"
                  helper="Tap quick areas below or enter comma-separated names (up to 10)."
                  error={errors.preferredAreasText?.message}
                />
              )}
            />

            <View style={styles.quickAreaWrap}>
              {QUICK_AREAS.map((area) => {
                const active = selectedAreasLower.has(area.toLowerCase());
                return (
                  <StyledPressable
                    key={area}
                    accessibilityRole="button"
                    accessibilityLabel={`${active ? 'Remove' : 'Add'} ${area}`}
                    accessibilityState={{ selected: active }}
                    onPress={() => toggleQuickArea(area)}
                    hitSlop={4}
                    style={[styles.areaChip, active && styles.areaChipActive]}
                    pressedStyle={styles.tenantChipPressed}
                  >
                    {active ? (
                      <Check size={13} color={t.colors.violetPressed} accessible={false} />
                    ) : (
                      <MapPin size={13} color={t.colors.slate} accessible={false} />
                    )}
                    <Text style={[styles.areaChipText, active && styles.areaChipTextActive]}>
                      {area}
                    </Text>
                  </StyledPressable>
                );
              })}
            </View>
          </HousingAnchor>
        )}

        <View style={styles.saveBar}>
          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel={isSaving ? 'Saving…' : 'Save Changes'}
            accessibilityState={{ disabled: actionsDisabled, busy: isSaving }}
            disabled={actionsDisabled}
            onPress={handleSavePress}
            style={[styles.pillSaveBtn, actionsDisabled && styles.pillSaveBtnDisabled]}
            pressedStyle={actionsDisabled ? undefined : styles.pillSaveBtnPressed}
          >
            <Text
              style={[styles.pillSaveBtnText, actionsDisabled && styles.pillSaveBtnTextDisabled]}
            >
              {isSaving ? 'Saving…' : 'Save Changes'}
            </Text>
          </StyledPressable>
          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel="Discard Unsaved Changes"
            accessibilityState={{ disabled: actionsDisabled }}
            disabled={actionsDisabled}
            onPress={discard}
            hitSlop={{ top: 2, bottom: 2 }}
            style={[styles.pillDiscardBtn, actionsDisabled && styles.pillDiscardBtnDisabled]}
            pressedStyle={actionsDisabled ? undefined : styles.pillDiscardBtnPressed}
          >
            <Text
              style={[
                styles.pillDiscardBtnText,
                actionsDisabled && styles.pillDiscardBtnTextDisabled,
              ]}
            >
              Discard Unsaved Changes
            </Text>
          </StyledPressable>
        </View>
      </ProfileEditorModal>
    );
  }

  if (variant === 'owner') {
    const actionsDisabled = !isDirty || isSaving;
    return (
      <View style={styles.mobileCard}>
        <View style={styles.mobileCardHeader}>
          <View style={styles.mobileCardIcon}>
            <UserRound size={16} color={t.colors.violet} accessible={false} />
          </View>
          <View style={styles.mobileCardHeaderText}>
            <Text accessibilityRole="header" style={styles.mobileCardTitle}>
              Owner Contact Details
            </Text>
            <Text style={styles.mobileCardSub}>
              Keep your host contact details accurate for student inquiries.
            </Text>
          </View>
        </View>

        {serverError ? (
          <View style={styles.tenantErrorBanner} accessibilityLiveRegion="polite">
            <AlertCircle size={18} color={t.colors.errorText} accessible={false} />
            <Text style={styles.errorBannerText}>{serverError}</Text>
          </View>
        ) : null}

        {savedNotice ? (
          <View style={styles.successBanner} accessibilityLiveRegion="polite">
            <Text style={styles.successBannerText}>{savedNotice}</Text>
          </View>
        ) : null}

        <Controller
          control={control}
          name="fullName"
          render={({ field: { onChange, onBlur, value, ref } }) => (
            <Input
              label="Full name"
              value={value}
              onChangeText={(text) => {
                setSavedNotice(null);
                editsDuringSave.current?.add('fullName');
                onChange(text);
              }}
              ref={(node) => {
                fullNameFocusRef.current = node;
                ref(node);
              }}
              onBlur={onBlur}
              autoCapitalize="words"
              autoComplete="name"
              textContentType="name"
              error={errors.fullName?.message}
            />
          )}
        />

        <Controller
          control={control}
          name="phone"
          render={({ field: { onChange, onBlur, value, ref } }) => (
            <Input
              label="Phone number"
              value={value}
              onChangeText={(text) => {
                setSavedNotice(null);
                editsDuringSave.current?.add('phone');
                onChange(text);
              }}
              ref={ref}
              onBlur={onBlur}
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              placeholder="+91 98765 43210"
              helper="Optional. Leave blank to clear your phone number."
              error={errors.phone?.message}
            />
          )}
        />

        <View style={styles.ownerActionsRow}>
          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel="Save Changes"
            accessibilityState={{ disabled: actionsDisabled, busy: isSaving }}
            disabled={actionsDisabled}
            onPress={handleSavePress}
            style={[styles.pillSaveBtn, actionsDisabled && styles.pillSaveBtnDisabled]}
            pressedStyle={actionsDisabled ? undefined : styles.pillSaveBtnPressed}
          >
            <Text
              style={[styles.pillSaveBtnText, actionsDisabled && styles.pillSaveBtnTextDisabled]}
            >
              {isSaving ? 'Saving…' : 'Save Changes'}
            </Text>
          </StyledPressable>
          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel="Discard Unsaved Changes"
            accessibilityState={{ disabled: actionsDisabled }}
            disabled={actionsDisabled}
            onPress={() => {
              setServerError(null);
              setSavedNotice(null);
              reset();
            }}
            style={[styles.pillDiscardBtn, actionsDisabled && styles.pillDiscardBtnDisabled]}
            pressedStyle={actionsDisabled ? undefined : styles.pillDiscardBtnPressed}
          >
            <Text
              style={[
                styles.pillDiscardBtnText,
                actionsDisabled && styles.pillDiscardBtnTextDisabled,
              ]}
            >
              Discard Unsaved Changes
            </Text>
          </StyledPressable>
        </View>
      </View>
    );
  }

  return (
    <Card>
      <Heading>{isTenant ? 'Student Profile & Preferences' : 'Owner Contact Details'}</Heading>
      <Body muted>
        {isTenant
          ? 'Keep your contact details and housing preferences current.'
          : 'Keep your host contact details accurate for student inquiries.'}
      </Body>

      {serverError ? (
        <View style={styles.errorBanner} accessibilityLiveRegion="polite">
          <Text style={styles.errorBannerText}>{serverError}</Text>
        </View>
      ) : null}

      {savedNotice ? (
        <View style={styles.successBanner} accessibilityLiveRegion="polite">
          <Text style={styles.successBannerText}>{savedNotice}</Text>
        </View>
      ) : null}

      <Controller
        control={control}
        name="fullName"
        render={({ field: { onChange, onBlur, value, ref } }) => (
          <Input
            label="Full name"
            value={value}
            onChangeText={(text) => {
              setSavedNotice(null);
              editsDuringSave.current?.add('fullName');
              onChange(text);
            }}
            ref={ref}
            onBlur={onBlur}
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            error={errors.fullName?.message}
          />
        )}
      />

      <Controller
        control={control}
        name="phone"
        render={({ field: { onChange, onBlur, value, ref } }) => (
          <Input
            label="Phone number"
            value={value}
            onChangeText={(text) => {
              setSavedNotice(null);
              editsDuringSave.current?.add('phone');
              onChange(text);
            }}
            ref={ref}
            onBlur={onBlur}
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            placeholder="+91 98765 43210"
            helper="Optional. Leave blank to clear your phone number."
            error={errors.phone?.message}
          />
        )}
      />

      {isTenant && (
        <>
          <View style={styles.fieldGroup}>
            <Text style={styles.groupLabel}>Gender preference (optional)</Text>
            <Controller
              control={control}
              name="gender"
              render={({ field: { value, onChange } }) => (
                <View style={styles.chipWrap} accessibilityRole="radiogroup">
                  {GENDER_OPTIONS.map((option) => {
                    const selected = value === option.value;
                    return (
                      <Pressable
                        key={option.label}
                        accessibilityRole="radio"
                        accessibilityLabel={`Gender: ${option.label}`}
                        accessibilityState={{ checked: selected, selected }}
                        onPress={() => {
                          setSavedNotice(null);
                          editsDuringSave.current?.add('gender');
                          onChange(option.value);
                        }}
                        style={[styles.chip, selected && styles.chipSelected]}
                      >
                        <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            />
          </View>

          <Controller
            control={control}
            name="budgetMin"
            render={({ field: { onChange, onBlur, value, ref } }) => (
              <Input
                label="Minimum monthly budget (INR)"
                value={value}
                onChangeText={(text) => {
                  setSavedNotice(null);
                  editsDuringSave.current?.add('budgetMin');
                  onChange(text);
                }}
                ref={ref}
                onBlur={onBlur}
                keyboardType="number-pad"
                placeholder="e.g. 5000"
                error={errors.budgetMin?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="budgetMax"
            render={({ field: { onChange, onBlur, value, ref } }) => (
              <Input
                label="Maximum monthly budget (INR)"
                value={value}
                onChangeText={(text) => {
                  setSavedNotice(null);
                  editsDuringSave.current?.add('budgetMax');
                  onChange(text);
                }}
                ref={ref}
                onBlur={onBlur}
                keyboardType="number-pad"
                placeholder="e.g. 12000"
                error={errors.budgetMax?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="preferredAreasText"
            render={({ field: { onChange, onBlur, value, ref } }) => (
              <Input
                label="Preferred areas"
                value={value}
                onChangeText={(text) => {
                  setSavedNotice(null);
                  editsDuringSave.current?.add('preferredAreasText');
                  onChange(text);
                }}
                ref={ref}
                onBlur={onBlur}
                placeholder="Tadong, 5th Mile, Majhitar"
                helper="Comma-separated areas (up to 10)."
                error={errors.preferredAreasText?.message}
              />
            )}
          />
        </>
      )}

      <View style={styles.actionsColumn}>
        <Button
          label={isSaving ? 'Saving…' : 'Save Changes'}
          variant="primary"
          loading={isSaving}
          disabled={!isDirty || isSaving}
          onPress={handleSavePress}
        />
        <Button
          label="Discard Unsaved Changes"
          variant="ghost"
          disabled={!isDirty || isSaving}
          onPress={() => {
            setServerError(null);
            setSavedNotice(null);
            reset();
          }}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  accountDescription: {
    width: '100%',
    fontFamily: t.fonts.body,
    fontSize: 16,
    color: t.colors.slate,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  readOnlyBox: {
    backgroundColor: t.colors.surfaceMuted,
    borderRadius: t.radius.control,
    borderWidth: 1,
    borderColor: t.colors.border,
    padding: 12,
    gap: 4,
  },
  readOnlyLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: t.colors.slate,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  readOnlyValue: {
    fontSize: 15,
    fontWeight: '600',
    color: t.colors.charcoal,
  },
  actionsColumn: {
    gap: 10,
    marginTop: 4,
  },
  errorBanner: {
    backgroundColor: t.colors.errorBg,
    borderRadius: t.radius.control,
    padding: 12,
    borderWidth: 1,
    borderColor: t.colors.errorText,
  },
  errorBannerText: {
    color: t.colors.errorText,
    fontSize: 14,
    fontWeight: '600',
  },
  successBanner: {
    backgroundColor: t.colors.successBg,
    borderRadius: t.radius.control,
    padding: 12,
    borderWidth: 1,
    borderColor: t.colors.successText,
  },
  successBannerText: {
    color: t.colors.successText,
    fontSize: 14,
    fontWeight: '600',
  },
  fieldGroup: {
    gap: 8,
  },
  groupLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: t.colors.charcoal,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: t.target,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: t.radius.control,
    borderWidth: 1,
    borderColor: t.colors.borderStrong,
    backgroundColor: t.colors.surface,
    justifyContent: 'center',
  },
  chipSelected: {
    borderColor: t.colors.violet,
    backgroundColor: t.colors.lavender,
  },
  chipText: {
    fontSize: 14,
    fontWeight: '600',
    color: t.colors.charcoal,
  },
  chipTextSelected: {
    color: t.colors.indigo,
  },
  tenantStack: { gap: t.spacing.xl },
  sectionBlock: { gap: 8 },
  iosSectionLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: t.fonts.bold,
    color: t.colors.slate,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  heroCard: {
    backgroundColor: t.colors.navy,
    borderRadius: 24,
    padding: 20,
    gap: 18,
    overflow: 'hidden',
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.16,
    shadowRadius: 20,
    elevation: 4,
  },
  heroGlow: {
    position: 'absolute',
    top: -48,
    right: -36,
    width: 156,
    height: 156,
    borderRadius: 78,
    backgroundColor: 'rgba(109, 74, 255, 0.34)',
  },
  heroGlowSecondary: {
    position: 'absolute',
    bottom: -56,
    left: -32,
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: 'rgba(196, 181, 253, 0.12)',
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  heroAvatarRing: {
    position: 'relative',
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 2,
    borderColor: 'rgba(196, 181, 253, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  heroAvatar: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: t.colors.violet,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroAvatarText: {
    fontFamily: t.fonts.bold,
    fontSize: 21,
    color: t.colors.surface,
    letterSpacing: 0.5,
  },
  heroAvatarDot: {
    position: 'absolute',
    right: 1,
    bottom: 1,
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2.5,
    borderColor: t.colors.navy,
  },
  heroIdentity: { flex: 1, gap: 4 },
  heroName: {
    fontFamily: t.fonts.bold,
    fontSize: 21,
    lineHeight: 26,
    color: t.colors.surface,
    letterSpacing: -0.2,
  },
  heroEmail: {
    fontFamily: t.fonts.body,
    fontSize: 13.5,
    lineHeight: 18,
    color: t.colors.brandWordmarkStayDark,
    marginBottom: 4,
  },
  heroPillViolet: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: t.radius.full,
    backgroundColor: 'rgba(109, 74, 255, 0.3)',
    borderWidth: 1,
    borderColor: 'rgba(196, 181, 253, 0.35)',
  },
  heroPillDotViolet: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: t.colors.brandWordmarkStayDark,
  },
  heroPillTextViolet: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: t.colors.surface,
  },
  heroPillEmerald: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: t.radius.full,
    backgroundColor: 'rgba(16, 185, 129, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(110, 231, 183, 0.32)',
  },
  heroPillTextEmerald: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: '#d1fae5',
  },
  heroPillAmber: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: t.radius.full,
    backgroundColor: 'rgba(245, 158, 11, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(252, 211, 77, 0.35)',
  },
  heroPillDotAmber: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#fcd34d',
  },
  heroPillTextAmber: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: '#fef3c7',
  },
  snapshotBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    paddingVertical: 11,
    paddingHorizontal: 12,
  },
  snapshotItem: { flex: 1, alignItems: 'center', gap: 2 },
  snapshotDivider: {
    width: 1,
    height: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  snapshotLabel: {
    fontFamily: t.fonts.body,
    fontSize: 11,
    color: 'rgba(224, 215, 255, 0.8)',
  },
  snapshotValue: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.surface,
  },
  mobileCard: {
    ...tenantCard,
    borderRadius: 20,
    padding: 18,
    gap: 14,
  },
  mobileCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.cardOutline,
  },
  mobileCardIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mobileCardHeaderText: { flex: 1, gap: 2 },
  mobileCardTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    lineHeight: 21,
    color: t.colors.navy,
  },
  mobileCardSub: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.slate,
  },
  tenantErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: t.colors.errorBg,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  tenantChip: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: PALE_BORDER,
    backgroundColor: t.colors.surface,
  },
  tenantChipSelected: {
    borderColor: t.colors.violet,
    backgroundColor: t.colors.violet,
  },
  tenantChipPressed: { opacity: 0.78 },
  tenantChipText: {
    fontFamily: t.fonts.medium,
    fontSize: 13.5,
    color: t.colors.navy,
  },
  tenantChipTextSelected: {
    fontFamily: t.fonts.bold,
    color: t.colors.surface,
  },
  budgetRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  budgetStack: { gap: 12 },
  halfField: { flex: 1, minWidth: 0 },
  budgetLabel: { fontFamily: t.fonts.bold, fontSize: 14, lineHeight: 20, color: t.colors.indigo },
  budgetInput: {
    minHeight: t.target,
    padding: t.spacing.md,
    borderRadius: t.radius.control,
    borderWidth: 1,
    borderColor: t.colors.borderStrong,
    backgroundColor: t.colors.surface,
    fontFamily: t.fonts.body,
    fontSize: 16,
    lineHeight: 24,
    color: t.colors.charcoal,
  },
  budgetInputFocused: { borderWidth: 2, borderColor: t.colors.violet },
  budgetInputError: { borderColor: t.colors.errorText },
  budgetErrorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  budgetErrorText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.errorText,
  },
  quickAreaWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: -4,
  },
  areaChip: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: PALE_BORDER,
    backgroundColor: t.colors.surface,
  },
  areaChipActive: {
    backgroundColor: t.colors.lavender,
    borderColor: t.colors.violet,
  },
  areaChipText: {
    fontFamily: t.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.navy,
  },
  areaChipTextActive: {
    fontFamily: t.fonts.bold,
    color: t.colors.violetPressed,
  },
  saveBar: {
    ...tenantCard,
    borderRadius: 18,
    padding: 14,
    gap: 10,
  },
  ownerActionsRow: {
    gap: 10,
    marginTop: 2,
  },
  pillSaveBtn: {
    minWidth: t.target,
    minHeight: t.target,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.violet,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  pillSaveBtnDisabled: { backgroundColor: DISABLED_FILL },
  pillSaveBtnTextDisabled: { color: t.colors.slate },
  pillSaveBtnPressed: {
    backgroundColor: t.colors.violetPressed,
  },
  pillSaveBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    textAlign: 'center',
    color: t.colors.surface,
  },
  pillDiscardBtn: {
    minWidth: t.target,
    minHeight: 44,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: PALE_BORDER,
    backgroundColor: t.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  pillDiscardBtnDisabled: { borderColor: t.colors.cardOutline },
  pillDiscardBtnTextDisabled: { color: t.colors.slate },
  pillDiscardBtnPressed: { backgroundColor: t.colors.pastelPurple },
  pillDiscardBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    lineHeight: 18,
    textAlign: 'center',
    color: t.colors.navy,
  },
  tenantSignOut: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing.md,
    paddingHorizontal: t.spacing.lg,
    paddingVertical: t.spacing.md,
  },
  tenantSignOutPressed: { backgroundColor: t.colors.errorBg },
  tenantSignOutIcon: {
    width: 36,
    height: 36,
    borderRadius: t.radius.control,
    backgroundColor: t.colors.errorBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tenantSignOutText: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 21,
    color: t.colors.errorText,
  },
  tenantDimmed: { opacity: 0.5 },
});
