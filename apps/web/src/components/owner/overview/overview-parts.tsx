import type { LucideIcon } from 'lucide-react';
import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '../../../lib/utils';
import { TONES, type Tone } from './overview-styles';

export function IconBadge({ icon: Icon, tone = 'violet' }: { icon: LucideIcon; tone?: Tone }) {
  return (
    <span
      className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', TONES[tone])}
    >
      <Icon aria-hidden="true" className="h-4 w-4" />
    </span>
  );
}

export function CardHeading({
  id,
  icon,
  tone = 'violet',
  title,
  pill,
  action,
}: {
  id: string;
  icon: LucideIcon;
  tone?: Tone;
  title: string;
  pill?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        <IconBadge icon={icon} tone={tone} />
        <h2
          id={id}
          className="font-heading text-base! font-semibold! leading-6! text-[#231E5C] sm:text-lg! lg:max-xl:text-base!"
        >
          {title}
        </h2>
        {pill}
      </div>
      {action}
    </div>
  );
}

export function ArrowLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="inline-flex min-h-9 items-center gap-1 rounded-lg text-xs font-semibold text-[#5B3FF6] hover:text-[#4330C8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
    >
      {children}
      <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
    </Link>
  );
}
