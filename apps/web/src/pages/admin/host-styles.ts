import {
  Ban,
  CircleCheck,
  CircleX,
  FilePen,
  FileUp,
  MessageCircleQuestionMark,
  Send,
  UserCheck,
  UserX,
  type LucideIcon,
} from 'lucide-react';
import type { AdminHostApplicationSummary, OwnerAccountStatus } from '../../lib/admin-hosts-api';
import type { Hue } from '../../lib/console-colors';
import type {
  DocumentType,
  HostApplicationStatus,
  VerificationDocument,
} from '../../lib/host-application-api';

/** Every state has its own icon and word, so colour is never the only sign. */
export interface StateStyle {
  label: string;
  hue: Hue;
  icon: LucideIcon;
}
export const APPLICATION: Record<HostApplicationStatus, StateStyle> = {
  submitted: { label: 'Submitted', hue: 'blue', icon: Send },
  needs_info: { label: 'Needs info', hue: 'amber', icon: MessageCircleQuestionMark },
  approved: { label: 'Approved', hue: 'emerald', icon: CircleCheck },
  rejected: { label: 'Rejected', hue: 'rose', icon: CircleX },
  draft: { label: 'Draft', hue: 'slate', icon: FilePen },
};
export const ACCOUNT: Record<OwnerAccountStatus, StateStyle> = {
  active: { label: 'Active', hue: 'emerald', icon: UserCheck },
  suspended: { label: 'Suspended', hue: 'rose', icon: UserX },
  banned: { label: 'Banned', hue: 'rose', icon: Ban },
};
export const DOCUMENT: Record<VerificationDocument['status'], StateStyle> = {
  uploaded: { label: 'Uploaded', hue: 'blue', icon: FileUp },
  verified: { label: 'Verified', hue: 'emerald', icon: CircleCheck },
  rejected: { label: 'Rejected', hue: 'rose', icon: CircleX },
};
export const DOCUMENT_TYPES: Record<DocumentType, string> = {
  government_id: 'Government ID',
  property_proof: 'Property proof',
  business_license: 'Business license',
  other: 'Other document',
};

/** The API decides on, and issues document links for, only these. */
export const isOpen = (status: HostApplicationStatus) =>
  status === 'submitted' || status === 'needs_info';
export const rowButtonId = ({ id }: Pick<AdminHostApplicationSummary, 'id'>) => `host-${id}`;

export type HostFilter = 'all' | HostApplicationStatus;
export const HOST_FILTERS: { key: HostFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'submitted', label: 'Submitted' },
  { key: 'needs_info', label: 'Needs info' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'draft', label: 'Draft' },
];
