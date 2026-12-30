import * as Tabs from '@radix-ui/react-tabs';
import { ArrowRight, Eye, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/button';
import { auditExactTime } from '../../lib/audit-format';
import { propertyPreviewPath } from '../../lib/property-detail-api';
import { isOpenReport, type AdminReportDetail } from '../../lib/reports-api';
import { StatePill } from './host-parts';
import {
  ACTIONS,
  availableActions,
  HISTORY,
  REPORT,
  TARGET,
  type ReportAction,
} from './report-styles';
import { Person } from './person-parts';
import { AuditLink, Field, Notes } from './review-parts';
import { REVIEW_TAB, REVIEW_TITLE } from './review-styles';

export interface ReportDraft {
  /** For Admins only. */
  note: string;
  /** For the affected user. */
  reason: string;
}

const LOOKS = {
  main: 'col-span-2 bg-linear-to-r from-console-accent to-indigo-600 text-sm!',
  plain: 'border-console-line! px-2! text-[13px]!',
  good: 'border-emerald-300! bg-emerald-50! px-2! text-[13px]! text-emerald-800! hover:bg-emerald-100!',
  danger: 'col-span-2 border-rose-300! px-2! text-[13px]! text-rose-700! hover:bg-rose-50!',
};
const LINK =
  'inline-flex min-h-6 items-center gap-1 text-xs leading-4 font-semibold text-console-accent-strong pointer-coarse:min-h-11';

function Target({ report: { listing, user, review } }: { report: AdminReportDetail }) {
  if (review)
    return (
      <>
        <Field label="Review">
          <span className="font-semibold text-console-ink">
            {review.rating} / 5 stars · {review.property_name}
          </span>
          <span className="block text-xs text-muted">
            Status: {review.status}
            {review.deleted_at ? ' · deleted by author' : ''}
          </span>
          {review.comment && (
            <span className="mt-1 block min-w-0 [overflow-wrap:anywhere] rounded-lg border border-console-line bg-surface px-2.5 py-2 text-xs whitespace-pre-wrap text-ink">
              {review.comment}
            </span>
          )}
          <Link
            to={`/property/${encodeURIComponent(review.property_slug)}#reviews`}
            className={LINK}
          >
            <Eye aria-hidden="true" className="h-3.5 w-3.5" />
            View on listing
          </Link>
        </Field>
        <Field label="Author">
          <Person name={review.author_name} email={review.author_email} />
        </Field>
      </>
    );
  if (listing)
    return (
      <>
        <Field label="Listing">
          {listing.name}
          <span className="block text-xs text-muted">
            Status: {listing.status.replace(/_/g, ' ')}
          </span>
          <span className="flex flex-wrap gap-x-4">
            {/* The Listings page has no link to one listing, so this opens its status. */}
            <Link
              to={`/admin/properties?status=${encodeURIComponent(listing.status)}`}
              className={LINK}
            >
              Open in Listings
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
            </Link>
            <Link to={propertyPreviewPath(listing.slug)} className={LINK}>
              <Eye aria-hidden="true" className="h-3.5 w-3.5" />
              Student view
            </Link>
          </span>
        </Field>
        <Field label="Owner">
          <Person name={listing.owner_name} email={listing.owner_email} />
          <span className="block text-xs text-muted">Account: {listing.owner_account_status}</span>
        </Field>
      </>
    );
  if (user)
    return (
      <Field label={user.role === 'owner' ? 'Owner' : 'Tenant'}>
        <Person name={user.full_name} email={user.email} />
        <span className="block text-xs text-muted">Account: {user.account_status}</span>
        {/* Tenants have no page in the console. */}
        {user.role === 'owner' && (
          <Link to="/admin/hosts?status=all" className={LINK}>
            Open Hosts
            <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
          </Link>
        )}
      </Field>
    );
  return <Field label="Target">This target is no longer available.</Field>;
}

export function ReportReview({
  report,
  draft,
  disabled,
  onDraft,
  onChoose,
}: {
  report: AdminReportDetail;
  draft: ReportDraft;
  disabled: boolean;
  onDraft: (draft: ReportDraft) => void;
  onChoose: (action: ReportAction) => void;
}) {
  const [chosenTab, setTab] = useState<string | null>(null);
  const actions = availableActions(report);
  const decisions = actions.filter((action) => !ACTIONS[action].sanction);
  const sanctions = actions.filter((action) => ACTIONS[action].sanction);
  const tab = chosenTab ?? (decisions.length === 0 && sanctions.length > 0 ? 'target' : 'decision');
  const aboutListing = report.target_type === 'listing';
  const aboutReview = report.target_type === 'review';

  const note = (
    <Notes
      id="report-internal-note"
      label="Internal note (required)"
      hint="Admins only. Never sent to the reporter or the reported user."
      value={draft.note}
      max={2000}
      placeholder="Explain your finding or decision"
      onChange={(value) => onDraft({ ...draft, note: value })}
    />
  );
  const buttons = (list: ReportAction[]) => (
    <div className="grid grid-cols-2 gap-2">
      {list.map((action) => {
        const look = ACTIONS[action].look;
        return (
          <Button
            key={action}
            size="medium"
            variant={look === 'main' ? 'primary' : 'secondary'}
            className={
              // An odd one out takes the whole row.
              action === 'require_action' ? `col-span-2 ${LOOKS.plain}` : LOOKS[look]
            }
            disabled={disabled}
            onClick={() => onChoose(action)}
          >
            {ACTIONS[action].label}
          </Button>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-3.5 pt-3">
      {isOpenReport(report.status) && (
        <p className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-900">
          <ShieldAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          {aboutListing
            ? 'A report alone does not hide this listing or suspend the owner.'
            : aboutReview
              ? 'A report alone does not hide this review.'
              : 'A report alone does not suspend this account.'}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        <StatePill state={REPORT[report.status]} srPrefix="Status: " />
        <StatePill state={TARGET[report.target_type]} srPrefix="Target: " />
        {report.other_open_reports > 0 && (
          <span className="text-xs leading-5 text-muted">
            {report.other_open_reports} other open report
            {report.other_open_reports === 1 ? '' : 's'} on this target
          </span>
        )}
      </div>

      <section
        aria-label="Report details"
        className="rounded-xl border border-console-line bg-console-canvas px-3 py-2"
      >
        <dl>
          <Target report={report} />
          <Field label="Reporter">
            <Person name={report.reporter_name} email={report.reporter_email} />
            <span className="block text-xs text-muted capitalize">{report.reporter_role}</span>
          </Field>
          <Field label="Submitted">{auditExactTime(report.created_at)}</Field>
          <Field label="Details">
            <span className="whitespace-pre-wrap">{report.details}</span>
          </Field>
        </dl>
      </section>

      <Tabs.Root value={tab} onValueChange={setTab}>
        <Tabs.List
          aria-label="Review actions"
          className="flex gap-1 rounded-[10px] border border-console-line bg-[#eeedf5] p-1"
        >
          <Tabs.Trigger value="decision" className={REVIEW_TAB}>
            Decision
          </Tabs.Trigger>
          <Tabs.Trigger value="target" className={REVIEW_TAB}>
            {aboutListing ? 'Listing action' : aboutReview ? 'Review action' : 'Account action'}
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="decision" className="space-y-3 pt-3">
          {decisions.length > 0 ? (
            <>
              {note}
              {buttons(decisions)}
            </>
          ) : (
            <p className="text-[13px] leading-5 text-ink">
              This report is closed. Closed reports never reopen.
            </p>
          )}
        </Tabs.Content>

        <Tabs.Content value="target" className="space-y-3 pt-3">
          {sanctions.length > 0 ? (
            <>
              {note}
              <Notes
                id="report-user-reason"
                label="Reason for the affected user (required)"
                hint="Shown to them, and emailed if delivery works. Don’t identify the reporter or mention that there was a report."
                value={draft.reason}
                max={1000}
                placeholder="What they did wrong, or why this is being undone"
                onChange={(value) => onDraft({ ...draft, reason: value })}
              />
              {buttons(sanctions)}
            </>
          ) : (
            <p className="text-[13px] leading-5 text-ink">
              {aboutListing
                ? 'Only an approved listing can be hidden, and only from an open report. A hidden one can be restored here.'
                : 'There is no action for this account in its current state.'}
            </p>
          )}
        </Tabs.Content>
      </Tabs.Root>

      {report.history.length > 0 && (
        <section>
          <h3 className={REVIEW_TITLE}>Moderation history</h3>
          <ol
            aria-label="Moderation history"
            className="list-none space-y-2.5 border-l-2 border-violet-200 p-0 pl-3!"
          >
            {report.history.map((item) => (
              <li key={item.id} className="text-[13px] leading-5 wrap-anywhere text-ink">
                <span className="font-medium">{HISTORY[item.action]}</span>
                <span className="block text-[11px] leading-4 text-muted">
                  {item.admin_email} · {auditExactTime(item.created_at)}
                  {item.report_id === null ? ' · outside this report' : ''}
                </span>
                {item.internal_note && (
                  <span className="block whitespace-pre-wrap">Internal: {item.internal_note}</span>
                )}
                {item.user_facing_reason && (
                  <span className="block whitespace-pre-wrap">
                    For the user: {item.user_facing_reason}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      <p className="text-center text-[11px] leading-4 text-console-muted">
        Every decision is logged in the append-only{' '}
        <AuditLink target={report.id}>Audit Log</AuditLink>
      </p>
    </div>
  );
}
