import type { ReactNode } from 'react';
import { Check, Circle } from 'lucide-react';
import type { HostApplicationStatus } from '../../../lib/host-application-api';
import { Pill } from './StepCard';

export interface ReadinessItem {
  label: string;
  ready: boolean;
}

const STEPS = ['Draft', 'In review', 'Approved'];
const RADIUS = 26;
const LENGTH = 2 * Math.PI * RADIUS;

/** What is still missing, where the application is, and (as children) every action, once. */
export function ReadinessPanel({
  status,
  items,
  locality,
  children,
}: {
  status: HostApplicationStatus | 'not_started';
  items: readonly ReadinessItem[];
  /** The optional locality, when one is chosen. It is not one of the counted items. */
  locality: { name: string; fromDevice: boolean } | null;
  children: ReactNode;
}) {
  const ready = items.filter((item) => item.ready).length;
  const complete = ready === items.length;
  const percent = Math.round((ready / items.length) * 100);
  const returned = status === 'needs_info' || status === 'rejected';
  const current = status === 'approved' ? 2 : status === 'submitted' ? 1 : 0;

  return (
    <section aria-labelledby="host-readiness" className="host-card p-5 sm:p-6 lg:sticky lg:top-24">
      <div className="flex items-center gap-4">
        <div className="relative h-16 w-16 shrink-0">
          <svg aria-hidden="true" viewBox="0 0 64 64" className="h-16 w-16 -rotate-90" fill="none">
            <circle cx="32" cy="32" r={RADIUS} stroke="#ede9fe" strokeWidth="6" />
            <circle
              cx="32"
              cy="32"
              r={RADIUS}
              stroke={complete ? '#059669' : '#6d4aff'}
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={LENGTH}
              strokeDashoffset={LENGTH * (1 - ready / items.length)}
              className={ready === 0 ? 'opacity-0' : 'transition-[stroke-dashoffset] duration-300'}
            />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums text-ink">
            {percent}%
          </span>
        </div>
        <div>
          <h2 id="host-readiness" className="text-xl! leading-7!">
            Readiness
          </h2>
          <Pill tone={complete ? 'success' : 'draft'}>
            <span className="tabular-nums">
              {ready} of {items.length} ready
            </span>
          </Pill>
        </div>
      </div>

      <ol aria-label="Application status tracker" className="mt-5 grid grid-cols-3 gap-2">
        {STEPS.map((step, index) => {
          const active = index === current;
          const tone = !active
            ? index < current
              ? 'bg-primary-600'
              : 'bg-[#dcd9e4]'
            : status === 'rejected'
              ? 'bg-[#b91c1c]'
              : status === 'needs_info'
                ? 'bg-[#d97706]'
                : status === 'approved'
                  ? 'bg-[#059669]'
                  : 'bg-primary-600';
          return (
            <li key={step} aria-current={active ? 'step' : undefined} className="text-xs">
              <div aria-hidden="true" className={`mb-2 h-1.5 rounded-full ${tone}`} />
              <p className={active ? 'font-semibold text-ink' : 'text-muted'}>
                {`${index + 1}. ${step}`}
              </p>
              {active && returned && (
                <p
                  className={`font-semibold ${status === 'rejected' ? 'text-[#7f1d1d]' : 'text-[#78480a]'}`}
                >
                  Action needed
                </p>
              )}
            </li>
          );
        })}
      </ol>

      <ul aria-label="Required to submit" className="mt-5 space-y-2 text-sm">
        {items.map((item) => (
          <li key={item.label} className="flex items-center gap-2">
            {item.ready ? (
              <Check aria-hidden="true" className="h-4 w-4 text-[#059669]" />
            ) : (
              <Circle aria-hidden="true" className="h-4 w-4 text-[#c4b5fd]" />
            )}
            <span className={item.ready ? 'text-ink' : 'text-muted'}>{item.label}</span>
            <span className="sr-only">{item.ready ? '(done)' : '(still needed)'}</span>
          </li>
        ))}
      </ul>
      {locality && (
        <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
          Optional locality: {locality.name}
          {locality.fromDevice && (
            <span className="rounded-full bg-[#ede9fe] px-2 font-semibold text-primary-900">
              GPS
            </span>
          )}
        </p>
      )}

      <div className="mt-5 space-y-3 border-t border-border pt-5">{children}</div>
    </section>
  );
}
