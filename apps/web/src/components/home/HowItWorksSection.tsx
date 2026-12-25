import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { Link } from 'react-router';
import {
  ArrowRight,
  BedDouble,
  CalendarCheck,
  ClipboardCheck,
  ListChecks,
  Search,
  UserCheck,
  type LucideIcon,
} from 'lucide-react';
import { useMediaQuery } from '../../lib/use-media-query';
import { cn } from '../../lib/utils';

type Audience = 'students' | 'owners';

interface Step {
  icon: LucideIcon;
  title: string;
  text: string;
  chips: readonly string[];
  /** Shown beside the timeline while this step is active. */
  headline: string;
  detail: string;
  hint: string;
}

interface Journey {
  label: string;
  title: ReactNode;
  cta: { label: string; to: string };
  steps: readonly [Step, Step, Step];
}

const JOURNEYS: Record<Audience, Journey> = {
  students: {
    label: 'For Students',
    title: (
      <>
        From Search to <span className="whitespace-nowrap">Move-In</span> in
      </>
    ),
    cta: { label: 'Explore Student Stays', to: '/search' },
    steps: [
      {
        icon: Search,
        title: 'Search by Area & Budget',
        text: 'Choose an area such as Majitar or Tadong, set your monthly budget and pick a room type.',
        chips: ['Majitar', 'Tadong', 'Monthly budget', 'Room type'],
        headline: 'Start with the place and the price',
        detail: 'You can also filter by campus, amenities and free beds.',
        hint: 'No account needed to search',
      },
      {
        icon: ListChecks,
        title: 'Compare Listing Details',
        text: 'Look through the owner’s photos, listed amenities, deposit, extra charges, area and landmark.',
        chips: ['Geyser & Wi-Fi', 'Deposit & charges', 'Area & landmark'],
        headline: 'Know what the owner offers',
        detail:
          'We review every listing before it goes live. Owners state the amenities themselves.',
        hint: 'The Verified badge is awarded separately',
      },
      {
        icon: CalendarCheck,
        title: 'Request a Free Visit',
        text: 'Sign in, verify your email and suggest a date and time. The owner can accept, decline or suggest another.',
        chips: ['Your date and time', 'Direct to the owner', 'Zero brokerage'],
        headline: 'See the room before you decide',
        detail: 'Once the owner accepts, you get their phone number and can call for directions.',
        hint: 'Direct owner visits · Zero brokerage',
      },
    ],
  },
  owners: {
    label: 'For Owners',
    title: 'From Application to First Visit in',
    cta: { label: 'Start Listing', to: '/for-owners' },
    steps: [
      {
        icon: UserCheck,
        title: 'Sign In & Apply as Host',
        text: 'Sign up with your email and a password, verify your email, then send your host application with a document.',
        chips: ['Verified email', 'Host application', 'Private document'],
        headline: 'Tell us who is hosting',
        detail: 'Our team reviews your application before you can publish a listing.',
        hint: 'Your document is never shown publicly',
      },
      {
        icon: ClipboardCheck,
        title: 'Review & Publish Rooms',
        text: 'Add your rooms, rent, house rules and photos. Our team reviews the listing before it goes live.',
        chips: ['Rooms & rent', 'House rules', 'Cover photo'],
        headline: 'Check your details before you submit',
        detail: 'Rent and details lock once a listing is submitted or live.',
        hint: 'The Verified badge is awarded separately',
      },
      {
        icon: BedDouble,
        title: 'Manage Beds & Visits',
        text: 'Update your free beds at any time, and accept, decline or reschedule visit requests from students.',
        chips: ['Free beds', 'Direct requests', 'Zero brokerage'],
        headline: 'Hear from students directly',
        detail: 'Accepting a visit shares only your phone number, never your full address.',
        hint: 'Direct visit requests · Zero brokerage',
      },
    ],
  },
};

const AUDIENCES = ['students', 'owners'] as const;
const CHIP_TONES = [
  'border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A]',
  'border-[#DDD6FE] bg-[#F5F3FF] text-[#4C1D95]',
  'border-[#FDE68A] bg-[#FFFBEB] text-[#78350F]',
  'border-[#E2E0EC] bg-[#F6F5FA] text-[#1E1B4B]',
] as const;
const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2';

/** Where anchors put the section (`scroll-padding-top`), and where the left column sticks. */
const ANCHOR_TOP = 100;
const STICKY_TOP = 112;
/** The last step starts before the left column is released, so both are seen together. */
const TRACK_SHARE = 0.8;
/** On one column, a step starts when its number passes this part of the screen. */
const READING_LINE = 0.55;
const JUMP_MS = 1200;

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const stepNumber = (index: number) => `0${index + 1}`;
const stepAt = (fill: number) => (fill >= 1 ? 2 : fill >= 0.5 ? 1 : 0);

/** How far the visitor is along the pinned part of the section, and how long that part is. */
function pinnedTrack(section: HTMLElement, left: HTMLElement, list: HTMLElement) {
  const top = section.getBoundingClientRect().top;
  const untilPinned = ANCHOR_TOP - STICKY_TOP + (list.getBoundingClientRect().top - top);
  const pinned = list.offsetHeight - left.offsetHeight;
  return { done: ANCHOR_TOP - top, length: Math.max(160, (untilPinned + pinned) * TRACK_SHARE) };
}

/** Fill of the rail for one column: it ends at the reading line. */
function columnFill(list: HTMLElement) {
  const line = window.innerHeight * READING_LINE;
  const [first = 0, second = 0, third = 0] = Array.from(
    list.querySelectorAll('[data-step-number]'),
    (badge) => {
      const box = badge.getBoundingClientRect();
      return box.top + box.height / 2;
    },
  );
  if (line < second) return clamp((line - first) / (second - first || 1)) / 2;
  return 0.5 + clamp((line - second) / (third - second || 1)) / 2;
}

export function HowItWorksSection() {
  const desktop = useMediaQuery('(min-width: 1024px)');
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [audience, setAudience] = useState<Audience>('students');
  const [active, setActive] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  // The step a click is scrolling to. The steps on the way there are skipped.
  const jump = useRef<number | null>(null);
  const jumpTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const journey = JOURNEYS[audience];

  useEffect(() => () => clearTimeout(jumpTimer.current), []);

  useEffect(() => {
    const section = sectionRef.current;
    const left = leftRef.current;
    const list = listRef.current;
    if (!section || !left || !list) return;

    let frame = 0;
    const update = () => {
      frame = 0;
      let fill: number;
      if (desktop) {
        const track = pinnedTrack(section, left, list);
        fill = clamp(track.done / track.length);
      } else fill = columnFill(list);
      const step = stepAt(fill);
      if (jump.current !== null) {
        if (step !== jump.current) return;
        jump.current = null;
      }
      list.style.setProperty('--fill', String(reduced ? step / 2 : fill));
      setActive(step);
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(update);
    };
    const cancelJump = () => {
      jump.current = null;
    };
    const listen = () => {
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll);
      window.addEventListener('wheel', cancelJump, { passive: true });
      window.addEventListener('touchmove', cancelJump, { passive: true });
      onScroll();
    };
    const ignore = () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('wheel', cancelJump);
      window.removeEventListener('touchmove', cancelJump);
    };

    // Scrolling elsewhere on the page costs nothing.
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      ignore();
      if (entries.at(-1)?.isIntersecting) listen();
    });
    observer.observe(section);
    return () => {
      observer.disconnect();
      ignore();
      cancelAnimationFrame(frame);
    };
  }, [desktop, reduced]);

  const goTo = (step: number) => {
    const section = sectionRef.current;
    const left = leftRef.current;
    const list = listRef.current;
    setActive(step);
    list?.style.setProperty('--fill', String(step / 2));
    // On one column the card is already in view when it is chosen.
    if (!desktop || !section || !left || !list) return;
    const track = pinnedTrack(section, left, list);
    const target = step === 0 ? 0 : (step / 2) * track.length + 8;
    jump.current = step;
    clearTimeout(jumpTimer.current);
    jumpTimer.current = setTimeout(() => {
      jump.current = null;
    }, JUMP_MS);
    window.scrollBy({ top: target - track.done, behavior: reduced ? 'instant' : 'smooth' });
  };

  const chooseAudience = (next: Audience) => {
    setAudience(next);
    goTo(0);
  };

  const action = (
    <div>
      <Link
        to={journey.cta.to}
        className={cn(
          'inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-[#6D4AFF] px-8 text-base font-semibold text-white shadow-[0_10px_24px_-8px_rgba(109,74,255,0.55)] transition-colors hover:bg-[#5B38F5] sm:w-auto',
          FOCUS_RING,
        )}
      >
        {journey.cta.label}
        <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
      </Link>
      <CrossFade
        active={active}
        className="mt-3 text-[13px] text-[#5B6478] max-sm:text-center"
        items={journey.steps.map((step) => step.hint)}
      />
    </div>
  );

  return (
    <section
      ref={sectionRef}
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="border-b border-[#E7E5F0] bg-linear-to-b from-[#F8F7FB] to-[#F3F0FC] py-10 sm:py-14 lg:py-16"
    >
      <Tabs.Root
        value={audience}
        onValueChange={(next) => chooseAudience(next as Audience)}
        className="mx-auto grid max-w-[1280px] grid-cols-1 gap-7 px-4 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8"
      >
        <div ref={leftRef} className="min-w-0 self-start lg:sticky lg:top-28 lg:col-span-5">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase leading-none tracking-[0.12em]">
            <p className="rounded-full border border-[#DDD6FE] bg-[#EFEBFF] px-3.5 py-2 text-[#4C2FD9]">
              HOW IT WORKS
            </p>
            {desktop && (
              <p className="rounded-full border border-[#E2DFEE] bg-white px-3 py-2 tabular-nums text-[#5B6478]">
                STEP {stepNumber(active)} OF 03
              </p>
            )}
          </div>
          <h2
            id="how-it-works-heading"
            className="mt-4 max-w-[330px] font-heading text-[30px]! font-semibold leading-[1.15]! tracking-tight text-[#1E1B4B] max-[359px]:text-[27px]! sm:text-[42px]! sm:max-w-[480px] sm:leading-[1.15]!"
          >
            {journey.title}{' '}
            <span className="whitespace-nowrap italic text-[#6D4AFF]">Three Steps</span>
          </h2>
          {desktop && (
            <CrossFade
              active={active}
              className="mt-5"
              items={journey.steps.map(({ icon: Icon, headline, detail }) => (
                <div key={headline} className="flex gap-3.5">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#E9E4FF] text-[#5B38F5]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-[#1E1B4B]">{headline}</p>
                    <p className="mt-1 max-w-[380px]! text-[15px] leading-relaxed text-[#475569]">
                      {detail}
                    </p>
                  </div>
                </div>
              ))}
            />
          )}
          <Tabs.List
            aria-label="Who the steps are for"
            className="mt-5 flex w-full max-w-[300px] gap-1 rounded-full border border-[#DEDAEC] bg-[#F1EFF8] p-1 lg:mt-6"
          >
            {AUDIENCES.map((value) => (
              <Tabs.Trigger
                key={value}
                value={value}
                className={cn(
                  'min-h-10 flex-1 whitespace-nowrap rounded-full px-3 text-sm font-semibold text-[#475569] transition-colors hover:text-[#1E1B4B] data-[state=active]:bg-[#1E1B4B] data-[state=active]:text-white',
                  FOCUS_RING,
                )}
              >
                {JOURNEYS[value].label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          {desktop && (
            <>
              <div className="mt-6">{action}</div>
              <div role="group" aria-label="Steps" className="mt-5 flex gap-2">
                {journey.steps.map((step, index) => (
                  <button
                    key={step.title}
                    type="button"
                    aria-label={`Go to step ${index + 1}: ${step.title}`}
                    aria-current={index === active ? 'step' : undefined}
                    onClick={() => goTo(index)}
                    className={cn(
                      'group flex min-h-11 w-16 flex-col justify-center gap-1.5 rounded-md text-left text-xs font-semibold tabular-nums',
                      index === active ? 'text-[#5B38F5]' : 'text-[#5B6478]',
                      FOCUS_RING,
                    )}
                  >
                    {stepNumber(index)}
                    <span
                      className={cn(
                        'h-1 w-full rounded-full transition-colors duration-300',
                        index <= active ? 'bg-[#6D4AFF]' : 'bg-[#DDD8EC] group-hover:bg-[#C4B5FD]',
                      )}
                    />
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <Tabs.Content
          value={audience}
          tabIndex={-1}
          className="min-w-0 focus:outline-none lg:col-span-7"
        >
          <ol ref={listRef} className="flex flex-col gap-4 sm:gap-5 lg:gap-14">
            {journey.steps.map((step, index) => (
              <StepCard
                key={step.title}
                step={step}
                index={index}
                active={index === active}
                reached={index <= active}
                onSelect={() => goTo(index)}
              />
            ))}
          </ol>
        </Tabs.Content>

        {!desktop && action}
      </Tabs.Root>
    </section>
  );
}

/** All versions share one place, so its height never changes and they can fade into each other. */
function CrossFade({
  items,
  active,
  className,
}: {
  items: readonly ReactNode[];
  active: number;
  className?: string;
}) {
  return (
    <div className={cn('grid', className)}>
      {items.map((item, index) => (
        <div
          key={index}
          aria-hidden={index !== active}
          className={cn(
            '[grid-area:1/1] transition-[opacity,translate] duration-300 ease-out',
            index === active
              ? 'opacity-100'
              : cn(
                  'pointer-events-none opacity-0',
                  index < active ? '-translate-y-2' : 'translate-y-2',
                ),
          )}
        >
          {item}
        </div>
      ))}
    </div>
  );
}

function StepCard({
  step,
  index,
  active,
  reached,
  onSelect,
}: {
  step: Step;
  index: number;
  active: boolean;
  reached: boolean;
  onSelect: () => void;
}) {
  return (
    <li className="relative flex gap-2.5 sm:gap-5 lg:min-h-[240px] lg:gap-7">
      {/* Rail from this number to the next one. `--fill` runs from 0 to 1 over both parts. */}
      {index < 2 && (
        <span
          aria-hidden="true"
          className="absolute left-[14.5px] top-8 h-[calc(100%+1rem)] w-[3px] overflow-hidden rounded-full bg-[#DDD8EC] sm:left-[18.5px] sm:top-9 sm:h-[calc(100%+1.25rem)] lg:left-[21px] lg:top-14 lg:h-[calc(100%+3.5rem)]"
        >
          <span
            className="block h-full w-full origin-top bg-[#6D4AFF] transition-transform duration-150 ease-out"
            style={{ transform: `scaleY(clamp(0, var(--fill, 0) * 2 - ${index}, 1))` }}
          />
        </span>
      )}
      <span
        data-step-number
        aria-hidden="true"
        className={cn(
          'relative mt-4 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums text-white ring-4 transition-[background-color,box-shadow] duration-300 sm:h-10 sm:w-10 sm:text-sm lg:mt-8 lg:h-11 lg:w-11',
          active
            ? 'bg-[#6D4AFF] shadow-[0_0_0_7px_rgba(109,74,255,0.22)] ring-white'
            : 'ring-[#E4E0F1]',
          !active && (reached ? 'bg-[#4C2FD9]' : 'bg-[#1E1B4B]'),
        )}
      >
        {stepNumber(index)}
      </span>
      <article
        className={cn(
          'relative flex min-w-0 flex-1 flex-col justify-center rounded-3xl border bg-white p-3.5 transition-[opacity,border-color,box-shadow] duration-300 sm:p-6 lg:p-8',
          active
            ? 'border-[#7C5CFC]/70 shadow-[0_16px_44px_-14px_rgba(109,74,255,0.35)]'
            : 'border-[#E5E1F0] hover:border-[#C4B5FD] lg:opacity-75 lg:hover:opacity-100 lg:focus-within:opacity-100',
        )}
      >
        <h3 className="font-heading text-xl! font-semibold leading-[1.25]! text-[#1E1B4B] sm:text-2xl! sm:leading-[1.25]!">
          {/* The button covers the card, so all of it can be clicked. */}
          <button
            type="button"
            aria-current={active ? 'step' : undefined}
            onClick={onSelect}
            className="min-h-0! text-left outline-none after:absolute after:inset-0 after:rounded-3xl focus-visible:after:ring-2 focus-visible:after:ring-[#6D4AFF] focus-visible:after:ring-offset-2"
          >
            {step.title}
          </button>
        </h3>
        <p className="mt-2 text-[15px] leading-relaxed text-[#334155] sm:text-base">{step.text}</p>
        <ul
          className={cn(
            'mt-3 flex flex-wrap gap-1.5 text-[11px] font-medium leading-4 sm:mt-4 sm:gap-2 sm:text-xs lg:text-[13px] lg:leading-none',
            step.chips.length === 4 && 'max-sm:max-w-[220px]',
          )}
        >
          {step.chips.map((chip, chipIndex) => (
            <li
              key={chip}
              className={cn(
                'whitespace-nowrap rounded-lg border px-2.5 py-1 lg:py-2',
                CHIP_TONES[chipIndex % CHIP_TONES.length],
              )}
            >
              {chip}
            </li>
          ))}
        </ul>
      </article>
    </li>
  );
}
