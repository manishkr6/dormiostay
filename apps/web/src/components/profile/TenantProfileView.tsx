import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Copy,
  GraduationCap,
  Heart,
  HelpCircle,
  IndianRupee,
  Info,
  KeyRound,
  Lightbulb,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Phone,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  User,
  UserCog,
} from 'lucide-react';
import { LEGAL_DOCUMENTS, SUPPORT_EMAIL } from '../../../../legal-content';
import { useOptionalNotifications } from '../../lib/notifications-context';
import { useSavedProperties } from '../../lib/saved-properties-store';
import { buildPreferenceSearchPath, GENDER_STAYS } from '../../lib/preference-search';
import { POPULAR_AREAS } from '../../lib/use-locality-href';
import {
  parsePreferredAreas,
  tenantProfileFormSchema,
  type OwnProfileAccount,
  type OwnProfileData,
  type ProfileGender,
  type TenantProfileFormValues,
  type UpdateProfilePayload,
} from '../../lib/profile-api';
import { cn } from '../../lib/utils';

export interface TenantProfileViewProps {
  account: OwnProfileAccount;
  profile: OwnProfileData;
  isSaving: boolean;
  saveError: string | null;
  saveSuccess: string | null;
  onLogout: () => Promise<void>;
  /** Resolves with the profile the server saved, or null when the save failed. */
  onSubmitPayload: (payload: UpdateProfilePayload) => Promise<OwnProfileData | null>;
}

const CARD_SHADOW = 'shadow-[0_1px_3px_rgba(35,30,92,0.05),0_14px_34px_-18px_rgba(35,30,92,0.16)]';

const AREA_SUGGESTIONS: readonly string[] = POPULAR_AREAS.map((area) => area.name);

const toFormValues = (profile: OwnProfileData): TenantProfileFormValues => ({
  fullName: profile.full_name,
  phone: profile.phone ?? '',
  gender: profile.gender ?? '',
  budgetMin: profile.preferred_budget_min !== null ? String(profile.preferred_budget_min) : '',
  budgetMax: profile.preferred_budget_max !== null ? String(profile.preferred_budget_max) : '',
  preferredAreasText: profile.preferred_areas.join(', '),
});

function getInitials(fullName: string, email: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
  }
  if (parts.length === 1 && parts[0]) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return (email.trim()[0] ?? 'S').toUpperCase();
}

function capitalize(value: string): string {
  return value.length > 0 ? value[0]!.toUpperCase() + value.slice(1) : value;
}

function formatInr(value: number): string {
  return `₹${value.toLocaleString('en-IN')}`;
}

function formatBudget(min: number | null, max: number | null): string | null {
  // A response may leave these fields out, so check for a number instead of for null.
  const hasMin = typeof min === 'number';
  const hasMax = typeof max === 'number';
  if (hasMin && hasMax) return `${formatInr(min)} – ${formatInr(max)}`;
  if (hasMin) return `From ${formatInr(min)}`;
  return hasMax ? `Up to ${formatInr(max)}` : null;
}

function formatAreas(areas: string[]): string | null {
  if (areas.length === 0) return null;
  return areas.slice(0, 2).join(', ') + (areas.length > 2 ? ` +${areas.length - 2}` : '');
}

const ACCOUNT_STATUS_STYLE: Record<
  OwnProfileAccount['status'],
  { pill: string; dot: string; heroEyebrow: string }
> = {
  active: {
    pill: 'bg-[#DCFCE7] text-[#047857]',
    dot: 'bg-[#10B981]',
    heroEyebrow: 'text-[#6EE7B7]',
  },
  suspended: {
    pill: 'bg-[#FEF3C7] text-[#92400E]',
    dot: 'bg-[#F59E0B]',
    heroEyebrow: 'text-[#FDE68A]',
  },
  banned: {
    pill: 'bg-[#FEE2E2] text-[#991B1B]',
    dot: 'bg-[#EF4444]',
    heroEyebrow: 'text-[#FCA5A5]',
  },
};

export function TenantProfileView({
  account,
  profile,
  isSaving,
  saveError,
  saveSuccess,
  onLogout,
  onSubmitPayload,
}: TenantProfileViewProps) {
  const savedCtx = useSavedProperties();
  const notificationsCtx = useOptionalNotifications();

  const [copiedEmail, setCopiedEmail] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const id of timers) window.clearTimeout(id);
    };
  }, []);

  const schedule = (fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
  };

  const handleCopyEmail = () => {
    if (!account.email || typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard
      .writeText(account.email)
      .then(() => {
        setCopiedEmail(true);
        schedule(() => setCopiedEmail(false), 1800);
      })
      .catch(() => undefined);
  };

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    getValues,
    getFieldState,
    control,
    formState: { dirtyFields, errors, isDirty },
  } = useForm<TenantProfileFormValues>({
    resolver: zodResolver(tenantProfileFormSchema),
    mode: 'onTouched',
    defaultValues: toFormValues(profile),
  });

  const [
    watchedBudgetMin = '',
    watchedBudgetMax = '',
    watchedAreasText = '',
    watchedPhone = '',
    watchedGender = '',
    watchedFullName = '',
  ] = useWatch({
    control,
    name: ['budgetMin', 'budgetMax', 'preferredAreasText', 'phone', 'gender', 'fullName'],
  });

  const selectedAreas = useMemo(() => parsePreferredAreas(watchedAreasText), [watchedAreasText]);
  const selectedAreasLower = useMemo(
    () => new Set(selectedAreas.map((a) => a.toLowerCase())),
    [selectedAreas],
  );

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
      for (const name of Object.keys(values) as (keyof TenantProfileFormValues)[]) {
        if (!keep(name)) setValue(name, values[name]);
      }
      reset(values, {
        keepValues: true,
        keepErrors: keepMessages,
        keepTouched: keepMessages,
      });
    },
    [reset, setValue],
  );

  // Preserve unsaved edits and validation messages across background session rechecks.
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
    if (dirtyFields.gender) payload.gender = (values.gender || null) as ProfileGender | null;
    if (dirtyFields.budgetMin) {
      payload.preferred_budget_min = values.budgetMin.trim()
        ? Number(values.budgetMin.trim())
        : null;
    }
    if (dirtyFields.budgetMax) {
      payload.preferred_budget_max = values.budgetMax.trim()
        ? Number(values.budgetMax.trim())
        : null;
    }
    if (dirtyFields.preferredAreasText) {
      payload.preferred_areas = parsePreferredAreas(values.preferredAreasText);
    }

    const submitted = getValues();
    sent.current = submitted;
    const saved = await onSubmitPayload(payload);
    sent.current = null;
    if (saved) {
      merge(saved, (name) => getValues(name) !== submitted[name]);
      setJustSaved(true);
      schedule(() => setJustSaved(false), 2600);
    }
  };

  const handleReset = () => {
    reset(toFormValues(profile));
  };

  const toggleArea = (area: string) => {
    const exists = selectedAreas.some((item) => item.toLowerCase() === area.toLowerCase());
    const next = exists
      ? selectedAreas.filter((item) => item.toLowerCase() !== area.toLowerCase())
      : [...selectedAreas, area];
    setValue('preferredAreasText', next.join(', '), {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true,
    });
  };

  const statusStyle = ACCOUNT_STATUS_STYLE[account.status] ?? ACCOUNT_STATUS_STYLE.active;
  const statusLabel = capitalize(account.status);
  const displayName = profile.full_name.trim() || 'Student account';
  const initials = getInitials(profile.full_name, account.email);
  const securityVerified = account.status === 'active' && account.email_verified;

  // Real counts from existing contexts (null/undefined if unavailable).
  const savedCount =
    savedCtx?.list.status === 'success' ? (savedCtx.list.data?.items.length ?? 0) : null;
  const unreadCount = notificationsCtx?.unreadCount ?? null;

  const minNum = watchedBudgetMin.trim() ? Number(watchedBudgetMin.trim()) : null;
  const maxNum = watchedBudgetMax.trim() ? Number(watchedBudgetMax.trim()) : null;
  const hasValidMin = minNum !== null && Number.isFinite(minNum) && minNum >= 0;
  const hasValidMax = maxNum !== null && Number.isFinite(maxNum) && maxNum >= 0;
  const budgetSummary = formatBudget(hasValidMin ? minNum : null, hasValidMax ? maxNum : null);

  // The search links use, and describe, the saved preferences; unsaved edits are not applied.
  const savedSearchHref = buildPreferenceSearchPath(profile);
  const savedPreferences = [
    formatBudget(profile.preferred_budget_min, profile.preferred_budget_max),
    profile.gender && GENDER_STAYS[profile.gender]?.label,
    formatAreas(profile.preferred_areas),
  ]
    .filter(Boolean)
    .join(' · ');

  // Real profile readiness checklist (derived strictly from live fields).
  const readinessSteps = [
    {
      id: 'name',
      label: 'Full name added',
      done: Boolean(watchedFullName.trim()),
      targetId: 'tenant-full-name',
    },
    {
      id: 'email',
      label: 'Email verified',
      done: account.email_verified,
      targetId: 'student-security-heading',
    },
    {
      id: 'phone',
      label: 'Contact phone',
      done: Boolean(watchedPhone.trim()),
      targetId: 'tenant-phone',
    },
    {
      id: 'gender',
      label: 'Your gender',
      done: Boolean(watchedGender.trim()),
      targetId: 'profile-gender',
    },
    {
      id: 'budget',
      label: 'Monthly budget',
      done: hasValidMin || hasValidMax,
      targetId: 'tenant-budget-min',
    },
    {
      id: 'areas',
      label: 'Preferred areas',
      done: selectedAreas.length > 0,
      targetId: 'tenant-preferred-areas',
    },
  ];
  const completedCount = readinessSteps.filter((step) => step.done).length;
  const completionPct = Math.round((completedCount / readinessSteps.length) * 100);
  const ringRadius = 40;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - completionPct / 100);

  const focusTarget = (targetId: string) => {
    const el = document.getElementById(targetId);
    if (!el) return;
    el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
      el.focus({ preventScroll: true });
    }
  };

  return (
    <section aria-labelledby="profile-heading" className="py-1 sm:py-2">
      <div className="space-y-5">
        {/* Page Header */}
        <div>
          <nav
            aria-label="Breadcrumb"
            className="mb-2 flex flex-wrap items-center gap-1.5 text-xs text-muted"
          >
            <Link to="/search" className="font-medium hover:text-[#231E5C] hover:underline">
              Explore Stays
            </Link>
            <span aria-hidden="true">/</span>
            <span className="font-medium">Student account</span>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-[#231E5C]">Profile</span>
          </nav>

          <div className="flex flex-wrap items-center gap-2.5">
            <h1
              id="profile-heading"
              className="font-heading text-[28px]! font-semibold! leading-9! text-[#231E5C] lg:text-[34px]! lg:leading-[40px]!"
            >
              Student Profile
            </h1>
            <span
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold',
                statusStyle.pill,
              )}
            >
              {account.status === 'active' ? (
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#10B981] text-white">
                  <Check aria-hidden="true" className="h-2.5 w-2.5 stroke-[3]" />
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className={cn('h-1.5 w-1.5 rounded-full', statusStyle.dot)}
                />
              )}
              {statusLabel}
            </span>
          </div>
          <p className="mt-1.5 max-w-none text-sm text-[#475569]">
            Manage your personal contact details, stay preferences, and account security.
          </p>
        </div>

        {/* Executive Deep Indigo-to-Violet Identity Hero Banner */}
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1A1648] via-[#34258F] to-[#5B3FF6] p-5 text-white shadow-[0_18px_38px_-18px_rgba(35,30,92,0.55)] sm:p-6">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(196,181,253,0.34)_0%,rgba(91,63,246,0)_70%)]"
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 320 180"
            fill="none"
            className="pointer-events-none absolute bottom-0 right-0 hidden h-full w-auto opacity-[0.14] sm:block"
          >
            <circle cx="270" cy="145" r="115" stroke="white" strokeWidth="1.5" />
            <circle cx="270" cy="145" r="165" stroke="white" strokeWidth="1" />
            <circle cx="270" cy="145" r="215" stroke="white" strokeWidth="0.75" />
          </svg>

          <div className="relative flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
            <div className="flex min-w-0 flex-1 items-start gap-4 sm:items-center">
              <div className="relative shrink-0">
                <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/25 bg-white/15 text-lg font-bold tracking-tight text-white shadow-inner ring-4 ring-white/10 backdrop-blur-sm sm:h-16 sm:w-16 sm:text-xl">
                  <span aria-hidden="true">{initials}</span>
                </div>
                {account.email_verified && (
                  <span
                    title="Email verified"
                    aria-hidden="true"
                    className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#10B981] text-white ring-2 ring-[#2A2070]"
                  >
                    <Check className="h-3 w-3 stroke-[3]" />
                  </span>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    'text-[11px] font-bold uppercase tracking-[0.1em]',
                    statusStyle.heroEyebrow,
                  )}
                >
                  Student account · {statusLabel}
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                  <h2 className="min-w-0 break-words font-heading text-xl! font-semibold! leading-tight! text-white! sm:text-[26px]!">
                    {displayName}
                  </h2>
                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-white/20 bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
                    <GraduationCap aria-hidden="true" className="h-3 w-3" />
                    Student
                  </span>
                  {account.email_verified ? (
                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#6EE7B7]/40 bg-[#10B981]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#A7F3D0]">
                      <Check aria-hidden="true" className="h-3 w-3 stroke-[2.75]" />
                      Email verified
                    </span>
                  ) : (
                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#FDE68A]/45 bg-[#F59E0B]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#FDE68A]">
                      <Clock aria-hidden="true" className="h-3 w-3" />
                      Unverified
                    </span>
                  )}
                </div>
                <p className="mt-1.5 max-w-none break-all text-xs font-medium text-white/85 sm:text-sm">
                  {account.email}
                </p>
              </div>
            </div>

            <div className="flex w-full shrink-0 flex-col gap-2 sm:flex-row md:w-auto">
              <Link
                to={savedSearchHref}
                className="group inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-white px-4 text-[13px] font-bold text-[#1E1B4B] shadow-[0_10px_24px_-12px_rgba(15,23,42,0.55)] transition-all hover:-translate-y-0.5 hover:bg-[#F5F3FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#34258F] md:w-auto"
              >
                <Compass aria-hidden="true" className="h-4 w-4 text-[#5B3FF6]" />
                <span>Explore stays</span>
                <ArrowRight
                  aria-hidden="true"
                  className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                />
              </Link>
              <Link
                to="/tenant/visits"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/25 bg-white/12 px-4 text-[13px] font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#34258F] md:w-auto"
              >
                <CalendarClock aria-hidden="true" className="h-4 w-4 text-white/90" />
                <span>My visits</span>
              </Link>
            </div>
          </div>
        </div>

        {/* 4-Tile Color-Coded Quick-Hub Strip (Admin UI visual language) */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <Link
            to="/tenant/saved"
            className={cn(
              'group flex min-w-0 flex-col justify-between rounded-2xl border border-[#FBCFE8]/80 border-t-[3px] border-t-[#EC4899] bg-gradient-to-b from-[#FDF2F8]/80 via-white to-white p-4 transition-all hover:-translate-y-0.5 hover:border-[#F472B6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EC4899]',
              CARD_SHADOW,
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#EC4899] to-[#DB2777] text-white shadow-xs">
                <Heart aria-hidden="true" className="h-4 w-4" />
              </span>
              <ArrowUpRight
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-[#94A3B8] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#DB2777]"
              />
            </div>
            <div className="mt-3 min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#9D174D]">
                Saved stays
              </p>
              <p className="mt-0.5 truncate text-xl font-bold tabular-nums text-[#231E5C]">
                {savedCount === null ? 'View' : savedCount}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-[#64748B]">
                {savedCount === null
                  ? 'Your bookmarked PGs'
                  : savedCount === 1
                    ? '1 bookmarked stay'
                    : `${savedCount} bookmarked stays`}
              </p>
            </div>
          </Link>

          <Link
            to="/tenant/visits"
            className={cn(
              'group flex min-w-0 flex-col justify-between rounded-2xl border border-[#FDE68A]/90 border-t-[3px] border-t-[#F59E0B] bg-gradient-to-b from-[#FFFBEB]/90 via-white to-white p-4 transition-all hover:-translate-y-0.5 hover:border-[#FBBF24] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]',
              CARD_SHADOW,
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white shadow-xs">
                <CalendarClock aria-hidden="true" className="h-4 w-4" />
              </span>
              <ArrowUpRight
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-[#94A3B8] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#D97706]"
              />
            </div>
            <div className="mt-3 min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#92400E]">
                Visits
              </p>
              <p className="mt-0.5 truncate text-xl font-bold text-[#231E5C]">Manage</p>
              <p className="mt-0.5 truncate text-[11px] text-[#64748B]">Requests &amp; timings</p>
            </div>
          </Link>

          <Link
            to="/tenant/notifications"
            className={cn(
              'group flex min-w-0 flex-col justify-between rounded-2xl border border-[#C7D2FE]/90 border-t-[3px] border-t-[#6366F1] bg-gradient-to-b from-[#EEF2FF]/90 via-white to-white p-4 transition-all hover:-translate-y-0.5 hover:border-[#818CF8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]',
              CARD_SHADOW,
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#6366F1] to-[#4F46E5] text-white shadow-xs">
                <Bell aria-hidden="true" className="h-4 w-4" />
              </span>
              {unreadCount !== null && unreadCount > 0 ? (
                <span className="rounded-full bg-[#FCE7F3] px-2 py-0.5 text-[10.5px] font-bold tabular-nums text-[#BE185D]">
                  {unreadCount} new
                </span>
              ) : (
                <ArrowUpRight
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-[#94A3B8] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#4F46E5]"
                />
              )}
            </div>
            <div className="mt-3 min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#3730A3]">
                Notifications
              </p>
              <p className="mt-0.5 truncate text-xl font-bold tabular-nums text-[#231E5C]">
                {unreadCount === null ? 'Inbox' : unreadCount}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-[#64748B]">
                {unreadCount === null
                  ? 'Visit & account alerts'
                  : unreadCount === 0
                    ? 'All caught up'
                    : unreadCount === 1
                      ? '1 unread alert'
                      : `${unreadCount} unread alerts`}
              </p>
            </div>
          </Link>

          <button
            type="button"
            onClick={() => focusTarget('stay-preferences')}
            className={cn(
              'group flex min-w-0 flex-col justify-between rounded-2xl border border-[#99F6E4]/90 border-t-[3px] border-t-[#14B8A6] bg-gradient-to-b from-[#F0FDFA]/90 via-white to-white p-4 text-left transition-all hover:-translate-y-0.5 hover:border-[#2DD4BF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#14B8A6]',
              CARD_SHADOW,
            )}
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#14B8A6] to-[#0D9488] text-white shadow-xs">
                <IndianRupee aria-hidden="true" className="h-4 w-4" />
              </span>
              <ArrowRight
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-[#94A3B8] transition-transform group-hover:translate-x-0.5 group-hover:text-[#0D9488]"
              />
            </div>
            <div className="mt-3 min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#0F766E]">
                Budget range
              </p>
              <p className="mt-0.5 truncate text-base font-bold tabular-nums text-[#231E5C] sm:text-lg">
                {budgetSummary ?? 'Not set'}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-[#64748B]">
                {selectedAreas.length > 0
                  ? `${selectedAreas.length} preferred area${selectedAreas.length === 1 ? '' : 's'}`
                  : 'Edit preferences'}
              </p>
            </div>
          </button>
        </div>

        {/* Two-Column Main Grid */}
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_308px] xl:grid-cols-[minmax(0,1fr)_340px]">
          {/* Left Column */}
          <div className="min-w-0 space-y-5">
            {/* 1. Editable Student Profile Card */}
            <section
              aria-labelledby="editable-student-profile-heading"
              className={cn('rounded-2xl border border-[#EAE7F2] bg-white p-4 sm:p-6', CARD_SHADOW)}
            >
              <form
                onSubmit={(e) => void handleSubmit(onSubmit)(e)}
                className="space-y-5"
                noValidate
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EFEBFD] text-[#5B3FF6]">
                      <UserCog aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <h2
                      id="editable-student-profile-heading"
                      className="font-heading text-[1.2rem]! font-semibold! leading-snug! text-[#231E5C] sm:text-xl!"
                    >
                      Editable Student Profile
                    </h2>
                  </div>
                  {isDirty ? (
                    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[#FEF3C7] px-2.5 py-1 text-[11px] font-semibold text-[#92400E]">
                      Unsaved changes
                    </span>
                  ) : justSaved ? (
                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#DCFCE7] px-2.5 py-1 text-[11px] font-semibold text-[#047857]">
                      <Check aria-hidden="true" className="h-3 w-3 stroke-[2.75]" />
                      Saved
                    </span>
                  ) : (
                    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[#F1F5F9] px-2.5 py-1 text-[11px] font-semibold text-[#475569]">
                      All changes saved
                    </span>
                  )}
                </div>

                <div className="flex items-start gap-2.5 rounded-xl border border-[#E2DCFB] bg-[#F7F5FF] px-3.5 py-2.5 text-xs font-medium text-[#4338CA]">
                  <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#5B3FF6]" />
                  <p className="max-w-none leading-relaxed">
                    Your contact details are kept private and your login email stays read-only.
                    Preferences help you jump straight to matching stays.
                  </p>
                </div>

                {saveError && (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-xl border border-error/30 bg-error-bg p-3 text-xs font-medium text-error-text"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{saveError}</span>
                  </div>
                )}

                {saveSuccess && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="flex items-center gap-2 rounded-xl border border-success/30 bg-success-bg p-3 text-xs font-medium text-success-text"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{saveSuccess}</span>
                  </div>
                )}

                {/* Contact fields */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="tenant-full-name"
                      className="block text-[13px] font-semibold text-[#231E5C]"
                    >
                      Full name
                    </label>
                    <div className="relative">
                      <User
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                      />
                      <input
                        id="tenant-full-name"
                        type="text"
                        autoComplete="name"
                        required
                        aria-invalid={errors.fullName ? true : undefined}
                        aria-describedby={errors.fullName ? 'tenant-full-name-error' : undefined}
                        className={cn(
                          'min-h-[44px] w-full rounded-xl border bg-white pl-10 pr-3.5 text-base text-[#231E5C] placeholder:text-[#76728A] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]/30 sm:text-sm',
                          errors.fullName
                            ? 'border-[#DC2626] focus-visible:border-[#DC2626]'
                            : 'border-[#DCD8EB] hover:border-[#C4B5FD] focus-visible:border-[#5B3FF6]',
                        )}
                        {...register('fullName')}
                      />
                    </div>
                    {errors.fullName?.message && (
                      <p
                        id="tenant-full-name-error"
                        role="alert"
                        className="text-xs font-medium text-[#DC2626]"
                      >
                        {errors.fullName.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="tenant-phone"
                      className="block text-[13px] font-semibold text-[#231E5C]"
                    >
                      Phone number (optional)
                    </label>
                    <div className="relative">
                      <Phone
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                      />
                      <input
                        id="tenant-phone"
                        type="tel"
                        placeholder="+91 98320 12345"
                        autoComplete="tel"
                        aria-invalid={errors.phone ? true : undefined}
                        aria-describedby={
                          errors.phone ? 'tenant-phone-error' : 'tenant-phone-helper'
                        }
                        className={cn(
                          'min-h-[44px] w-full rounded-xl border bg-white pl-10 pr-3.5 text-base text-[#231E5C] placeholder:text-[#76728A] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]/30 sm:text-sm',
                          errors.phone
                            ? 'border-[#DC2626] focus-visible:border-[#DC2626]'
                            : 'border-[#DCD8EB] hover:border-[#C4B5FD] focus-visible:border-[#5B3FF6]',
                        )}
                        {...register('phone')}
                      />
                    </div>
                    {errors.phone?.message ? (
                      <p
                        id="tenant-phone-error"
                        role="alert"
                        className="text-xs font-medium text-[#DC2626]"
                      >
                        {errors.phone.message}
                      </p>
                    ) : (
                      <p id="tenant-phone-helper" className="text-[11px] text-[#64748B]">
                        Include country code, e.g. +91
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="profile-gender"
                      className="block text-[13px] font-semibold text-[#231E5C]"
                    >
                      Your gender (optional)
                    </label>
                    <select
                      id="profile-gender"
                      aria-describedby="profile-gender-helper"
                      {...register('gender')}
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD8EB] bg-white px-3.5 text-base text-[#231E5C] transition-colors hover:border-[#C4B5FD] focus-visible:border-[#5B3FF6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]/30 sm:text-sm"
                    >
                      <option value="">Not specified</option>
                      <option value="female">Female</option>
                      <option value="male">Male</option>
                      <option value="non_binary">Non-binary</option>
                      <option value="prefer_not_to_say">Prefer not to say</option>
                    </select>
                    <p
                      id="profile-gender-helper"
                      className="text-[11px] leading-snug text-[#64748B]"
                    >
                      Matching stays show girls&apos; stays for Female and boys&apos; stays for
                      Male. Co-ed stays are left out. Other answers show every type.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="tenant-readonly-email"
                        className="text-[13px] font-semibold text-[#231E5C]"
                      >
                        Email address
                      </label>
                      <span className="rounded-md bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                        Read-only
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="relative min-w-0 flex-1">
                        <Lock
                          aria-hidden="true"
                          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                        />
                        <input
                          id="tenant-readonly-email"
                          type="email"
                          readOnly
                          value={account.email}
                          className="min-h-[44px] w-full cursor-default rounded-xl border border-[#E7E5F0] bg-[#F7F6FB] pl-10 pr-3.5 text-sm font-medium text-[#334155] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]/30"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyEmail}
                        aria-label={copiedEmail ? 'Email copied' : 'Copy email address'}
                        className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#EAE7F2] bg-white text-[#475569] transition-colors hover:border-[#C4B5FD] hover:bg-[#F7F6FB] hover:text-[#5B3FF6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
                      >
                        {copiedEmail ? (
                          <Check aria-hidden="true" className="h-4 w-4 text-[#059669]" />
                        ) : (
                          <Copy aria-hidden="true" className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Stay Preferences Section */}
                <div
                  id="stay-preferences"
                  className="scroll-mt-[calc(var(--nav-offset)+24px)] space-y-4 border-t border-[#EFECF6] pt-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#F0FDFA] text-[#0D9488]">
                        <SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5" />
                      </span>
                      <h3 className="text-sm font-bold text-[#231E5C]">Stay preferences</h3>
                    </div>
                    {budgetSummary && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#F0FDFA] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#0F766E]">
                        {budgetSummary} / mo
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="tenant-budget-min"
                        className="block text-[13px] font-semibold text-[#231E5C]"
                      >
                        Minimum monthly budget (INR, optional)
                      </label>
                      <div className="relative">
                        <IndianRupee
                          aria-hidden="true"
                          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                        />
                        <input
                          id="tenant-budget-min"
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={1000000}
                          placeholder="5000"
                          aria-invalid={errors.budgetMin ? true : undefined}
                          aria-describedby={
                            errors.budgetMin ? 'tenant-budget-min-error' : undefined
                          }
                          className={cn(
                            'min-h-[44px] w-full rounded-xl border bg-white pl-10 pr-3.5 text-base tabular-nums text-[#231E5C] placeholder:text-[#76728A] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]/30 sm:text-sm',
                            errors.budgetMin
                              ? 'border-[#DC2626] focus-visible:border-[#DC2626]'
                              : 'border-[#DCD8EB] hover:border-[#C4B5FD] focus-visible:border-[#5B3FF6]',
                          )}
                          {...register('budgetMin')}
                        />
                      </div>
                      {errors.budgetMin?.message && (
                        <p
                          id="tenant-budget-min-error"
                          role="alert"
                          className="text-xs font-medium text-[#DC2626]"
                        >
                          {errors.budgetMin.message}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="tenant-budget-max"
                        className="block text-[13px] font-semibold text-[#231E5C]"
                      >
                        Maximum monthly budget (INR, optional)
                      </label>
                      <div className="relative">
                        <IndianRupee
                          aria-hidden="true"
                          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                        />
                        <input
                          id="tenant-budget-max"
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={1000000}
                          placeholder="12000"
                          aria-invalid={errors.budgetMax ? true : undefined}
                          aria-describedby={
                            errors.budgetMax ? 'tenant-budget-max-error' : undefined
                          }
                          className={cn(
                            'min-h-[44px] w-full rounded-xl border bg-white pl-10 pr-3.5 text-base tabular-nums text-[#231E5C] placeholder:text-[#76728A] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]/30 sm:text-sm',
                            errors.budgetMax
                              ? 'border-[#DC2626] focus-visible:border-[#DC2626]'
                              : 'border-[#DCD8EB] hover:border-[#C4B5FD] focus-visible:border-[#5B3FF6]',
                          )}
                          {...register('budgetMax')}
                        />
                      </div>
                      {errors.budgetMax?.message && (
                        <p
                          id="tenant-budget-max-error"
                          role="alert"
                          className="text-xs font-medium text-[#DC2626]"
                        >
                          {errors.budgetMax.message}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label
                      htmlFor="tenant-preferred-areas"
                      className="block text-[13px] font-semibold text-[#231E5C]"
                    >
                      Preferred areas (comma-separated, optional)
                    </label>
                    <div className="relative">
                      <MapPin
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                      />
                      <input
                        id="tenant-preferred-areas"
                        type="text"
                        placeholder="Tadong, Ranipool, Deorali"
                        aria-invalid={errors.preferredAreasText ? true : undefined}
                        aria-describedby={
                          errors.preferredAreasText ? 'tenant-areas-error' : undefined
                        }
                        className={cn(
                          'min-h-[44px] w-full rounded-xl border bg-white pl-10 pr-3.5 text-base text-[#231E5C] placeholder:text-[#76728A] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]/30 sm:text-sm',
                          errors.preferredAreasText
                            ? 'border-[#DC2626] focus-visible:border-[#DC2626]'
                            : 'border-[#DCD8EB] hover:border-[#C4B5FD] focus-visible:border-[#5B3FF6]',
                        )}
                        {...register('preferredAreasText')}
                      />
                    </div>
                    {errors.preferredAreasText?.message && (
                      <p
                        id="tenant-areas-error"
                        role="alert"
                        className="text-xs font-medium text-[#DC2626]"
                      >
                        {errors.preferredAreasText.message}
                      </p>
                    )}

                    {/* Quick-toggle Sikkim locality chips */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="mr-1 text-[11px] font-medium text-[#64748B]">
                        Quick pick:
                      </span>
                      {AREA_SUGGESTIONS.map((area) => {
                        const active = selectedAreasLower.has(area.toLowerCase());
                        return (
                          <button
                            key={area}
                            type="button"
                            aria-pressed={active}
                            onClick={() => toggleArea(area)}
                            className={cn(
                              'inline-flex min-h-[30px] items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                              active
                                ? 'border-[#C4B5FD] bg-[#EFEBFD] font-semibold text-[#5B3FF6]'
                                : 'border-[#EAE7F2] bg-[#F7F6FB] text-[#475569] hover:border-[#D7D2E8] hover:bg-white hover:text-[#231E5C]',
                            )}
                          >
                            {active && (
                              <Check aria-hidden="true" className="h-3 w-3 stroke-[2.75]" />
                            )}
                            <span>{area}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Form footer actions */}
                <div className="flex flex-col-reverse gap-2.5 border-t border-[#EFECF6] pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <button
                    type="button"
                    onClick={handleReset}
                    disabled={!isDirty || isSaving}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#EAE7F2] bg-white px-4 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#F7F6FB] hover:text-[#231E5C] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:w-auto"
                  >
                    <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>Reset</span>
                  </button>
                  <button
                    type="submit"
                    disabled={!isDirty || isSaving}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#5B3FF6] px-5 text-sm font-semibold text-white shadow-[0_8px_20px_-10px_rgba(91,63,246,0.7)] transition-all hover:bg-[#4B31E0] disabled:cursor-not-allowed disabled:bg-[#B8ABF9] disabled:shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] focus-visible:ring-offset-2 sm:w-auto"
                  >
                    <span>{isSaving ? 'Saving…' : 'Save changes'}</span>
                  </button>
                </div>
              </form>
            </section>

            {/* 2. Account Status & Security Card */}
            <section
              aria-labelledby="student-security-heading"
              className={cn('rounded-2xl border border-[#EAE7F2] bg-white p-4 sm:p-6', CARD_SHADOW)}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#DCFCE7] text-[#059669]">
                    <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <h2
                    id="student-security-heading"
                    className="font-heading text-[1.2rem]! font-semibold! leading-snug! text-[#231E5C] sm:text-xl!"
                  >
                    Account Status &amp; Security
                  </h2>
                </div>
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold',
                    securityVerified
                      ? 'bg-[#DCFCE7] text-[#047857]'
                      : account.status !== 'active'
                        ? 'bg-[#FEE2E2] text-[#991B1B]'
                        : 'bg-[#FEF3C7] text-[#92400E]',
                  )}
                >
                  {securityVerified
                    ? 'Verified'
                    : account.status !== 'active'
                      ? statusLabel
                      : 'Pending'}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-[#64748B]">
                Identity, email verification, and role status are managed by the server.
              </p>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div
                  className={cn(
                    'rounded-xl border p-3.5 transition-shadow hover:shadow-sm',
                    account.status === 'active'
                      ? 'border-[#A7F3D0]/80 bg-gradient-to-br from-[#ECFDF5] via-[#F4FDF9] to-white'
                      : account.status === 'suspended'
                        ? 'border-[#FDE68A] bg-gradient-to-br from-[#FFFBEB] via-[#FFFDF5] to-white'
                        : 'border-[#FECACA] bg-gradient-to-br from-[#FEF2F2] via-[#FFF7F7] to-white',
                  )}
                >
                  <span
                    className={cn(
                      'inline-flex h-7 w-7 items-center justify-center rounded-full text-white',
                      account.status === 'active'
                        ? 'bg-[#10B981]'
                        : account.status === 'suspended'
                          ? 'bg-[#F59E0B]'
                          : 'bg-[#EF4444]',
                    )}
                  >
                    {account.status === 'active' ? (
                      <Check aria-hidden="true" className="h-4 w-4 stroke-[3]" />
                    ) : (
                      <AlertCircle aria-hidden="true" className="h-4 w-4" />
                    )}
                  </span>
                  <p className="mt-2.5 text-[11px] font-medium text-[#64748B]">Account status</p>
                  <p className="mt-0.5 text-sm font-bold text-[#0F172A]">{statusLabel}</p>
                </div>

                <div
                  className={cn(
                    'rounded-xl border p-3.5 transition-shadow hover:shadow-sm',
                    account.email_verified
                      ? 'border-[#A7F3D0]/80 bg-gradient-to-br from-[#ECFDF5] via-[#F4FDF9] to-white'
                      : 'border-[#FDE68A] bg-gradient-to-br from-[#FFFBEB] via-[#FFFDF5] to-white',
                  )}
                >
                  <span
                    className={cn(
                      'inline-flex h-7 w-7 items-center justify-center rounded-full text-white',
                      account.email_verified ? 'bg-[#10B981]' : 'bg-[#F59E0B]',
                    )}
                  >
                    {account.email_verified ? (
                      <Check aria-hidden="true" className="h-4 w-4 stroke-[3]" />
                    ) : (
                      <Clock aria-hidden="true" className="h-4 w-4" />
                    )}
                  </span>
                  <p className="mt-2.5 text-[11px] font-medium text-[#64748B]">
                    Email verification
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-[#0F172A]">
                    {account.email_verified ? 'Verified' : 'Pending'}
                  </p>
                </div>

                <div className="rounded-xl border border-[#DDD6FE] bg-gradient-to-br from-[#F3F0FF] via-[#F9F8FF] to-white p-3.5 transition-shadow hover:shadow-sm">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#5B3FF6] text-white">
                    <GraduationCap aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <p className="mt-2.5 text-[11px] font-medium text-[#64748B]">Account role</p>
                  <p className="mt-0.5 text-sm font-bold text-[#0F172A]">Student (Tenant)</p>
                </div>
              </div>

              <div className="mt-4 divide-y divide-[#EFECF6] border-t border-[#EFECF6]">
                <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EFEBFD] text-[#5B3FF6]">
                      <KeyRound aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#231E5C]">Password</p>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        Send a password reset link to your verified email address.
                      </p>
                    </div>
                  </div>
                  <Link
                    to="/forgot-password"
                    className="inline-flex min-h-[42px] w-full shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#DDD8F0] bg-white px-4 text-xs font-semibold text-[#231E5C] transition-colors hover:border-[#C4B5FD] hover:bg-[#FAF9FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:w-auto"
                  >
                    <span>Reset password</span>
                    <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5 text-[#64748B]" />
                  </Link>
                </div>

                <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#2563EB]">
                      <HelpCircle aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#231E5C]">Need help?</p>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        Contact support for email updates or account questions.
                      </p>
                    </div>
                  </div>
                  <a
                    href={`mailto:${SUPPORT_EMAIL}`}
                    className="inline-flex min-h-[42px] w-full shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#DDD8F0] bg-white px-4 text-xs font-semibold text-[#231E5C] transition-colors hover:border-[#93C5FD] hover:bg-[#EFF6FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] sm:w-auto"
                  >
                    <Mail aria-hidden="true" className="h-3.5 w-3.5 text-[#2563EB]" />
                    <span>Help ({SUPPORT_EMAIL})</span>
                  </a>
                </div>

                <div className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FEF2F2] text-[#DC2626]">
                      <LogOut aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#231E5C]">Sign out of session</p>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        Safely sign out from this browser on DormioStay.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onLogout()}
                    className="inline-flex min-h-[42px] w-full shrink-0 items-center justify-center rounded-xl border border-[#FECACA] bg-white px-4 text-xs font-semibold text-[#DC2626] transition-colors hover:bg-[#FEF2F2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC2626] sm:w-auto"
                  >
                    Sign out
                  </button>
                </div>
              </div>
            </section>
          </div>

          {/* Right Rail (sticky on desktop) */}
          <div className="space-y-5 lg:sticky lg:top-[calc(var(--nav-offset)+16px)]">
            {/* 1. Profile Readiness Ring Card */}
            <section
              aria-labelledby="profile-readiness-heading"
              className={cn(
                'rounded-2xl border p-4 sm:p-5',
                CARD_SHADOW,
                completionPct === 100
                  ? 'border-[#6EE7B7] bg-[radial-gradient(circle_at_50%_18%,rgba(16,185,129,0.16)_0%,rgba(236,253,245,0.55)_42%,#FFFFFF_78%)]'
                  : 'border-[#EAE7F2] bg-white',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <h2
                  id="profile-readiness-heading"
                  className="font-heading text-base! font-semibold! leading-6! text-[#231E5C]"
                >
                  Profile readiness
                </h2>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums',
                    completionPct === 100
                      ? 'bg-[#DCFCE7] text-[#047857]'
                      : 'bg-[#EFEBFD] text-[#5B3FF6]',
                  )}
                >
                  {completedCount}/{readinessSteps.length}
                </span>
              </div>

              <div className="my-4 flex flex-col items-center">
                <div className="relative flex h-28 w-28 items-center justify-center">
                  <svg className="h-28 w-28 -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
                    <circle
                      cx="50"
                      cy="50"
                      r={ringRadius}
                      fill="none"
                      stroke="#EDEAF6"
                      strokeWidth="9"
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r={ringRadius}
                      fill="none"
                      stroke={completionPct === 100 ? '#10B981' : '#5B3FF6'}
                      strokeWidth="9"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                      className="transition-all duration-500 ease-out"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-2xl font-bold tabular-nums text-[#231E5C]">
                      {completionPct}%
                    </span>
                    <span className="text-[10.5px] font-medium text-[#64748B]">complete</span>
                  </div>
                </div>
              </div>

              <ul className="space-y-1.5">
                {readinessSteps.map((step) => (
                  <li key={step.id}>
                    <button
                      type="button"
                      onClick={() => focusTarget(step.targetId)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors hover:bg-[#F7F6FB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={cn(
                            'inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full',
                            step.done ? 'bg-[#10B981] text-white' : 'border-2 border-[#CBD5E1]',
                          )}
                        >
                          {step.done && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                        </span>
                        <span
                          className={cn(
                            'truncate font-medium',
                            step.done ? 'text-[#231E5C]' : 'text-[#64748B]',
                          )}
                        >
                          {step.label}
                        </span>
                      </span>
                      <span
                        className={cn(
                          'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold',
                          step.done ? 'bg-[#DCFCE7] text-[#047857]' : 'bg-[#F1F5F9] text-[#64748B]',
                        )}
                      >
                        {step.done ? 'Done' : 'Add'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            {/* 2. Search with the saved preferences (rich gradient CTA) */}
            <section
              aria-labelledby="matching-stays-heading"
              className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#231E5C] via-[#3B2FA3] to-[#5B3FF6] p-5 text-white shadow-[0_18px_36px_-18px_rgba(35,30,92,0.55)]"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/15 blur-xl"
              />
              <div className="relative flex items-start gap-3">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 text-[#E9D5FF] backdrop-blur-sm">
                  <Sparkles aria-hidden="true" className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <h2
                    id="matching-stays-heading"
                    className="font-heading text-base! font-semibold! leading-snug! text-white!"
                  >
                    Find stays matching you
                  </h2>
                  <p className="mt-1 break-words text-xs leading-relaxed text-white/85">
                    {savedPreferences ||
                      'Browse verified PGs, hostels, and co-living spaces across Sikkim.'}
                  </p>
                </div>
              </div>
              <Link
                to={savedSearchHref}
                className="group relative mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-white px-4 text-[13px] font-bold text-[#231E5C] shadow-xs transition-all hover:-translate-y-0.5 hover:bg-[#F5F3FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#3B2FA3]"
              >
                <span>Browse matching stays</span>
                <ArrowRight
                  aria-hidden="true"
                  className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                />
              </Link>
            </section>

            {/* 3. Good to know card */}
            <section
              aria-labelledby="student-good-to-know-heading"
              className={cn('rounded-2xl border border-[#EAE7F2] bg-white p-4 sm:p-5', CARD_SHADOW)}
            >
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FEF3C7] text-[#D97706]">
                  <Lightbulb aria-hidden="true" className="h-4 w-4" />
                </span>
                <h2
                  id="student-good-to-know-heading"
                  className="font-heading text-base! font-semibold! text-[#231E5C]"
                >
                  Good to know
                </h2>
              </div>

              <ul className="mt-3.5 space-y-3 text-xs text-[#475569]">
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EFEBFD] text-[#5B3FF6]">
                    <Mail aria-hidden="true" className="h-3.5 w-3.5" />
                  </span>
                  <p className="max-w-none leading-relaxed">
                    <strong className="font-semibold text-[#231E5C]">Verified email:</strong> Needed
                    before sending visit requests to property owners.
                  </p>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#ECFDF5] text-[#059669]">
                    <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
                  </span>
                  <p className="max-w-none leading-relaxed">
                    <strong className="font-semibold text-[#231E5C]">Privacy first:</strong> Your
                    phone number stays private; accepting a visit shares only the owner’s number.
                  </p>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EFF6FF] text-[#2563EB]">
                    <KeyRound aria-hidden="true" className="h-3.5 w-3.5" />
                  </span>
                  <p className="max-w-none leading-relaxed">
                    <strong className="font-semibold text-[#231E5C]">Password resets:</strong> Sent
                    exclusively to your verified login email.
                  </p>
                </li>
              </ul>

              <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[#EFECF6] pt-3 text-xs font-semibold">
                <Link
                  to={LEGAL_DOCUMENTS.privacy.path}
                  className="inline-flex items-center gap-1 text-[#5B3FF6] hover:underline"
                >
                  <span>Privacy Policy</span>
                  <ArrowRight aria-hidden="true" className="h-3 w-3" />
                </Link>
                <Link
                  to={LEGAL_DOCUMENTS.contact.path}
                  className="inline-flex items-center gap-1 text-[#475569] hover:text-[#231E5C] hover:underline"
                >
                  <span>Contact us</span>
                  <ArrowRight aria-hidden="true" className="h-3 w-3" />
                </Link>
              </div>
            </section>
          </div>
        </div>
      </div>
    </section>
  );
}
