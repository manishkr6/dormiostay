import type { ReactNode } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import type { LucideIcon } from 'lucide-react';
import { cn } from '../../../lib/utils';

export type Audience = 'students' | 'owners';
export type AudienceCopy = Record<Audience, string>;

export const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2';
export const MUTED = 'text-[#5B6478]';

const BADGE_TONES = {
  emerald: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]',
  amber: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
  violet: 'border-[#DDD6FE] bg-[#F5F3FF] text-[#5B21B6]',
} as const;

/** White card of the trust grid: badge row, title, intro for the chosen audience, content. */
export function TrustCard({
  icon: Icon,
  tone,
  badge,
  tag,
  title,
  intro,
  className,
  aside,
  footer,
  children,
}: {
  icon: LucideIcon;
  tone: keyof typeof BADGE_TONES;
  badge: string;
  /** Says that the figures or rows in the card are made up. */
  tag?: string;
  title: string;
  intro: string;
  className?: string;
  /** Shown beside the text where the card is wide enough, and below it otherwise. */
  aside?: ReactNode;
  /** Full-width last row of a card with an `aside`. */
  footer?: ReactNode;
  children?: ReactNode;
}) {
  const text = (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold uppercase leading-none tracking-[0.08em]',
            BADGE_TONES[tone],
          )}
        >
          <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {badge}
        </span>
        {tag && (
          <span className="rounded-full bg-[#F4F3F8] px-2.5 py-1.5 text-[11px] font-medium leading-none text-[#5B6478]">
            {tag}
          </span>
        )}
      </div>
      <h3 className="mt-3 font-heading text-[22px]! font-semibold leading-[1.25]! text-balance text-[#1E1B4B] sm:text-2xl! sm:leading-[1.25]!">
        {title}
      </h3>
      <p className="mt-1.5 text-sm leading-relaxed text-[#475569]">{intro}</p>
    </>
  );
  return (
    <article
      className={cn(
        'flex min-w-0 flex-col rounded-3xl border border-[#EAE6F3] bg-white p-4 shadow-[0_4px_24px_-8px_rgba(24,18,43,0.06)] transition duration-200 hover:border-[#D4CCFA] hover:shadow-[0_12px_32px_-8px_rgba(24,18,43,0.1)] motion-safe:hover:-translate-y-0.5 sm:p-6 xl:px-7',
        className,
      )}
    >
      {aside ? (
        <>
          <div className="grid flex-1 gap-4 md:grid-cols-[0.8fr_1fr] md:grid-rows-[auto_1fr] md:gap-x-7 lg:max-[1179px]:grid-cols-1 lg:max-[1179px]:grid-rows-none">
            <div className="min-w-0">{text}</div>
            <div className="min-w-0 md:col-start-2 md:row-span-2 md:row-start-1 lg:max-[1179px]:col-start-1 lg:max-[1179px]:row-span-1 lg:max-[1179px]:row-start-2">
              {aside}
            </div>
            <div className="min-w-0">{children}</div>
          </div>
          {footer}
        </>
      ) : (
        <>
          {text}
          {children}
        </>
      )}
    </article>
  );
}

/** Segmented switch with tab semantics: arrow keys move between options. */
export function SegmentTabs<T extends string>({
  label,
  value,
  onChange,
  options,
  size = 'sm',
  className,
  fill = false,
  children,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly { value: T; label: string }[];
  size?: 'sm' | 'lg';
  className?: string;
  /** Lets the panel take the height that is left in its card. */
  fill?: boolean;
  children: ReactNode;
}) {
  return (
    <Tabs.Root
      value={value}
      onValueChange={(next) => onChange(next as T)}
      className={cn('min-w-0', fill && 'flex flex-1 flex-col')}
    >
      <Tabs.List
        aria-label={label}
        className={cn(
          'flex gap-1 rounded-2xl border border-[#E7E5F0] bg-[#F4F3F8] p-1',
          size === 'lg' && 'mx-auto w-full max-w-[320px] rounded-full bg-white',
          className,
        )}
      >
        {options.map((option) => (
          <Tabs.Trigger
            key={option.value}
            value={option.value}
            className={cn(
              'min-h-9 min-w-0 flex-auto rounded-xl px-1.5 py-1.5 text-xs font-semibold leading-tight text-[#475569] transition-colors hover:text-[#1E1B4B] data-[state=active]:bg-white data-[state=active]:text-[#1E1B4B] data-[state=active]:shadow-sm',
              size === 'lg' &&
                'min-h-10 flex-1 whitespace-nowrap rounded-full text-sm data-[state=active]:bg-[#6D4AFF] data-[state=active]:text-white',
              FOCUS_RING,
            )}
          >
            {option.label}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {/* One panel whose content follows the choice, so changes inside it can animate. */}
      <Tabs.Content
        value={value}
        tabIndex={-1}
        className={cn('focus:outline-none', fill && 'flex flex-1 flex-col')}
      >
        {children}
      </Tabs.Content>
    </Tabs.Root>
  );
}
