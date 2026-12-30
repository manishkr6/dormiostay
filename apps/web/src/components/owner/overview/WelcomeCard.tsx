import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '../../../lib/utils';
import { CARD } from './overview-styles';

const plural = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

function Action({
  to,
  hint,
  className,
  children,
}: {
  to: string;
  hint: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <span className="group/hint relative flex w-full sm:w-auto">
      <Link
        to={to}
        className={cn(
          'inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-[13px] font-semibold transition-[background-color,box-shadow,translate] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4C3DAE] focus-visible:ring-offset-2 motion-safe:hover:-translate-y-0.5 sm:min-h-10 sm:w-auto',
          className,
        )}
      >
        {children}
      </Link>
      {/* Extra help for mouse and keyboard; the button's own name already says what it does. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-full z-20 mt-2 hidden -translate-x-1/2 whitespace-nowrap rounded-lg border border-[#E3DFEF] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[#1E1B4B] opacity-0 shadow-md transition-opacity group-focus-within/hint:opacity-100 group-hover/hint:opacity-100 sm:block"
      >
        {hint}
      </span>
    </span>
  );
}

export function WelcomeCard({
  firstName,
  properties,
  pendingVisits,
  openBeds,
}: {
  firstName: string;
  properties: number;
  pendingVisits: number;
  openBeds: number;
}) {
  return (
    <section
      aria-labelledby="overview-welcome-heading"
      className={cn(
        CARD,
        'relative z-10 flex flex-col items-start justify-between gap-4 overflow-hidden pt-5 sm:flex-row sm:items-center sm:px-6',
      )}
    >
      <span
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#3B82F6] via-[#6D4AFF] to-[#10B981]"
      />
      <div className="min-w-0">
        <h2
          id="overview-welcome-heading"
          className="font-sans! text-[22px]! font-bold! leading-8! tracking-tight text-[#1E1B4B] sm:text-2xl!"
        >
          {firstName ? `Welcome back, ${firstName}!` : 'Welcome back!'}{' '}
          <span
            aria-hidden="true"
            className="inline-block origin-[70%_70%] motion-safe:animate-[hand-wave_1.6s_ease-in-out_0.4s_1]"
          >
            👋
          </span>
        </h2>
        <p className="mt-1 max-w-none! text-[13px] text-[#475569]">
          {plural(properties, 'property', 'properties')} ·{' '}
          {plural(pendingVisits, 'pending visit request', 'pending visit requests')} ·{' '}
          {plural(openBeds, 'open bed', 'open beds')} across Sikkim
        </p>
      </div>
      <div className="flex w-full shrink-0 flex-col gap-2.5 sm:w-auto sm:flex-row">
        <Action
          to="/owner/properties/new"
          hint="Start a new listing"
          className="bg-gradient-to-r from-[#5B3FF6] to-[#7C3AED] text-white shadow-[0_6px_16px_-6px_rgba(91,63,246,0.65)] hover:brightness-105"
        >
          <Plus aria-hidden="true" className="h-4 w-4" />
          Add new property
        </Action>
        <Action
          to="/owner/properties"
          hint="See and edit all listings"
          className="border border-[#CFC9EA] bg-[#F1EFFB] text-[#2E3268] hover:bg-[#E8E4F8]"
        >
          Manage properties
        </Action>
      </div>
    </section>
  );
}
