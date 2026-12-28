import { CircleAlert, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../../components/ui/button';
import { HUES, type Hue } from '../../lib/console-colors';
import { cn } from '../../lib/utils';

export const GradientDot = () => (
  <span
    aria-hidden="true"
    className="ml-2.5 inline-block h-2.5 w-2.5 rounded-full bg-linear-to-br from-violet-500 to-indigo-500 align-middle"
  />
);

/** A card with a coloured top edge and a soft wash of the same hue. */
export function BentoCard({
  hue,
  lifted = false,
  children,
}: {
  hue: Hue;
  /** Something waits here, or it is selected: a stronger edge and shadow. */
  lifted?: boolean;
  children: ReactNode;
}) {
  return (
    <li
      className={cn(
        'relative flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-linear-to-b p-4 pt-5',
        (lifted && LIFTED[hue]) || HUES[hue].wash,
      )}
    >
      <span
        aria-hidden="true"
        className={cn('absolute inset-x-0 top-0 h-1 bg-linear-to-r', HUES[hue].bar)}
      />
      {children}
    </li>
  );
}
const LIFTED: Partial<Record<Hue, string>> = {
  amber: 'border-amber-300 from-amber-100/80 to-orange-50/60 shadow-lg shadow-amber-500/15',
  rose: 'border-rose-300 from-rose-100/70 to-rose-50/40 shadow-lg shadow-rose-500/10',
  emerald:
    'border-emerald-400 from-emerald-100/70 to-emerald-50/40 shadow-lg shadow-emerald-500/10',
  blue: 'border-blue-400 from-blue-100/70 to-blue-50/40 shadow-lg shadow-blue-500/10',
  violet: 'border-violet-400 from-violet-100/70 to-violet-50/40 shadow-lg shadow-violet-500/10',
};

export function IconTile({ hue, icon: Icon }: { hue: Hue; icon: LucideIcon }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-linear-to-br text-white shadow-md',
        HUES[hue].tile,
      )}
    >
      <Icon className="h-4 w-4" />
    </span>
  );
}

export function LoadingRows({ label = 'Loading audit log' }: { label?: string }) {
  const bar = 'host-shimmer block rounded-md';
  return (
    <div role="status" aria-label={label} className="divide-y divide-border">
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} aria-hidden="true" className="flex items-start gap-4 px-4 py-4">
          <span className={cn(bar, 'h-8 w-8 shrink-0 rounded-xl')} />
          <span className="flex-1 space-y-2.5">
            <span className={cn(bar, 'h-3.5 w-2/5')} />
            <span className={cn(bar, 'h-3 w-3/5')} />
          </span>
          <span className={cn(bar, 'hidden h-7 w-44 shrink-0 lg:block')} />
          <span className={cn(bar, 'h-3 w-12 shrink-0')} />
        </div>
      ))}
    </div>
  );
}

/** One part of a page failed. The rest stays usable. */
export function Problem({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-error/30 bg-error-bg px-4 py-2">
      <div role="alert" className="flex min-w-0 items-center gap-2 text-sm leading-5 text-ink">
        <CircleAlert aria-hidden="true" className="h-4 w-4 text-error" />
        <p>
          <strong>{title}</strong> {message}
        </p>
      </div>
      <Button variant="ghost" size="small" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}
