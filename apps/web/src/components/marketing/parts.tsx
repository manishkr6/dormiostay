import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '../../lib/utils';

const RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2';
const ACTION =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold transition-colors';

const ACTION_TONES = {
  primary: 'bg-[#6D4AFF] text-white shadow-sm hover:bg-[#5B38F5]',
  secondary: 'border border-[#D9D5EA] bg-white text-[#1E1B4B] hover:bg-[#F4F3F8]',
  onDark: 'border border-white/30 bg-white/10 text-white hover:bg-white/20',
} as const;

export function ActionLink({
  to,
  tone = 'primary',
  className,
  children,
}: {
  to: string;
  tone?: keyof typeof ACTION_TONES;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link to={to} className={cn(ACTION, ACTION_TONES[tone], RING, className)}>
      {children}
    </Link>
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#6D4AFF]">{children}</p>
  );
}

/** The global heading sizes are not in a CSS layer, so these need `!`. */
export function PageTitle({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h1
      id={id}
      className="mt-4 font-heading text-[2.25rem]! font-semibold! leading-[1.12]! tracking-tight text-[#1E1B4B] sm:text-5xl! lg:text-[3.5rem]!"
    >
      {children}
    </h1>
  );
}

export function SectionTitle({
  id,
  eyebrow,
  title,
  intro,
  className,
}: {
  id: string;
  eyebrow: string;
  title: string;
  intro?: string;
  className?: string;
}) {
  return (
    <div className={cn('max-w-2xl', className)}>
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2
        id={id}
        className="mt-3 font-heading text-[1.75rem]! font-semibold! leading-[1.2]! tracking-tight text-[#1E1B4B] sm:text-4xl!"
      >
        {title}
      </h2>
      {intro && <p className="mt-3 text-base leading-relaxed text-[#475569]">{intro}</p>}
    </div>
  );
}

export function Section({
  labelledBy,
  tone = 'canvas',
  children,
}: {
  labelledBy: string;
  tone?: 'canvas' | 'white';
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={labelledBy}
      className={cn(tone === 'white' && 'border-y border-[#E7E5F0] bg-white')}
    >
      <div className="mx-auto max-w-[1210px] px-4 py-14 sm:px-6 lg:py-20">{children}</div>
    </section>
  );
}

export const CARD =
  'rounded-2xl border border-[#E7E5F0] bg-white shadow-[0_8px_24px_rgba(15,23,42,0.05)]';

export function IconBox({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EDE9FE] text-[#6D4AFF]">
      <Icon className="h-5 w-5" aria-hidden="true" />
    </span>
  );
}

export interface Feature {
  icon: LucideIcon;
  title: string;
  text: string;
}

export function FeatureGrid({
  items,
  className,
}: {
  items: readonly Feature[];
  className: string;
}) {
  return (
    <ul className={cn('mt-10 grid gap-5', className)}>
      {items.map((item) => (
        <li key={item.title} className={cn(CARD, 'p-6')}>
          <IconBox icon={item.icon} />
          <h3 className="mt-5 text-lg! font-semibold! leading-snug! text-[#1E1B4B]">
            {item.title}
          </h3>
          <p className="mt-2 text-sm leading-relaxed text-[#475569]">{item.text}</p>
        </li>
      ))}
    </ul>
  );
}

export function ClosingBand({
  id,
  title,
  text,
  children,
}: {
  id: string;
  title: string;
  text: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="mx-auto max-w-[1210px] px-4 pb-16 sm:px-6 lg:pb-20">
      <div className="flex flex-col gap-8 rounded-3xl bg-[#1E1B4B] p-7 text-white sm:p-10 lg:flex-row lg:items-center lg:justify-between lg:p-12">
        <div className="max-w-xl">
          <h2
            id={id}
            className="font-heading text-[1.75rem]! font-semibold! leading-[1.2]! text-white sm:text-4xl!"
          >
            {title}
          </h2>
          <p className="mt-3 text-base leading-relaxed text-white/80">{text}</p>
        </div>
        <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:flex-wrap">{children}</div>
      </div>
    </section>
  );
}
