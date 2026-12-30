import { CalendarClock, Check, ChevronDown, Flag, MessageSquareText, Phone } from 'lucide-react';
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

const IST_DAY_NUM = new Intl.DateTimeFormat('en-IN', { day: 'numeric', timeZone: 'Asia/Kolkata' });
const IST_MONTH_SHORT = new Intl.DateTimeFormat('en-IN', {
  month: 'short',
  timeZone: 'Asia/Kolkata',
});
const IST_WEEKDAY_SHORT = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  timeZone: 'Asia/Kolkata',
});

function getTenantDateBadgeTheme(status: Visit['status']): {
  box: string;
  top: string;
  day: string;
} {
  if (status === 'accepted' || status === 'confirmed' || status === 'completed') {
    return {
      box: 'border-[#A7F3D0] bg-gradient-to-b from-[#ECFDF5] to-[#D1FAE5]/70',
      top: 'text-[#059669]',
      day: 'text-[#065F46]',
    };
  }
  if (status === 'pending') {
    return {
      box: 'border-[#FDE68A] bg-gradient-to-b from-[#FFFBEB] to-[#FEF3C7]/75',
      top: 'text-[#D97706]',
      day: 'text-[#92400E]',
    };
  }
  if (status === 'reschedule_requested') {
    return {
      box: 'border-[#DDD6FE] bg-gradient-to-b from-[#F5F3FF] to-[#EDE9FE]/80',
      top: 'text-[#5B3FF6]',
      day: 'text-[#312E81]',
    };
  }
  return {
    box: 'border-[#E2E8F0] bg-gradient-to-b from-[#F8FAFC] to-[#F1F5F9]',
    top: 'text-[#64748B]',
    day: 'text-[#334155]',
  };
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
  const initials =
    title
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0] ?? '')
      .join('')
      .toUpperCase() || 'ST';

  return (
    <article
      id={visitCardId(visit.id)}
      tabIndex={-1}
      aria-labelledby={`${visitCardId(visit.id)}-title`}
      aria-busy={saving || undefined}
      className="rounded-2xl border border-[#EBE8F5] bg-white p-3.5 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_10px_26px_-18px_rgba(35,30,92,0.14)] transition-all hover:border-[#C7D2FE] hover:shadow-[0_4px_18px_-8px_rgba(35,30,92,0.16)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:p-5"
    >
      <div className="flex items-start gap-2.5 sm:gap-3.5">
        {role === 'owner' ? (
          <span
            aria-hidden="true"
            data-testid="visit-thumbnail"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#EFEAFE] to-[#DDD6FE] text-xs font-bold text-[#4338CA] ring-2 ring-white shadow-xs sm:h-12 sm:w-12 sm:text-sm"
          >
            {initials}
          </span>
        ) : (
          (() => {
            const theme = getTenantDateBadgeTheme(status);
            const dt = new Date(time);
            const validDate = !Number.isNaN(dt.getTime());
            return (
              <span
                aria-hidden="true"
                data-testid="visit-thumbnail"
                className={`flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl border shadow-xs sm:h-[68px] sm:w-[68px] ${theme.box}`}
              >
                {validDate ? (
                  <>
                    <span
                      className={`text-[10px] font-bold uppercase leading-none tracking-[0.06em] ${theme.top}`}
                    >
                      {IST_WEEKDAY_SHORT.format(dt)}
                    </span>
                    <span
                      className={`mt-0.5 text-xl font-bold leading-none tabular-nums sm:text-2xl ${theme.day}`}
                    >
                      {IST_DAY_NUM.format(dt)}
                    </span>
                    <span
                      className={`mt-0.5 text-[10px] font-semibold uppercase leading-none ${theme.top}`}
                    >
                      {IST_MONTH_SHORT.format(dt)}
                    </span>
                  </>
                ) : (
                  <CalendarClock className={`h-6 w-6 ${theme.top}`} />
                )}
              </span>
            );
          })()
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3
              id={`${visitCardId(visit.id)}-title`}
              className="min-w-0 break-words font-heading text-[16px] font-semibold leading-snug text-[#1E1B4B] sm:text-lg"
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
            <span className="shrink-0">
              <VisitStatusBadge status={status} />
            </span>
          </div>
          {role === 'owner' && (
            <p className="mt-0.5 break-words text-[13.5px] font-medium text-[#334155]">
              {visit.property_slug ? (
                <Link
                  to={`/property/${visit.property_slug}`}
                  className="hover:text-[#5B3FF6] hover:underline"
                >
                  {listing}
                </Link>
              ) : (
                listing
              )}
            </p>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[#1E1B4B] sm:text-[13px]">
              <CalendarClock className="h-3.5 w-3.5 shrink-0 text-[#5B3FF6]" aria-hidden="true" />
              {formatVisitTime(time, now)}
            </p>
            {visit.room_configuration_id !== null && !hidden && (
              <span className="inline-flex items-center rounded-full border border-[#E6E4F0] bg-[#F7F6FC] px-2.5 py-0.5 text-[11px] font-medium text-[#475569]">
                Room:{' '}
                {visit.room_sharing_type
                  ? VISIT_SHARING_LABELS[visit.room_sharing_type]
                  : 'option no longer offered'}
              </span>
            )}
          </div>
          {rescheduled && (
            <p className="mt-1 text-xs text-muted">
              First requested for {formatVisitTime(visit.requested_datetime, now)}
            </p>
          )}
        </div>
      </div>

      <div className="mt-3.5 space-y-3">
        {role === 'tenant' && hidden && (
          <p className="text-sm text-muted">
            This stay isn’t listed right now, so its details are hidden.
            {isActiveVisitStatus(visit.status) ? ' You can still manage your visit.' : ''}
          </p>
        )}
        {visit.message && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-sm text-[#78350F]">
            <MessageSquareText
              className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]"
              aria-hidden="true"
            />
            <p className="min-w-0 max-w-none break-words whitespace-pre-wrap leading-relaxed">
              <span className="font-semibold text-[#78350F]">
                {role === 'owner' ? 'Student’s message: ' : 'Your message: '}
              </span>
              {visit.message}
            </p>
          </div>
        )}
        {visit.owner_response_note && (
          <p className="max-w-none break-words whitespace-pre-wrap rounded-xl border border-[#E2DCFB] bg-[#F4F2FE] px-3.5 py-2.5 text-sm text-[#312E81]">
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
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 text-sm font-semibold text-[#047857] shadow-xs transition hover:border-[#6EE7B7] hover:bg-[#DCFCE7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981] sm:w-auto"
            >
              <Phone className="h-4 w-4 text-[#059669]" aria-hidden="true" />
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
            <summary className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg text-[13px] font-semibold text-[#5B3FF6] transition-colors hover:text-[#4330C8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]">
              Add a response note
              <ChevronDown
                className="h-4 w-4 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="mt-2 rounded-xl border border-[#E6E3F0] bg-[#FAF9FD] p-3.5">
              <Textarea
                label={`Response note for ${title}`}
                rows={2}
                value={draft.note}
                onChange={(event) => session.setDraft(visit.id, { note: event.target.value })}
                helper={`Included with your response. ${visitTextCount(draft.note)}`}
                {...(noteError ? { error: noteError } : {})}
              />
            </div>
          </details>
        )}
        {(available.length > 0 || canRequestAgain) && (
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:gap-2">
            {available.map((action) => (
              <Button
                key={action}
                variant={ACTION_BUTTONS[action].variant}
                className={
                  action === 'accept' ||
                  action === 'confirm-new-time' ||
                  action === 'tenant-confirm-completed'
                    ? 'col-span-2 min-h-[44px] w-full justify-center rounded-xl bg-[#5B3FF6] px-4 text-xs font-semibold text-white hover:bg-[#4C32E0] sm:col-span-1 sm:min-h-[40px] sm:w-auto'
                    : action === 'cancel'
                      ? `${available.length === 1 && !canRequestAgain ? 'col-span-2 ' : ''}min-h-[42px] w-full justify-center rounded-xl border border-[#FECACA] bg-white px-2.5 text-center text-xs font-semibold leading-tight text-[#DC2626] hover:bg-[#FEF2F2] sm:col-span-1 sm:min-h-[40px] sm:w-auto sm:px-4`
                      : action === 'reject'
                        ? 'min-h-[42px] w-full justify-center rounded-xl border border-[#FECACA]/80 bg-white px-2.5 text-center text-xs font-semibold leading-tight text-[#DC2626] hover:border-[#FCA5A5] hover:bg-[#FEF2F2] sm:min-h-[40px] sm:w-auto sm:px-4'
                        : 'min-h-[42px] w-full justify-center rounded-xl border border-[#DCD8EB] bg-white px-2.5 text-center text-[11.5px] font-semibold leading-tight text-[#231E5C] hover:border-[#C4B5FD] hover:bg-[#FAF9FF] sm:min-h-[40px] sm:w-auto sm:px-4 sm:text-xs'
                }
                aria-label={`${ACTION_BUTTONS[action].label}: ${subject}`}
                disabled={action === 'accept' && noteError !== undefined}
                onClick={() =>
                  action === 'accept'
                    ? void session.act(visit.id, 'accept', { note: draft.note })
                    : session.openDialog(visit.id, action)
                }
              >
                {action === 'accept' && <Check aria-hidden="true" className="h-3.5 w-3.5" />}
                {ACTION_BUTTONS[action].label}
              </Button>
            ))}
            {canRequestAgain && visit.property_slug && (
              <Link
                to={`/property/${visit.property_slug}`}
                aria-label={`Request again: ${subject}`}
                className="col-span-2 inline-flex min-h-[42px] items-center justify-center rounded-full border border-border px-5 text-sm font-semibold text-primary-900 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 sm:col-span-1"
              >
                Request again
              </Link>
            )}
          </div>
        )}

        <div className="relative border-t border-[#F1EEF8] pt-2">
          <details className="group w-full text-xs sm:text-sm">
            <summary className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg pr-36 text-[13px] font-medium text-[#475569] transition-colors hover:text-[#1E1B4B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]">
              <span>Visit history</span>
              <ChevronDown
                className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            {visit.events.length === 0 ? (
              <p className="mt-2 w-full max-w-none rounded-xl border border-[#EBE8F5] bg-[#FAF9FD] px-3.5 py-2.5 text-xs text-muted">
                History isn’t available for this visit right now.
              </p>
            ) : (
              <ol className="mt-2 w-full space-y-3 rounded-xl border border-[#EBE8F5] bg-[#FAF9FD] p-3.5">
                {visit.events.map((event, idx) => {
                  const dotColor =
                    event.to_status === 'pending'
                      ? 'bg-[#F59E0B]'
                      : event.to_status === 'reschedule_requested'
                        ? 'bg-[#5B3FF6]'
                        : event.to_status === 'accepted' ||
                            event.to_status === 'confirmed' ||
                            event.to_status === 'completed'
                          ? 'bg-[#10B981]'
                          : 'bg-[#EF4444]';
                  const isLast = idx === visit.events.length - 1;
                  return (
                    <li key={event.id} className="relative flex gap-3">
                      <div className="flex flex-col items-center pt-1">
                        <span
                          aria-hidden="true"
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ring-4 ring-white ${dotColor}`}
                        />
                        {!isLast && (
                          <span aria-hidden="true" className="mt-1 w-0.5 flex-1 bg-[#E2E0EC]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1 pb-0.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                          <span className="text-[13px] font-semibold text-[#1E1B4B]">
                            {event.action === 'cancel'
                              ? `Cancelled by the ${event.actor_role === 'tenant' ? 'student' : event.actor_role}`
                              : (EVENT_LABELS[event.action] ??
                                VISIT_STATUS_LABELS[event.to_status])}
                          </span>
                          <span className="text-[11.5px] font-medium tabular-nums text-[#64748B]">
                            {formatVisitTime(event.created_at, now)}
                          </span>
                        </div>
                        {event.note && (
                          <p className="mt-1.5 max-w-none rounded-lg border border-[#E6E3F0] bg-white px-3 py-2 text-xs leading-relaxed break-words whitespace-pre-wrap text-[#334155]">
                            {event.note}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </details>
          <Button
            variant="ghost"
            size="small"
            className="absolute right-0 top-2 min-h-[36px] shrink-0 gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-[#64748B] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
            aria-label={`Report this user: ${subject}`}
            onClick={() => setReporting(true)}
          >
            <Flag aria-hidden="true" className="h-3.5 w-3.5" />
            Report this user
          </Button>
        </div>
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
