import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, CheckCircle2, ShieldCheck, X } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { formatVisitTime, normalizeVisitText, VISIT_SHARING_LABELS } from '../../../../visits';
import { formatAuthError, resendVerificationApi, type UserResponse } from '../../lib/auth-api';
import { useOptionalAuth } from '../../lib/auth-store';
import type { RoomConfiguration } from '../../lib/properties-api';
import { useMediaQuery } from '../../lib/use-media-query';
import { cn } from '../../lib/utils';
import { checkVisitTime, useNow, visitTextCount, visitTextError } from '../../lib/visit-form';
import { allVisitsQueryKey } from '../../lib/visits-api';
import { useVisitsSession } from '../../lib/visits-session';
import { AuthGateModal } from '../property/AuthGateModal';
import { Button } from '../ui/button';
import { ErrorState } from '../ui/error-state';
import { Select } from '../ui/select';
import { Skeleton } from '../ui/skeleton';
import { Textarea } from '../ui/textarea';
import { VisitDateTimeFields } from './VisitDateTimeFields';
import { VisitStatusBadge } from './VisitStatusBadge';

/** The stay a visit is being requested for, captured when the dialog was opened. */
export interface VisitRequestTarget {
  propertyId: string;
  propertyName: string;
  rooms: RoomConfiguration[];
  returnTo: string;
  isPreview: boolean;
  /** The account that opened the dialog, if it was known. It never carries over to another. */
  openedBy: string | null;
  opener: HTMLElement | null;
}

/**
 * Decides who may see the request form. It is mounted beside the property page, not inside it,
 * so the short session check on window focus cannot close the dialog or lose its input.
 */
export function RequestVisitDialog({
  target,
  onClose,
}: {
  target: VisitRequestTarget;
  onClose: () => void;
}) {
  const auth = useOptionalAuth();
  const status = auth?.status;
  const user = auth?.user ?? null;
  // While the same session is being re-checked the form stays, but nothing can be sent.
  const [held, setHeld] = useState<UserResponse | null>(user);
  const settled = status !== undefined && status !== 'loading';
  if (settled && held !== user) setHeld(user);
  const tenant = settled ? user : held;

  const otherAccount =
    settled && user !== null && target.openedBy !== null && target.openedBy !== user.id;
  useEffect(() => {
    if (otherAccount) onClose();
  }, [otherAccount, onClose]);
  if (otherAccount) return null;

  const frame = { target, onClose };
  if (!auth || auth.authDisabled)
    return (
      <RequestFrame {...frame}>
        <p className="text-sm text-ink">
          Visit requests aren’t available right now. Nothing has been sent to the owner.
        </p>
      </RequestFrame>
    );
  if (target.isPreview || (tenant && tenant.role !== 'tenant'))
    return (
      <RequestFrame {...frame}>
        <p className="text-sm text-ink">
          {target.isPreview
            ? 'This is a preview. Students can request a visit once the stay is published.'
            : 'Only student accounts can request a visit.'}
        </p>
      </RequestFrame>
    );
  if (status === 'guest' || status === 'expired')
    return (
      <AuthGateModal
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        propertyName={target.propertyName}
        description="Sign in or create a free student account to request a visit. You’ll come back to this stay afterwards; nothing is sent until you submit the request."
        returnTo={target.returnTo}
      />
    );
  if (status === 'error')
    return (
      <RequestFrame {...frame}>
        <ErrorState
          title="We couldn’t check your session"
          description="Nothing has been sent. Check your connection and try again."
          onRetry={() => void auth.refreshSession()}
        />
      </RequestFrame>
    );
  if (!tenant)
    return (
      <RequestFrame {...frame}>
        <Skeleton label="Checking your session" className="h-40 w-full rounded-xl" />
      </RequestFrame>
    );
  if (!tenant.email_verified)
    return (
      <RequestFrame {...frame}>
        <VerifyEmailPanel email={tenant.email} onVerified={() => void auth.refreshSession()} />
      </RequestFrame>
    );
  return (
    <TenantRequest
      key={tenant.id}
      {...frame}
      user={tenant}
      verified={settled}
      refreshSession={auth.refreshSession}
    />
  );
}

function RequestFrame({
  target,
  onClose,
  footer,
  children,
}: {
  target: VisitRequestTarget;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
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
              ? 'top-1/2 left-1/2 max-w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-3xl'
              : 'right-0 bottom-0 left-0 rounded-t-3xl border-b-0',
          )}
        >
          {!isDesktop && (
            <div className="flex justify-center pt-2.5 pb-1" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-[#CBD5E1]" />
            </div>
          )}
          <header className="flex items-start gap-3 border-b border-[#F1EEF8] px-5 py-4 sm:px-6">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#EFEBFD] text-[#5B3FF6] ring-1 ring-inset ring-[#DDD6FE]">
              <CalendarClock className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 pr-2">
              <Dialog.Title className="font-heading text-[18px]! font-bold! leading-snug! text-[#231E5C]">
                Request a visit
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 truncate text-xs font-medium text-[#64748B]">
                {target.propertyName}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close dialog"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#EAE7F2] bg-white text-[#64748B] transition hover:border-[#CBD5E1] hover:bg-[#F7F6FB] hover:text-[#231E5C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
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

function VerifyEmailPanel({ email, onVerified }: { email: string; onVerified: () => void }) {
  const [state, setState] = useState<{ busy: boolean; message?: string; error?: string }>({
    busy: false,
  });
  const resend = async () => {
    setState({ busy: true });
    try {
      const { message } = await resendVerificationApi(email);
      setState({
        busy: false,
        message: message || 'If the account is eligible, a verification link has been sent.',
      });
    } catch (error) {
      setState({ busy: false, error: formatAuthError(error) });
    }
  };
  return (
    <div className="space-y-4 text-sm text-ink">
      <div className="space-y-2">
        <h3 className="font-heading text-lg font-semibold text-primary-900">
          Verify your email first
        </h3>
        <p>
          Owners only receive requests from student accounts with a verified email address. Open the
          link we sent to <strong className="break-all">{email}</strong>, then come back here.
        </p>
      </div>
      <div role="status" aria-live="polite">
        {state.message && (
          <p className="rounded-xl bg-info-bg px-3.5 py-2.5 text-info-text">{state.message}</p>
        )}
      </div>
      {state.error && (
        <p role="alert" className="rounded-xl bg-error-bg px-3.5 py-2.5 text-error-text">
          {state.error}
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button loading={state.busy} onClick={() => void resend()}>
          Resend verification email
        </Button>
        <Button variant="secondary" onClick={onVerified}>
          I’ve verified my email
        </Button>
      </div>
    </div>
  );
}

function TenantRequest({
  target,
  onClose,
  user,
  verified,
  refreshSession,
}: {
  target: VisitRequestTarget;
  onClose: () => void;
  user: UserResponse;
  verified: boolean;
  refreshSession: () => Promise<void>;
}) {
  const { propertyId, rooms } = target;
  const [session, snapshot] = useVisitsSession(user, verified);
  const { refused, checking } = snapshot;
  const request = snapshot.requests[propertyId];
  const draft = session.requestDraft(propertyId);
  const now = useNow();
  const formId = useId();
  const [showErrors, setShowErrors] = useState(false);

  // Existing visits are listed before the first request: an active one is shown instead of
  // spending a daily attempt, and a lost answer can then be told apart from older visits.
  const visits = useQuery({
    queryKey: allVisitsQueryKey(user.id),
    queryFn: ({ signal }) => session.scan(undefined, signal),
    enabled: verified && refused === null,
    retry: false,
    networkMode: 'always',
    refetchOnMount: 'always',
  });
  const listed = visits.data?.complete === true;

  const problem = request?.problem ?? null;
  const recheck = refused !== null || problem?.code === 'EMAIL_NOT_VERIFIED';
  useEffect(() => {
    if (recheck) void refreshSession();
  }, [recheck, refreshSession]);

  const close = () => {
    session.closeRequest(propertyId);
    onClose();
  };
  const frame = { target, onClose: close };

  if (refused)
    return (
      <RequestFrame {...frame}>
        <ErrorState
          title="Visits aren’t available for this account"
          description={refused.message}
          onRetry={session.retryAccess}
        />
      </RequestFrame>
    );

  const sent = request?.sentId ? snapshot.known[request.sentId]?.visit : undefined;
  const active = request ? null : session.activeVisitFor(propertyId);
  const shown = sent ?? active;
  if (shown)
    return (
      <RequestFrame
        {...frame}
        footer={
          <>
            <Button
              variant="secondary"
              className="min-h-[42px] rounded-xl border-[#DCD8EB] bg-white px-5 text-xs font-semibold text-[#231E5C] hover:bg-[#F7F6FB]"
              onClick={close}
            >
              Close
            </Button>
            <Link
              to="/tenant/visits"
              className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-[#5B3FF6] px-5 text-xs font-semibold text-white shadow-[0_8px_20px_-8px_rgba(91,63,246,0.6)] hover:bg-[#4B31E0] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#5B3FF6]/35"
            >
              View my visits
            </Link>
          </>
        }
      >
        <div
          role="status"
          className="space-y-3 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] p-4 text-sm text-[#065F46]"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[#059669]" />
            <div className="space-y-2">
              <h3 className="font-heading text-base font-bold text-[#064E3B]">
                {sent ? 'Your visit request was sent' : 'You already have a visit for this stay'}
              </h3>
              <p className="font-semibold text-[#065F46]">
                {formatVisitTime(shown.effective_scheduled_datetime, now)}
              </p>
              <VisitStatusBadge status={shown.status} />
              <p className="text-xs leading-relaxed text-[#047857]">
                {sent
                  ? 'The owner can accept it, reject it or suggest another time. You’ll find the reply in My visits.'
                  : 'You can have one active visit per stay. Manage it, or cancel it to ask for a new one.'}
              </p>
            </div>
          </div>
        </div>
      </RequestFrame>
    );

  const sending = request !== undefined && problem === null;
  const locked = problem?.locked === true;
  const timeCheck = checkVisitTime(draft.date, draft.time, now);
  const messageError = visitTextError(draft.message);
  const roomId = rooms.some((room) => room.id === draft.roomId) ? draft.roomId : '';
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setShowErrors(true);
    const { instant } = checkVisitTime(draft.date, draft.time);
    if (instant === null || messageError || !verified || !listed) return;
    void session.request({
      property_id: propertyId,
      room_configuration_id: roomId || null,
      requested_datetime: new Date(instant).toISOString(),
      message: normalizeVisitText(draft.message),
    });
  };

  return (
    <RequestFrame
      {...frame}
      footer={
        <>
          <Button
            variant="secondary"
            className="min-h-[42px] rounded-xl border-[#DCD8EB] bg-white px-5 text-xs font-semibold text-[#231E5C] hover:bg-[#F7F6FB]"
            onClick={close}
          >
            {sending || locked ? 'Close' : 'Not now'}
          </Button>
          {locked ? (
            <Button
              loading={checking === propertyId}
              disabled={checking !== null || !verified}
              className="min-h-[42px] rounded-xl bg-[#5B3FF6] px-5 text-xs font-semibold text-white hover:bg-[#4B31E0]"
              onClick={() => void session.checkRequest(propertyId)}
            >
              Check whether it was sent
            </Button>
          ) : (
            <Button
              type="submit"
              form={formId}
              loading={sending}
              disabled={!verified || !listed}
              className="min-h-[42px] rounded-xl bg-[#5B3FF6] px-5 text-xs font-semibold text-white shadow-[0_8px_20px_-8px_rgba(91,63,246,0.6)] hover:bg-[#4B31E0] focus-visible:ring-[#5B3FF6]/35"
            >
              Send request
            </Button>
          )}
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="space-y-4">
        {problem && (
          <p
            role="alert"
            className="rounded-2xl border border-amber-300 bg-warning-bg px-3.5 py-2.5 text-sm text-warning-text"
          >
            {problem.message}
          </p>
        )}
        {!listed && !locked && !sending && (
          <div className="rounded-2xl border border-[#EAE7F2] bg-[#FAF9FE] px-3.5 py-2.5 text-sm text-ink">
            {visits.isFetching || !verified ? (
              <p role="status">Checking your existing visits…</p>
            ) : (
              <div role="alert" className="space-y-2">
                <p>
                  We couldn’t check your existing visits, so a request can’t be sent yet. Your
                  details are kept.
                </p>
                <Button variant="secondary" onClick={() => void visits.refetch()}>
                  Try again
                </Button>
              </div>
            )}
          </div>
        )}
        <div className="rounded-2xl border border-[#EAE7F2] bg-[#FAF9FE] p-3.5 sm:p-4">
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
            Preferred schedule · IST
          </p>
          <VisitDateTimeFields
            date={draft.date}
            time={draft.time}
            now={now}
            disabled={sending || locked}
            onChange={(change) => session.setRequestDraft(propertyId, change)}
            dateError={showErrors ? timeCheck.dateError : undefined}
            timeError={
              (showErrors ? timeCheck.timeError : undefined) ?? problem?.fields.requested_datetime
            }
          />
        </div>
        {rooms.length > 0 && (
          <Select
            label="Room (optional)"
            value={roomId}
            disabled={sending || locked}
            className="rounded-xl border-[#E6E2F5] bg-[#FCFBFD] text-sm font-medium text-[#231E5C] transition focus:border-[#5B3FF6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B3FF6]/15"
            onChange={(event) =>
              session.setRequestDraft(propertyId, { roomId: event.target.value })
            }
            {...(problem?.fields.room_configuration_id
              ? { error: problem.fields.room_configuration_id }
              : {})}
          >
            <option value="">No preference</option>
            {rooms.map((room) => (
              <option key={room.id} value={room.id}>
                {VISIT_SHARING_LABELS[room.sharing_type]} · ₹
                {room.monthly_rent.toLocaleString('en-IN')} / month
                {room.available_beds === 0 ? ' · currently full' : ''}
              </option>
            ))}
          </Select>
        )}
        <Textarea
          label="Message to the owner (optional)"
          rows={3}
          value={draft.message}
          disabled={sending || locked}
          placeholder="e.g. I’d like to visit the room and ask about meal timings…"
          className="rounded-xl border-[#E6E2F5] bg-[#FCFBFD] text-sm text-[#231E5C] placeholder:text-[#94A3B8] transition focus:border-[#5B3FF6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B3FF6]/15"
          onChange={(event) => session.setRequestDraft(propertyId, { message: event.target.value })}
          helper={visitTextCount(draft.message)}
          {...(messageError ? { error: messageError } : {})}
        />
        <div className="flex items-start gap-2.5 rounded-2xl border border-[#E2DCFB] bg-[#F4F2FE] px-3.5 py-2.5 text-xs text-[#4338CA]">
          <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#5B3FF6]" />
          <p className="max-w-none leading-relaxed">
            You can send up to 10 requests a day. The owner’s phone number is shown only after a
            visit is agreed.
          </p>
        </div>
      </form>
    </RequestFrame>
  );
}
