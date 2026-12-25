import { CheckCircle2 } from 'lucide-react';
import type { PublicPropertySearchItem } from '../../lib/public-discovery-api';
import { cn } from '../../lib/utils';

const TAG = 'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold';
const GENDER = {
  girls: { label: 'Girls', tone: 'bg-[#FDE6EE] text-[#9D174D]' },
  boys: { label: 'Boys', tone: 'bg-[#E0EDFF] text-[#1E40AF]' },
  coed: { label: 'Co-ed', tone: 'bg-[#EDE9FE] text-[#4C28D4]' },
} as const;

/** The pastel facts shared by the Explore cards and the map preview. */
export function StayTags({
  item,
  className,
}: {
  item: Pick<PublicPropertySearchItem, 'gender_policy' | 'verification_status'>;
  className?: string;
}) {
  const gender = item.gender_policy ? GENDER[item.gender_policy] : null;
  return (
    <>
      {gender && <span className={cn(TAG, gender.tone, className)}>{gender.label}</span>}
      {item.verification_status === 'verified' && (
        <span className={cn(TAG, 'bg-[#DDF6E9] text-[#116644]', className)}>
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          Verified
        </span>
      )}
    </>
  );
}
