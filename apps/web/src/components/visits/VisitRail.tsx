import type { ReactNode } from 'react';
import { formatVisitTime, type VisitStatus } from '../../../../visits';
import { cn } from '../../lib/utils';

/** Amber waits for the owner, indigo waits for the student, emerald is agreed. */
const DOTS: Partial<Record<VisitStatus, string>> = {
  pending: 'bg-[#F59E0B]',
  reschedule_requested: 'bg-[#5B3FF6]',
  accepted: 'bg-[#10B981]',
  confirmed: 'bg-[#10B981]',
};

/** A list along one vertical line. Its rows are `VisitRailRow`s, however deep they are nested. */
export function VisitRail({
  children,
  className,
  tone = 'emerald',
}: {
  children: ReactNode;
  className?: string;
  tone?: 'amber' | 'emerald';
}) {
  return (
    <div className={cn('relative', className)}>
      <span
        aria-hidden="true"
        className={cn(
          'absolute bottom-0 left-[121px] top-6 hidden w-0.5 sm:block',
          tone === 'amber'
            ? 'bg-gradient-to-b from-[#F59E0B]/50 via-[#FCD34D]/60 to-transparent'
            : 'bg-gradient-to-b from-[#10B981]/50 via-[#C4B5FD]/60 to-transparent',
        )}
      />
      {children}
    </div>
  );
}

/** One visit beside its date and time in India and a colored status dot. */
export function VisitRailRow({
  at,
  status,
  children,
}: {
  at: string;
  status: VisitStatus;
  children: ReactNode;
}) {
  // "Sat, 14 Nov, 6:00 pm IST"
  const parts = formatVisitTime(at).split(', ');
  const datePart = parts.length >= 3 ? `${parts[0]}, ${parts[1]}` : (parts[0] ?? '');
  const timePart = parts.at(-1) ?? '';

  return (
    <li className="block sm:grid sm:grid-cols-[108px_28px_minmax(0,1fr)] sm:items-start">
      <div
        aria-hidden="true"
        className="hidden select-none flex-col items-end pr-3 pt-4 text-right sm:flex"
      >
        <span className="whitespace-nowrap text-[12.5px] font-bold leading-4 text-[#1E1B4B]">
          {datePart}
        </span>
        <span className="mt-1 whitespace-nowrap text-[11px] font-medium uppercase leading-4 tabular-nums text-[#64748B]">
          {timePart}
        </span>
      </div>
      <div className="hidden justify-center pt-[18px] sm:flex">
        <span
          aria-hidden="true"
          data-testid={`visit-dot-${status}`}
          className={cn(
            'relative h-3 w-3 rounded-full ring-4 ring-[#F4F3FA]',
            DOTS[status] ?? 'bg-[#94A3B8]',
          )}
        />
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}
