import type { ReactNode } from 'react';
import { Check } from 'lucide-react';

export type HostTone = 'neutral' | 'draft' | 'submitted' | 'warning' | 'error' | 'success';

export function Pill({ tone, children }: { tone: HostTone; children: ReactNode }) {
  return <span className={`host-pill host-tone-${tone}`}>{children}</span>;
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

/** One numbered part of the application. The number becomes a check mark once it is complete. */
export function StepCard({
  number,
  id,
  title,
  description,
  complete,
  progress,
  children,
}: {
  number: string;
  id: string;
  title: ReactNode;
  description: string;
  complete: boolean;
  progress: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="host-card p-5 sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-sm font-semibold tabular-nums ${
            complete ? 'host-tone-success' : 'border-[#ede9fe] bg-[#f4f0ff] text-primary-900'
          }`}
        >
          {complete ? (
            <>
              <Check aria-hidden="true" className="text-[#059669]" />
              <span className="sr-only">Step {number} complete</span>
            </>
          ) : (
            number
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id={id}
              tabIndex={-1}
              className="scroll-mt-24 text-xl! leading-7! focus:outline-none"
            >
              {title}
            </h2>
            <Pill tone={complete ? 'success' : 'neutral'}>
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
