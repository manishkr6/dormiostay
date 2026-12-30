import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import * as Tabs from '@radix-ui/react-tabs';
import {
  ArrowRight,
  Building2,
  CalendarCheck,
  Check,
  Eye,
  FileCheck2,
  GraduationCap,
  LayoutList,
  Lock,
  Mail,
  MapPin,
  PhoneOff,
  Scale,
  Search,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { LEGAL_DOCUMENTS, SUPPORT_EMAIL } from '../../../../legal-content';
import {
  ActionLink,
  CARD,
  ClosingBand,
  Section,
  SectionTitle,
  SupportLink,
} from '../../components/marketing/parts';
import { ScrollProgressBar, StoryReveal } from '../../components/marketing/StoryMotion';
import { PageHead } from '../../components/seo/PageHead';
import { ownerEntryPath } from '../../lib/auth-api';
import { useOptionalAuth } from '../../lib/auth-store';
import { useLocalityHref } from '../../lib/use-locality-href';
import { cn } from '../../lib/utils';

const TEXT_LINK =
  'rounded font-semibold text-[#4C28D4] underline underline-offset-4 hover:text-[#1E1B4B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]';
const TAP = 'max-sm:-my-3 max-sm:inline-flex max-sm:py-3';
const LIFT =
  'transition-[transform,border-color,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#C4B5FD] hover:shadow-[0_18px_38px_-14px_rgba(35,30,92,0.16)] motion-safe:hover:-translate-y-1';

const STORY_CHAPTERS = [
  {
    number: '01',
    label: 'The challenge',
    shortNote: 'Scattered numbers, late surprises & broker cuts',
    icon: PhoneOff,
    accentBar: 'border-l-[#F59E0B]',
    activeBorder: 'border-[#EAE7F2] shadow-[0_18px_40px_-18px_rgba(217,119,6,0.22)]',
    dot: 'bg-[#F59E0B]',
    badge: 'bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]',
    iconTileActive: 'bg-[#F59E0B] text-white shadow-[0_8px_18px_-8px_rgba(217,119,6,0.65)]',
    iconTileIdle: 'bg-[#F7F6FB] text-[#D97706]',
    navActive: 'border-[#FDE68A] bg-white shadow-[0_8px_20px_-12px_rgba(217,119,6,0.35)]',
    pillTone: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
    tags: ['Late rules', 'Extra charges', 'Mismatched photos', 'Broker cuts'],
    body: 'Looking for a room near a campus in Sikkim often means a long list of phone numbers. Rules and extra charges come up late, photos may not match the room, and a broker may want a cut.',
  },
  {
    number: '02',
    label: 'Our approach',
    shortNote: 'Clear rent, rules & direct visit requests in one place',
    icon: LayoutList,
    accentBar: 'border-l-[#5B3FF6]',
    activeBorder: 'border-[#DDD6FE] shadow-[0_18px_40px_-18px_rgba(91,63,246,0.24)]',
    dot: 'bg-[#5B3FF6]',
    badge: 'bg-[#EFEBFD] text-[#5B3FF6] border-[#DDD6FE]',
    iconTileActive: 'bg-[#5B3FF6] text-white shadow-[0_8px_18px_-8px_rgba(91,63,246,0.7)]',
    iconTileIdle: 'bg-[#F7F6FB] text-[#5B3FF6]',
    navActive: 'border-[#DDD6FE] bg-white shadow-[0_8px_20px_-12px_rgba(91,63,246,0.35)]',
    pillTone: 'border-[#DDD6FE] bg-[#F5F3FF] text-[#5B3FF6]',
    tags: ['Monthly rent', 'Room type', 'House rules', 'Direct visit'],
    body: 'DormioStay puts the details in one place: the monthly rent, the room type, the house rules and the area. When a stay looks right, you ask the owner for a visit from the same page.',
  },
  {
    number: '03',
    label: 'Our principle',
    shortNote: 'Visit the stay before you pay anyone',
    icon: ShieldCheck,
    accentBar: 'border-l-[#10B981]',
    activeBorder: 'border-[#A7F3D0] shadow-[0_18px_40px_-18px_rgba(16,185,129,0.24)]',
    dot: 'bg-[#10B981]',
    badge: 'bg-[#DCFCE7] text-[#047857] border-[#A7F3D0]',
    iconTileActive: 'bg-[#10B981] text-white shadow-[0_8px_18px_-8px_rgba(16,185,129,0.65)]',
    iconTileIdle: 'bg-[#F7F6FB] text-[#059669]',
    navActive: 'border-[#A7F3D0] bg-white shadow-[0_8px_20px_-12px_rgba(16,185,129,0.35)]',
    pillTone: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]',
    tags: ['Visit first', 'Read agreement', 'No brokerage'],
    body: 'A good listing helps you choose what to visit. It does not replace the visit, so see the place before you pay anyone.',
    emphasize: true,
  },
] as const;

const JOURNEYS = [
  {
    title: 'For Students',
    value: 'students',
    label: 'Discovery',
    badge: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]',
    lineColor: 'bg-gradient-to-b from-[#10B981] via-[#34D399]/60 to-[#E2E8F0]',
    stepBg: 'bg-[#ECFDF5] text-[#059669] border-[#A7F3D0]',
    cardGlow:
      'border-[#D1FAE5] bg-gradient-to-br from-[#F0FDF4]/85 via-white to-[#F8F7FC] shadow-[0_12px_36px_-18px_rgba(16,185,129,0.22)]',
    steps: [
      { icon: Search, title: 'Discover', text: 'Search by campus, town, room type and budget.' },
      {
        icon: Scale,
        title: 'Compare',
        text: 'Look at rent, photos, rules and amenities, and save the stays you like.',
      },
      {
        icon: CalendarCheck,
        title: 'Request a Visit',
        text: 'Suggest a time. The owner can accept, decline or propose another one.',
      },
    ],
    to: '/search',
    action: 'Explore Stays',
  },
  {
    title: 'For Owners',
    value: 'owners',
    label: 'Hosting',
    badge: 'border-[#DDD6FE] bg-[#EFEBFD] text-[#5B3FF6]',
    lineColor: 'bg-gradient-to-b from-[#5B3FF6] via-[#8B5CF6]/60 to-[#E2E8F0]',
    stepBg: 'bg-[#EFEBFD] text-[#5B3FF6] border-[#DDD6FE]',
    cardGlow:
      'border-[#DDD6FE] bg-gradient-to-br from-[#F5F3FF]/90 via-white to-[#F8F7FC] shadow-[0_12px_36px_-18px_rgba(91,63,246,0.24)]',
    steps: [
      {
        icon: Building2,
        title: 'Apply',
        text: 'Create an owner account and fill in the host application.',
      },
      {
        icon: FileCheck2,
        title: 'Verify',
        text: 'Upload a document. Our team reviews your application privately.',
      },
      {
        icon: LayoutList,
        title: 'List & Host',
        text: 'Add your property for review, then answer visit requests from students.',
      },
    ],
    to: '/for-owners',
    action: 'See how it works for owners',
  },
] as const;

const PLACES = [
  { name: 'Tadong', note: 'Near Sikkim University and ICFAI', tint: 'bg-[#EFEBFD] text-[#5B3FF6]' },
  {
    name: 'Majitar',
    label: 'Majitar (SMIT)',
    note: 'Around the SMIT campus',
    tint: 'bg-[#ECFDF5] text-[#059669]',
  },
  { name: 'Gangtok', note: 'The capital', tint: 'bg-[#EFF6FF] text-[#2563EB]' },
  { name: 'MG Marg', note: 'Central Gangtok', tint: 'bg-[#FDF2F8] text-[#DB2777]' },
  { name: 'Deorali', note: 'Gangtok area', tint: 'bg-[#FFFBEB] text-[#D97706]' },
  { name: 'Ranipool', note: 'South of Gangtok', tint: 'bg-[#F0F9FF] text-[#0284C7]' },
  { name: 'Sichey', note: 'Gangtok area', tint: 'bg-[#F5F3FF] text-[#7C3AED]' },
  { name: 'Rangpo', note: 'Near the state border', tint: 'bg-[#ECFDF5] text-[#0D9488]' },
] as const;

function Hero() {
  return (
    <section
      id="about"
      aria-labelledby="about-title"
      className="relative isolate -mt-[var(--page-inset)] overflow-hidden bg-[#F7F6FB] pt-24 pb-12 sm:pt-32 sm:pb-22"
    >
      {/* Ambient storytelling glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 -z-10 h-96 w-96 rounded-full bg-[#5B3FF6]/12 blur-[100px] motion-safe:animate-pulse [animation-duration:6s]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-12 -right-24 -z-10 h-80 w-80 rounded-full bg-[#10B981]/10 blur-[90px] motion-safe:animate-pulse [animation-duration:7s]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(#D8D2EC_0.75px,transparent_0.75px)] [background-size:24px_24px] opacity-35"
      />

      <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-9 px-4 sm:gap-11 sm:px-6 lg:grid-cols-12 lg:gap-14">
        <div className="min-w-0 lg:col-span-6">
          <StoryReveal immediate delayMs={0} from="up">
            <p className="inline-flex items-center gap-2 rounded-full border border-[#DDD6FE] bg-white/85 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#5B3FF6] shadow-xs backdrop-blur-xs">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full rounded-full bg-[#5B3FF6] opacity-60 motion-safe:animate-ping [animation-duration:2.8s]" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-[#5B3FF6]" />
              </span>
              ABOUT DORMIOSTAY
            </p>
          </StoryReveal>
          <StoryReveal immediate delayMs={80} from="up">
            <h1
              id="about-title"
              className="mt-5 font-heading text-[2.2rem]! font-semibold! leading-[1.1]! tracking-tight text-[#1E1B4B] sm:text-[2.9rem]! lg:text-[3.4rem]!"
            >
              Helping students in Sikkim find stays that feel like{' '}
              <span className="bg-gradient-to-r from-[#5B3FF6] via-[#7C3AED] to-[#4C28D4] bg-clip-text italic text-transparent">
                home.
              </span>
            </h1>
          </StoryReveal>
          <StoryReveal immediate delayMs={140} from="up">
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#475569] sm:text-lg">
              DormioStay connects students with reviewed PGs, hostels and co-living spaces across
              Sikkim, with clear rent and room details and a direct way to ask for a visit.
            </p>
          </StoryReveal>
          <StoryReveal immediate delayMs={200} from="up">
            <div className="mt-7 flex flex-wrap gap-2.5 max-sm:[&>a]:flex-auto max-sm:[&>a]:px-4 sm:mt-8 sm:gap-3">
              <ActionLink
                to="/search"
                className="group bg-[#5B3FF6] shadow-[0_12px_28px_-10px_rgba(91,63,246,0.65)] hover:bg-[#4B31E0]"
              >
                Explore Stays
                <ArrowRight
                  className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </ActionLink>
              <ActionLink
                to="/for-owners"
                tone="secondary"
                className="border-[#DCD6F7] shadow-xs hover:border-[#5B3FF6]/40 hover:bg-[#F5F3FF]"
              >
                For Property Owners
              </ActionLink>
            </div>
          </StoryReveal>
        </div>

        <StoryReveal immediate delayMs={120} from="scale" className="min-w-0 lg:col-span-6">
          <div className="group relative aspect-[4/3] overflow-hidden rounded-[28px] border border-white/80 bg-[#ECEBF5] shadow-[0_24px_60px_-20px_rgba(35,30,92,0.28)] ring-1 ring-[#EAE7F2] sm:aspect-[16/11]">
            <img
              src="/assets/house-dusk-bg.webp"
              alt="A modern house with its lights on at dusk, seen from the garden"
              fetchPriority="high"
              decoding="async"
              className="h-full w-full object-cover object-[30%_50%] transition-transform duration-700 ease-out motion-safe:group-hover:scale-[1.04]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#1E1B4B]/45 via-[#1E1B4B]/10 to-transparent"
            />
            <p className="absolute bottom-4 left-4 flex max-w-[calc(100%-2rem)] items-center gap-2 rounded-full border border-white/80 bg-white/92 px-3.5 py-2 text-xs font-semibold text-[#1E1B4B] shadow-md backdrop-blur-md sm:bottom-5 sm:left-5 sm:text-[13px]">
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-[#059669] ring-4 ring-[#059669]/20"
                aria-hidden="true"
              />
              Student stays across Sikkim
            </p>
          </div>
        </StoryReveal>
      </div>
    </section>
  );
}

/** One audience's three steps with a vertical connecting timeline. */
function JourneyCard({ journey, wide }: { journey: (typeof JOURNEYS)[number]; wide: boolean }) {
  return (
    <div
      className={cn(
        CARD,
        journey.cardGlow,
        'group/card flex min-w-0 flex-col rounded-3xl border p-6 transition-all duration-300 hover:shadow-[0_20px_44px_-20px_rgba(35,30,92,0.2)] sm:p-8',
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-heading text-xl! font-semibold! text-[#1E1B4B] sm:text-2xl!">
          {journey.title}
        </h3>
        <span className={cn('rounded-full border px-3 py-1 text-xs font-semibold', journey.badge)}>
          {journey.label}
        </span>
      </div>
      <ol
        className={cn(
          'relative mt-6 grid flex-1 content-start gap-5 sm:mt-7 sm:gap-6',
          wide && 'lg:grid-cols-3 lg:gap-8',
        )}
      >
        {journey.steps.map((step, index) => (
          <li
            key={step.title}
            className="group/step relative flex gap-3.5 rounded-2xl p-2 -m-2 transition-colors duration-200 hover:bg-white/80 sm:gap-4"
          >
            <div className="relative flex flex-col items-center">
              <span
                className={cn(
                  'relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border shadow-xs transition-transform duration-200 motion-safe:group-hover/step:scale-105',
                  journey.stepBg,
                )}
              >
                <step.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              {!wide && index < journey.steps.length - 1 && (
                <span
                  aria-hidden="true"
                  className={cn('mt-2 w-[2px] flex-1 rounded-full opacity-55', journey.lineColor)}
                />
              )}
            </div>
            <div className="min-w-0 pt-0.5">
              <p className="font-semibold text-[#1E1B4B]">
                {index + 1}. {step.title}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-[#475569]">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
      <ActionLink
        to={journey.to}
        tone={journey.value === 'students' ? 'primary' : 'secondary'}
        className={cn(
          'group/cta mt-7 sm:mt-8 sm:self-start',
          journey.value === 'students' &&
            'bg-[#5B3FF6] shadow-[0_10px_24px_-10px_rgba(91,63,246,0.65)] hover:bg-[#4B31E0]',
        )}
      >
        {journey.action}
        <ArrowRight
          className="h-4 w-4 transition-transform duration-200 group-hover/cta:translate-x-0.5"
          aria-hidden="true"
        />
      </ActionLink>
    </div>
  );
}

const CHIP = 'rounded-full border border-[#DCD6F7] bg-[#F2EFFB] px-2.5 py-1 text-xs font-semibold';
const ACTION_CHIP =
  'inline-flex min-h-11 items-center rounded-full border border-[#DCD6F7] bg-white px-4 text-sm font-semibold text-[#4C28D4] transition-all duration-200 hover:border-[#5B3FF6] hover:bg-[#EFEBFD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] focus-visible:ring-offset-2';

/** A card about trust. `foot` sits at its lower edge, level with its neighbours. */
function TrustCard({
  icon: Icon,
  tile,
  tag,
  title,
  text,
  foot,
  dark = false,
  accentTop,
  className,
}: {
  icon: LucideIcon;
  tile: string;
  tag: string;
  title: string;
  text: ReactNode;
  foot: ReactNode;
  dark?: boolean;
  accentTop?: string;
  className: string;
}) {
  return (
    <li
      className={cn(
        CARD,
        LIFT,
        'relative isolate grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[auto_1fr_auto] items-start gap-x-3 overflow-hidden rounded-3xl p-5 sm:grid-rows-[auto_auto_1fr_auto] sm:p-7',
        dark
          ? 'border-[#1E1B4B] bg-gradient-to-br from-[#1A1648] via-[#28206E] to-[#3B2FA3] shadow-[0_22px_48px_-18px_rgba(30,27,75,0.62)] hover:border-[#5B3FF6]/60'
          : accentTop,
        className,
      )}
    >
      {dark && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-12 -right-12 -z-10 h-48 w-48 rounded-full bg-[#5B3FF6]/45 blur-3xl motion-safe:animate-pulse [animation-duration:5s]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-10 -left-10 -z-10 h-40 w-40 rounded-full bg-[#10B981]/20 blur-3xl"
          />
        </>
      )}
      <span
        className={cn(
          'col-start-1 row-start-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition-transform duration-300 sm:h-12 sm:w-12',
          tile,
        )}
      >
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <span
        className={cn(
          CHIP,
          'col-start-3 row-start-1',
          dark ? 'border-white/20 bg-white/10 text-[#A7F3D0] backdrop-blur-xs' : 'text-[#4C28D4]',
        )}
      >
        {tag}
      </span>
      <h3
        className={cn(
          'col-start-2 row-start-1 self-center text-base! font-semibold! leading-snug! sm:col-span-3 sm:col-start-1 sm:row-start-2 sm:mt-5 sm:text-xl!',
          dark ? 'text-white!' : 'text-[#1E1B4B]',
        )}
      >
        {title}
      </h3>
      <p
        className={cn(
          'col-span-3 mt-3 max-w-none text-sm leading-relaxed sm:mt-2 sm:text-[15px] sm:leading-relaxed',
          dark ? 'text-white/90' : 'text-[#475569]',
        )}
      >
        {text}
      </p>
      <div className="col-span-3 min-w-0 pt-4 sm:pt-6">
        <div
          className={cn(
            'flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t pt-3 text-sm font-medium sm:pt-4',
            dark ? 'border-white/15 text-white' : 'border-[#EFEBF7] text-[#1E1B4B]',
          )}
        >
          {foot}
        </div>
      </div>
    </li>
  );
}

function Label({ children }: { children: string }) {
  return (
    <>
      <Check className="h-4 w-4 shrink-0 text-[#5B3FF6]" aria-hidden="true" />
      <span className="min-w-0 flex-1">{children}</span>
    </>
  );
}

function Expectations() {
  return (
    <StoryReveal from="up">
      <ul className="mt-7 grid grid-cols-1 gap-3.5 sm:mt-10 sm:grid-cols-2 sm:gap-5 lg:grid-cols-12">
        <TrustCard
          dark
          icon={ShieldCheck}
          tile="bg-[#ECFDF5]/15 text-[#34D399] ring-1 ring-[#34D399]/30"
          tag="Trust"
          title="An Honest Verified Badge"
          text="Awarded by our team, and it cannot be purchased. The Verified badge is not an in-person inspection."
          foot={
            <Link
              to={LEGAL_DOCUMENTS.verification.path}
              className="group/lnk inline-flex items-center gap-2 rounded underline decoration-white/50 underline-offset-4 hover:decoration-white max-sm:-my-3 max-sm:py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD] focus-visible:ring-offset-4 focus-visible:ring-offset-[#1E1B4B]"
            >
              Read how verification works
              <ArrowRight
                className="h-4 w-4 transition-transform duration-200 group-hover/lnk:translate-x-1"
                aria-hidden="true"
              />
            </Link>
          }
          className="lg:col-span-5"
        />
        <TrustCard
          icon={FileCheck2}
          tile="bg-gradient-to-br from-[#5B3FF6] to-[#7C3AED] text-white shadow-[0_12px_26px_-10px_rgba(91,63,246,0.65)]"
          tag="Review"
          title="Reviewed Listings"
          text="Our team reviews every host application and every listing before it goes live."
          foot={<Label>Every host &amp; listing checked before going live</Label>}
          accentTop="border-t-[3px] border-t-[#5B3FF6] bg-white"
          className="lg:col-span-7"
        />
        <TrustCard
          icon={GraduationCap}
          tile="bg-[#E8E7F3] text-[#1E1B4B]"
          tag="Local"
          title="Campus-Focused"
          text="Built around student life near SMIT, Sikkim University, ICFAI and the Gangtok hubs."
          foot={['SMIT', 'SU', 'ICFAI', 'Gangtok'].map((campus) => (
            <span key={campus} className={CHIP}>
              {campus}
            </span>
          ))}
          accentTop="border-t-[3px] border-t-[#1E1B4B] bg-white"
          className="lg:col-span-4"
        />
        <TrustCard
          icon={Lock}
          tile="bg-[#EFEBFD] text-[#5B3FF6]"
          tag="Privacy"
          title="Private Documents"
          text="Host documents are kept in private storage. Only the owner who sent them and the administrators who review them can open them."
          foot={<Label>Owner &amp; reviewers only</Label>}
          accentTop="border-t-[3px] border-t-[#7C3AED] bg-white"
          className="lg:col-span-4"
        />
        <TrustCard
          icon={Eye}
          tile="bg-[#ECFDF5] text-[#059669]"
          tag="Safety"
          title="Visit Before You Pay"
          text="See the property and read any agreement before you pay anyone. There is no brokerage, and DormioStay does not collect rent or deposits."
          foot={<Label>Direct owner visits</Label>}
          accentTop="border-t-[3px] border-t-[#10B981] bg-white"
          className="sm:col-span-2 lg:col-span-4"
        />
        <li
          className={cn(
            CARD,
            LIFT,
            'flex min-w-0 flex-col justify-between gap-4 rounded-3xl bg-white p-5 sm:col-span-2 sm:gap-5 sm:p-7 lg:col-span-12 lg:flex-row lg:items-center',
          )}
        >
          <div className="flex min-w-0 items-start gap-3 sm:items-center sm:gap-5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#EFEBFD] text-[#5B3FF6] sm:h-12 sm:w-12">
              <Mail className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="text-base! font-semibold! leading-snug! text-[#1E1B4B] sm:text-xl!">
                Support by Email
              </h3>
              <p className="mt-1 max-w-none text-sm leading-relaxed text-[#475569] sm:text-[15px]">
                Questions or a problem with a listing? Write to us.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <a href={`mailto:${SUPPORT_EMAIL}`} className={ACTION_CHIP}>
              {SUPPORT_EMAIL}
            </a>
            <Link to={LEGAL_DOCUMENTS.terms.path} className={ACTION_CHIP}>
              Terms of Use
            </Link>
            <Link to={LEGAL_DOCUMENTS.privacy.path} className={ACTION_CHIP}>
              Privacy Policy
            </Link>
          </div>
        </li>
      </ul>
    </StoryReveal>
  );
}

const CALM =
  'shadow-sm transition-[border-color,box-shadow] duration-200 min-[768px]:max-lg:p-5 hover:border-[#C4B5FD] hover:shadow-[0_12px_28px_-16px_rgba(35,30,92,0.14)]';

function PrivacyCards() {
  return (
    <StoryReveal from="up">
      <ul className="mt-7 grid grid-cols-1 gap-3.5 sm:mt-10 sm:gap-5 min-[768px]:grid-cols-3">
        <TrustCard
          icon={Lock}
          tile="bg-[#EFEBFD] text-[#5B3FF6]"
          tag="Storage"
          title="Documents and phone numbers"
          text="Host documents are kept in private storage. Only the owner who sent them and the administrators who review them can open them. Accepting a visit request shares only the owner’s phone number, and only with that student."
          foot={<Label>Phone only for accepted visits</Label>}
          accentTop="border-t-[3px] border-t-[#5B3FF6] bg-white"
          className={CALM}
        />
        <TrustCard
          icon={ShieldCheck}
          tile="bg-[#ECFDF5] text-[#059669]"
          tag="Trust"
          title="An honest Verified badge"
          text="Awarded by our team, and it cannot be bought. The Verified badge is not an in-person inspection."
          foot={
            <Link to={LEGAL_DOCUMENTS.verification.path} className={cn(TEXT_LINK, TAP)}>
              Read how verification works
            </Link>
          }
          accentTop="border-t-[3px] border-t-[#10B981] bg-white"
          className={CALM}
        />
        <TrustCard
          icon={Mail}
          tile="bg-[#EEF2FF] text-[#1E1B4B]"
          tag="Support"
          title="Support and policies"
          text={
            <>
              Questions or a problem with a listing? Write to{' '}
              <span className="text-[#4C28D4]">
                <SupportLink />
              </span>
              .
            </>
          }
          foot={
            <span className="flex flex-wrap gap-x-5 gap-y-1.5">
              <Link to={LEGAL_DOCUMENTS.terms.path} className={cn(TEXT_LINK, TAP)}>
                Terms of Use
              </Link>
              <Link to={LEGAL_DOCUMENTS.privacy.path} className={cn(TEXT_LINK, TAP)}>
                Privacy Policy
              </Link>
            </span>
          }
          accentTop="border-t-[3px] border-t-[#3730A3] bg-white"
          className={CALM}
        />
      </ul>
    </StoryReveal>
  );
}

const VIEWS = [
  { value: 'split', label: 'Split View' },
  { value: 'students', label: 'For Students' },
  { value: 'owners', label: 'For Owners' },
] as const;

function Journeys() {
  return (
    <Tabs.Root defaultValue="split">
      <div className="flex flex-col gap-5 sm:gap-6 lg:flex-row lg:items-end lg:justify-between">
        <StoryReveal from="up">
          <SectionTitle
            id="journey-title"
            eyebrow="How DormioStay works"
            title={
              <>
                One platform,{' '}
                <span className="bg-gradient-to-r from-[#5B3FF6] to-[#7C3AED] bg-clip-text italic text-transparent">
                  two simple journeys
                </span>
              </>
            }
          />
        </StoryReveal>
        <StoryReveal delayMs={100} from="up">
          <Tabs.List
            aria-label="Choose a journey"
            className="flex w-full shrink-0 rounded-full border border-[#E6E2F2] bg-[#F4F2FB] p-1 shadow-xs sm:w-fit"
          >
            {VIEWS.map((view) => (
              <Tabs.Trigger
                key={view.value}
                value={view.value}
                className="min-h-11 flex-1 cursor-pointer whitespace-nowrap rounded-full px-2 text-[13px] font-semibold text-[#5B5578] transition-all duration-200 hover:text-[#1E1B4B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] data-[state=active]:bg-[#1E1B4B] data-[state=active]:text-white data-[state=active]:shadow-sm sm:px-5 sm:text-sm"
              >
                {view.label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
        </StoryReveal>
      </div>
      {VIEWS.map((view) => {
        const shown = JOURNEYS.filter(
          (journey) => view.value === 'split' || journey.value === view.value,
        );
        return (
          <Tabs.Content
            key={view.value}
            value={view.value}
            className={cn(
              'mt-6 grid animate-featured-fade gap-4 rounded-3xl sm:mt-8 sm:gap-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] focus-visible:ring-offset-4',
              shown.length > 1 && 'lg:grid-cols-2',
            )}
          >
            {shown.map((journey) => (
              <JourneyCard key={journey.value} journey={journey} wide={shown.length === 1} />
            ))}
          </Tabs.Content>
        );
      })}
    </Tabs.Root>
  );
}

function MissionStorySection() {
  const [activeIndex, setActiveIndex] = useState(0);

  return (
    <Section labelledBy="mission-title" tone="white" className="max-w-6xl py-14 sm:py-22 lg:py-24">
      <div className="grid items-start gap-8 sm:gap-10 lg:grid-cols-12 lg:gap-12">
        {/* Left interactive chapter navigator — fills the side column purposefully */}
        <div className="lg:sticky lg:top-28 lg:col-span-5">
          <StoryReveal from="up">
            <SectionTitle
              id="mission-title"
              eyebrow="Why we built it"
              title={
                <>
                  Finding a room should not be the{' '}
                  <span className="bg-gradient-to-r from-[#5B3FF6] to-[#7C3AED] bg-clip-text italic text-transparent">
                    hardest part
                  </span>{' '}
                  of starting college.
                </>
              }
            />
          </StoryReveal>

          <nav aria-label="Story chapters" className="mt-6 hidden flex-col gap-2 lg:flex">
            {STORY_CHAPTERS.map((chapter, idx) => {
              const isActive = idx === activeIndex;
              return (
                <button
                  key={chapter.number}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => {
                    setActiveIndex(idx);
                    document
                      .getElementById(`story-chapter-${chapter.number}`)
                      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={cn(
                    'group flex w-full items-center gap-3.5 rounded-2xl border px-4 py-3 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                    isActive
                      ? chapter.navActive
                      : 'border-transparent bg-transparent hover:border-[#EAE7F2] hover:bg-[#FAF9FE]',
                  )}
                >
                  <span
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold tabular-nums transition-colors',
                      isActive
                        ? 'bg-[#231E5C] text-white'
                        : 'bg-[#F4F2FA] text-[#64748B] group-hover:text-[#231E5C]',
                    )}
                  >
                    {chapter.number}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        'block text-sm font-semibold transition-colors',
                        isActive ? 'text-[#1E1B4B]' : 'text-[#475569]',
                      )}
                    >
                      {chapter.label}
                    </span>
                    <span className="block truncate text-xs text-[#64748B]">
                      {chapter.shortNote}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      'h-2 w-2 shrink-0 rounded-full transition-all duration-200',
                      isActive ? cn(chapter.dot, 'scale-110') : 'bg-[#E2DEEE]',
                    )}
                  />
                </button>
              );
            })}
          </nav>

          <div className="mt-6 flex flex-wrap gap-2 border-t border-[#F0ECF7] pt-5">
            {['No brokerage', 'Direct owner visits', 'See before you pay'].map((pill) => (
              <span
                key={pill}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#EAE7F2] bg-[#FAF9FE] px-3 py-1 text-xs font-semibold text-[#231E5C]"
              >
                <Check className="h-3.5 w-3.5 shrink-0 text-[#10B981]" aria-hidden="true" />
                {pill}
              </span>
            ))}
          </div>
        </div>

        {/* Right pure-white interactive chapter cards (no full-box pastel tint) */}
        <ol className="min-w-0 space-y-4 lg:col-span-7">
          {STORY_CHAPTERS.map((chapter, idx) => {
            const Icon = chapter.icon;
            const isActive = idx === activeIndex;
            return (
              <li key={chapter.number} id={`story-chapter-${chapter.number}`}>
                <StoryReveal delayMs={idx * 80} from="up">
                  <div
                    role="button"
                    tabIndex={0}
                    aria-pressed={isActive}
                    onClick={() => setActiveIndex(idx)}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onFocus={() => setActiveIndex(idx)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setActiveIndex(idx);
                      }
                    }}
                    className={cn(
                      'cursor-pointer rounded-2xl border border-l-[4px] bg-white p-5 transition-all duration-250 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:p-6',
                      isActive
                        ? cn(
                            chapter.accentBar,
                            chapter.activeBorder,
                            'motion-safe:-translate-y-0.5',
                          )
                        : 'border-[#EAE7F2] border-l-[#E6E2F2] shadow-[0_1px_3px_rgba(35,30,92,0.03)] hover:border-[#D6D0E8]',
                    )}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span
                        className={cn(
                          'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-[0.08em]',
                          chapter.badge,
                        )}
                      >
                        <span className="tabular-nums">{chapter.number}</span>
                        <span>·</span>
                        <span>{chapter.label}</span>
                      </span>
                      <span
                        className={cn(
                          'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-all duration-200',
                          isActive ? chapter.iconTileActive : chapter.iconTileIdle,
                        )}
                      >
                        <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                      </span>
                    </div>
                    <p
                      className={cn(
                        'mt-4 text-[15px] leading-relaxed sm:text-[16.5px] sm:leading-relaxed',
                        'emphasize' in chapter && chapter.emphasize
                          ? 'font-semibold text-[#1E1B4B]'
                          : 'text-[#475569]',
                      )}
                    >
                      {chapter.body}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-1.5 border-t border-[#F3F0F8] pt-3.5">
                      {chapter.tags.map((tag) => (
                        <span
                          key={tag}
                          className={cn(
                            'rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors',
                            isActive
                              ? chapter.pillTone
                              : 'border-[#EAE7F2] bg-[#FAF9FE] text-[#64748B]',
                          )}
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                </StoryReveal>
              </li>
            );
          })}
        </ol>
      </div>
    </Section>
  );
}

export function AboutPage() {
  const user = useOptionalAuth()?.user;
  const localityHref = useLocalityHref();

  return (
    <>
      <PageHead
        title="About Us"
        description="DormioStay helps students in Sikkim find reviewed PGs, hostels and co-living stays with clear rent and direct visit requests."
      />
      <ScrollProgressBar />
      <Hero />

      <MissionStorySection />

      <Section labelledBy="expect-title" className="max-w-6xl max-sm:py-12">
        <StoryReveal from="up">
          <SectionTitle
            id="expect-title"
            eyebrow="Trust & how we work"
            title={
              <>
                What you can{' '}
                <span className="bg-gradient-to-r from-[#5B3FF6] to-[#7C3AED] bg-clip-text italic text-transparent">
                  expect from us
                </span>
              </>
            }
          />
        </StoryReveal>
        <Expectations />
      </Section>

      <Section labelledBy="journey-title" tone="white" className="max-w-6xl max-sm:py-12">
        <Journeys />
      </Section>

      <Section labelledBy="places-title" className="max-w-6xl max-sm:py-12">
        <StoryReveal from="up">
          <SectionTitle
            id="places-title"
            eyebrow="Campuses & localities"
            title={
              <>
                Where we help you{' '}
                <span className="bg-gradient-to-r from-[#5B3FF6] to-[#7C3AED] bg-clip-text italic text-transparent">
                  look
                </span>
              </>
            }
            intro="Pick a place to see the stays listed there now."
          />
        </StoryReveal>
        <ul className="mt-7 grid grid-cols-2 gap-2.5 sm:mt-9 sm:gap-4 lg:grid-cols-4">
          {PLACES.map((place, idx) => (
            <li key={place.name} className="min-w-0">
              <StoryReveal delayMs={(idx % 4) * 55} from="up" className="h-full">
                <Link
                  to={localityHref(place.name)}
                  className={cn(
                    CARD,
                    LIFT,
                    'group flex h-full items-start gap-2.5 rounded-2xl p-3.5 sm:items-center sm:gap-3.5 sm:p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] focus-visible:ring-offset-2',
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-transform duration-200 motion-safe:group-hover:scale-105 sm:mt-0 sm:h-11 sm:w-11',
                      place.tint,
                    )}
                  >
                    <MapPin className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-[#1E1B4B] max-sm:text-sm">
                      {'label' in place ? place.label : place.name}
                    </span>
                    <span className="mt-0.5 block text-xs leading-snug text-[#5B5578] sm:text-[13px]">
                      {place.note}
                    </span>
                  </span>
                  <ArrowRight
                    className="h-4 w-4 shrink-0 text-[#8B84A8] transition-[transform,color] duration-200 group-hover:text-[#5B3FF6] max-sm:hidden motion-safe:group-hover:translate-x-1"
                    aria-hidden="true"
                  />
                </Link>
              </StoryReveal>
            </li>
          ))}
        </ul>
      </Section>

      <Section labelledBy="privacy-title" tone="white" className="max-w-6xl max-sm:py-12">
        <StoryReveal from="up">
          <SectionTitle
            id="privacy-title"
            eyebrow="Trust & privacy"
            title={
              <>
                Private things stay{' '}
                <span className="bg-gradient-to-r from-[#5B3FF6] to-[#7C3AED] bg-clip-text italic text-transparent">
                  private
                </span>
              </>
            }
          />
        </StoryReveal>
        <PrivacyCards />
      </Section>

      <StoryReveal from="scale">
        <ClosingBand
          id="about-cta-title"
          title="Ready to look around?"
          text="Browse stays without an account, or list a property you own."
          className="max-w-6xl py-12 sm:py-20"
        >
          <ActionLink
            to="/search"
            className="group bg-[#5B3FF6] shadow-[0_12px_28px_-10px_rgba(91,63,246,0.7)] hover:bg-[#4B31E0]"
          >
            Explore Stays
            <ArrowRight
              className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </ActionLink>
          <ActionLink
            to={ownerEntryPath(user?.role) ?? '/for-owners'}
            tone="onDark"
            className="border-white/30 bg-white/10 text-white hover:bg-white/20"
          >
            List Your Property
          </ActionLink>
        </ClosingBand>
      </StoryReveal>
    </>
  );
}
