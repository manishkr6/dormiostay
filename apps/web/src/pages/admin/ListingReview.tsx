import * as Tabs from '@radix-ui/react-tabs';
import { Eye, ShieldCheck, ShieldOff } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/button';
import type {
  AdminPropertyDetail,
  AdminPropertyModerationAction,
  AdminPropertyVerificationAction,
} from '../../lib/admin-properties-api';
import { auditExactTime } from '../../lib/audit-format';
import { formatRupees, sharingLabel, type PropertyStatus } from '../../lib/properties-api';
import { propertyPreviewPath } from '../../lib/property-detail-api';
import { StatePill } from './host-parts';
import { ListingPhotos } from './listing-parts';
import { BADGE, DECISIONS, LISTING, ownerIsEligible } from './listing-styles';
import { Person } from './person-parts';
import { AuditLink, Field, Notes } from './review-parts';
import { REVIEW_BANNER, REVIEW_TAB } from './review-styles';

export interface ListingDraft {
  notes: string;
  internal: string;
  reason: string;
}

const words = (value: string) => value.replace(/_/g, ' ');
/** `₹5,000`, or `₹5,000 to ₹9,500` when the rooms differ. */
function range(amounts: number[]): string {
  if (amounts.length === 0) return '—';
  const [low, high] = [Math.min(...amounts), Math.max(...amounts)];
  return low === high ? formatRupees(low) : `${formatRupees(low)} to ${formatRupees(high)}`;
}

const BUTTONS: Record<
  AdminPropertyModerationAction,
  { label: string; look: 'main' | 'plain' | 'danger' }
> = {
  approve: { label: 'Approve listing', look: 'main' },
  restore: { label: 'Restore to changes requested', look: 'main' },
  request_changes: { label: 'Request changes', look: 'plain' },
  reject: { label: 'Reject', look: 'danger' },
  suspend: { label: 'Suspend listing', look: 'danger' },
};
const LOOKS = {
  main: 'col-span-2 bg-linear-to-r from-console-accent to-indigo-600 text-sm!',
  plain: 'border-console-line! px-2! text-[13px]!',
  danger: 'border-rose-300! px-2! text-[13px]! text-rose-700! hover:bg-rose-50! only:col-span-2',
};

/** Why there is nothing to decide. */
const CLOSED: Partial<Record<PropertyStatus, string>> = {
  draft: 'The owner has not submitted this listing yet, so there is nothing to decide.',
  rejected: 'This listing was rejected. That is final: the owner cannot edit or submit it again.',
  archived: 'This listing is archived, so there is nothing to decide.',
};
const INELIGIBLE = 'The owner must have an active account and an approved host application first.';

export function ListingReview({
  detail,
  category,
  locality,
  draft,
  busy,
  onDraft,
  onModerate,
  onBadge,
}: {
  detail: AdminPropertyDetail;
  category: string | undefined;
  locality: string | undefined;
  draft: ListingDraft;
  busy: boolean;
  onDraft: (draft: ListingDraft) => void;
  onModerate: (action: AdminPropertyModerationAction) => void;
  onBadge: (action: AdminPropertyVerificationAction) => void;
}) {
  const [tab, setTab] = useState('moderation');
  const decisions = DECISIONS[detail.status] ?? [];
  const eligible = ownerIsEligible(detail);
  const verified = detail.verification_status === 'verified';
  const rooms = detail.rooms.filter((room) => room.is_active);
  const beds = rooms.reduce((sum, room) => sum + room.total_beds, 0);
  const free = rooms.reduce((sum, room) => sum + room.available_beds, 0);
  const rules = [
    detail.gender_policy && `Residents: ${words(detail.gender_policy)}`,
    detail.food_policy && `Food: ${words(detail.food_policy)}`,
    detail.visitor_policy && `Visitors: ${words(detail.visitor_policy)}`,
    detail.smoking_policy && `Smoking: ${words(detail.smoking_policy)}`,
    detail.curfew_time && `Curfew: ${detail.curfew_time}`,
  ].filter(Boolean);
  const lastReason =
    detail.status === 'suspended'
      ? detail.suspension_reason
      : (detail.rejection_reason ?? detail.review_notes);
  return (
    <div className="space-y-3.5 pt-3">
      <ListingPhotos images={detail.images} />

      <div className="flex flex-wrap items-center gap-1.5">
        <StatePill state={LISTING[detail.status]} srPrefix="Listing: " />
        <StatePill state={BADGE[detail.verification_status]} srPrefix="Badge: " />
        <Link
          to={propertyPreviewPath(detail.slug)}
          className="ml-auto inline-flex min-h-6 items-center gap-1 text-xs leading-4 font-semibold text-console-accent-strong pointer-coarse:min-h-11"
        >
          <Eye aria-hidden="true" className="h-3.5 w-3.5" />
          Student view
        </Link>
      </div>

      <section
        aria-label="Listing details"
        className="rounded-xl border border-console-line bg-console-canvas px-3 py-2"
      >
        <dl>
          <Field label="Owner">
            <Person name={detail.owner_name} email={detail.owner_email} />
            {!eligible && (
              <span className="block text-rose-800">
                Account {detail.owner_account_status}, host application{' '}
                {detail.owner_application_status
                  ? words(detail.owner_application_status)
                  : 'missing'}
              </span>
            )}
          </Field>
          <Field label="Type">
            {[category, detail.gender_policy && words(detail.gender_policy), locality]
              .filter(Boolean)
              .join(' · ') || '—'}
          </Field>
          <Field label="Rent">
            {range(rooms.map((room) => room.monthly_rent))}
            {rooms.length > 0 && '/mo'}
          </Field>
          <Field label="Deposit">{range(rooms.map((room) => room.security_deposit))}</Field>
          <Field label="Capacity">
            {rooms.length} {rooms.length === 1 ? 'room type' : 'room types'} · {beds} beds · {free}{' '}
            free
          </Field>
          <Field label="Submitted">
            {detail.submitted_at ? auditExactTime(detail.submitted_at) : 'Not submitted'}
          </Field>
          {detail.location ? (
            <Field label="Full address">
              {detail.location.private_full_address}
              <span className="block text-[11px] leading-4 text-muted">
                Private: students do not see this
              </span>
            </Field>
          ) : (
            <Field label="Address">
              <span className="text-rose-800">No location saved.</span>
            </Field>
          )}
          {lastReason && (
            <Field label="Last decision">
              <span className="whitespace-pre-wrap">{lastReason}</span>
            </Field>
          )}
        </dl>
        <details className="mt-1 border-t border-console-line pt-1">
          <summary className="cursor-pointer py-1 text-xs leading-5 font-semibold text-console-accent-strong">
            Description, rooms, public address and rules
          </summary>
          <div className="space-y-2 pb-1 text-[13px] leading-5 text-ink">
            <p className="wrap-anywhere whitespace-pre-wrap">
              {detail.description || 'No description.'}
            </p>
            <ul aria-label="Rooms" className="list-none space-y-1 p-0">
              {rooms.map((room) => (
                <li key={room.id}>
                  {sharingLabel(room.sharing_type)}: {formatRupees(room.monthly_rent)}/mo, deposit{' '}
                  {formatRupees(room.security_deposit)}, {room.available_beds} of {room.total_beds}{' '}
                  beds free
                  {room.additional_charges && `. Extra: ${room.additional_charges}`}
                </li>
              ))}
            </ul>
            {detail.location && <p>Public address: {detail.location.public_address_text}</p>}
            <p>{rules.join(' · ') || 'No house rules given.'}</p>
          </div>
        </details>
      </section>

      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List
          aria-label="Review actions"
          className="flex gap-1 rounded-[10px] border border-console-line bg-[#eeedf5] p-1"
        >
          <Tabs.Trigger value="moderation" className={REVIEW_TAB}>
            Moderation
          </Tabs.Trigger>
          <Tabs.Trigger value="badge" className={REVIEW_TAB}>
            Verified badge
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="moderation" className="space-y-3 pt-3">
          {decisions.length > 0 ? (
            <>
              <Notes
                id="listing-review-notes"
                label="Review notes (required)"
                hint="Sent to the owner. Don’t name anyone who reported the listing."
                value={draft.notes}
                max={2000}
                placeholder="Explain the outcome or what the owner must change"
                onChange={(notes) => onDraft({ ...draft, notes })}
              />
              {(detail.status === 'approved' || detail.status === 'suspended') && (
                <Notes
                  id="listing-internal-note"
                  label="Internal note (optional)"
                  hint={
                    detail.status === 'approved'
                      ? 'Admins only. Saved only when suspending.'
                      : 'Admins only'
                  }
                  value={draft.internal}
                  max={2000}
                  placeholder="Context for other administrators"
                  onChange={(internal) => onDraft({ ...draft, internal })}
                />
              )}
              {detail.status === 'pending_review' && !eligible && (
                <p className={REVIEW_BANNER}>{INELIGIBLE} Approval is blocked until then.</p>
              )}
              {detail.status === 'changes_requested' && (
                <p className={REVIEW_BANNER}>
                  Waiting for the owner to submit again. Until then you can only reject.
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                {decisions.map((action) => (
                  <Button
                    key={action}
                    size="medium"
                    variant={BUTTONS[action].look === 'main' ? 'primary' : 'secondary'}
                    className={LOOKS[BUTTONS[action].look]}
                    disabled={busy || (action === 'approve' && !eligible)}
                    onClick={() => onModerate(action)}
                  >
                    {BUTTONS[action].label}
                  </Button>
                ))}
              </div>
            </>
          ) : (
            <p className="text-[13px] leading-5 text-ink">{CLOSED[detail.status]}</p>
          )}
        </Tabs.Content>

        <Tabs.Content value="badge" className="space-y-3 pt-3">
          {verified && detail.verified_at && (
            <p className="text-[13px] leading-5 text-ink">
              Awarded {auditExactTime(detail.verified_at)}.
            </p>
          )}
          {verified || (detail.status === 'approved' && eligible) ? (
            <>
              <Notes
                id="listing-badge-note"
                label={verified ? 'Reason for removal (required)' : 'Badge note (optional)'}
                hint="Sent to the owner"
                value={draft.reason}
                max={1000}
                placeholder={
                  verified ? 'Why this listing loses the badge' : 'What was checked for the badge'
                }
                onChange={(reason) => onDraft({ ...draft, reason })}
              />
              <Button
                size="medium"
                variant={verified ? 'secondary' : 'primary'}
                className={`w-full ${verified ? LOOKS.danger : LOOKS.main}`}
                disabled={busy}
                onClick={() => onBadge(verified ? 'remove' : 'award')}
              >
                {verified ? (
                  <ShieldOff aria-hidden="true" className="h-4 w-4" />
                ) : (
                  <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                )}
                {verified ? 'Remove Verified badge' : 'Award Verified badge'}
              </Button>
            </>
          ) : (
            <p className={REVIEW_BANNER}>
              {detail.status === 'approved'
                ? INELIGIBLE
                : 'Only an approved listing can receive the Verified badge.'}
            </p>
          )}
        </Tabs.Content>
      </Tabs.Root>

      <p className="text-center text-[11px] leading-4 text-console-muted">
        Every decision is logged in the append-only{' '}
        <AuditLink target={detail.id}>Audit Log</AuditLink>
      </p>
    </div>
  );
}
