import { CircleAlert, CircleCheck, Clock, LoaderCircle, Send } from 'lucide-react';
import { EMAIL_STATUSES, type EmailStatus } from '../../lib/email-status-api';
import type { StateStyle } from './host-styles';

export const EMAIL: Record<EmailStatus, StateStyle> = {
  queued: { label: 'Queued', hue: 'blue', icon: Clock },
  sending: { label: 'Sending', hue: 'sky', icon: LoaderCircle },
  accepted_by_provider: { label: 'Accepted', hue: 'violet', icon: Send },
  delivered: { label: 'Delivered', hue: 'emerald', icon: CircleCheck },
  failed: { label: 'Failed', hue: 'rose', icon: CircleAlert },
};

export type StatusTab = 'all' | EmailStatus;
export const STATUS_TABS: StatusTab[] = ['all', ...EMAIL_STATUSES];
export const STATUS_FILTERS = STATUS_TABS.map((key) => ({
  key,
  label: key === 'all' ? 'All' : EMAIL[key].label,
}));
export const CATEGORY_PILL =
  'inline-flex max-w-full items-center rounded-full border border-console-line bg-[#f6f5fb] px-2 text-[11px] leading-[18px] font-medium text-console-muted';
export const emailRowId = ({ id }: { id: string }) => `email-${id}`;
