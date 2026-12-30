import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../../lib/utils';

export type HostTone = 'neutral' | 'draft' | 'submitted' | 'warning' | 'error' | 'success';

const PILL_STYLES: Record<HostTone, string> = {
  neutral: 'border-[#E2E8F0] bg-[#F1F5F9] text-[#475569]',
  draft: 'border-[#DDD6FE] bg-[#EFEAFE] text-[#4338CA]',
  submitted: 'border-[#C7D2FE] bg-[#EEF2FF] text-[#3730A3]',
  warning: 'border-[#FDE68A] bg-[#FEF3C7] text-[#92400E]',
  error: 'border-[#FECACA] bg-[#FEE2E2] text-[#991B1B]',
  success: 'border-[#A7F3D0] bg-[#DCFCE7] text-[#047857]',
};

export function Pill({
  tone,
  className,
  children,
}: {
  tone: HostTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'host-pill inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold',
        PILL_STYLES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** The label of a field that the server requires. `aria-required` says so to screen readers. */
export function RequiredLabel({ children }: { children: string }) {
  return (
    <>
      {children}
      <span aria-hidden="true" className="ml-0.5 text-[#B91C1C]">
        *
      </span>
    </>
  );
}

/** One numbered part of the application. The number becomes a solid emerald check once complete. */
export function StepCard({
  number,
  id,
  icon,
  title,
  description,
  complete,
  progress,
  highlighted = false,
  children,
}: {
  number: string;
  id: string;
  icon?: ReactNode;
  title: ReactNode;
  description: string;
  complete: boolean;
  progress: string;
  highlighted?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn(
        'rounded-2xl border bg-white p-4 transition-all duration-300 sm:p-6 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_32px_-18px_rgba(35,30,92,0.12)]',
        highlighted ? 'border-[#5B3FF6] ring-4 ring-[#5B3FF6]/15' : 'border-[#EAE7F2]',
      )}
    >
      <div className="mb-5 flex items-start gap-3">
        <span
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-sm font-semibold tabular-nums',
            complete
              ? 'border-[#10B981] bg-[#10B981] text-white shadow-xs'
              : 'border-[#DDD6FE] bg-[#EFEAFE] text-[#231E5C]',
          )}
        >
          {complete ? (
            <>
              <Check aria-hidden="true" className="h-4 w-4 stroke-[2.5]" />
              <span className="sr-only">Step {number} complete</span>
            </>
          ) : (
            (icon ?? number)
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id={id}
              tabIndex={-1}
              className="scroll-mt-[calc(var(--nav-offset)+68px)] text-[1.2rem]! leading-snug! text-[#231E5C] focus:outline-none sm:text-xl! sm:leading-7! lg:scroll-mt-[calc(var(--nav-offset)+16px)]"
            >
              {title}
            </h2>
            <Pill tone={complete ? 'success' : 'neutral'} className="shrink-0 whitespace-nowrap">
              <span className="tabular-nums">{progress}</span>
            </Pill>
          </div>
          <p className="mt-1 text-sm text-muted">{description}</p>
        </div>
      </div>
      {children}
    </section>
  );
}
