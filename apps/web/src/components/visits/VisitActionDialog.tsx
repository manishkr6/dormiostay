import { AlertTriangle, CalendarClock } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { formatVisitTime, visitActions, type Visit, type VisitAction } from '../../../../visits';
import { checkVisitTime, visitTextCount, visitTextError } from '../../lib/visit-form';
import type { VisitDraft, VisitsSession } from '../../lib/visits-session';
import { Button } from '../ui/button';
import { Modal } from '../ui/modal';
import { Textarea } from '../ui/textarea';
import { VisitDateTimeFields } from './VisitDateTimeFields';
import { visitCardId } from './visit-status';

interface DialogCopy {
  title: string;
  description: (time: string) => string;
  confirm: string;
  destructive?: true;
  note?: string;
}

const TENANT_COPY: Partial<Record<VisitAction, DialogCopy>> = {
  'confirm-new-time': {
    title: 'Confirm the new time?',
    description: (time) =>
      `You will visit on ${time}. The owner’s phone number is shown once this is confirmed.`,
    confirm: 'Confirm new time',
  },
  cancel: {
    title: 'Cancel this visit?',
    description: (time) => `Your visit on ${time} will be cancelled. This can’t be undone.`,
    confirm: 'Cancel visit',
    destructive: true,
    note: 'Reason for the owner (optional)',
  },
  'tenant-confirm-completed': {
    title: 'Did this visit happen?',
    description: (time) => `Confirm that you visited on ${time}. This can’t be undone.`,
    confirm: 'Yes, I visited',
  },
};
const OWNER_COPY: Partial<Record<VisitAction, DialogCopy>> = {
  reject: {
    title: 'Reject this request?',
    description: (time) => `The request for ${time} will be rejected. This can’t be undone.`,
    confirm: 'Reject request',
    destructive: true,
    note: 'Note to the student (optional)',
  },
  'propose-new-time': {
    title: 'Suggest another time',
    description: (time) =>
      `The student asked for ${time}. You can suggest one new time, which they confirm or cancel.`,
    confirm: 'Send suggestion',
    note: 'Note to the student (optional)',
  },
  cancel: {
    title: 'Cancel this visit?',
    description: (time) => `The visit on ${time} will be cancelled. This can’t be undone.`,
    confirm: 'Cancel visit',
    destructive: true,
    note: 'Reason for the student (optional)',
  },
  'mark-no-show': {
    title: 'Mark as a no-show?',
    description: (time) =>
      `This records that the student did not come on ${time}. It can’t be undone.`,
    confirm: 'Mark no-show',
    destructive: true,
    note: 'Note to the student (optional)',
  },
};

/** One confirmation dialog per card. Its input lives in the session, so a remount keeps it. */
export function VisitActionDialog({
  visit,
  draft,
  session,
  now,
  isDesktop,
}: {
  visit: Visit;
  draft: VisitDraft;
  session: VisitsSession;
  now: number;
  isDesktop: boolean;
}) {
  const formId = useId();
  const [checked, setChecked] = useState<VisitAction | null>(null);
  const { role } = session.viewer;
  const copies = role === 'owner' ? OWNER_COPY : TENANT_COPY;
  // A newer read can make the open action impossible; its dialog then closes by itself.
  const action =
    draft.dialog && visitActions(role, visit.status).includes(draft.dialog) ? draft.dialog : null;
  const copy = action ? copies[action] : undefined;
  const isProposal = action === 'propose-new-time';
  const time = isProposal ? checkVisitTime(draft.date, draft.time, now) : null;
  const noteError = visitTextError(draft.note);
  const showErrors = checked === action;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!action) return;
    const fresh = isProposal ? checkVisitTime(draft.date, draft.time) : null;
    setChecked(action);
    if ((fresh && fresh.instant === null) || (copy?.note && noteError)) return;
    session.setDraft(visit.id, { dialog: null });
    void session.act(visit.id, action, {
      ...(copy?.note ? { note: draft.note } : {}),
      ...(fresh?.instant ? { proposedAt: fresh.instant } : {}),
    });
  };

  return (
    <Modal
      variant={isDesktop ? 'modal' : 'sheet'}
      open={copy !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          setChecked(null);
          session.setDraft(visit.id, { dialog: null });
        }
      }}
      onCloseAutoFocus={(event) => {
        // The button that opened this may be gone; the card always remains.
        event.preventDefault();
        document.getElementById(visitCardId(visit.id))?.focus({ preventScroll: true });
      }}
      trigger={<span className="hidden" aria-hidden="true" />}
      title={copy?.title ?? ''}
      description={
        copy?.description(formatVisitTime(visit.effective_scheduled_datetime, now)) ?? ''
      }
      footer={
        <>
          <Button
            variant="secondary"
            className="min-h-[42px] rounded-xl border-[#DCD8EB] bg-white px-4 text-xs font-semibold text-[#231E5C] hover:bg-[#F7F6FC]"
            onClick={() => session.setDraft(visit.id, { dialog: null })}
          >
            Go back
          </Button>
          <Button
            type="submit"
            form={formId}
            variant={copy?.destructive ? 'destructive' : 'primary'}
            className={
              copy?.destructive
                ? 'min-h-[42px] rounded-xl px-5 text-xs font-semibold'
                : 'min-h-[42px] rounded-xl bg-[#5B3FF6] px-5 text-xs font-semibold hover:bg-[#4C32E0]'
            }
          >
            {copy?.confirm}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="space-y-4">
        {isProposal && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#E2DCFB] bg-[#F4F2FE] px-3.5 py-2.5 text-xs text-[#312E81]">
            <CalendarClock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#5B3FF6]" />
            <p className="max-w-none leading-relaxed">
              <span className="font-semibold">Currently requested slot:</span>{' '}
              {formatVisitTime(visit.effective_scheduled_datetime, now)}. Propose an alternate date
              and time in India Standard Time below.
            </p>
          </div>
        )}
        {copy?.destructive && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#991B1B]">
            <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
            <p className="max-w-none leading-relaxed">
              Please confirm carefully before proceeding. This status change is recorded in the
              visit history and cannot be undone.
            </p>
          </div>
        )}
        {isProposal && (
          <VisitDateTimeFields
            date={draft.date}
            time={draft.time}
            now={now}
            onChange={(change) => session.setDraft(visit.id, change)}
            dateError={showErrors ? time?.dateError : undefined}
            timeError={showErrors ? time?.timeError : undefined}
          />
        )}
        {copy?.note && (
          <Textarea
            label={copy.note}
            rows={3}
            value={draft.note}
            onChange={(event) => session.setDraft(visit.id, { note: event.target.value })}
            helper={`Shared with the recipient. ${visitTextCount(draft.note)}`}
            {...(noteError ? { error: noteError } : {})}
          />
        )}
      </form>
    </Modal>
  );
}
