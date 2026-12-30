import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Flag, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../../lib/api-client';
import type { UserResponse } from '../../lib/auth-api';
import { useOptionalAuth } from '../../lib/auth-store';
import {
  createReport,
  REPORT_DETAILS_MAX,
  REPORT_DETAILS_MIN,
  REPORT_REASON_LABELS,
  REPORT_REASONS,
  type ReportReason,
} from '../../lib/reports-api';
import { useMediaQuery } from '../../lib/use-media-query';
import { cn } from '../../lib/utils';
import { AuthGateModal } from '../property/AuthGateModal';
import { Button } from '../ui/button';
import { ErrorState } from '../ui/error-state';
import { Select } from '../ui/select';
import { Skeleton } from '../ui/skeleton';
import { Textarea } from '../ui/textarea';

/** A listing by its id, a review by its id, or the other person in one of the caller's visits. */
export type ReportTarget = {
  label: string;
  returnTo: string;
  /** The account that opened the dialog, if known. The form never carries over to another. */
  openedBy: string | null;
} & (
  | { kind: 'listing'; propertyId: string }
  | { kind: 'user'; visitId: string }
  | { kind: 'review'; reviewId: string }
);

type FrameProps = { target: ReportTarget; onClose: () => void };

function ReportFrame({
  target,
  onClose,
  footer,
  children,
}: FrameProps & { footer?: ReactNode; children: ReactNode }) {
  const isDesktop = useMediaQuery('(min-width: 768px)');
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#0F172A]/45 backdrop-blur-[2px]" />
        <Dialog.Content
          className={cn(
            'fixed z-50 flex max-h-[90dvh] w-full flex-col overflow-hidden border border-[#EAE7F2] bg-white shadow-[0_24px_64px_-16px_rgba(35,30,92,0.32)] focus:outline-none',
            isDesktop
              ? 'top-1/2 left-1/2 max-w-[500px] -translate-x-1/2 -translate-y-1/2 rounded-3xl'
              : 'right-0 bottom-0 left-0 rounded-t-3xl border-b-0',
          )}
        >
          {!isDesktop && (
            <div className="flex justify-center pt-2.5 pb-1" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-[#CBD5E1]" />
            </div>
          )}
          <header className="flex items-start gap-3 border-b border-[#F1EEF8] px-5 py-4 sm:px-6">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FFF1F2] text-[#E11D48] ring-1 ring-inset ring-[#FECDD3]">
              <Flag className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 pr-2">
              <Dialog.Title className="font-heading text-[18px]! font-bold! leading-snug! text-[#231E5C]">
                {target.kind === 'listing'
                  ? 'Report this listing'
                  : target.kind === 'review'
                    ? 'Report this review'
                    : 'Report this user'}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 truncate text-xs font-medium text-[#64748B]">
                {target.label}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close dialog"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#EAE7F2] bg-white text-[#64748B] transition hover:border-[#CBD5E1] hover:bg-[#F7F6FB] hover:text-[#231E5C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E11D48]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </header>
          <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
          <footer className="flex items-center justify-end gap-2.5 border-t border-[#F1EEF8] bg-[#FCFBFD] px-5 py-3.5 pb-[max(14px,env(safe-area-inset-bottom))] sm:px-6">
            {footer ?? (
              <Button
                variant="secondary"
                className="min-h-[42px] rounded-xl border-[#DCD8EB] bg-white px-5 text-xs font-semibold text-[#231E5C] hover:bg-[#F7F6FB]"
                onClick={onClose}
              >
                Close
              </Button>
            )}
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Decides who may see the report form. Any active Tenant or Owner may, verified or not. */
export function ReportDialog(frame: FrameProps) {
  const { target, onClose } = frame;
  const auth = useOptionalAuth();
  const status = auth?.status;
  const user = auth?.user ?? null;
  // The form and its input stay while the same session is being re-checked.
  const [held, setHeld] = useState<UserResponse | null>(user);
  const settled = status !== undefined && status !== 'loading';
  if (settled && held !== user) setHeld(user);
  const reporter = settled ? user : held;

  const otherAccount =
    settled && user !== null && target.openedBy !== null && target.openedBy !== user.id;
  useEffect(() => {
    if (otherAccount) onClose();
  }, [otherAccount, onClose]);
  if (otherAccount) return null;

  if (!auth || auth.authDisabled)
    return (
      <ReportFrame {...frame}>
        <p className="text-sm text-ink">
          Reporting isn’t available right now. Nothing has been sent.
        </p>
      </ReportFrame>
    );
  if (status === 'guest' || status === 'expired')
    return (
      <AuthGateModal
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        propertyName={target.label}
        description="Sign in or create a free account to send a report. You’ll come back here afterwards; nothing is sent until you submit it."
        returnTo={target.returnTo}
      />
    );
  if (status === 'error')
    return (
      <ReportFrame {...frame}>
        <ErrorState
          title="We couldn’t check your session"
          description="Nothing has been sent. Check your connection and try again."
          onRetry={() => void auth.refreshSession()}
        />
      </ReportFrame>
    );
  if (!reporter)
    return (
      <ReportFrame {...frame}>
        <Skeleton label="Checking your session" className="h-40 w-full rounded-xl" />
      </ReportFrame>
    );
  if (reporter.role === 'admin')
    return (
      <ReportFrame {...frame}>
        <p className="text-sm text-ink">
          Admins don’t send reports. Use the moderation pages to act on a listing or an account.
        </p>
      </ReportFrame>
    );
  return <ReportForm key={reporter.id} {...frame} reporter={reporter} ready={settled} />;
}

function describeFailure(error: unknown): string {
  if (!(error instanceof ApiError))
    return 'We couldn’t confirm that your report was sent. Check your connection and try again.';
  if (error.status === 429) {
    const seconds = Number(error.retryAfter);
    const hours = seconds > 0 ? Math.ceil(seconds / 3600) : null;
    return `You’ve reached today’s report limit. ${
      hours ? `Try again in about ${hours} hour${hours === 1 ? '' : 's'}.` : 'Try again later.'
    } Your text is kept here until you close this window.`;
  }
  if (error.code === 'PROPERTY_NOT_FOUND')
    return 'This listing isn’t available any more, so it can’t be reported.';
  if (error.code === 'VISIT_NOT_FOUND')
    return 'This visit isn’t available any more, so the report can’t be sent.';
  return error.message;
}

function ReportForm({
  target,
  onClose,
  reporter,
  ready,
}: FrameProps & { reporter: UserResponse; ready: boolean }) {
  const queryClient = useQueryClient();
  const formId = useId();
  const [reason, setReason] = useState<ReportReason | ''>('');
  const [details, setDetails] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const reportsPath = reporter.role === 'owner' ? '/owner/reports' : '/tenant/reports';

  const send = useMutation({
    mutationFn: createReport,
    retry: false,
    networkMode: 'always',
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reports', reporter.id] }),
  });
  const failure = send.error;
  const fields = failure instanceof ApiError ? failure.fields : undefined;
  const alreadyOpen = failure instanceof ApiError && failure.code === 'REPORT_ALREADY_OPEN';
  const text = details.trim();
  const reasonError = reason === '' ? 'Choose a reason.' : undefined;
  const detailsError =
    text.length < REPORT_DETAILS_MIN || text.length > REPORT_DETAILS_MAX
      ? `Describe what happened in ${REPORT_DETAILS_MIN}–${REPORT_DETAILS_MAX.toLocaleString('en-IN')} characters.`
      : undefined;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setShowErrors(true);
    if (!ready || send.isPending || reason === '' || detailsError) return;
    send.mutate({
      reason,
      details: text,
      ...(target.kind === 'listing'
        ? { target_type: 'listing', property_id: target.propertyId }
        : target.kind === 'review'
          ? { target_type: 'review', review_id: target.reviewId }
          : { target_type: 'user', visit_id: target.visitId }),
    });
  };

  const reportsLink = (
    <Link
      to={reportsPath}
      onClick={onClose}
      className="inline-flex min-h-12 items-center justify-center rounded-full bg-primary-600 px-6 text-sm font-semibold text-white hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary-600/40"
    >
      View my reports
    </Link>
  );
  if (send.isSuccess || alreadyOpen)
    return (
      <ReportFrame
        target={target}
        onClose={onClose}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            {reportsLink}
          </>
        }
      >
        <div
          role="status"
          className="space-y-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] p-4 text-sm text-[#065F46]"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[#059669]" />
            <div className="space-y-1">
              <h3 className="font-heading text-base font-semibold text-[#064E3B]">
                {alreadyOpen
                  ? 'You already have an open report about this'
                  : 'Your report was sent'}
              </h3>
              <p className="text-xs leading-relaxed text-[#047857]">
                {alreadyOpen
                  ? 'Our Trust & Safety team is reviewing your existing report. You may submit a new one once it is resolved.'
                  : 'Our Trust & Safety team will review your submission and notify you once resolved. Your identity is kept confidential from the other party.'}
              </p>
            </div>
          </div>
        </div>
      </ReportFrame>
    );

  const shownReasonError = (showErrors ? reasonError : undefined) ?? fields?.reason;
  const shownDetailsError = (showErrors ? detailsError : undefined) ?? fields?.details;
  return (
    <ReportFrame
      target={target}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="secondary"
            className="min-h-[42px] rounded-xl border-[#DCD8EB] bg-white px-5 text-xs font-semibold text-[#231E5C] hover:bg-[#F7F6FB]"
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            loading={send.isPending}
            disabled={!ready}
            className="min-h-[42px] rounded-xl bg-[#E11D48] px-5 text-xs font-semibold text-white shadow-[0_8px_20px_-8px_rgba(225,29,72,0.6)] hover:bg-[#BE123C] focus-visible:ring-[#E11D48]/35"
          >
            Send report
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-2xl border border-[#E2DCFB] bg-[#F4F2FE] px-3.5 py-2.5 text-xs text-[#4338CA]">
          <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#5B3FF6]" />
          <p className="max-w-none leading-relaxed">
            Your report is strictly confidential. Only the DormioStay Trust &amp; Safety team can
            view these details, and the other party is never notified of who submitted it.
          </p>
        </div>
        {failure && (
          <p
            role="alert"
            className="rounded-2xl border border-amber-300 bg-warning-bg px-3.5 py-2.5 text-sm text-warning-text"
          >
            {describeFailure(failure)}
          </p>
        )}
        <Select
          label="What’s wrong?"
          value={reason}
          disabled={send.isPending}
          className="rounded-xl border-[#E6E2F5] bg-[#FCFBFD] text-sm font-medium text-[#231E5C] transition focus:border-[#5B3FF6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B3FF6]/15"
          onChange={(event) => setReason(event.target.value as ReportReason | '')}
          {...(shownReasonError ? { error: shownReasonError } : {})}
        >
          <option value="">Choose a reason</option>
          {REPORT_REASONS[target.kind].map((value) => (
            <option key={value} value={value}>
              {REPORT_REASON_LABELS[value]}
            </option>
          ))}
        </Select>
        <Textarea
          label="What happened?"
          rows={4}
          value={details}
          maxLength={REPORT_DETAILS_MAX}
          disabled={send.isPending}
          placeholder="Share specific details so our team can review this quickly…"
          className="rounded-xl border-[#E6E2F5] bg-[#FCFBFD] text-sm text-[#231E5C] placeholder:text-[#94A3B8] transition focus:border-[#5B3FF6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B3FF6]/15"
          onChange={(event) => setDetails(event.target.value)}
          helper="Please avoid including passwords, bank details, or government ID numbers."
          {...(shownDetailsError ? { error: shownDetailsError } : {})}
        />
        <div className="flex items-start gap-2.5 rounded-2xl border border-[#FDE68A]/90 bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#92400E]">
          <ShieldAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
          <p className="max-w-none leading-relaxed">
            In an immediate emergency, please call <strong className="font-semibold">112</strong>.
            Accounts may submit up to 10 reports per day.
          </p>
        </div>
      </form>
    </ReportFrame>
  );
}
