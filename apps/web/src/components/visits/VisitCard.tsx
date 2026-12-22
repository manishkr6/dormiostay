import { CalendarClock, ChevronDown, MessageSquareText, Phone } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import {
  formatVisitTime,
  isActiveVisitStatus,
  isVisitDue,
  revealsOwnerPhone,
  VISIT_SHARING_LABELS,
  VISIT_STATUS_LABELS,
  visitActionNeedsDueTime,
  visitActions,
  type Visit,
  type VisitAction,
} from '../../../../visits';
import { visitTextCount, visitTextError } from '../../lib/visit-form';
import type { VisitDraft, VisitsSession, VisitWrite } from '../../lib/visits-session';
import { ReportDialog } from '../reports/ReportDialog';
import { Button, type ButtonVariant } from '../ui/button';
import { Textarea } from '../ui/textarea';
import { VISIT_NEXT_STEPS, visitCardId } from './visit-status';
import { VisitActionDialog } from './VisitActionDialog';
import { VisitStatusBadge } from './VisitStatusBadge';

const ACTION_BUTTONS: Record<VisitAction, { label: string; variant: ButtonVariant }> = {
  accept: { label: 'Accept', variant: 'primary' },
  'propose-new-time': { label: 'Suggest another time', variant: 'secondary' },
  reject: { label: 'Reject', variant: 'ghost' },
  'confirm-new-time': { label: 'Confirm new time', variant: 'primary' },
  'tenant-confirm-completed': { label: 'I visited', variant: 'primary' },
  'mark-no-show': { label: 'Mark no-show', variant: 'secondary' },
  cancel: { label: 'Cancel visit', variant: 'ghost' },
};
const EVENT_LABELS: Record<string, string> = {
  create: 'Visit requested',
  accept: 'Accepted by the owner',
  reject: 'Rejected by the owner',
  propose_new_time: 'New time suggested by the owner',
  confirm_new_time: 'New time confirmed by the student',
  tenant_confirm_completed: 'Visit confirmed by the student',
  mark_no_show: 'Marked as a no-show by the owner',
};

export interface VisitCardProps {
  visit: Visit;
  write: VisitWrite | undefined;
  draft: VisitDraft;
  notice: string | undefined;
  checking: string | null;
  session: VisitsSession;
  now: number;
  isDesktop: boolean;
  /** False while the latest read failed: the listing may have been hidden since. */
  contactConfirmed: boolean;
  /** This tenant has no other active visit for the stay, and the stay is publicly listed. */
  canRequestAgain?: boolean;
}

export function VisitCard({
  visit,
  write,
  draft,
  notice,
  checking,
  session,
  now,
  isDesktop,
  contactConfirmed,
  canRequestAgain = false,
}: VisitCardProps) {
  const { role } = session.viewer;
  // A note restored after a remount is shown, not hidden behind its toggle.
  const [noteOpen, setNoteOpen] = useState(draft.note !== '');
  const [reporting, setReporting] = useState(false);
  const { pathname } = useLocation();
  const saving = write !== undefined && write.problem === null;
  const locked = write?.problem?.locked === true;
  const status = saving ? write.target : visit.status;
  const time = (saving && write.proposedAt) || visit.effective_scheduled_datetime;
  const rescheduled = (saving && write.proposedAt !== null) || visit.proposed_datetime !== null;
  const hidden = visit.property_name === null;
  const listing = visit.property_name ?? 'Stay not listed right now';
  const title = role === 'owner' ? (visit.tenant_name ?? 'Student') : listing;
  const due = isVisitDue(visit, now);
  const actions = saving || locked ? [] : visitActions(role, visit.status);
  const available = actions.filter((action) => due || !visitActionNeedsDueTime(role, action));
  const settled = !saving && !locked;
  const phone =
    settled && contactConfirmed && !hidden && revealsOwnerPhone(visit.status)
      ? visit.owner_phone
      : null;
  const noteError = visitTextError(draft.note);
  const canAccept = actions.includes('accept');
  const subject = role === 'owner' ? `${title}, ${listing}` : listing;

  return (
    <article
      id={visitCardId(visit.id)}
      tabIndex={-1}
      aria-labelledby={`${visitCardId(visit.id)}-title`}
      aria-busy={saving || undefined}
      className="rounded-2xl border border-border bg-surface p-4 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 sm:p-5"
    >
      <div className="flex items-start gap-3 sm:gap-4">
        <span
          aria-hidden="true"
          data-testid="visit-thumbnail"
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-primary-100 sm:h-20 sm:w-20"
        >
          <img src="/logo-icon.png" alt="" className="h-8 w-8 sm:h-11 sm:w-11" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
            <h3
              id={`${visitCardId(visit.id)}-title`}
              className="min-w-0 font-heading text-lg font-semibold break-words text-primary-900"
            >
              {role === 'tenant' && visit.property_slug ? (
                <Link
                  to={`/property/${visit.property_slug}`}
                  className="rounded hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
                >
                  {title}
                </Link>
              ) : (
                title
              )}
            </h3>
            <VisitStatusBadge status={status} />
          </div>
          {role === 'owner' && <p className="text-sm break-words text-ink">{listing}</p>}
          <p className="mt-1 flex items-start gap-1.5 text-sm font-semibold text-ink">
            <CalendarClock
              className="mt-0.5 h-4 w-4 shrink-0 text-primary-600"
              aria-hidden="true"
            />
            {formatVisitTime(time, now)}
          </p>
          {rescheduled && (
            <p className="text-sm text-muted">
              First requested for {formatVisitTime(visit.requested_datetime, now)}
            </p>
          )}
          {visit.room_configuration_id !== null && !hidden && (
            <p className="text-sm text-muted">
              Room:{' '}
              {visit.room_sharing_type
                ? VISIT_SHARING_LABELS[visit.room_sharing_type]
                : 'option no longer offered'}
            </p>
          )}
        </div>
      </div>

      <div className="mt-3 space-y-3">
        {role === 'tenant' && hidden && (
          <p className="text-sm text-muted">
            This stay isn’t listed right now, so its details are hidden.
            {isActiveVisitStatus(visit.status) ? ' You can still manage your visit.' : ''}
          </p>
        )}
        {visit.message && (
          <p className="flex items-start gap-1.5 text-sm break-words whitespace-pre-wrap text-ink">
            <MessageSquareText
              className="mt-0.5 h-4 w-4 shrink-0 text-primary-600"
              aria-hidden="true"
            />
            <span className="min-w-0">
              <span className="font-semibold">
                {role === 'owner' ? 'Student’s message: ' : 'Your message: '}
              </span>
              {visit.message}
            </span>
          </p>
        )}
        {visit.owner_response_note && (
          <p className="text-sm break-words whitespace-pre-wrap text-ink">
            <span className="font-semibold">
              {role === 'owner' ? 'Your note: ' : 'Owner’s note: '}
            </span>
            {visit.owner_response_note}
          </p>
        )}
        {phone && (
          <p className="text-sm text-ink">
            <a
              href={`tel:${phone.replace(/[^+\d]/g, '')}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg font-semibold text-primary-700 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
            >
              <Phone className="h-4 w-4" aria-hidden="true" />
              Call the owner: {phone}
            </a>
          </p>
        )}
        {role === 'tenant' &&
          !phone &&
          settled &&
          contactConfirmed &&
          !hidden &&
          isActiveVisitStatus(visit.status) &&
          revealsOwnerPhone(visit.status) && (
            <p className="text-sm text-muted">The owner hasn’t added a phone number.</p>
          )}

        {settled && VISIT_NEXT_STEPS[role][visit.status] && (
          <p className="text-sm text-muted">{VISIT_NEXT_STEPS[role][visit.status]}</p>
        )}
        {canAccept && due && (
          <p className="text-sm text-warning-text">The requested time has already passed.</p>
        )}
        {actions.length > available.length && (
          <p className="text-sm text-muted">
            {role === 'owner'
              ? 'You can mark a no-show once the visit time has passed.'
              : 'You can confirm that you visited once the visit time has passed.'}
          </p>
        )}

        {saving && (
          <p className="text-sm font-medium text-muted">Saving… This isn’t confirmed yet.</p>
        )}
        {write?.problem && (
          <div
            role="alert"
            className="space-y-2 rounded-xl border border-amber-300 bg-warning-bg px-3.5 py-2.5 text-sm text-warning-text"
          >
            <p>{write.problem.message}</p>
            {locked && (
              <Button
                variant="secondary"
                className="min-h-11"
                aria-label={`Check latest status of the visit: ${subject}`}
                loading={checking === visit.id}
                disabled={checking !== null}
                onClick={() => void session.check(visit.id)}
              >
                Check latest status
              </Button>
            )}
          </div>
        )}
        {notice && !write && <p className="text-sm font-medium text-success-text">{notice}</p>}

        {canAccept && (
          <details
            className="group text-sm"
            open={noteOpen}
            onToggle={(event) => setNoteOpen(event.currentTarget.open)}
          >
            <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg font-semibold text-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600">
              Add a response note
              <ChevronDown className="h-4 w-4 group-open:rotate-180" aria-hidden="true" />
            </summary>
            <Textarea
              label={`Response note for ${title}`}
              rows={2}
              value={draft.note}
              onChange={(event) => session.setDraft(visit.id, { note: event.target.value })}
              helper={`Sent with your reply. ${visitTextCount(draft.note)}`}
              {...(noteError ? { error: noteError } : {})}
            />
          </details>
        )}
        {(available.length > 0 || canRequestAgain) && (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {available.map((action) => (
              <Button
                key={action}
                variant={ACTION_BUTTONS[action].variant}
                className="min-h-11"
                aria-label={`${ACTION_BUTTONS[action].label}: ${subject}`}
                disabled={action === 'accept' && noteError !== undefined}
                onClick={() =>
                  action === 'accept'
                    ? void session.act(visit.id, 'accept', { note: draft.note })
                    : session.openDialog(visit.id, action)
                }
              >
                {ACTION_BUTTONS[action].label}
              </Button>
            ))}
            {canRequestAgain && visit.property_slug && (
              <Link
                to={`/property/${visit.property_slug}`}
                aria-label={`Request again: ${subject}`}
                className="inline-flex min-h-11 items-center justify-center rounded-full border border-border px-5 text-sm font-semibold text-primary-900 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
              >
                Request again
              </Link>
            )}
          </div>
        )}

        <details className="group text-sm">
          <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600">
            Visit history
            <ChevronDown className="h-4 w-4 group-open:rotate-180" aria-hidden="true" />
          </summary>
          {visit.events.length === 0 ? (
            <p className="text-muted">History isn’t available for this visit right now.</p>
          ) : (
            <ol className="space-y-2 border-l-2 border-border pl-3">
              {visit.events.map((event) => (
                <li key={event.id}>
                  <span className="font-medium text-ink">
                    {event.action === 'cancel'
                      ? `Cancelled by the ${event.actor_role === 'tenant' ? 'student' : event.actor_role}`
                      : (EVENT_LABELS[event.action] ?? VISIT_STATUS_LABELS[event.to_status])}
                  </span>
                  <span className="block text-muted">{formatVisitTime(event.created_at, now)}</span>
                  {event.note && (
                    <span className="block break-words whitespace-pre-wrap text-ink">
                      {event.note}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )}
        </details>
        <Button
          variant="ghost"
          size="small"
          className="min-h-11"
          aria-label={`Report this user: ${subject}`}
          onClick={() => setReporting(true)}
        >
          Report this user
        </Button>
      </div>

      {reporting && (
        <ReportDialog
          target={{
            kind: 'user',
            visitId: visit.id,
            label: role === 'owner' ? title : `The owner of: ${listing}`,
            returnTo: pathname,
            openedBy: session.viewer.userId,
          }}
          onClose={() => setReporting(false)}
        />
      )}
      <VisitActionDialog
        visit={visit}
        draft={draft}
        session={session}
        now={now}
        isDesktop={isDesktop}
      />
    </article>
  );
}
