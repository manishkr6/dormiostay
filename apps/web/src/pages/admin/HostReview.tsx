import * as Tabs from '@radix-ui/react-tabs';
import { ArrowRight } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '../../components/ui/button';
import type {
  AdminHostApplicationDetail,
  AdminReviewAction,
  OwnerAccountStatusAction,
} from '../../lib/admin-hosts-api';
import { auditExactTime } from '../../lib/audit-format';
import type { HostApplicationStatus } from '../../lib/host-application-api';
import { cn } from '../../lib/utils';
import { PhoneNumber } from './audit-parts';
import { HostInitials, StatePill } from './host-parts';
import { ACCOUNT, APPLICATION, isOpen } from './host-styles';
import { HostDocuments } from './HostDocuments';
import { AuditLink, Field, Notes } from './review-parts';
import { REVIEW_BANNER, REVIEW_TAB, REVIEW_TITLE } from './review-styles';

export interface ReviewDraft {
  notes: string;
  reason: string;
}
/** Why there is nothing to decide. */
const CLOSED: Partial<Record<HostApplicationStatus, string>> = {
  draft: 'The owner has not submitted this application yet, so there is nothing to decide.',
  approved: 'This application was approved. There is nothing left to decide.',
  rejected:
    'This application was rejected. The owner has to submit it again before a new decision.',
};

/** Why an open application of an active owner cannot be approved. */
function approvalBlock(detail: AdminHostApplicationDetail): string | null {
  if (detail.status === 'needs_info')
    return 'Waiting for the owner to answer and submit again. Until then you can only reject.';
  if (!detail.documents.some((document) => document.status !== 'rejected'))
    return 'Approval needs at least one document that is not rejected.';
  return null;
}

export function HostReview({
  detail,
  city,
  draft,
  busy,
  onDraft,
  onDecision,
  onAccount,
  onDocumentError,
}: {
  detail: AdminHostApplicationDetail;
  city: string | undefined;
  draft: ReviewDraft;
  busy: boolean;
  onDraft: (draft: ReviewDraft) => void;
  onDecision: (action: AdminReviewAction) => void;
  onAccount: (action: OwnerAccountStatusAction) => void;
  onDocumentError: (error: unknown) => string;
}) {
  const [tab, setTab] = useState('decision');
  const accountTab = useRef<HTMLButtonElement>(null);
  const open = isOpen(detail.status);
  const account = detail.owner_account_status;
  const restricted = account !== 'active';
  const blocked = approvalBlock(detail);
  return (
    <div className="space-y-4 pt-3">
      <div className="flex items-center gap-3">
        <HostInitials name={detail.legal_name} large />
        <div className="min-w-0 space-y-1.5">
          <p className="text-[13px] leading-5 wrap-anywhere text-ink">{detail.owner_email}</p>
          <p className="flex flex-wrap gap-1.5">
            <StatePill state={APPLICATION[detail.status]} prefix="Application: " />
            {restricted && <StatePill state={ACCOUNT[account]} prefix="Account: " />}
          </p>
        </div>
      </div>

      <section
        aria-label="Applicant and property"
        className="rounded-xl border border-console-line bg-console-canvas px-3 py-2"
      >
        <dl>
          <Field label="Business">{detail.business_name ?? '—'}</Field>
          <Field label="Contact phone">
            <PhoneNumber phone={detail.contact_phone} name={detail.legal_name} />
          </Field>
          <Field label="Address">
            {detail.property_address}
            {city && <span className="text-muted"> · {city}</span>}
          </Field>
          <Field label="Submitted">
            {detail.submitted_at ? auditExactTime(detail.submitted_at) : 'Not submitted'}
          </Field>
          {detail.reviewed_at && (
            <Field label="Last reviewed">{auditExactTime(detail.reviewed_at)}</Field>
          )}
          {detail.notes && (
            <Field label="Owner notes">
              <span className="whitespace-pre-wrap">{detail.notes}</span>
            </Field>
          )}
          {detail.review_notes && (
            <Field label="Last decision">
              <span className="whitespace-pre-wrap">{detail.review_notes}</span>
            </Field>
          )}
        </dl>
      </section>

      <section aria-label="Verification documents">
        <h3 className={REVIEW_TITLE}>Verification documents ({detail.documents.length})</h3>
        <HostDocuments
          documents={detail.documents}
          available={open}
          disabled={busy}
          onError={onDocumentError}
        />
      </section>

      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List
          aria-label="Review actions"
          className="flex gap-1 rounded-[10px] border border-console-line bg-[#eeedf5] p-1"
        >
          <Tabs.Trigger value="decision" className={REVIEW_TAB}>
            Decision
          </Tabs.Trigger>
          <Tabs.Trigger
            ref={accountTab}
            value="account"
            aria-label={
              restricted ? `Owner account (${ACCOUNT[account].label.toLowerCase()})` : undefined
            }
            className={REVIEW_TAB}
          >
            Owner account
            {restricted && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-rose-500" />}
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="decision" className="space-y-3 pt-3">
          {open ? (
            <>
              <Notes
                id="admin-review-notes"
                label="Review notes (required)"
                hint="Sent to owner with decision"
                value={draft.notes}
                max={2000}
                placeholder="Explain the outcome or what the owner must change"
                onChange={(notes) => onDraft({ ...draft, notes })}
              />
              {restricted && (
                <div className={REVIEW_BANNER}>
                  <span>
                    {account === 'suspended'
                      ? 'Owner account is suspended — reactivate to enable approval.'
                      : 'Owner account is banned, so approval is blocked.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('account');
                      // This button goes away with its tab.
                      accountTab.current?.focus();
                    }}
                    className="inline-flex min-h-6 items-center gap-1 font-semibold underline underline-offset-2 pointer-coarse:min-h-11"
                  >
                    Open Owner account
                    <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              {blocked && <p className={REVIEW_BANNER}>{blocked}</p>}
              <div className="grid grid-cols-2 gap-2">
                <Button
                  size="medium"
                  className="col-span-2 bg-linear-to-r from-console-accent to-indigo-600 text-sm! transition-opacity"
                  disabled={busy || restricted || blocked !== null || !draft.notes.trim()}
                  onClick={() => onDecision('approve')}
                >
                  Approve Host Application
                </Button>
                <Button
                  variant="secondary"
                  size="medium"
                  className="border-console-line! px-2! text-[13px]!"
                  disabled={busy || detail.status !== 'submitted'}
                  onClick={() => onDecision('needs_info')}
                >
                  Request info
                </Button>
                <Button
                  variant="secondary"
                  size="medium"
                  className="border-rose-300! px-2! text-[13px]! text-rose-700! hover:bg-rose-50!"
                  disabled={busy}
                  onClick={() => onDecision('reject')}
                >
                  Reject with reason
                </Button>
              </div>
            </>
          ) : (
            <p className="text-[13px] leading-5 text-ink">{CLOSED[detail.status]}</p>
          )}
        </Tabs.Content>

        <Tabs.Content value="account" className="space-y-3 pt-3">
          {account === 'banned' ? (
            <p className="text-[13px] leading-5 text-ink">
              This account is banned. It cannot be changed here.
            </p>
          ) : (
            <Notes
              id="owner-account-reason"
              label="Moderation reason (required)"
              hint="Sent to owner"
              value={draft.reason}
              max={1000}
              placeholder={`Reason for ${restricted ? 'reactivating' : 'suspending'} this owner`}
              onChange={(reason) => onDraft({ ...draft, reason })}
            />
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {account !== 'banned' && (
              <Button
                variant="secondary"
                size="medium"
                className={cn(
                  'px-4! text-[13px]!',
                  restricted
                    ? 'border-violet-300! text-console-accent-strong!'
                    : 'border-rose-300! text-rose-700! hover:bg-rose-50!',
                )}
                disabled={busy}
                onClick={() => onAccount(restricted ? 'reactivate' : 'suspend')}
              >
                {restricted ? 'Reactivate owner' : 'Suspend owner'}
              </Button>
            )}
            <span className="text-xs leading-4">
              <AuditLink target={detail.owner_id}>Account history</AuditLink>
            </span>
          </div>
        </Tabs.Content>
      </Tabs.Root>

      <p className="text-center text-[11px] leading-4 text-console-muted">
        Every action is logged in the append-only{' '}
        <AuditLink target={detail.id}>Audit Log</AuditLink>
      </p>
    </div>
  );
}
