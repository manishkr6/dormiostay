import type { ReactNode } from 'react';
import { Check, Circle } from 'lucide-react';
import type { HostApplicationStatus } from '../../../lib/host-application-api';
import { cn } from '../../../lib/utils';

export interface ReadinessItem {
  label: string;
  ready: boolean;
  targetId?: 'host-details' | 'host-documents';
}

const RADIUS = 24;
const LENGTH = 2 * Math.PI * RADIUS;

/** Clean verification readiness card with emerald glow ring and interactive checklist rows. */
export function ReadinessPanel({
  status,
  items,
  locality,
  onSelectSection,
  children,
}: {
  status: HostApplicationStatus | 'not_started';
  items: readonly ReadinessItem[];
  /** The optional locality, when one is chosen. It is not one of the counted items. */
  locality: { name: string; fromDevice: boolean } | null;
  onSelectSection?: (targetId: 'host-details' | 'host-documents') => void;
  children?: ReactNode;
}) {
  const ready = items.filter((item) => item.ready).length;
  const complete = ready === items.length;
  const percent = Math.round((ready / items.length) * 100);
  const emeraldGlow = status === 'approved' || complete;

  return (
    <section
      aria-labelledby="host-readiness"
      className={cn(
        'rounded-2xl border bg-white p-4 sm:p-6 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_32px_-18px_rgba(35,30,92,0.12)]',
        emeraldGlow ? 'border-[#A7F3D0]/85' : 'border-[#EAE7F2]',
      )}
    >
      <h2
        id="host-readiness"
        className="font-heading text-xl! font-semibold! leading-7! text-[#231E5C]"
      >
        Verification readiness
      </h2>

      {/* Centered SVG radial progress ring with soft radial emerald glow */}
      <div
        className={cn(
          'mt-4 flex flex-col items-center justify-center rounded-2xl py-4',
          emeraldGlow &&
            'bg-[radial-gradient(circle_at_50%_50%,rgba(16,185,129,0.22)_0%,rgba(236,253,245,0.55)_42%,rgba(255,255,255,0)_74%)]',
        )}
      >
        <div className="relative h-32 w-32">
          <svg aria-hidden="true" viewBox="0 0 64 64" className="h-32 w-32 -rotate-90" fill="none">
            <defs>
              <linearGradient id="readiness-emerald" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#10B981" />
                <stop offset="100%" stopColor="#059669" />
              </linearGradient>
            </defs>
            <circle
              cx="32"
              cy="32"
              r={RADIUS}
              stroke={emeraldGlow ? '#D1FAE5' : '#EDE9FE'}
              strokeWidth="8.5"
            />
            <circle
              cx="32"
              cy="32"
              r={RADIUS}
              stroke={emeraldGlow ? 'url(#readiness-emerald)' : '#5B3FF6'}
              strokeWidth="8.5"
              strokeLinecap="round"
              strokeDasharray={LENGTH}
              strokeDashoffset={LENGTH * (1 - ready / items.length)}
              className={ready === 0 ? 'opacity-0' : 'transition-[stroke-dashoffset] duration-500'}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span
              className={cn(
                'font-heading text-2xl font-bold tabular-nums leading-none',
                emeraldGlow ? 'text-[#065F46]' : 'text-[#231E5C]',
              )}
            >
              {percent}%
            </span>
            <span className="mt-1 text-[11px] font-medium tabular-nums text-[#475569]">
              {ready} of {items.length} steps
            </span>
          </div>
        </div>
      </div>

      <ul aria-label="Required to submit" className="mt-3 divide-y divide-[#F1F5F9] text-sm">
        {items.map((item) => {
          const content = (
            <>
              <span className="flex min-w-0 items-center gap-2.5">
                {item.ready ? (
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#10B981] text-white">
                    <Check aria-hidden="true" className="h-3 w-3 stroke-[2.5]" />
                  </span>
                ) : (
                  <Circle aria-hidden="true" className="h-5 w-5 shrink-0 text-[#CBD5E1]" />
                )}
                <span
                  className={cn(
                    'min-w-0 break-words text-[13.5px] leading-snug',
                    item.ready ? 'font-medium text-[#1E1B4B]' : 'text-muted',
                  )}
                >
                  {item.label}
                </span>
              </span>
              <span
                className={cn(
                  'shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                  item.ready ? 'bg-[#DCFCE7] text-[#047857]' : 'bg-[#F1F5F9] text-[#64748B]',
                )}
              >
                {item.ready ? 'Verified' : 'Pending'}
              </span>
              <span className="sr-only">{item.ready ? '(done)' : '(still needed)'}</span>
            </>
          );
          return (
            <li key={item.label}>
              {onSelectSection && item.targetId ? (
                <button
                  type="button"
                  onClick={() => onSelectSection(item.targetId!)}
                  className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg px-1 py-2 text-left transition-colors hover:bg-[#FAF9FC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
                >
                  {content}
                </button>
              ) : (
                <div className="flex min-h-[44px] items-center justify-between gap-3 px-1 py-2">
                  {content}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {locality && (
        <div className="mt-1 flex min-h-[44px] items-center justify-between gap-3 border-t border-[#F1F5F9] px-1 pt-2 text-[13.5px]">
          <span className="flex min-w-0 items-center gap-2.5 text-[#1E1B4B]">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#10B981] text-white">
              <Check aria-hidden="true" className="h-3 w-3 stroke-[2.5]" />
            </span>
            <span className="min-w-0 break-words font-medium leading-snug">
              Locality: {locality.name}
              {locality.fromDevice && (
                <span className="ml-1.5 rounded-full bg-[#EFEAFE] px-1.5 py-0.5 text-[10px] font-semibold text-[#231E5C]">
                  GPS
                </span>
              )}
            </span>
          </span>
          <span className="shrink-0 whitespace-nowrap rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-[11px] font-semibold text-[#047857]">
            Matched
          </span>
        </div>
      )}

      {children && <div className="mt-5 space-y-3 border-t border-border pt-5">{children}</div>}
    </section>
  );
}
