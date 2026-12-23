import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { formatVisitTime, normalizeVisitText, VISIT_SHARING_LABELS } from '../../../../visits';
import { formatAuthError, resendVerificationApi, type UserResponse } from '../../lib/auth-api';
import { useOptionalAuth } from '../../lib/auth-store';
import type { RoomConfiguration } from '../../lib/properties-api';
import { useMediaQuery } from '../../lib/use-media-query';
import { checkVisitTime, useNow, visitTextCount, visitTextError } from '../../lib/visit-form';
import { allVisitsQueryKey } from '../../lib/visits-api';
import { useVisitsSession } from '../../lib/visits-session';
import { AuthGateModal } from '../property/AuthGateModal';
import { Button } from '../ui/button';
import { ErrorState } from '../ui/error-state';
import { Modal } from '../ui/modal';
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
    <Modal
      variant={isDesktop ? 'modal' : 'sheet'}
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      trigger={<span className="hidden" aria-hidden="true" />}
      title="Request a visit"
      description={target.propertyName}
      footer={footer ?? <Button onClick={onClose}>Close</Button>}
    >
      {children}
    </Modal>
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
            <Button variant="ghost" onClick={close}>
              Close
            </Button>
            <Link
              to="/tenant/visits"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-primary-600 px-6 text-sm font-semibold text-white hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary-600/40"
            >
              View my visits
            </Link>
          </>
        }
      >
        <div role="status" className="space-y-3 text-sm text-ink">
          <h3 className="font-heading text-lg font-semibold text-primary-900">
            {sent ? 'Your visit request was sent' : 'You already have a visit for this stay'}
          </h3>
          <p className="font-semibold">
            {formatVisitTime(shown.effective_scheduled_datetime, now)}
          </p>
          <VisitStatusBadge status={shown.status} />
          <p>
            {sent
              ? 'The owner can accept it, reject it or suggest another time. You’ll find the reply in My visits.'
              : 'You can have one active visit per stay. Manage it, or cancel it to ask for a new one.'}
          </p>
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
          <Button variant="ghost" onClick={close}>
            {sending || locked ? 'Close' : 'Not now'}
          </Button>
          {locked ? (
            <Button
              loading={checking === propertyId}
              disabled={checking !== null || !verified}
              onClick={() => void session.checkRequest(propertyId)}
            >
              Check whether it was sent
            </Button>
          ) : (
            <Button type="submit" form={formId} loading={sending} disabled={!verified || !listed}>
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
            className="rounded-xl border border-amber-300 bg-warning-bg px-3.5 py-2.5 text-sm text-warning-text"
          >
            {problem.message}
          </p>
        )}
        {!listed && !locked && !sending && (
          <div className="rounded-xl bg-surface-muted px-3.5 py-2.5 text-sm text-ink">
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
        {rooms.length > 0 && (
          <Select
            label="Room (optional)"
            value={roomId}
            disabled={sending || locked}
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
          onChange={(event) => session.setRequestDraft(propertyId, { message: event.target.value })}
          helper={visitTextCount(draft.message)}
          {...(messageError ? { error: messageError } : {})}
        />
        <p className="text-xs text-muted">
          You can send up to 10 requests a day. The owner’s phone number is shown only after a visit
          is agreed.
        </p>
      </form>
    </RequestFrame>
  );
}
