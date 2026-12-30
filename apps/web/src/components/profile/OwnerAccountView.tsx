import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Building2,
  CalendarCheck,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileEdit,
  Info,
  KeyRound,
  Lightbulb,
  Lock,
  LogOut,
  Mail,
  Phone,
  ShieldAlert,
  ShieldCheck,
  User,
  UserCog,
} from 'lucide-react';
import { LEGAL_DOCUMENTS, SUPPORT_EMAIL } from '../../../../legal-content';
import { Button } from '../ui/button';
import { ownerDashboardScopeKey, type OwnerDashboardResponse } from '../../lib/owner-dashboard-api';
import {
  ownerAccountFormSchema,
  type OwnerAccountFormValues,
  type OwnerApplicationStatus,
  type OwnProfileAccount,
  type OwnProfileData,
  type UpdateProfilePayload,
} from '../../lib/profile-api';
import { cn } from '../../lib/utils';

const CARD_SHADOW = 'shadow-[0_1px_3px_rgba(35,30,92,0.05),0_14px_34px_-18px_rgba(35,30,92,0.16)]';

function getInitials(fullName: string, email: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
  }
  if (parts.length === 1 && parts[0]) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return (email.trim()[0] ?? 'O').toUpperCase();
}

function capitalize(value: string): string {
  return value.length > 0 ? value[0]!.toUpperCase() + value.slice(1) : value;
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

type HostCardMeta = {
  badge: string;
  rowLabel: string;
  headline: string;
  subtitle: string;
  ctaLabel: string;
  cardBorder: string;
  cardWash: string;
  pillClass: string;
  haloOuter: string;
  haloInner: string;
  iconBg: string;
  ctaClass: string;
  headerIconClass: string;
  icon: 'approved' | 'submitted' | 'needs_info' | 'rejected' | 'draft' | 'not_started';
};

function getHostMeta(status: OwnerApplicationStatus | null): HostCardMeta {
  switch (status) {
    case 'approved':
      return {
        badge: 'Approved',
        rowLabel: 'Approved',
        headline: 'Verified Host · Sikkim',
        subtitle: 'Ready to manage PG listings',
        ctaLabel: 'Manage application',
        cardBorder: 'border-[#6EE7B7]',
        cardWash:
          'bg-[radial-gradient(circle_at_50%_20%,rgba(16,185,129,0.20)_0%,rgba(236,253,245,0.60)_40%,#FFFFFF_75%)]',
        pillClass: 'bg-[#DCFCE7] text-[#047857]',
        haloOuter: 'bg-[#10B981]/12',
        haloInner: 'bg-[#10B981]/22',
        iconBg: 'bg-gradient-to-br from-[#10B981] to-[#059669]',
        ctaClass:
          'border-[#6EE7B7] bg-white text-[#047857] hover:border-[#34D399] hover:bg-[#ECFDF5] focus-visible:ring-[#10B981]',
        headerIconClass: 'text-[#059669]',
        icon: 'approved',
      };
    case 'submitted':
      return {
        badge: 'In review',
        rowLabel: 'Submitted',
        headline: 'Application in review',
        subtitle: 'Our team is checking your details',
        ctaLabel: 'Manage application',
        cardBorder: 'border-[#C7D2FE]',
        cardWash:
          'bg-[radial-gradient(circle_at_50%_18%,rgba(99,102,241,0.16)_0%,rgba(238,242,255,0.52)_40%,#FFFFFF_75%)]',
        pillClass: 'bg-[#EEF2FF] text-[#3730A3]',
        haloOuter: 'bg-[#6366F1]/10',
        haloInner: 'bg-[#6366F1]/20',
        iconBg: 'bg-gradient-to-br from-[#6366F1] to-[#4338CA]',
        ctaClass:
          'border-[#C7D2FE] bg-white text-[#3730A3] hover:bg-[#EEF2FF] focus-visible:ring-[#6366F1]',
        headerIconClass: 'text-[#4338CA]',
        icon: 'submitted',
      };
    case 'needs_info':
      return {
        badge: 'Needs info',
        rowLabel: 'Needs info',
        headline: 'Action needed',
        subtitle: 'Update your application to continue',
        ctaLabel: 'Manage application',
        cardBorder: 'border-[#FCD34D]',
        cardWash:
          'bg-[radial-gradient(circle_at_50%_18%,rgba(245,158,11,0.18)_0%,rgba(255,251,235,0.58)_40%,#FFFFFF_75%)]',
        pillClass: 'bg-[#FEF3C7] text-[#92400E]',
        haloOuter: 'bg-[#F59E0B]/12',
        haloInner: 'bg-[#F59E0B]/22',
        iconBg: 'bg-gradient-to-br from-[#F59E0B] to-[#D97706]',
        ctaClass:
          'border-[#FCD34D] bg-white text-[#92400E] hover:bg-[#FFFBEB] focus-visible:ring-[#F59E0B]',
        headerIconClass: 'text-[#D97706]',
        icon: 'needs_info',
      };
    case 'rejected':
      return {
        badge: 'Rejected',
        rowLabel: 'Rejected',
        headline: 'Application not approved',
        subtitle: 'Review feedback and resubmit when ready',
        ctaLabel: 'Manage application',
        cardBorder: 'border-[#FCA5A5]',
        cardWash:
          'bg-[radial-gradient(circle_at_50%_18%,rgba(239,68,68,0.14)_0%,rgba(254,242,242,0.55)_40%,#FFFFFF_75%)]',
        pillClass: 'bg-[#FEE2E2] text-[#991B1B]',
        haloOuter: 'bg-[#EF4444]/10',
        haloInner: 'bg-[#EF4444]/20',
        iconBg: 'bg-gradient-to-br from-[#EF4444] to-[#DC2626]',
        ctaClass:
          'border-[#FCA5A5] bg-white text-[#991B1B] hover:bg-[#FEF2F2] focus-visible:ring-[#EF4444]',
        headerIconClass: 'text-[#DC2626]',
        icon: 'rejected',
      };
    case 'draft':
      return {
        badge: 'Draft',
        rowLabel: 'Draft saved',
        headline: 'Draft saved',
        subtitle: 'Finish and submit to unlock listings',
        ctaLabel: 'Manage application',
        cardBorder: 'border-[#C4B5FD]',
        cardWash:
          'bg-[radial-gradient(circle_at_50%_18%,rgba(91,63,246,0.14)_0%,rgba(239,234,254,0.52)_40%,#FFFFFF_75%)]',
        pillClass: 'bg-[#EFEAFE] text-[#4338CA]',
        haloOuter: 'bg-[#5B3FF6]/10',
        haloInner: 'bg-[#5B3FF6]/20',
        iconBg: 'bg-gradient-to-br from-[#6D4AFF] to-[#4338CA]',
        ctaClass:
          'border-[#C4B5FD] bg-white text-[#4338CA] hover:bg-[#F5F3FF] focus-visible:ring-[#5B3FF6]',
        headerIconClass: 'text-[#5B3FF6]',
        icon: 'draft',
      };
    default:
      return {
        badge: 'Not started',
        rowLabel: 'Not started yet',
        headline: 'Not started yet',
        subtitle: 'Submit verification to list PGs',
        ctaLabel: 'Manage application',
        cardBorder: 'border-[#DFDAEE]',
        cardWash:
          'bg-[radial-gradient(circle_at_50%_18%,rgba(100,116,139,0.12)_0%,rgba(248,250,252,0.60)_40%,#FFFFFF_75%)]',
        pillClass: 'bg-[#F1F5F9] text-[#475569]',
        haloOuter: 'bg-[#64748B]/10',
        haloInner: 'bg-[#64748B]/16',
        iconBg: 'bg-gradient-to-br from-[#64748B] to-[#475569]',
        ctaClass:
          'border-[#DCD8EB] bg-white text-[#231E5C] hover:border-[#C4B5FD] hover:bg-[#FAF9FF] focus-visible:ring-[#5B3FF6]',
        headerIconClass: 'text-[#475569]',
        icon: 'not_started',
      };
  }
}

const toOwnerFormValues = (profile: OwnProfileData): OwnerAccountFormValues => ({
  fullName: profile.full_name,
  phone: profile.phone ?? '',
});

export interface OwnerAccountViewProps {
  account: OwnProfileAccount;
  profile: OwnProfileData;
  isSaving: boolean;
  saveError: string | null;
  saveSuccess: string | null;
  onLogout: () => Promise<void>;
  /** Resolves with the profile the server saved, or null when the save failed. */
  onSubmitPayload: (payload: UpdateProfilePayload) => Promise<OwnProfileData | null>;
}

export function OwnerAccountView({
  account,
  profile,
  isSaving,
  saveError,
  saveSuccess,
  onLogout,
  onSubmitPayload,
}: OwnerAccountViewProps) {
  const queryClient = useQueryClient();
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [copiedSupport, setCopiedSupport] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const timersRef = useRef<number[]>([]);

  // Read cached pending visit count only if the owner dashboard query is already in memory.
  const cachedDashboards = queryClient.getQueriesData<OwnerDashboardResponse>({
    queryKey: ownerDashboardScopeKey(account.id),
  });
  const pendingVisitsCount =
    cachedDashboards.find(([, data]) => typeof data?.pending_visit_requests_count === 'number')?.[1]
      ?.pending_visit_requests_count ?? null;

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

  const copyText = (text: string, onDone: (v: boolean) => void) => {
    if (!text || typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        onDone(true);
        schedule(() => onDone(false), 1800);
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
    formState: { dirtyFields, errors, isDirty },
  } = useForm<OwnerAccountFormValues>({
    resolver: zodResolver(ownerAccountFormSchema),
    mode: 'onTouched',
    defaultValues: toOwnerFormValues(profile),
  });

  /** The form as it was sent, while a save is in flight. */
  const sent = useRef<OwnerAccountFormValues | null>(null);

  /**
   * Takes over the server's profile, except in the fields that `keep` names. A background refresh
   * also keeps the validation messages; a save starts without any.
   */
  const merge = useCallback(
    (
      next: OwnProfileData,
      keep: (name: keyof OwnerAccountFormValues) => boolean,
      keepMessages = false,
    ) => {
      const values = toOwnerFormValues(next);
      for (const name of Object.keys(values) as (keyof OwnerAccountFormValues)[])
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

  const onSubmit = async (values: OwnerAccountFormValues) => {
    const payload: UpdateProfilePayload = {
      ...(dirtyFields.fullName && { full_name: values.fullName.trim() }),
      ...(dirtyFields.phone && { phone: values.phone.trim() || null }),
    };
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
    reset(toOwnerFormValues(profile));
  };

  const statusStyle = ACCOUNT_STATUS_STYLE[account.status] ?? ACCOUNT_STATUS_STYLE.active;
  const hostMeta = getHostMeta(account.owner_application_status);
  const displayName = profile.full_name.trim() || account.email;
  const initials = getInitials(profile.full_name, account.email);
  const isApprovedHost = account.owner_application_status === 'approved';
  const statusLabel = capitalize(account.status);
  const securityVerified = account.status === 'active' && account.email_verified;

  const renderHostEmblemIcon = () => {
    switch (hostMeta.icon) {
      case 'approved':
        return <BadgeCheck aria-hidden="true" className="h-7 w-7 fill-white text-[#059669]" />;
      case 'submitted':
        return <Clock aria-hidden="true" className="h-6 w-6 text-white" />;
      case 'needs_info':
        return <ShieldAlert aria-hidden="true" className="h-6 w-6 text-white" />;
      case 'rejected':
        return <AlertCircle aria-hidden="true" className="h-6 w-6 text-white" />;
      case 'draft':
        return <FileEdit aria-hidden="true" className="h-6 w-6 text-white" />;
      default:
        return <ShieldCheck aria-hidden="true" className="h-6 w-6 text-white" />;
    }
  };

  return (
    <section
      aria-labelledby="profile-heading"
      className="px-3.5 py-4 sm:px-6 sm:py-6 lg:px-0 lg:py-0"
    >
      <div className="space-y-5">
        {/* Page Header */}
        <div>
          <nav
            aria-label="Breadcrumb"
            className="mb-2 flex items-center gap-1.5 text-xs text-muted"
          >
            <Link to="/owner" className="font-medium hover:text-[#231E5C] hover:underline">
              Owner workspace
            </Link>
            <span aria-hidden="true">/</span>
            <span className="font-medium">Account</span>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-[#231E5C]">Settings</span>
          </nav>

          <div className="flex flex-wrap items-center gap-2.5">
            <h1
              id="profile-heading"
              className="font-heading text-[28px]! font-semibold! leading-9! text-[#231E5C] lg:text-[34px]! lg:leading-[40px]!"
            >
              Owner Account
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
            Manage your property owner contact details, review account status, and access security
            actions.
          </p>
        </div>

        {/* Deep Indigo-to-Violet Identity Hero Banner */}
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1A1648] via-[#34258F] to-[#5B3FF6] p-5 text-white shadow-[0_18px_38px_-18px_rgba(35,30,92,0.55)] sm:p-6">
          {/* Subtle top-right radial glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(196,181,253,0.32)_0%,rgba(91,63,246,0)_70%)]"
          />
          {/* Subtle geometric curve accent */}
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

          <div className="relative flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between sm:gap-5">
            <div className="flex min-w-0 flex-1 flex-col items-start gap-3.5 sm:flex-row sm:items-center sm:gap-4">
              {/* Frosted-glass dynamic initials avatar */}
              <div className="relative shrink-0">
                <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/25 bg-white/15 text-lg font-bold tracking-tight text-white shadow-inner ring-4 ring-white/10 backdrop-blur-sm sm:h-16 sm:w-16 sm:text-xl">
                  <span aria-hidden="true">{initials}</span>
                </div>
                {isApprovedHost && (
                  <span
                    title="Verified Host"
                    aria-hidden="true"
                    className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#10B981] text-white ring-2 ring-[#2A2070]"
                  >
                    <Check className="h-3 w-3 stroke-[3]" />
                  </span>
                )}
              </div>

              {/* Identity copy & badges */}
              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    'text-[11px] font-bold uppercase tracking-[0.1em]',
                    statusStyle.heroEyebrow,
                  )}
                >
                  Account status · {statusLabel}
                </p>
                <h2 className="mt-0.5 break-words font-heading text-2xl! font-semibold! leading-tight! text-white! sm:text-[28px]!">
                  {displayName}
                </h2>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="break-all text-xs font-medium text-white/85 sm:text-sm">
                    {account.email}
                  </span>
                  <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-white/15 bg-white/12 px-2.5 py-0.5 text-[11px] font-semibold text-white/95 backdrop-blur-sm">
                    Property Owner
                  </span>
                  {account.email_verified ? (
                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#6EE7B7]/35 bg-[#10B981]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#A7F3D0]">
                      <Check aria-hidden="true" className="h-3 w-3 stroke-[2.75]" />
                      Email verified
                    </span>
                  ) : (
                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#FDE68A]/40 bg-[#F59E0B]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#FDE68A]">
                      <Clock aria-hidden="true" className="h-3 w-3" />
                      Unverified
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Right workspace shortcut actions */}
            <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
              {isApprovedHost ? (
                <>
                  <Link
                    to="/owner/properties"
                    className="group inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-white px-4 text-xs font-bold text-[#1E1B4B] shadow-[0_10px_24px_-12px_rgba(15,23,42,0.55)] transition-all hover:-translate-y-0.5 hover:bg-[#F5F3FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#34258F] sm:min-h-[42px] sm:w-auto sm:text-[13px]"
                  >
                    <Building2 aria-hidden="true" className="h-4 w-4 text-[#5B3FF6]" />
                    <span>Properties</span>
                    <ArrowRight
                      aria-hidden="true"
                      className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                    />
                  </Link>
                  <Link
                    to="/owner/visits"
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/25 bg-white/12 px-4 text-xs font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#34258F] sm:min-h-[42px] sm:w-auto sm:text-[13px]"
                  >
                    <CalendarCheck aria-hidden="true" className="h-4 w-4 text-white/90" />
                    <span>Visits</span>
                    {pendingVisitsCount !== null && pendingVisitsCount > 0 && (
                      <span className="rounded-full bg-[#FDE68A] px-1.5 py-0.5 text-[10.5px] font-bold leading-none text-[#1E1B4B]">
                        {pendingVisitsCount}
                      </span>
                    )}
                  </Link>
                </>
              ) : (
                <Link
                  to="/owner/application"
                  className="group inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-white px-4 text-xs font-bold text-[#1E1B4B] shadow-[0_10px_24px_-12px_rgba(15,23,42,0.55)] transition-all hover:-translate-y-0.5 hover:bg-[#F5F3FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#34258F] sm:min-h-[42px] sm:w-auto sm:text-[13px]"
                >
                  <span>Manage application</span>
                  <ArrowRight
                    aria-hidden="true"
                    className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                  />
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* Balanced Two-Column Main Grid */}
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_272px] xl:grid-cols-[minmax(0,1fr)_336px]">
          {/* Left Column */}
          <div className="min-w-0 space-y-5">
            {/* 1. Owner contact details card */}
            <section
              aria-labelledby="owner-contact-heading"
              className={cn('rounded-2xl border border-[#E3DFEF] bg-white p-4 sm:p-6', CARD_SHADOW)}
            >
              <form
                onSubmit={(e) => void handleSubmit(onSubmit)(e)}
                className="space-y-4"
                noValidate
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EFEAFE] text-[#5B3FF6]">
                      <UserCog aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <h2
                      id="owner-contact-heading"
                      className="font-heading text-[1.2rem]! font-semibold! leading-snug! text-[#231E5C] sm:text-xl!"
                    >
                      Owner contact details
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

                {/* Soft-lavender helper strip */}
                <div className="flex items-start gap-2.5 rounded-xl border border-[#E2DCFB] bg-[#F3F1FE] px-3.5 py-2.5 text-xs font-medium text-[#4338CA]">
                  <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#5B3FF6]" />
                  <p className="max-w-none leading-relaxed">
                    These contact details appear across your owner profile. Your login email stays
                    read-only.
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

                {/* 2-column form inputs */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-0.5">
                      <label
                        htmlFor="owner-full-name"
                        className="text-[13px] font-semibold text-[#1E1B4B]"
                      >
                        Full name
                      </label>
                      <span aria-hidden="true" className="text-[13px] font-semibold text-[#DC2626]">
                        *
                      </span>
                    </div>
                    <div className="relative">
                      <User
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                      />
                      <input
                        id="owner-full-name"
                        type="text"
                        autoComplete="name"
                        required
                        aria-invalid={errors.fullName ? true : undefined}
                        aria-describedby={errors.fullName ? 'owner-full-name-error' : undefined}
                        className={cn(
                          'min-h-[44px] w-full rounded-xl border bg-white pl-10 pr-3.5 text-base text-[#1E1B4B] placeholder:text-[#76728A] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]/30 sm:text-sm',
                          errors.fullName
                            ? 'border-[#DC2626] focus-visible:border-[#DC2626]'
                            : 'border-[#DCD8EB] hover:border-[#C4B5FD] focus-visible:border-[#5B3FF6]',
                        )}
                        {...register('fullName')}
                      />
                    </div>
                    {errors.fullName?.message && (
                      <p
                        id="owner-full-name-error"
                        role="alert"
                        className="text-xs font-medium text-[#DC2626]"
                      >
                        {errors.fullName.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="owner-phone"
                      className="block text-[13px] font-semibold text-[#1E1B4B]"
                    >
                      Phone number (optional)
                    </label>
                    <div className="relative">
                      <Phone
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                      />
                      <input
                        id="owner-phone"
                        type="tel"
                        autoComplete="tel"
                        placeholder="+91 98320 12345"
                        aria-invalid={errors.phone ? true : undefined}
                        aria-describedby={errors.phone ? 'owner-phone-error' : 'owner-phone-helper'}
                        className={cn(
                          'min-h-[44px] w-full rounded-xl border bg-white pl-10 pr-3.5 text-base text-[#1E1B4B] placeholder:text-[#76728A] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]/30 sm:text-sm',
                          errors.phone
                            ? 'border-[#DC2626] focus-visible:border-[#DC2626]'
                            : 'border-[#DCD8EB] hover:border-[#C4B5FD] focus-visible:border-[#5B3FF6]',
                        )}
                        {...register('phone')}
                      />
                    </div>
                    {errors.phone?.message ? (
                      <p
                        id="owner-phone-error"
                        role="alert"
                        className="text-xs font-medium text-[#DC2626]"
                      >
                        {errors.phone.message}
                      </p>
                    ) : (
                      <p id="owner-phone-helper" className="text-[11.5px] text-[#64748B]">
                        Include country code, e.g. +91
                      </p>
                    )}
                  </div>
                </div>

                {/* Read-only Email Address */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold text-[#1E1B4B]">
                        Email address
                      </span>
                      <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-semibold text-[#64748B]">
                        Read-only
                      </span>
                    </div>
                    {account.email_verified ? (
                      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-[11px] font-semibold text-[#047857] sm:hidden">
                        <Check aria-hidden="true" className="h-3 w-3 stroke-[2.75]" />
                        Verified
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-semibold text-[#92400E] sm:hidden">
                        Unverified
                      </span>
                    )}
                  </div>
                  <div className="flex items-stretch gap-2">
                    <div className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-[#E3DFEF] bg-[#F8F7FC] px-3 py-2 sm:px-3.5">
                      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
                        <Lock aria-hidden="true" className="h-4 w-4 shrink-0 text-[#64748B]" />
                        <span
                          title={account.email}
                          className="min-w-0 truncate text-[12.5px] font-medium text-[#1E1B4B] sm:text-sm"
                        >
                          {account.email}
                        </span>
                      </div>
                      {account.email_verified ? (
                        <span className="hidden shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-[11px] font-semibold text-[#047857] sm:inline-flex">
                          <Check aria-hidden="true" className="h-3 w-3 stroke-[2.75]" />
                          Verified
                        </span>
                      ) : (
                        <span className="hidden shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-semibold text-[#92400E] sm:inline-flex">
                          Unverified
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText(account.email, setCopiedEmail)}
                      aria-label={copiedEmail ? 'Email address copied' : 'Copy email address'}
                      title={copiedEmail ? 'Copied!' : 'Copy email address'}
                      className="inline-flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center rounded-xl border border-[#E3DFEF] bg-white text-[#475569] transition-colors hover:border-[#C4B5FD] hover:text-[#231E5C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
                    >
                      {copiedEmail ? (
                        <Check aria-hidden="true" className="h-4 w-4 text-[#059669]" />
                      ) : (
                        <Copy aria-hidden="true" className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Bottom Action Bar */}
                <div className="mt-5 flex flex-col gap-3 border-t border-[#EFECF6] pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p
                    className={cn(
                      'text-xs font-medium',
                      isDirty ? 'text-[#92400E]' : saveError ? 'text-[#DC2626]' : 'text-[#64748B]',
                    )}
                  >
                    {isDirty
                      ? 'Unsaved changes'
                      : saveError
                        ? 'Could not save changes'
                        : 'No unsaved changes'}
                  </p>
                  <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="small"
                      disabled={!isDirty || isSaving}
                      onClick={handleReset}
                      className="min-h-[44px] w-full justify-center text-[#475569] hover:text-[#1E1B4B] sm:min-h-[40px] sm:w-auto"
                    >
                      Reset
                    </Button>
                    <Button
                      type="submit"
                      variant="primary"
                      loading={isSaving}
                      disabled={!isDirty || isSaving}
                      className="min-h-[44px] w-full justify-center rounded-xl bg-[#5B3FF6] px-5 hover:bg-[#4C32E0] sm:min-h-[40px] sm:w-auto"
                    >
                      Save changes
                    </Button>
                  </div>
                </div>
              </form>
            </section>

            {/* 2. Account status & security card */}
            <section
              aria-labelledby="owner-security-heading"
              className={cn('rounded-2xl border border-[#E3DFEF] bg-white p-4 sm:p-6', CARD_SHADOW)}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#DCFCE7] text-[#059669]">
                    <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <h2
                    id="owner-security-heading"
                    className="font-heading text-[1.2rem]! font-semibold! leading-snug! text-[#231E5C] sm:text-xl!"
                  >
                    Account status &amp; security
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

              {/* 3 soft-tinted elevated status tiles */}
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
                      'inline-flex h-7 w-7 items-center justify-center rounded-full text-white shadow-xs',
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
                      'inline-flex h-7 w-7 items-center justify-center rounded-full text-white shadow-xs',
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
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#5B3FF6] text-white shadow-xs">
                    <Building2 aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <p className="mt-2.5 text-[11px] font-medium text-[#64748B]">Workspace role</p>
                  <p className="mt-0.5 text-sm font-bold text-[#0F172A]">Property Owner</p>
                </div>
              </div>

              {/* Action rows */}
              <div className="mt-4 divide-y divide-[#EFECF6] border-t border-[#EFECF6]">
                <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EFEAFE] text-[#5B3FF6]">
                      <KeyRound aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#1E1B4B]">Password</p>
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

                <div className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FEF2F2] text-[#DC2626]">
                      <LogOut aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#1E1B4B]">Sign out of session</p>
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

          {/* Right Column (sticky on desktop) */}
          <div className="space-y-5 lg:sticky lg:top-[calc(var(--nav-offset)+12px)]">
            {/* 1. Host verification card */}
            <section
              aria-labelledby="owner-host-verification-heading"
              className={cn(
                'group relative overflow-hidden rounded-2xl border p-4 sm:p-5',
                CARD_SHADOW,
                hostMeta.cardBorder,
                hostMeta.cardWash,
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck
                    aria-hidden="true"
                    className={cn('h-4 w-4 shrink-0', hostMeta.headerIconClass)}
                  />
                  <h2
                    id="owner-host-verification-heading"
                    className="font-heading text-base! font-semibold! leading-6! text-[#231E5C] xl:text-lg!"
                  >
                    Host verification
                  </h2>
                </div>
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                    hostMeta.pillClass,
                  )}
                >
                  {hostMeta.badge}
                </span>
              </div>

              <div className="mt-4 flex flex-col items-center text-center">
                {isApprovedHost ? (
                  <div className="relative flex h-20 w-20 items-center justify-center">
                    {/* Soft breathing radial emerald glow backdrop */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-4 rounded-full bg-[radial-gradient(circle,rgba(16,185,129,0.28)_0%,rgba(52,211,153,0.14)_45%,rgba(16,185,129,0)_74%)] motion-safe:host-halo-breathe"
                    />
                    {/* Two staggered concentric mint ripple rings */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-full border border-[#34D399]/70 bg-[#10B981]/10 opacity-0 motion-safe:host-halo-ripple"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-full border border-[#34D399]/70 bg-[#10B981]/10 opacity-0 motion-safe:host-halo-ripple-delayed"
                    />
                    {/* Static crisp mint inner ring + stationary seal with subtle card hover scale */}
                    <div
                      className={cn(
                        'relative flex h-16 w-16 items-center justify-center rounded-full',
                        hostMeta.haloInner,
                      )}
                    >
                      <div
                        className={cn(
                          'flex h-12 w-12 items-center justify-center rounded-full shadow-md transition-transform duration-300 group-hover:scale-105',
                          hostMeta.iconBg,
                        )}
                      >
                        {renderHostEmblemIcon()}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    className={cn(
                      'flex h-20 w-20 items-center justify-center rounded-full',
                      hostMeta.haloOuter,
                    )}
                  >
                    <div
                      className={cn(
                        'flex h-16 w-16 items-center justify-center rounded-full',
                        hostMeta.haloInner,
                      )}
                    >
                      <div
                        className={cn(
                          'flex h-12 w-12 items-center justify-center rounded-full shadow-md',
                          hostMeta.iconBg,
                        )}
                      >
                        {renderHostEmblemIcon()}
                      </div>
                    </div>
                  </div>
                )}
                <p className="mt-3 font-heading text-base font-bold text-[#1E1B4B]">
                  {hostMeta.headline}
                </p>
                <p className="mt-0.5 text-xs text-[#64748B]">{hostMeta.subtitle}</p>
              </div>

              <ul className="mt-4 divide-y divide-[#E6E4F0]/80 border-t border-[#E6E4F0]/80 text-xs">
                <li className="flex min-h-[40px] items-center justify-between gap-2 py-2">
                  <span className="flex items-center gap-2 font-medium text-[#334155]">
                    {account.email_verified ? (
                      <CheckCircle2
                        aria-hidden="true"
                        className="h-3.5 w-3.5 shrink-0 text-[#059669]"
                      />
                    ) : (
                      <Clock aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                    )}
                    Email verified
                  </span>
                  <span
                    className={cn(
                      'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold',
                      account.email_verified
                        ? 'bg-[#DCFCE7] text-[#047857]'
                        : 'bg-[#FEF3C7] text-[#92400E]',
                    )}
                  >
                    {account.email_verified ? 'Done' : 'Pending'}
                  </span>
                </li>
                <li className="flex min-h-[40px] items-center justify-between gap-2 py-2">
                  <span className="flex items-center gap-2 font-medium text-[#334155]">
                    <ShieldCheck
                      aria-hidden="true"
                      className={cn(
                        'h-3.5 w-3.5 shrink-0',
                        isApprovedHost ? 'text-[#059669]' : 'text-[#64748B]',
                      )}
                    />
                    Host application
                  </span>
                  <span
                    className={cn(
                      'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold',
                      hostMeta.pillClass,
                    )}
                  >
                    {hostMeta.rowLabel}
                  </span>
                </li>
                <li className="flex min-h-[40px] items-center justify-between gap-2 py-2">
                  <span className="flex items-center gap-2 font-medium text-[#334155]">
                    <CheckCircle2
                      aria-hidden="true"
                      className={cn(
                        'h-3.5 w-3.5 shrink-0',
                        account.status === 'active' ? 'text-[#059669]' : 'text-[#DC2626]',
                      )}
                    />
                    Account access
                  </span>
                  <span
                    className={cn(
                      'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold',
                      statusStyle.pill,
                    )}
                  >
                    {statusLabel}
                  </span>
                </li>
              </ul>

              <Link
                to="/owner/application"
                className={cn(
                  'group mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border px-4 text-xs font-semibold shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2',
                  hostMeta.ctaClass,
                )}
              >
                <span>{hostMeta.ctaLabel}</span>
                <ArrowRight
                  aria-hidden="true"
                  className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                />
              </Link>
            </section>

            {/* 2. Standalone violet-to-indigo gradient support card */}
            <section
              aria-labelledby="owner-support-heading"
              className="rounded-2xl bg-gradient-to-br from-[#5B3FF6] via-[#4330C8] to-[#231E5C] p-4 text-white shadow-[0_14px_30px_-14px_rgba(67,48,216,0.5)] sm:p-5"
            >
              <h2
                id="owner-support-heading"
                className="font-heading text-lg! font-semibold! leading-6! text-white!"
              >
                Need help with your account?
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-white/85">
                Reach the DormioStay team for email changes, access help, or verification questions.
              </p>

              <div className="mt-3.5 flex items-center justify-between gap-2 rounded-xl border border-white/20 bg-white/12 px-3.5 py-2 backdrop-blur-sm">
                <span className="min-w-0 truncate text-xs font-semibold text-white">
                  {SUPPORT_EMAIL}
                </span>
                <button
                  type="button"
                  onClick={() => copyText(SUPPORT_EMAIL, setCopiedSupport)}
                  aria-label={copiedSupport ? 'Support email copied' : 'Copy support email'}
                  title={copiedSupport ? 'Copied!' : 'Copy support email'}
                  className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg text-white/85 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  {copiedSupport ? (
                    <Check aria-hidden="true" className="h-3.5 w-3.5 text-[#6EE7B7]" />
                  ) : (
                    <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="group mt-2.5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-xs font-bold text-[#1E1B4B] shadow-sm transition-all hover:bg-[#F5F3FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <span>Email support</span>
                <ArrowRight
                  aria-hidden="true"
                  className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                />
              </a>
            </section>

            {/* 3. High-contrast interactive Good to know card */}
            <section
              aria-labelledby="owner-notes-heading"
              className="rounded-2xl border border-[#DFDAEE] bg-white p-4 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_10px_26px_-18px_rgba(35,30,92,0.14)] sm:p-5"
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FEF3C7] text-[#D97706]">
                  <Lightbulb aria-hidden="true" className="h-4 w-4" />
                </span>
                <h2
                  id="owner-notes-heading"
                  className="font-heading text-lg! font-semibold! leading-6! text-[#231E5C]"
                >
                  Good to know
                </h2>
              </div>

              <ul className="mt-3 space-y-1">
                <li className="flex items-start gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-[#F7F6FC]">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EFEAFE] text-[#5B3FF6]">
                    <Mail aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#1E1B4B] sm:text-[13px]">
                      Email changes
                    </p>
                    <p className="mt-0.5 text-[13px] leading-snug text-[#475569]">
                      Login email updates require support assistance.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-[#F7F6FC]">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#DCFCE7] text-[#059669]">
                    <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#1E1B4B] sm:text-[13px]">
                      Phone privacy
                    </p>
                    <p className="mt-0.5 text-[13px] leading-snug text-[#475569]">
                      Your phone number is only shared after you accept a visit request.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-[#F7F6FC]">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E0E7FF] text-[#4338CA]">
                    <KeyRound aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#1E1B4B] sm:text-[13px]">
                      Password resets
                    </p>
                    <p className="mt-0.5 text-[13px] leading-snug text-[#475569]">
                      Reset links go straight to your verified email address.
                    </p>
                  </div>
                </li>
              </ul>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[#EFECF6] pt-2.5">
                <Link
                  to={LEGAL_DOCUMENTS.privacy.path}
                  className="group inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-[#5B3FF6] transition-colors hover:text-[#4330C8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
                >
                  <span>Privacy Policy</span>
                  <ArrowRight
                    aria-hidden="true"
                    className="h-3 w-3 transition-transform group-hover:translate-x-0.5"
                  />
                </Link>
                <Link
                  to={LEGAL_DOCUMENTS.contact.path}
                  className="group inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-[#5B3FF6] transition-colors hover:text-[#4330C8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
                >
                  <span>Contact us</span>
                  <ArrowRight
                    aria-hidden="true"
                    className="h-3 w-3 transition-transform group-hover:translate-x-0.5"
                  />
                </Link>
              </div>
            </section>
          </div>
        </div>
      </div>
    </section>
  );
}
