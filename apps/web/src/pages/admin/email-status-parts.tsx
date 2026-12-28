import { useState } from 'react';
import type { EmailRecipient } from '../../lib/email-status-api';
import { initials, tintOf } from '../../lib/email-status-format';
import { cn } from '../../lib/utils';

const TINTS = [
  'bg-[#EDE9FE] text-[#43309F]',
  'bg-[#E0F2FE] text-[#075985]',
  'bg-[#DCFCE7] text-[#166534]',
  'bg-[#FEF3C7] text-[#92400E]',
  'bg-[#FCE7F3] text-[#9D174D]',
  'bg-[#E0E7FF] text-[#3730A3]',
];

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
