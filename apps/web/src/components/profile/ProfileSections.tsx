import { useCallback, useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, CheckCircle2, HelpCircle, KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { Card } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import {
  parsePreferredAreas,
  tenantProfileFormSchema,
  type OwnProfileAccount,
  type OwnProfileData,
  type ProfileGender,
  type TenantProfileFormValues,
  type UpdateProfilePayload,
} from '../../lib/profile-api';

export interface AccountSummarySectionProps {
  account: OwnProfileAccount;
  onLogout: () => Promise<void>;
}

export function AccountSummarySection({ account, onLogout }: AccountSummarySectionProps) {
  return (
    <Card className="p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">Account Status &amp; Security</h2>
          <p className="text-xs text-muted">
            Identity, email verification, and role status are managed by the server.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone={account.status === 'active' ? 'success' : 'error'}>
            Account: {account.status}
          </Badge>
          <Badge tone={account.email_verified ? 'success' : 'warning'}>
            {account.email_verified ? 'Email verified' : 'Email unverified'}
          </Badge>
          <Badge tone="info">Role: {account.role === 'owner' ? 'Property Owner' : 'Tenant'}</Badge>
        </div>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm border-t border-border pt-4">
        <div>
          <dt className="text-xs font-medium text-muted">Email address (read-only)</dt>
          <dd className="font-medium text-ink break-all">{account.email}</dd>
        </div>
        {account.role === 'owner' && (
          <div>
            <dt className="text-xs font-medium text-muted">Host application status</dt>
            <dd className="font-medium text-ink">
              {account.owner_application_status === 'draft' && 'Draft saved'}
              {account.owner_application_status === 'submitted' && 'Submitted for review'}
              {account.owner_application_status === 'needs_info' && 'More information requested'}
              {account.owner_application_status === 'approved' && 'Approved'}
              {account.owner_application_status === 'rejected' && 'Rejected'}
              {(!account.owner_application_status ||
                account.owner_application_status === 'not_available') &&
                'Not started yet'}{' '}
              <Link
                to="/owner/application"
                className="ml-2 text-xs font-semibold text-primary-600 underline hover:text-primary-700"
              >
                {account.owner_application_status &&
                account.owner_application_status !== 'not_available'
                  ? 'Manage application'
                  : 'Start host application'}
              </Link>
            </dd>
          </div>
        )}
      </dl>

      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
        <Link
          to="/forgot-password"
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
        >
          <KeyRound className="h-4 w-4 text-primary-600" aria-hidden="true" />
          <span>Reset password</span>
        </Link>
        <a
          href="mailto:dormiostay@gmail.com"
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
        >
          <HelpCircle className="h-4 w-4 text-primary-600" aria-hidden="true" />
          <span>Help (dormiostay@gmail.com)</span>
        </a>
        <Button type="button" variant="ghost" size="small" onClick={() => void onLogout()}>
          <LogOut className="h-4 w-4 mr-1.5" aria-hidden="true" />
          <span>Sign out</span>
        </Button>
      </div>
    </Card>
  );
}

export interface ProfileEditFormProps {
  role: 'tenant' | 'owner';
  profile: OwnProfileData;
  isSaving: boolean;
  saveError: string | null;
  saveSuccess: string | null;
  /** Resolves with the profile the server saved, or null when the save failed. */
  onSubmitPayload: (payload: UpdateProfilePayload) => Promise<OwnProfileData | null>;
}

const toFormValues = (profile: OwnProfileData): TenantProfileFormValues => ({
  fullName: profile.full_name,
  phone: profile.phone ?? '',
  gender: profile.gender ?? '',
  budgetMin: profile.preferred_budget_min !== null ? String(profile.preferred_budget_min) : '',
  budgetMax: profile.preferred_budget_max !== null ? String(profile.preferred_budget_max) : '',
  preferredAreasText: profile.preferred_areas.join(', '),
});

export function ProfileEditForm({
  role,
  profile,
  isSaving,
  saveError,
  saveSuccess,
  onSubmitPayload,
}: ProfileEditFormProps) {
  const isTenant = role === 'tenant';

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    getValues,
    getFieldState,
    formState: { dirtyFields, errors, isDirty },
  } = useForm<TenantProfileFormValues>({
    resolver: zodResolver(tenantProfileFormSchema),
    mode: 'onTouched',
    defaultValues: toFormValues(profile),
  });

  /** The form as it was sent, while a save is in flight. */
  const sent = useRef<TenantProfileFormValues | null>(null);

  /**
   * Takes over the server's profile, except in the fields that `keep` names. A background refresh
   * also keeps the validation messages; a save starts without any.
   */
  const merge = useCallback(
    (
      next: OwnProfileData,
      keep: (name: keyof TenantProfileFormValues) => boolean,
      keepMessages = false,
    ) => {
      const values = toFormValues(next);
      for (const name of Object.keys(values) as (keyof TenantProfileFormValues)[])
        if (!keep(name)) setValue(name, values[name]);
      // Every field now counts as edited only if it differs from the server's profile.
      reset(values, {
        keepValues: true,
        keepErrors: keepMessages,
        keepTouched: keepMessages,
      });
    },
    [reset, setValue],
  );

  // A new copy of the profile never replaces what was typed. While a save is in flight, that
  // includes a field put back to its old value after the save was sent.
  useEffect(() => {
    const before = sent.current;
    merge(
      profile,
      (name) =>
        getFieldState(name).isDirty || (before !== null && getValues(name) !== before[name]),
      true,
    );
  }, [profile, merge, getFieldState, getValues]);

  const onSubmit = async (values: TenantProfileFormValues) => {
    const payload: UpdateProfilePayload = {
      ...(dirtyFields.fullName && { full_name: values.fullName.trim() }),
      ...(dirtyFields.phone && { phone: values.phone.trim() || null }),
    };
    if (isTenant) {
      if (dirtyFields.gender) payload.gender = (values.gender || null) as ProfileGender | null;
      if (dirtyFields.budgetMin)
        payload.preferred_budget_min = values.budgetMin.trim()
          ? Number(values.budgetMin.trim())
          : null;
      if (dirtyFields.budgetMax)
        payload.preferred_budget_max = values.budgetMax.trim()
          ? Number(values.budgetMax.trim())
          : null;
      if (dirtyFields.preferredAreasText)
        payload.preferred_areas = parsePreferredAreas(values.preferredAreasText);
    }
    const submitted = getValues();
    sent.current = submitted;
    const saved = await onSubmitPayload(payload);
    sent.current = null;
    // Anything typed after the save was sent is still unsaved.
    if (saved) merge(saved, (name) => getValues(name) !== submitted[name]);
  };

  return (
    <Card className="p-6">
      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="space-y-4" noValidate>
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-primary-600" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-ink">
            {isTenant ? 'Editable Student Profile' : 'Editable Owner Contact Details'}
          </h2>
        </div>

        {saveError && (
          <div
            role="alert"
            className="rounded-xl border border-error/30 bg-error-bg p-3 text-xs font-medium text-error-text flex items-center gap-2"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{saveError}</span>
          </div>
        )}

        {saveSuccess && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl border border-success/30 bg-success-bg p-3 text-xs font-medium text-success-text flex items-center gap-2"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{saveSuccess}</span>
          </div>
        )}

        <Input
          label="Full name"
          type="text"
          autoComplete="name"
          required
          {...register('fullName')}
          {...(errors.fullName?.message ? { error: errors.fullName.message } : {})}
        />

        <Input
          label="Phone number (optional)"
          type="tel"
          placeholder="+91 98320 12345"
          autoComplete="tel"
          {...register('phone')}
          {...(errors.phone?.message ? { error: errors.phone.message } : {})}
        />

        {isTenant && (
          <>
            <div className="space-y-1">
              <label htmlFor="profile-gender" className="block text-sm font-medium text-ink">
                Gender preference (optional)
              </label>
              <select
                id="profile-gender"
                {...register('gender')}
                className="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
              >
                <option value="">Not specified</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="non_binary">Non-binary</option>
                <option value="prefer_not_to_say">Prefer not to say</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Minimum monthly budget (INR, optional)"
                type="number"
                inputMode="numeric"
                min={0}
                max={1000000}
                {...register('budgetMin')}
                {...(errors.budgetMin?.message ? { error: errors.budgetMin.message } : {})}
              />
              <Input
                label="Maximum monthly budget (INR, optional)"
                type="number"
                inputMode="numeric"
                min={0}
                max={1000000}
                {...register('budgetMax')}
                {...(errors.budgetMax?.message ? { error: errors.budgetMax.message } : {})}
              />
            </div>

            <Input
              label="Preferred areas (comma-separated, optional)"
              type="text"
              placeholder="Tadong, Ranipool, Deorali"
              {...register('preferredAreasText')}
              {...(errors.preferredAreasText?.message
                ? { error: errors.preferredAreasText.message }
                : {})}
            />
          </>
        )}

        <div className="pt-2">
          <Button
            type="submit"
            variant="primary"
            loading={isSaving}
            disabled={!isDirty || isSaving}
          >
            Save changes
          </Button>
        </div>
      </form>
    </Card>
  );
}
