import type { ReactNode } from 'react';
import { CheckCircle2, UserRound, Users } from 'lucide-react';
import type { GenderPolicy } from '../../lib/properties-api';
import type { PublicPropertySearchItem } from '../../lib/public-discovery-api';
import { cn } from '../../lib/utils';

const TAG =
  'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold backdrop-blur-xs';

const GENDER_TAG_META: Record<
  GenderPolicy,
  {
    label: string;
    tone: string;
    icon: ReactNode;
  }
> = {
  girls: {
    label: 'Girls',
    tone: 'border-[#FBCFE8] bg-[#FDF2F8]/95 text-[#BE185D]',
    icon: <UserRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
  },
  boys: {
    label: 'Boys',
    tone: 'border-[#BFDBFE] bg-[#EFF6FF]/95 text-[#1D4ED8]',
    icon: <UserRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
  },
  coed: {
    label: 'Co-ed',
    tone: 'border-[#DDD6FE] bg-[#F5F3FF]/95 text-[#5B3FF6]',
    icon: <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
  },
};

/** The pastel facts shared by the Explore cards and the map preview. */
export function StayTags({
  item,
  className,
}: {
  item: Pick<PublicPropertySearchItem, 'gender_policy' | 'verification_status'>;
  className?: string;
}) {
  const gender = item.gender_policy ? GENDER_TAG_META[item.gender_policy] : null;
  return (
    <>
      {gender && (
        <span className={cn(TAG, gender.tone, className)}>
          <span className="flex shrink-0 items-center [&_svg]:h-3 [&_svg]:w-3" aria-hidden="true">
            {gender.icon}
          </span>
          {gender.label}
        </span>
      )}
      {item.verification_status === 'verified' && (
        <span className={cn(TAG, 'border-[#A7F3D0] bg-[#DCFCE7]/95 text-[#047857]', className)}>
          <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
          Verified
        </span>
      )}
    </>
  );
}
