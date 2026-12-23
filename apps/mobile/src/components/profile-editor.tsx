import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SUPPORT_EMAIL } from '../../../legal-content';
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

const GENDER_OPTIONS: Array<{ value: '' | ProfileGender; label: string }> = [
  { value: '', label: 'Not specified' },
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'non_binary', label: 'Non-binary' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
];

const OWNER_APPLICATION_LABELS: Record<OwnerApplicationStatus, string> = {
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

export function AccountSummaryCard({
  account,
  onResetPassword,
  onOpenHelp,
  onSignOut,
  signingOut,
}: {
  account: OwnProfileAccount;
  onResetPassword: () => void;
  onOpenHelp: () => void;
  onSignOut: () => void;
  signingOut: boolean;
}) {
  const { fontScale } = useWindowDimensions();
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

export function ProfileFormCard({
  data,
  isSaving,
  onSave,
}: {
  data: OwnProfileResponse;
  isSaving: boolean;
  onSave: (payload: UpdateProfilePayload) => Promise<OwnProfileData | undefined>;
}) {
  const isTenant = data.account.role === 'tenant';
  const [serverError, setServerError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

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
        if (!edited.size) setSavedNotice('Profile updated successfully.');
      } catch (error) {
        setServerError(formatProfileError(error));
      }
    })().finally(() => {
      editsDuringSave.current = null;
    });
  };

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
});
