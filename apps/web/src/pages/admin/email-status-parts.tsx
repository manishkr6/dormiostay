import { useState } from 'react';
import type { EmailRecipient, EmailStatus } from '../../lib/email-status-api';
import { initials, STATUS_LABELS, tintOf } from '../../lib/email-status-format';
import { cn } from '../../lib/utils';
import { STATUS_COLORS } from './email-status-styles';

const TINTS = [
  'bg-[#EDE9FE] text-[#43309F]',
  'bg-[#E0F2FE] text-[#075985]',
  'bg-[#DCFCE7] text-[#166534]',
  'bg-[#FEF3C7] text-[#92400E]',
  'bg-[#FCE7F3] text-[#9D174D]',
  'bg-[#E0E7FF] text-[#3730A3]',
];

export const Dot = ({ className }: { className: string }) => (
  <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0 rounded-full', className)} />
);

export function StatusChip({ status }: { status: EmailStatus }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#EAE6F2] bg-white px-2 py-0.5 text-xs leading-4 font-medium text-[#1B1638]">
      <Dot className={STATUS_COLORS[status]} />
      {STATUS_LABELS[status]}
    </span>
  );
}

export function RecipientAvatar({
  recipient,
  large = false,
}: {
  recipient: EmailRecipient;
  large?: boolean;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const shape = cn('shrink-0 rounded-full', large ? 'h-12 w-12 text-base' : 'h-8 w-8 text-xs');
  const url = recipient.avatar_url;
  return url?.startsWith('https://') && url !== failedUrl ? (
    <img
      src={url}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(url)}
      className={cn(shape, 'object-cover')}
    />
  ) : (
    <span
      aria-hidden="true"
      className={cn(
        shape,
        'inline-flex items-center justify-center leading-none font-semibold',
        TINTS[tintOf(recipient.email, TINTS.length)],
      )}
    >
      {initials(recipient.full_name ?? recipient.email)}
    </span>
  );
}
