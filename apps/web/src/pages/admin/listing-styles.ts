import {
  Archive,
  BadgeCheck,
  CircleCheck,
  CircleX,
  EyeOff,
  FilePen,
  Hourglass,
  PencilLine,
  Shield,
} from 'lucide-react';
import type {
  AdminPropertyDetail,
  AdminPropertyModerationAction,
} from '../../lib/admin-properties-api';
import type { PropertyStatus, PropertyVerificationStatus } from '../../lib/properties-api';
import type { StateStyle } from './host-styles';

export const LISTING: Record<PropertyStatus, StateStyle> = {
  pending_review: { label: 'Pending review', hue: 'amber', icon: Hourglass },
  changes_requested: { label: 'Changes requested', hue: 'blue', icon: PencilLine },
  approved: { label: 'Approved', hue: 'emerald', icon: CircleCheck },
  rejected: { label: 'Rejected', hue: 'rose', icon: CircleX },
  suspended: { label: 'Suspended', hue: 'rose', icon: EyeOff },
  draft: { label: 'Draft', hue: 'slate', icon: FilePen },
  archived: { label: 'Archived', hue: 'slate', icon: Archive },
};
export const BADGE: Record<PropertyVerificationStatus, StateStyle> = {
  verified: { label: 'Verified', hue: 'violet', icon: BadgeCheck },
  unverified: { label: 'Not verified', hue: 'slate', icon: Shield },
};

export type ListingFilter = 'all' | PropertyStatus;
export const LISTING_FILTERS: { key: ListingFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'pending_review', label: 'Pending review' },
  { key: 'changes_requested', label: 'Changes requested' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'suspended', label: 'Suspended' },
  { key: 'draft', label: 'Draft' },
  { key: 'archived', label: 'Archived' },
];
export type BadgeFilter = PropertyVerificationStatus | null;

/** What the API accepts in each status. Nothing can be decided in the others. */
export const DECISIONS: Partial<Record<PropertyStatus, AdminPropertyModerationAction[]>> = {
  pending_review: ['approve', 'request_changes', 'reject'],
  changes_requested: ['reject'],
  approved: ['request_changes', 'suspend'],
  suspended: ['restore'],
};

/** The API approves a listing, and awards the badge, only for such an owner. */
export const ownerIsEligible = (detail: AdminPropertyDetail) =>
  detail.owner_account_status === 'active' && detail.owner_application_status === 'approved';

export const listingRowId = ({ id }: { id: string }) => `listing-${id}`;
