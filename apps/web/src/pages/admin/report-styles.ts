import {
  BadgeIndianRupee,
  CircleCheck,
  CircleQuestionMark,
  CircleSlash,
  Flag,
  Hourglass,
  House,
  ImageOff,
  MessageSquareQuote,
  OctagonAlert,
  SearchCheck,
  ShieldAlert,
  TriangleAlert,
  UserRound,
  UserX,
  type LucideIcon,
} from 'lucide-react';
import type { Hue } from '../../lib/console-colors';
import {
  isOpenReport,
  type AdminReportDetail,
  type ModerationHistoryItem,
  type ReportReason,
  type ReportStatus,
  type ReportTargetType,
} from '../../lib/reports-api';
import type { StateStyle } from './host-styles';

// Admins see the raw status names; the reporter's page softens two of them.
export const REPORT: Record<ReportStatus, StateStyle> = {
  pending: { label: 'Pending', hue: 'amber', icon: Hourglass },
  under_investigation: { label: 'Investigating', hue: 'blue', icon: SearchCheck },
  action_required: { label: 'Action required', hue: 'rose', icon: TriangleAlert },
  resolved: { label: 'Resolved', hue: 'emerald', icon: CircleCheck },
  dismissed: { label: 'Dismissed', hue: 'slate', icon: CircleSlash },
};
/** A reported user can be an owner or a tenant; the list does not say which. */
export const TARGET: Record<ReportTargetType, StateStyle> = {
  listing: { label: 'Listing', hue: 'blue', icon: House },
  user: { label: 'User', hue: 'violet', icon: UserRound },
  review: { label: 'Review', hue: 'amber', icon: MessageSquareQuote },
};
/** Rose is for a danger to people or their money. */
export const REASON: Record<ReportReason, { hue: Hue; icon: LucideIcon }> = {
  inaccurate_details: { hue: 'amber', icon: ImageOff },
  fake_or_scam: { hue: 'rose', icon: ShieldAlert },
  wrong_price_or_availability: { hue: 'amber', icon: BadgeIndianRupee },
  unsafe: { hue: 'rose', icon: OctagonAlert },
  inappropriate_content: { hue: 'violet', icon: Flag },
  harassment: { hue: 'rose', icon: UserX },
  fraud: { hue: 'rose', icon: ShieldAlert },
  no_show_or_misconduct: { hue: 'blue', icon: UserX },
  other: { hue: 'slate', icon: CircleQuestionMark },
};

export type ReportFilter = 'all' | 'open' | ReportStatus;
export const REPORT_FILTERS: { key: ReportFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'All open' },
  { key: 'pending', label: 'Pending' },
  { key: 'under_investigation', label: 'Investigating' },
  { key: 'action_required', label: 'Action required' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'dismissed', label: 'Dismissed' },
];
export type TargetFilter = ReportTargetType | '';

export const HISTORY: Record<ModerationHistoryItem['action'], string> = {
  investigate: 'Started investigation',
  require_action: 'Marked action required',
  resolve: 'Resolved',
  dismiss: 'Dismissed',
  hide_listing: 'Hid the listing',
  suspend_user: 'Suspended the account',
  restore_listing: 'Restored the listing to changes requested',
  reactivate_user: 'Reactivated the account',
  hide_review: 'Hid the review',
  restore_review: 'Restored the review',
};

export type ReportAction =
  | 'investigate'
  | 'require_action'
  | 'resolve'
  | 'dismiss'
  | 'hide_listing'
  | 'suspend_user'
  | 'suspend_only'
  | 'reactivate_user'
  | 'restore_listing'
  | 'hide_review'
  | 'restore_review';
// Delivery copy follows the API: listing notices in the app never contain the reason, account
// notices do, and the email is queued separately and may not be delivered.
export const ACTIONS: Record<
  ReportAction,
  {
    label: string;
    effect: string;
    /** The message after it was saved. */
    done: string;
    /** Acts on the listing or the account, and sends a reason to that user. */
    sanction?: true;
    look: 'main' | 'plain' | 'good' | 'danger';
  }
> = {
  investigate: {
    label: 'Start investigation',
    effect: 'The report moves to “investigating”.',
    done: 'Investigation started.',
    look: 'main',
  },
  require_action: {
    label: 'Mark action required',
    effect: 'The report moves to “action required”.',
    done: 'Report marked as action required.',
    look: 'plain',
  },
  resolve: {
    label: 'Resolve',
    effect:
      'The report is closed for good and the reporter is notified. No sanction is applied by this.',
    done: 'Report resolved. The reporter gets an in-app notice.',
    look: 'good',
  },
  dismiss: {
    label: 'Dismiss',
    effect: 'The report is closed for good and the reporter is notified.',
    done: 'Report dismissed. The reporter gets an in-app notice.',
    look: 'plain',
  },
  hide_listing: {
    label: 'Hide listing and resolve',
    effect:
      'The listing is hidden from search and this report is resolved. The owner gets a general in-app notice and sees the reason on their listing.',
    done: 'Listing hidden and report resolved.',
    sanction: true,
    look: 'danger',
  },
  suspend_user: {
    label: 'Suspend account and resolve',
    effect:
      'The user is signed out everywhere and this report is resolved. Their in-app notice includes the reason, but they can read it only after reactivation.',
    done: 'Account suspended and report resolved.',
    sanction: true,
    look: 'danger',
  },
  suspend_only: {
    label: 'Suspend account',
    effect:
      'The user is signed out everywhere. Their in-app notice includes the reason, but they can read it only after reactivation. This report does not change.',
    done: 'Account suspended.',
    sanction: true,
    look: 'danger',
  },
  reactivate_user: {
    label: 'Reactivate account',
    effect:
      'The user can sign in again. Their in-app notice includes the reason. This report does not change.',
    done: 'Account reactivated.',
    sanction: true,
    look: 'main',
  },
  restore_listing: {
    label: 'Restore to changes requested',
    effect:
      'The owner can edit and resubmit the listing, which stays hidden until it is approved again. They get a general in-app notice and see the reason on their listing.',
    done: 'Listing restored to changes requested.',
    sanction: true,
    look: 'main',
  },
  hide_review: {
    label: 'Hide review and resolve',
    effect:
      'The review is hidden from public view and excluded from rating averages, and this report is resolved.',
    done: 'Review hidden and report resolved.',
    sanction: true,
    look: 'danger',
  },
  restore_review: {
    label: 'Restore review',
    effect:
      'The review becomes publicly visible again and counts toward rating averages. This report does not change.',
    done: 'Review restored.',
    sanction: true,
    look: 'main',
  },
};

/** What the API accepts for this report now. */
export function availableActions(report: AdminReportDetail): ReportAction[] {
  const open = isOpenReport(report.status);
  const actions: ReportAction[] = [];
  if (report.status === 'pending') actions.push('investigate');
  if (report.status === 'pending' || report.status === 'under_investigation')
    actions.push('require_action');
  if (open) actions.push('resolve', 'dismiss');
  if (open && report.listing?.status === 'approved') actions.push('hide_listing');
  if (report.listing?.status === 'suspended') actions.push('restore_listing');
  if (open && report.review?.status === 'published' && !report.review.deleted_at)
    actions.push('hide_review');
  if (report.review?.status === 'hidden' && !report.review.deleted_at)
    actions.push('restore_review');
  if (report.user?.account_status === 'active')
    actions.push(open ? 'suspend_user' : 'suspend_only');
  if (report.user?.account_status === 'suspended') actions.push('reactivate_user');
  return actions;
}

export const reportRowId = ({ id }: { id: string }) => `report-${id}`;
