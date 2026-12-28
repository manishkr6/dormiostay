import { EMAIL_STATUSES, type EmailStatus } from '../../lib/email-status-api';

export const CARD =
  'rounded-2xl border border-[#EAE6F2] bg-white shadow-[0_1px_2px_rgba(27,22,56,0.04)]';
export const MICRO =
  'text-[11px]! leading-4! font-sans font-semibold tracking-wider text-muted uppercase';
export const STATUS_COLORS: Record<EmailStatus, string> = {
  queued: 'bg-[#D97706]',
  sending: 'bg-[#0284C7]',
  accepted_by_provider: 'bg-[#6D4AFF]',
  delivered: 'bg-[#0EA371]',
  failed: 'bg-[#BE123C]',
};

export type StatusTab = 'all' | EmailStatus;
export const STATUS_TABS: StatusTab[] = ['all', ...EMAIL_STATUSES];
