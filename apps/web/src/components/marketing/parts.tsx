import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { SUPPORT_EMAIL } from '../../../../legal-content';
import { cn } from '../../lib/utils';

const RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2';
const ACTION =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold transition-colors';

const ACTION_TONES = {
  primary: 'bg-[#6D4AFF] text-white shadow-sm hover:bg-[#5B38F5]',
  secondary: 'border border-[#D9D5EA] bg-white text-[#1E1B4B] hover:bg-[#F4F3F8]',
  onDark:
    'border border-white/35 bg-white/10 text-white backdrop-blur-md hover:bg-white/20 focus-visible:ring-white focus-visible:ring-offset-[#1E1B4B]',
  light:
    'bg-white text-[#1E1B4B] hover:bg-[#EFEBFD] focus-visible:ring-white focus-visible:ring-offset-[#1E1B4B]',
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
    <Link to={to} className={cn(ACTION, RING, ACTION_TONES[tone], className)}>
      {children}
    </Link>
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#6D4AFF]">{children}</p>
  );
}

/**
 * The banner of the For Owners page: a house at dusk under a neutral dark scrim. The
 * framing keeps the lower right corner of the photo out of view on common screens.
 */
export function TwilightHero({
  titleId,
  icon: Icon,
  eyebrow,
  title,
  aside,
  children,
}: {
  titleId: string;
  icon: LucideIcon;
  eyebrow: string;
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={titleId}
      className="relative isolate -mt-[var(--page-inset)] overflow-hidden bg-[#121212] pt-[var(--page-inset)] text-white"
    >
      <img
        src="/assets/house-dusk-bg.webp"
        alt=""
        width={1344}
        height={756}
        fetchPriority="high"
        decoding="async"
        className="absolute inset-0 -z-20 h-full w-full object-cover object-[62%_0%] lg:object-[30%_0%]"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgb(0_0_0/0.5)_0%,rgb(0_0_0/0.62)_25%,rgb(0_0_0/0.62)_55%,rgb(0_0_0/0.45)_100%)] lg:bg-[linear-gradient(180deg,transparent_65%,rgb(0_0_0/0.25)_100%),linear-gradient(90deg,rgb(0_0_0/0.68)_0%,rgb(0_0_0/0.56)_48%,rgb(0_0_0/0.14)_72%,rgb(0_0_0/0.06)_100%)]"
      />
      <div className="mx-auto grid max-w-[1210px] items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[7fr_5fr] lg:gap-14 lg:py-16">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-black/45 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-white backdrop-blur-md">
            <Icon className="h-3.5 w-3.5 text-[#C4B5FD]" aria-hidden="true" />
            {eyebrow}
          </p>
          <h1
            id={titleId}
            className="mt-4 font-heading text-[2.1rem]! font-semibold! leading-[1.12]! tracking-tight text-white! sm:text-[2.75rem]! lg:text-[3.25rem]!"
          >
            {title}
          </h1>
          {children}
        </div>
        {aside}
      </div>
    </section>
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
  title: ReactNode;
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
  className,
  children,
}: {
  labelledBy: string;
  tone?: 'canvas' | 'white';
  /** For the content box, such as another width or padding. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={labelledBy}
      className={cn(tone === 'white' ? 'border-y border-[#E6E2F2] bg-white' : 'bg-[#F8F7FC]')}
    >
      <div className={cn('mx-auto max-w-[1210px] px-4 py-14 sm:px-6 lg:py-20', className)}>
        {children}
      </div>
    </section>
  );
}

export const CARD =
  'rounded-3xl border border-[#E6E2F2] bg-white shadow-[0_1px_2px_rgb(30_27_75/0.04),0_8px_24px_rgb(30_27_75/0.05)]';

export function IconBox({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EFEBFD] text-[#6D4AFF]">
      <Icon className="h-5 w-5" aria-hidden="true" />
    </span>
  );
}

export function ClosingBand({
  id,
  title,
  text,
  className,
  children,
}: {
  id: string;
  title: string;
  text: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="bg-[#F8F7FC]">
      <div
        className={cn(
          'mx-auto max-w-[1210px] px-4 pt-14 pb-16 sm:px-6 lg:pt-20 lg:pb-20',
          className,
        )}
      >
        <div className="relative isolate flex flex-col gap-8 overflow-hidden rounded-[2rem] bg-[#1E1B4B] p-7 text-white sm:p-10 lg:flex-row lg:items-center lg:justify-between lg:p-14">
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_8%_0%,rgb(109_74_255/0.42),transparent_42%),radial-gradient(circle_at_95%_110%,rgb(109_74_255/0.38),transparent_46%)]"
          />
          <div className="max-w-xl">
            <h2
              id={id}
              className="font-heading text-[1.75rem]! font-semibold! leading-[1.2]! text-white! sm:text-4xl!"
            >
              {title}
            </h2>
            <p className="mt-3 text-base leading-relaxed text-white/85">{text}</p>
          </div>
          <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:flex-wrap">{children}</div>
        </div>
      </div>
    </section>
  );
}

/** The support address as a link. It takes the colour of the text around it. */
export function SupportLink() {
  return (
    <a
      href={`mailto:${SUPPORT_EMAIL}`}
      className="rounded font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
    >
      {SUPPORT_EMAIL}
    </a>
  );
}
