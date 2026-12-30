import { useRef, useLayoutEffect, useState, type FormEvent, type MouseEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Building2,
  Check,
  CircleAlert,
  Clock,
  Copy,
  FileCheck2,
  FileText,
  Lightbulb,
  Lock,
  MapPin,
  MessageSquareText,
  Phone,
  Plus,
  ShieldCheck,
  User,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { LEGAL_DOCUMENTS } from '../../../../legal-content';
import approvedHeroBg from '../../assets/owner-approved-hero-bg.webp';
import { DocumentsCard } from '../../components/owner/host-application/DocumentsCard';
import { LocalityField } from '../../components/owner/host-application/LocalityField';
import { LocationCard } from '../../components/owner/host-application/LocationCard';
import { ReadinessPanel } from '../../components/owner/host-application/ReadinessPanel';
import {
  Pill,
  RequiredLabel,
  StepCard,
  type HostTone,
} from '../../components/owner/host-application/StepCard';
import { PageHead } from '../../components/seo/PageHead';
import { Button } from '../../components/ui/button';
import { ErrorState } from '../../components/ui/error-state';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import {
  ADDRESS_MAX_LENGTH,
  useLocalityDetection,
  type LocalityChoice,
} from '../../hooks/use-locality-detection';
import { ApiError, isTransientError } from '../../lib/api-client';
import { cleanPhoneInput, contactPhoneError } from '../../lib/contact-phone';
import {
  confirmOwnerDocument,
  containsFullAadhaarNumber,
  presignOwnerDocument,
  uploadDocumentDirectToR2,
  useOwnHostApplication,
  useUpsertHostApplicationMutation,
  validateVerificationFile,
  type AllowedDocumentContentType,
  type DocumentType,
  type HostApplicationStatus,
} from '../../lib/host-application-api';
import { useAuth } from '../../lib/auth-store';
import { usePublicMasterData } from '../../lib/master-data-api';
import { useOwnerLock } from '../../lib/owner-lock';
import { getMyProfileApi } from '../../lib/profile-api';
import { useToast } from '../../lib/toast-context';
import { ownerProfileQueryKey } from '../../lib/visits-session';
import { cn } from '../../lib/utils';

const FORM_ID = 'host-application-form';

const STATUS_META: Record<
  HostApplicationStatus | 'not_started',
  { label: string; tone: HostTone; hint: string }
> = {
  not_started: {
    label: 'Not started',
    tone: 'neutral',
    hint: 'Save a draft at any time and come back to it later.',
  },
  draft: {
    label: 'Draft',
    tone: 'draft',
    hint: 'Your saved draft is private until you submit it.',
  },
  submitted: {
    label: 'Submitted for review',
    tone: 'submitted',
    hint: 'Your details are read-only while our team reviews them.',
  },
  needs_info: {
    label: 'More information requested',
    tone: 'warning',
    hint: 'Update your details or upload a replacement document, then resubmit.',
  },
  approved: {
    label: 'Approved',
    tone: 'success',
    hint: 'Your application has been verified. You can now publish listings and welcome students to Sikkim.',
  },
  rejected: {
    label: 'Rejected',
    tone: 'error',
    hint: 'Correct your details or documents, then resubmit.',
  },
};

const DECISION_PILL_CLASSES: Record<HostApplicationStatus | 'not_started', string> = {
  not_started: 'border-[#E2E8F0] bg-[#F1F5F9] text-[#475569]',
  draft: 'border-[#DDD6FE] bg-[#EFEAFE] text-[#4338CA]',
  submitted: 'border-[#C7D2FE] bg-[#EEF2FF] text-[#3730A3]',
  needs_info: 'border-[#FDE68A] bg-[#FEF3C7] text-[#92400E]',
  approved: 'border-[#A7F3D0] bg-[#DCFCE7] text-[#047857]',
  rejected: 'border-[#FECACA] bg-[#FEE2E2] text-[#991B1B]',
};

function formatIstTimestamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return (
    new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    }).format(date) + ' IST'
  );
}

function formatShortIst(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

function extractFirstName(fullName: string): string | null {
  const first = fullName.trim().split(/\s+/)[0];
  return first ? first : null;
}

export function HostApplicationPage() {
  const { user, status } = useAuth();
  if (status !== 'authenticated' || user?.role !== 'owner') return null;
  return <OwnerApplicationForm key={user.id} ownerId={user.id} verified={user.email_verified} />;
}

/** Lets an owner in as soon as an admin has approved them, without signing in again. */
function ApprovalCheck({ ownerId, onChecked }: { ownerId: string; onChecked: () => void }) {
  const queryClient = useQueryClient();
  const showToast = useToast();
  const { state } = useOwnerLock();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState('');
  if (state === 'open') return null;

  const check = async () => {
    setChecking(true);
    setResult('');
    try {
      // Updates the copy that the lock reads, so an approval opens the workspace at once.
      const { account } = await queryClient.fetchQuery({
        queryKey: ownerProfileQueryKey(ownerId),
        queryFn: ({ signal }) => getMyProfileApi(signal),
        staleTime: 0,
        retry: false,
        networkMode: 'always',
      });
      onChecked();
      if (account.owner_application_status === 'approved')
        showToast({ message: 'Your host application is approved.', tone: 'success' });
      else setResult('Not approved yet. The latest status is shown here.');
    } catch {
      setResult('We couldn’t check your status. Please try again.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-1 text-center">
      <Button
        variant="ghost"
        size="medium"
        className="w-full"
        loading={checking}
        onClick={() => void check()}
      >
        Check approval status
      </Button>
      <p role="status" className="text-xs text-muted">
        {result || 'List rooms once your application is approved.'}
      </p>
    </div>
  );
}

/** Full-width contextual hero banner — photo-backed dark scrim for Approved, tinted gradient otherwise. */
function StatusHeroBanner({
  status,
  firstName,
  workspaceOpen,
  onJumpToForm,
  onJumpToDocs,
}: {
  status: HostApplicationStatus | 'not_started';
  firstName: string | null;
  workspaceOpen: boolean;
  onJumpToForm: () => void;
  onJumpToDocs: (event: MouseEvent) => void;
}) {
  if (status === 'approved') {
    return (
      <div
        role="status"
        className="relative overflow-hidden rounded-2xl bg-[#111827] text-white shadow-[0_14px_34px_-16px_rgba(17,24,39,0.45)]"
      >
        <img
          src={approvedHeroBg}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full scale-[1.06] object-cover object-[70%_40%] sm:object-[center_45%]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-[#111827]/92 via-[#1E2235]/84 to-[#1E2235]/68 sm:bg-gradient-to-r sm:from-[#111827]/92 sm:via-[#1E2235]/78 sm:to-[#1E2235]/18"
        />

        <div className="relative z-10 p-5 sm:p-7">
          <div className="flex flex-col gap-3.5 sm:flex-row sm:items-start sm:gap-5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#10B981] text-white ring-4 ring-[#10B981]/20 sm:mt-0.5 sm:h-12 sm:w-12 sm:ring-8">
              <Check aria-hidden="true" className="h-5 w-5 stroke-[2.5]" />
            </span>
            <div className="min-w-0 flex-1 sm:max-w-xl">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#6EE7B7]">
                Application status: Approved
              </p>
              <h2 className="mt-1 font-heading text-[1.4rem]! font-semibold! leading-tight! text-white! sm:text-[26px]!">
                {firstName ? `You’re approved to host, ${firstName}!` : 'You’re approved to host!'}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-white/90">
                Your identity and property details are verified. Add your first PG or hostel listing
                and send it for review.
              </p>
            </div>
          </div>

          {workspaceOpen && (
            <div className="mt-5 flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center">
              <Link
                to="/owner/properties/new"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full bg-[#5B3FF6] px-5 text-xs font-semibold text-white shadow-[0_8px_22px_-6px_rgba(91,63,246,0.65)] transition-all hover:-translate-y-0.5 hover:bg-[#4B28D9] sm:w-auto"
              >
                <Plus aria-hidden="true" className="h-4 w-4 shrink-0" />
                Add PG / hostel listing
              </Link>
              <Link
                to="/owner/properties"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full bg-white px-5 text-xs font-semibold text-[#1E1B4B] shadow-sm transition-all hover:-translate-y-0.5 hover:bg-[#F8FAFC] sm:w-auto"
              >
                View properties
                <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (status === 'submitted') {
    return (
      <div
        role="status"
        className="flex flex-col gap-3.5 rounded-2xl border border-[#C7D2FE] border-l-4 border-l-[#4F46E5] bg-gradient-to-r from-[#EEF2FF] via-[#F5F7FF] to-white p-4 text-[#231E5C] shadow-[0_10px_28px_-16px_rgba(79,70,229,0.22)] sm:flex-row sm:items-start sm:gap-4 sm:p-6"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#4F46E5] text-white ring-4 ring-[#4F46E5]/15 sm:mt-0.5 sm:ring-8">
          <Clock aria-hidden="true" className="h-5 w-5" />
        </span>
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#4338CA]">
            Application status: In review
          </p>
          <p className="font-heading text-lg font-semibold leading-snug text-[#231E5C]">
            Your application is with our review team
          </p>
          <p className="text-sm text-[#475569]">
            You can’t edit your details or documents until our team finishes reviewing them.
          </p>
        </div>
      </div>
    );
  }

  if (status === 'needs_info' || status === 'rejected') {
    const isRejected = status === 'rejected';
    return (
      <div
        role="status"
        className={`flex flex-col gap-4 rounded-2xl border border-l-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6 ${
          isRejected
            ? 'border-[#FECACA] border-l-[#DC2626] bg-gradient-to-r from-[#FEF2F2] via-[#FFF7F7] to-white text-[#7F1D1D] shadow-[0_10px_28px_-16px_rgba(220,38,38,0.2)]'
            : 'border-[#FDE68A] border-l-[#D97706] bg-gradient-to-r from-[#FFFBEB] via-[#FFFDF5] to-white text-[#78350F] shadow-[0_10px_28px_-16px_rgba(217,119,6,0.2)]'
        }`}
      >
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-start sm:gap-4">
          <span
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white ring-4 sm:mt-0.5 sm:ring-8 ${
              isRejected ? 'bg-[#DC2626] ring-[#DC2626]/15' : 'bg-[#D97706] ring-[#D97706]/15'
            }`}
          >
            <CircleAlert aria-hidden="true" className="h-5 w-5" />
          </span>
          <div className="min-w-0 space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em]">
              {isRejected ? 'Application not approved' : 'More information requested'}
            </p>
            <p className="font-heading text-lg font-semibold leading-snug">
              {isRejected
                ? 'Update your details or documents to reapply'
                : 'Your application needs a few updates before approval'}
            </p>
            <p className="text-sm opacity-90">
              Review the feedback below, update the highlighted details or documents, and resubmit.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="small"
          className="min-h-[44px] w-full shrink-0 justify-center rounded-xl bg-white sm:w-auto"
          onClick={onJumpToForm}
        >
          Update &amp; resubmit
        </Button>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="flex flex-col gap-4 rounded-2xl border border-[#DDD6FE] border-l-4 border-l-[#5B3FF6] bg-gradient-to-r from-[#F5F3FF] via-[#FAF9FF] to-white p-5 shadow-[0_10px_28px_-16px_rgba(91,63,246,0.18)] sm:flex-row sm:items-center sm:justify-between sm:p-6"
    >
      <div className="flex flex-col gap-3.5 sm:flex-row sm:items-start sm:gap-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#5B3FF6] text-white ring-4 ring-[#5B3FF6]/15 sm:mt-0.5 sm:ring-8">
          <FileCheck2 aria-hidden="true" className="h-5 w-5" />
        </span>
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#5B3FF6]">
            {status === 'draft' ? 'Draft saved' : 'Step-by-step verification'}
          </p>
          <p className="font-heading text-lg font-semibold leading-snug text-[#231E5C]">
            Complete your host verification
          </p>
          <p className="text-sm text-[#475569]">
            Add your contact details and at least one verification document to submit for review.
          </p>
        </div>
      </div>
      <a
        href="#host-documents"
        onClick={onJumpToDocs}
        className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#DDD6FE] bg-white px-4 text-xs font-semibold text-[#231E5C] transition-colors hover:bg-[#F5F3FF] sm:w-auto"
      >
        Jump to documents
        <ArrowDown aria-hidden="true" className="h-3.5 w-3.5 text-[#5B3FF6]" />
      </a>
    </div>
  );
}

/** Standalone 3-step horizontal status timeline card in the left column. */
function StatusTimelineStrip({
  status,
  submittedAt,
  reviewedAt,
}: {
  status: HostApplicationStatus | 'not_started';
  submittedAt: string | null;
  reviewedAt: string | null;
}) {
  const shortSubmitted = formatShortIst(submittedAt);
  const shortReviewed = formatShortIst(reviewedAt);
  const returned = status === 'needs_info' || status === 'rejected';
  const currentStep = status === 'approved' ? 2 : status === 'submitted' ? 1 : 0;

  const thirdLabel =
    status === 'rejected' ? 'Rejected' : status === 'needs_info' ? 'Needs info' : 'Approved';
  const thirdSub =
    status === 'approved'
      ? (shortReviewed ?? 'Completed')
      : returned
        ? (shortReviewed ?? 'Action needed')
        : 'Pending review';

  const steps = [
    {
      label: 'Draft',
      sub: status === 'not_started' ? 'In progress' : 'Completed',
      done: status !== 'not_started',
      dotClass: 'bg-[#4F46E5] text-white',
      labelClass: 'text-[#1E1B4B]',
    },
    {
      label: 'Submitted',
      sub:
        shortSubmitted ??
        (status === 'submitted' || status === 'approved' ? 'Submitted' : 'Not yet submitted'),
      done: status === 'submitted' || status === 'approved' || returned,
      dotClass:
        status === 'submitted' || status === 'approved' || returned
          ? 'bg-[#F59E0B] text-white'
          : 'bg-[#E2E8F0] text-[#64748B]',
      labelClass:
        status === 'submitted' || status === 'approved' || returned
          ? 'text-[#1E1B4B]'
          : 'text-[#64748B]',
    },
    {
      label: thirdLabel,
      sub: thirdSub,
      done: status === 'approved',
      dotClass:
        status === 'approved'
          ? 'bg-[#10B981] text-white'
          : status === 'rejected'
            ? 'bg-[#DC2626] text-white'
            : status === 'needs_info'
              ? 'bg-[#D97706] text-white'
              : 'bg-[#E2E8F0] text-[#64748B]',
      labelClass:
        status === 'approved'
          ? 'text-[#047857]'
          : status === 'rejected'
            ? 'text-[#991B1B]'
            : status === 'needs_info'
              ? 'text-[#92400E]'
              : 'text-[#64748B]',
    },
  ];

  return (
    <section
      aria-label="Application progress"
      className="rounded-2xl border border-[#EAE7F2] bg-white p-4 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_32px_-18px_rgba(35,30,92,0.12)] sm:px-5 sm:py-4 lg:px-4 xl:px-6"
    >
      <ol
        aria-label="Application status tracker"
        className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2"
      >
        {steps.map((step, index) => {
          const active = index === currentStep;
          const reached = index < currentStep || status === 'approved';
          return (
            <li
              key={step.label}
              aria-current={active ? 'step' : undefined}
              className={cn(
                'relative flex min-w-0 items-center gap-2.5',
                index < steps.length - 1 && 'sm:flex-1',
              )}
            >
              {index < steps.length - 1 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute left-[13px] top-7 bottom-[-12px] w-0.5 sm:hidden',
                    reached ? 'bg-[#A7F3D0]' : 'bg-[#E2E0EC]',
                  )}
                />
              )}
              <div className="flex shrink-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn(
                    'relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                    step.dotClass,
                    active && returned && 'ring-4 ring-[#F59E0B]/20',
                  )}
                >
                  {step.done ? (
                    <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                  ) : (
                    <span className="h-2 w-2 rounded-full bg-current" />
                  )}
                </span>
                <div className="leading-tight">
                  <p className={cn('text-xs font-bold', step.labelClass)}>{step.label}</p>
                  <p className="mt-0.5 whitespace-nowrap text-[10.5px] tabular-nums text-[#64748B] xl:text-[11px]">
                    {step.sub}
                  </p>
                </div>
              </div>
              {index < steps.length - 1 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'hidden h-px flex-1 sm:mx-1.5 sm:block xl:mx-2.5',
                    reached ? 'bg-[#CBD5E1]' : 'bg-[#E5E7EB]',
                  )}
                />
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Top-of-column Reviewer feedback & decision history card. */
function ReviewerFeedbackCard({
  feedback,
  submittedAt,
  reviewedAt,
  status,
}: {
  feedback: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  status: HostApplicationStatus | 'not_started';
}) {
  const [timelineOpen, setTimelineOpen] = useState(false);
  if (!feedback && !reviewedAt) return null;

  const formattedSubmitted = formatIstTimestamp(submittedAt);
  const formattedReviewed = formatIstTimestamp(reviewedAt);
  const statusLabel = STATUS_META[status]?.label ?? status;
  const pillStyle = DECISION_PILL_CLASSES[status] ?? DECISION_PILL_CLASSES.not_started;

  return (
    <section
      aria-labelledby="reviewer-feedback-heading"
      className="rounded-2xl border border-[#EAE7F2] bg-white p-4 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_32px_-18px_rgba(35,30,92,0.12)] sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <MessageSquareText aria-hidden="true" className="h-5 w-5 shrink-0 text-[#5B3FF6]" />
          <h2
            id="reviewer-feedback-heading"
            className="font-heading text-[1.2rem]! font-semibold! leading-snug! text-[#231E5C] sm:text-xl! sm:leading-7!"
          >
            Reviewer feedback &amp; decision history
          </h2>
        </div>
        <strong
          className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${pillStyle}`}
        >
          {statusLabel}
        </strong>
      </div>

      <div className="mt-4 rounded-xl border border-[#FDE68A] border-l-4 border-l-[#F59E0B] bg-gradient-to-r from-[#FFFBEB] to-[#FFFDF5] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#231E5C] text-white">
              <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
            </span>
            <p className="text-xs font-bold text-[#231E5C]">DormioStay Review Team</p>
          </div>
          {formattedReviewed && (
            <span className="text-xs tabular-nums text-[#78350F]">{formattedReviewed}</span>
          )}
        </div>

        {feedback && (
          <p className="mt-2.5 whitespace-pre-line break-words text-sm leading-relaxed text-[#1F2937]">
            {feedback}
          </p>
        )}
      </div>

      {(formattedSubmitted || formattedReviewed) && (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setTimelineOpen((open) => !open)}
            className="inline-flex min-h-[40px] items-center gap-1 text-xs font-semibold text-[#231E5C] hover:text-[#5B3FF6]"
          >
            <span>{timelineOpen ? 'Hide timeline' : 'View timeline'}</span>
            {timelineOpen ? (
              <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
            )}
          </button>

          {timelineOpen && (
            <ul className="mt-2.5 space-y-1.5 rounded-xl border border-[#EAE7F2] bg-[#F9FAFC] px-4 py-3 text-xs text-[#475569]">
              {formattedSubmitted && (
                <li className="flex items-center justify-between gap-2">
                  <span>Application submitted</span>
                  <span className="tabular-nums font-medium text-[#231E5C]">
                    {formattedSubmitted}
                  </span>
                </li>
              )}
              {formattedReviewed && (
                <li className="flex items-center justify-between gap-2">
                  <span>Decision recorded</span>
                  <span className="tabular-nums font-medium text-[#231E5C]">
                    {formattedReviewed}
                  </span>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function OwnerApplicationForm({ ownerId, verified }: { ownerId: string; verified: boolean }) {
  const lifetime = useRef(new AbortController());
  useLayoutEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  const queryClient = useQueryClient();
  const showToast = useToast();
  const lock = useOwnerLock();
  const appQuery = useOwnHostApplication(ownerId);
  const masterData = usePublicMasterData(['locations']);
  const upsertMutation = useUpsertHostApplicationMutation(ownerId);

  const [legalNameOverride, setLegalNameOverride] = useState<string | null>(null);
  const [businessNameOverride, setBusinessNameOverride] = useState<string | null>(null);
  const [contactPhoneOverride, setContactPhoneOverride] = useState<string | null>(null);
  const [propertyAddressOverride, setPropertyAddressOverride] = useState<string | null>(null);
  // An unfinished number is pointed out on leaving the field, a missing one only on saving.
  const [phoneChecked, setPhoneChecked] = useState<'no' | 'left' | 'saved'>('no');
  const [localityOverride, setLocalityOverride] = useState<LocalityChoice | null>(null);
  const [notesOverride, setNotesOverride] = useState<string | null>(null);
  const [docType, setDocType] = useState<DocumentType>('property_proof');
  const [formError, setFormError] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [highlightedSection, setHighlightedSection] = useState<
    'host-details' | 'host-documents' | null
  >(null);

  const app = appQuery.data ?? null;
  const legalName = legalNameOverride ?? app?.legal_name ?? '';
  const businessName = businessNameOverride ?? app?.business_name ?? '';
  const contactPhone = contactPhoneOverride ?? app?.contact_phone ?? '';
  const propertyAddress = propertyAddressOverride ?? app?.property_address ?? '';
  const locality = localityOverride ?? { id: app?.city_location_id ?? '', text: null };
  const notes = notesOverride ?? app?.notes ?? '';
  const currentStatus = app?.status ?? 'not_started';
  const isLocked = !verified || currentStatus === 'submitted' || currentStatus === 'approved';
  const showStructuredSummary =
    isLocked && (currentStatus === 'approved' || currentStatus === 'submitted');
  const statusMeta = STATUS_META[currentStatus];
  const firstName = extractFirstName(legalName);

  const activeLocations = (masterData.locations.data ?? []).filter(
    (l) => l.type === 'city' || l.type === 'neighbourhood',
  );
  const detection = useLocalityDetection({
    locations: activeLocations,
    locality,
    address: propertyAddress,
    onLocality: setLocalityOverride,
    onAddress: setPropertyAddressOverride,
  });

  // The server does not count a document that the reviewer turned down.
  const documents = app?.documents ?? [];
  const hasUsableDocument = documents.some((document) => document.status !== 'rejected');
  const phoneError = contactPhoneError(contactPhone);
  const shownPhoneError =
    !isLocked &&
    (phoneChecked === 'saved' || (phoneChecked === 'left' && contactPhone.trim() !== ''))
      ? phoneError
      : null;
  const hasLiveIdNumber = [legalName, businessName, propertyAddress, notes].some(
    containsFullAadhaarNumber,
  );
  const contactReady = {
    legalName: legalName.trim().length >= 2,
    contactPhone: phoneError === null,
    propertyAddress: propertyAddress.trim().length >= 5,
  };
  // Every count and check mark on the page comes from these items.
  const contactItems = [
    { label: 'Legal full name', ready: contactReady.legalName, targetId: 'host-details' as const },
    { label: 'Contact phone', ready: contactReady.contactPhone, targetId: 'host-details' as const },
    {
      label: 'Property address',
      ready: contactReady.propertyAddress,
      targetId: 'host-details' as const,
    },
  ];
  const contactLeft = contactItems.filter((item) => !item.ready).length;
  const itemsLeft = contactLeft + (hasUsableDocument ? 0 : 1);
  const selectedLocality = activeLocations.find((location) => location.id === locality.id);

  function buildPayload(action: 'draft' | 'submit') {
    return {
      action,
      legal_name: legalName.trim(),
      business_name: businessName.trim() || null,
      contact_phone: contactPhone.trim(),
      property_address: propertyAddress.trim(),
      city_location_id: locality.id || null,
      notes: notes.trim() || null,
    };
  }

  function validateForm(action: 'draft' | 'submit'): string | null {
    if (!contactReady.legalName) return 'Enter your full legal name (at least 2 characters).';
    if (phoneError) return phoneError;
    if (!contactReady.propertyAddress) return 'Enter the property address (at least 5 characters).';
    // Only a listed locality can be stored, so typed text must not be dropped silently.
    if (!locality.id && locality.text?.trim())
      return 'Pick your locality from the list, or clear it.';
    for (const val of [legalName, businessName, propertyAddress, notes]) {
      if (containsFullAadhaarNumber(val)) {
        return 'Do not enter a full 12-digit Aadhaar number.';
      }
    }
    if (action === 'submit' && !hasUsableDocument) {
      return 'Upload at least one verification document before submitting.';
    }
    return null;
  }

  async function handleSave(action: 'draft' | 'submit', event?: FormEvent) {
    event?.preventDefault();
    // A late position must not change a form that is being saved.
    detection.cancel();
    setFormError(null);
    setPhoneChecked('saved');
    const err = validateForm(action);
    if (err) {
      setFormError(err);
      return;
    }
    try {
      await upsertMutation.mutateAsync({
        payload: buildPayload(action),
        signal: lifetime.current.signal,
      });
      showToast({
        message:
          action === 'submit'
            ? 'Host application submitted for review.'
            : 'Host application draft saved.',
        tone: 'success',
      });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Unable to save host application.');
    }
  }

  async function handleFiles(files: File[]) {
    const [file] = files;
    if (!file) return;

    setDocError(null);
    if (files.length > 1) {
      setDocError('Upload one file at a time.');
      return;
    }
    const fileErr = validateVerificationFile(file);
    if (fileErr) {
      setDocError(fileErr);
      return;
    }

    if (isLocked) {
      setDocError('Application is locked while under review or approved.');
      return;
    }

    setUploading(true);
    try {
      // Ensure a draft row exists before confirming a document
      if (!app) {
        const draftErr = validateForm('draft');
        if (draftErr) {
          setDocError(`Save your basic details first: ${draftErr}`);
          return;
        }
        await upsertMutation.mutateAsync({
          payload: buildPayload('draft'),
          signal: lifetime.current.signal,
        });
      }

      const presign = await presignOwnerDocument(
        {
          doc_type: docType,
          content_type: file.type as AllowedDocumentContentType,
          size: file.size,
        },
        lifetime.current.signal,
      );
      await uploadDocumentDirectToR2(
        presign.upload_url,
        file,
        presign.content_type,
        lifetime.current.signal,
      );
      await confirmOwnerDocument(
        {
          storage_key: presign.storage_key,
          doc_type: docType,
          upload_token: presign.upload_token,
        },
        lifetime.current.signal,
      );

      await queryClient.invalidateQueries({ queryKey: ['owner', 'host-application', ownerId] });
      showToast({ message: 'Verification document uploaded securely.', tone: 'success' });
    } catch (error) {
      if (lifetime.current.signal.aborted) return;
      setDocError(
        error instanceof ApiError && error.status === 503
          ? 'Document uploads are temporarily unavailable (503). Your form entries are still here, and any previously saved details are safe. Please try again later.'
          : error instanceof Error
            ? error.message
            : 'Document upload failed.',
      );
      void queryClient.invalidateQueries({ queryKey: ['owner', 'host-application', ownerId] });
    } finally {
      setUploading(false);
    }
  }

  if (appQuery.isPending)
    return (
      <p role="status" className="host-theme py-16 text-center text-sm text-muted">
        Loading your application…
      </p>
    );
  // A failed refresh keeps the form that is being filled in.
  if (appQuery.isError && !(appQuery.data !== undefined && isTransientError(appQuery.error)))
    return (
      <div className="host-theme host-card mx-auto max-w-xl p-6">
        <ErrorState
          title="Unable to load your application."
          description="Check your connection and try again."
          onRetry={() => void appQuery.refetch()}
        />
      </div>
    );

  const pending = upsertMutation.isPending ? upsertMutation.variables?.payload.action : undefined;
  const busy = upsertMutation.isPending || uploading;
  const returned = currentStatus === 'needs_info' || currentStatus === 'rejected';
  const submittedAt = formatIstTimestamp(app?.submitted_at);
  const reviewedAt = formatIstTimestamp(app?.reviewed_at);

  const handleSelectSection = (targetId: 'host-details' | 'host-documents') => {
    const heading = document.getElementById(targetId);
    heading?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    heading?.focus({ preventScroll: true });
    setHighlightedSection(targetId);
    window.setTimeout(() => {
      setHighlightedSection((current) => (current === targetId ? null : current));
    }, 1200);
  };

  const goToDocuments = (event: MouseEvent) => {
    event.preventDefault();
    handleSelectSection('host-documents');
  };

  const jumpToForm = () => {
    const input = document.getElementById('host-legal-name');
    input?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    input?.focus();
  };

  const handleCopyPhone = () => {
    if (!contactPhone || typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard.writeText(contactPhone).then(() => {
      setCopiedPhone(true);
      window.setTimeout(() => setCopiedPhone(false), 1800);
    });
  };

  const hasReadinessActions =
    currentStatus !== 'approved' || !isLocked || lock.state !== 'open' || Boolean(formError);

  return (
    <div className="host-theme space-y-5 lg:space-y-6">
      <PageHead
        title="Host Verification Application"
        description="Submit your owner verification details and private documents."
      />

      <div className="grid grid-cols-1 items-start gap-5 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_272px] lg:gap-5 xl:grid-cols-[minmax(0,1fr)_336px] xl:gap-7">
        {/* Left Column */}
        <div className="min-w-0 space-y-5">
          {/* Breadcrumb & Page Heading */}
          <div>
            <nav
              aria-label="Breadcrumb"
              className="mb-2 flex items-center gap-1.5 text-xs text-muted"
            >
              {lock.state === 'open' ? (
                <Link to="/owner" className="font-medium hover:text-[#231E5C] hover:underline">
                  Owner workspace
                </Link>
              ) : (
                <span className="font-medium">Owner workspace</span>
              )}
              <span aria-hidden="true">/</span>
              <span className="font-medium">Host application</span>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-[#231E5C]">Verification</span>
            </nav>

            {lock.state !== 'open' && (
              <p className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-[#ede9fe] bg-[#f4f0ff] px-3 py-1 text-xs font-semibold text-primary-900">
                <Lock aria-hidden="true" className="h-3.5 w-3.5" />
                Owner onboarding · Verification required
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-heading text-[28px]! font-semibold! leading-9! text-[#231E5C] lg:text-[34px]! lg:leading-[40px]!">
                Host verification application
              </h1>
              <Pill tone={statusMeta.tone} className="border-transparent">
                {currentStatus === 'approved' && (
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                )}
                {statusMeta.label}
              </Pill>
              {currentStatus === 'approved' && (
                <BadgeCheck aria-hidden="true" className="h-6 w-6 fill-[#059669] text-white" />
              )}
            </div>
            <p className="mt-1.5 text-sm text-[#475569]">{statusMeta.hint}</p>
          </div>

          {!verified && (
            <p role="status" className="host-tone-warning rounded-xl border p-4 text-sm">
              Verify your email before editing your application or uploading documents.
            </p>
          )}

          {/* 1. Hero Banner */}
          <StatusHeroBanner
            status={currentStatus}
            firstName={firstName}
            workspaceOpen={lock.state === 'open'}
            onJumpToForm={jumpToForm}
            onJumpToDocs={goToDocuments}
          />

          {/* 2. Standalone 3-Step Horizontal Status Timeline */}
          <StatusTimelineStrip
            status={currentStatus}
            submittedAt={app?.submitted_at ?? null}
            reviewedAt={app?.reviewed_at ?? null}
          />

          {/* 3. Reviewer feedback & decision history */}
          <ReviewerFeedbackCard
            feedback={app?.review_notes ?? null}
            submittedAt={app?.submitted_at ?? null}
            reviewedAt={app?.reviewed_at ?? null}
            status={currentStatus}
          />

          {/* 4. Host and property details */}
          {showStructuredSummary ? (
            <section
              aria-labelledby="host-details"
              className={cn(
                'rounded-2xl border bg-white p-4 transition-all duration-300 sm:p-6 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_32px_-18px_rgba(35,30,92,0.12)]',
                highlightedSection === 'host-details'
                  ? 'border-[#5B3FF6] ring-4 ring-[#5B3FF6]/15'
                  : 'border-[#EAE7F2]',
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="host-details"
                  tabIndex={-1}
                  className="scroll-mt-[calc(var(--nav-offset)+68px)] font-heading text-[1.2rem]! font-semibold! leading-snug! text-[#231E5C] focus:outline-none sm:text-xl! sm:leading-7! lg:scroll-mt-[calc(var(--nav-offset)+16px)]"
                >
                  Host and property details
                </h2>
                <Pill tone="success" className="shrink-0 whitespace-nowrap border-transparent">
                  <Lock aria-hidden="true" className="h-3.5 w-3.5" />
                  {currentStatus === 'approved' ? 'Verified and locked' : 'Locked in review'}
                </Pill>
              </div>

              <div className="mt-3.5 flex items-start gap-2.5 rounded-xl border border-[#E2DCFB] bg-[#F3F1FE] px-3.5 py-2.5 text-xs font-medium text-[#4338CA]">
                <ShieldCheck
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#5B3FF6]"
                />
                <p className="max-w-none leading-relaxed">
                  Verified details are protected to ensure student trust. Never enter full
                  government ID numbers here.
                </p>
              </div>

              {/* 2×3 inset tile grid */}
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {/* Row 1 */}
                <div className="rounded-xl border border-[#E6E4F0] bg-[#F9FAFC] px-4 py-3 transition hover:border-[#C7D2FE] hover:bg-white">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-medium text-[#64748B]">Legal full name</p>
                    <User aria-hidden="true" className="h-3.5 w-3.5 text-[#94A3B8]" />
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[#1E1B4B]">{legalName}</p>
                </div>

                <div className="rounded-xl border border-[#E6E4F0] bg-[#F9FAFC] px-4 py-3 transition hover:border-[#C7D2FE] hover:bg-white">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-medium text-[#64748B]">Contact phone</p>
                    <div className="flex items-center gap-1.5">
                      {currentStatus === 'approved' && (
                        <span
                          aria-hidden="true"
                          className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#10B981] text-white"
                        >
                          <Check className="h-2.5 w-2.5 stroke-[3]" />
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={handleCopyPhone}
                        aria-label={copiedPhone ? 'Phone number copied' : 'Copy contact phone'}
                        title={copiedPhone ? 'Copied!' : 'Copy phone'}
                        className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-[#E2E8F0] bg-white text-[#64748B] transition-colors hover:border-[#C7D2FE] hover:text-[#231E5C]"
                      >
                        {copiedPhone ? (
                          <Check aria-hidden="true" className="h-3 w-3 text-[#059669]" />
                        ) : (
                          <Copy aria-hidden="true" className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold tabular-nums text-[#1E1B4B]">
                    <Phone aria-hidden="true" className="h-3.5 w-3.5 text-[#5B3FF6]" />
                    {contactPhone}
                  </p>
                </div>

                {/* Row 2 */}
                <div className="rounded-xl border border-[#E6E4F0] bg-[#F9FAFC] px-4 py-3 transition hover:border-[#C7D2FE] hover:bg-white">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-medium text-[#64748B]">Locality / city</p>
                    <MapPin aria-hidden="true" className="h-3.5 w-3.5 text-[#94A3B8]" />
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[#1E1B4B]">
                    {selectedLocality?.name ?? 'Not specified'}
                  </p>
                </div>

                <div className="rounded-xl border border-[#E6E4F0] bg-[#F9FAFC] px-4 py-3 transition hover:border-[#C7D2FE] hover:bg-white">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-medium text-[#64748B]">Property address</p>
                    <MapPin aria-hidden="true" className="h-3.5 w-3.5 text-[#94A3B8]" />
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[#1E1B4B]">{propertyAddress}</p>
                </div>

                {/* Row 3 */}
                <div className="rounded-xl border border-[#E6E4F0] bg-[#F9FAFC] px-4 py-3 transition hover:border-[#C7D2FE] hover:bg-white">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-medium text-[#64748B]">PG / hostel name</p>
                    <Building2 aria-hidden="true" className="h-3.5 w-3.5 text-[#94A3B8]" />
                  </div>
                  <p
                    className={cn(
                      'mt-1 text-sm font-semibold',
                      businessName ? 'text-[#1E1B4B]' : 'text-[#64748B]',
                    )}
                  >
                    {businessName || 'Add when listing'}
                  </p>
                </div>

                <div className="rounded-xl border border-[#E6E4F0] bg-[#F9FAFC] px-4 py-3 transition hover:border-[#C7D2FE] hover:bg-white">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-medium text-[#64748B]">Additional notes</p>
                    <FileText aria-hidden="true" className="h-3.5 w-3.5 text-[#94A3B8]" />
                  </div>
                  <p
                    className={cn(
                      'mt-1 text-sm',
                      notes ? 'font-medium text-[#1E1B4B]' : 'font-semibold text-[#64748B]',
                    )}
                  >
                    {notes || 'None provided'}
                  </p>
                </div>
              </div>

              {(submittedAt || reviewedAt) && (
                <p className="mt-4 flex flex-col gap-0.5 text-xs tabular-nums text-[#64748B] xl:flex-row xl:items-center xl:gap-2">
                  {submittedAt && <span>Submitted {submittedAt}</span>}
                  {submittedAt && reviewedAt && (
                    <span aria-hidden="true" className="hidden xl:inline">
                      ·
                    </span>
                  )}
                  {reviewedAt && (
                    <span>
                      {currentStatus === 'approved' ? 'Approved' : 'Reviewed'} {reviewedAt}
                    </span>
                  )}
                </p>
              )}
            </section>
          ) : (
            <StepCard
              number="01"
              id="host-details"
              icon={<Building2 aria-hidden="true" className="h-4 w-4 text-[#5B3FF6]" />}
              title="Host & property details"
              description="Tell us who you are and where the property is. Fields marked * are required."
              complete={contactLeft === 0}
              highlighted={highlightedSection === 'host-details'}
              progress={contactLeft === 0 ? 'Complete' : `${contactLeft} required left`}
            >
              <form
                id={FORM_ID}
                onSubmit={(e) => void handleSave('submit', e)}
                className="space-y-4"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    id="host-legal-name"
                    label={<RequiredLabel>Legal full name</RequiredLabel>}
                    aria-required="true"
                    maxLength={120}
                    value={legalName}
                    disabled={isLocked}
                    onChange={(e) => setLegalNameOverride(e.target.value)}
                    placeholder="e.g. Karma Bhutia"
                  />
                  <Input
                    id="host-business-name"
                    label="PG / Hostel name (optional)"
                    maxLength={160}
                    value={businessName}
                    disabled={isLocked}
                    onChange={(e) => setBusinessNameOverride(e.target.value)}
                    placeholder="e.g. Sikkim Student Stay"
                  />
                </div>

                <div className="grid items-start gap-4 sm:grid-cols-2">
                  <Input
                    id="host-contact-phone"
                    label={<RequiredLabel>Contact phone</RequiredLabel>}
                    aria-required="true"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    {...(shownPhoneError ? { error: shownPhoneError } : {})}
                    className="tabular-nums text-base sm:text-sm"
                    value={contactPhone}
                    disabled={isLocked}
                    onChange={(e) => {
                      const input = e.target;
                      const cleaned = cleanPhoneInput(input.value);
                      if (cleaned !== input.value) {
                        // Keeps the caret in place when a character is refused mid-number.
                        const caret = cleanPhoneInput(
                          input.value.slice(0, input.selectionStart ?? undefined),
                        ).length;
                        input.value = cleaned;
                        input.setSelectionRange(caret, caret);
                      }
                      setContactPhoneOverride(cleaned);
                    }}
                    onBlur={() => setPhoneChecked((now) => (now === 'saved' ? now : 'left'))}
                    placeholder="+91 98765 43210"
                  />
                  <LocalityField
                    locations={activeLocations}
                    listState={
                      masterData.locations.isSuccess
                        ? 'ready'
                        : masterData.locations.isError
                          ? 'failed'
                          : 'loading'
                    }
                    onRetry={() => void masterData.locations.refetch()}
                    value={locality}
                    disabled={isLocked}
                    detection={detection}
                  />
                </div>

                <div className="relative">
                  <Textarea
                    id="host-property-address"
                    label={<RequiredLabel>Property address</RequiredLabel>}
                    aria-required="true"
                    maxLength={ADDRESS_MAX_LENGTH}
                    className={
                      detection.addressFilled
                        ? 'host-flash min-h-[72px] text-base sm:text-sm'
                        : 'min-h-[72px] text-base sm:text-sm'
                    }
                    value={propertyAddress}
                    disabled={isLocked}
                    onChange={(e) => {
                      // A late answer must not replace what is being typed.
                      detection.cancel();
                      setPropertyAddressOverride(e.target.value);
                    }}
                    rows={2}
                    placeholder="Street, area, and nearby landmark"
                    helper="Never enter full ID numbers here."
                  />
                  {detection.addressFilled && !isLocked && (
                    <span className="absolute -top-1 right-0">
                      <Pill tone="draft">Auto-filled</Pill>
                    </span>
                  )}
                  <LocationCard detection={detection} disabled={isLocked} />
                </div>

                <Textarea
                  id="host-notes"
                  label="Additional notes (optional)"
                  maxLength={1000}
                  className="min-h-[72px] text-base sm:text-sm"
                  value={notes}
                  disabled={isLocked}
                  onChange={(e) => setNotesOverride(e.target.value)}
                  rows={2}
                  placeholder="Brief summary of rooms or ownership proof"
                />

                {hasLiveIdNumber && (
                  <p
                    role="alert"
                    className="host-tone-warning flex items-start gap-2 rounded-xl border px-4 py-3 text-xs font-medium"
                  >
                    <CircleAlert aria-hidden="true" className="mt-px h-4 w-4 shrink-0" />
                    <span>
                      12-digit ID numbers are not allowed in text fields. Remove any full Aadhaar
                      number before saving.
                    </span>
                  </p>
                )}
              </form>

              <a
                href="#host-documents"
                onClick={goToDocuments}
                className="mt-4 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary-700 underline-offset-4 hover:underline"
              >
                Next: Verification documents
                <ArrowDown aria-hidden="true" className="h-4 w-4" />
              </a>
            </StepCard>
          )}

          {/* 5. Verification documents */}
          <DocumentsCard
            documents={documents}
            docType={docType}
            onDocTypeChange={setDocType}
            onFiles={(files) => void handleFiles(files)}
            uploading={uploading}
            locked={isLocked}
            lockedReason={
              currentStatus === 'approved'
                ? 'Locked while approved.'
                : currentStatus === 'submitted'
                  ? 'Locked while under review.'
                  : 'Verify your email to manage documents.'
            }
            highlighted={highlightedSection === 'host-documents'}
            error={docError}
          />
        </div>

        {/* Right Sticky Column */}
        <div className="space-y-5 lg:sticky lg:top-[calc(var(--nav-offset)+16px)]">
          <ReadinessPanel
            status={currentStatus}
            items={[
              ...contactItems,
              {
                label: 'Verification document',
                ready: hasUsableDocument,
                targetId: 'host-documents' as const,
              },
            ]}
            locality={
              selectedLocality
                ? { name: selectedLocality.name, fromDevice: detection.localityFilled }
                : null
            }
            onSelectSection={handleSelectSection}
          >
            {hasReadinessActions ? (
              <>
                {formError && (
                  <p
                    role="alert"
                    className="host-tone-error rounded-md border p-3 text-sm font-medium"
                  >
                    {formError}
                  </p>
                )}
                {currentStatus !== 'approved' && (
                  <Button
                    type="submit"
                    form={FORM_ID}
                    className="host-cta w-full"
                    disabled={isLocked || busy}
                    loading={pending === 'submit'}
                  >
                    {returned ? 'Resubmit application' : 'Submit application'}
                  </Button>
                )}
                {!isLocked && itemsLeft > 0 && (
                  <p className="text-center text-xs text-muted">
                    {itemsLeft} required {itemsLeft === 1 ? 'item' : 'items'} left before you can
                    submit
                  </p>
                )}
                {!isLocked && (
                  <Button
                    variant="secondary"
                    className="w-full"
                    disabled={busy}
                    loading={pending === 'draft'}
                    onClick={() => void handleSave('draft')}
                  >
                    Save draft
                  </Button>
                )}
                <ApprovalCheck ownerId={ownerId} onChecked={() => void appQuery.refetch()} />
              </>
            ) : null}
          </ReadinessPanel>

          {/* Standalone gradient Launchpad card */}
          <section
            aria-labelledby="host-launchpad-heading"
            className="rounded-2xl bg-gradient-to-br from-[#5B3FF6] via-[#4630D8] to-[#231E5C] p-5 text-white shadow-[0_14px_30px_-14px_rgba(67,48,216,0.5)] sm:p-6"
          >
            <h2
              id="host-launchpad-heading"
              className="font-heading text-xl! font-semibold! leading-snug! text-white!"
            >
              {currentStatus === 'approved' ? 'List your first property' : 'Prepare your listing'}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-white/85">
              {currentStatus === 'approved'
                ? 'Add room types, monthly rent, photos and availability for students across Sikkim.'
                : 'Once your host application is approved, you can add room types, monthly rent, photos and availability.'}
            </p>
            <div className="mt-5 flex flex-col items-stretch gap-2.5 sm:items-start">
              {currentStatus === 'approved' && lock.state === 'open' && (
                <Link
                  to="/owner/properties/new"
                  className="group inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-white px-5 text-xs font-bold text-[#231E5C] shadow-sm transition-all hover:scale-[1.02] hover:bg-[#F5F3FF] sm:w-auto"
                >
                  <span>Create new listing</span>
                  <ArrowRight
                    aria-hidden="true"
                    className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                  />
                </Link>
              )}
              <Link
                to={LEGAL_DOCUMENTS.guidelines.path}
                className="inline-flex min-h-[36px] items-center self-center text-xs font-medium text-white/90 underline underline-offset-4 hover:text-white sm:self-start"
              >
                View listing guidelines
              </Link>
            </div>
          </section>

          {/* Compact Good to know card */}
          <section
            aria-labelledby="host-notes-heading"
            className="rounded-2xl border border-[#EAE7F2] bg-white p-4 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_32px_-18px_rgba(35,30,92,0.12)] sm:p-5"
          >
            <div className="flex items-center gap-2">
              <Lightbulb aria-hidden="true" className="h-4 w-4 text-[#231E5C]" />
              <h2
                id="host-notes-heading"
                className="font-heading text-lg! font-semibold! leading-6! text-[#231E5C]"
              >
                Good to know
              </h2>
            </div>
            <ul className="mt-3 divide-y divide-[#F1F5F9] text-xs text-[#475569]">
              <li className="py-2.5">The DormioStay team reviews applications.</li>
              <li className="py-2.5">Documents stay private.</li>
              <li className="pt-2.5">Only reviewed listings go live to students.</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
