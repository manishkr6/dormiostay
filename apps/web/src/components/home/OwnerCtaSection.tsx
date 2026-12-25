import { Link } from 'react-router';
import {
  ArrowRight,
  BedDouble,
  Building2,
  Check,
  GraduationCap,
  Layers,
  LayoutDashboard,
  MapPin,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { OWNER_ACCOUNT_NOTICE } from '../../lib/auth-api';
import { useOptionalAuth } from '../../lib/auth-store';
import { OWNER_APPLICATION_PATH } from '../../lib/owner-lock';
import { cn } from '../../lib/utils';
import { ActionLink } from '../marketing/parts';

interface Feature {
  icon: LucideIcon;
  /** Tint of the icon box, then of the icon and the tag. */
  box: string;
  tint: string;
  title: string;
  text: string;
  /** Without an icon the tag has a small dot. Phones hide the tags to keep the cards short. */
  tagIcon?: LucideIcon;
  tag: string;
}

const FEATURES: readonly Feature[] = [
  {
    icon: GraduationCap,
    box: 'bg-[#8B5CF6]/20',
    tint: 'text-[#C4B5FD]',
    title: 'Reach Student Audiences',
    text: 'Direct visibility to students browsing stays across Sikkim.',
    tagIcon: MapPin,
    tag: 'SMIT, SU & ICFAI',
  },
  {
    icon: Layers,
    box: 'bg-[#F59E0B]/20',
    tint: 'text-[#FCD34D]',
    title: 'Manage Your Listings',
    text: 'Handle drafts, review status, and visit requests in one place.',
    tagIcon: LayoutDashboard,
    tag: 'Host Workspace',
  },
  {
    icon: BedDouble,
    box: 'bg-[#10B981]/20',
    tint: 'text-[#6EE7B7]',
    title: 'Update Room Availability',
    text: 'Update free beds yourself so students see what is open.',
    tag: 'Update Anytime',
  },
  {
    icon: ShieldCheck,
    box: 'bg-[#0EA5E9]/20',
    tint: 'text-[#7DD3FC]',
    title: 'Structured Listing Review',
    text: 'Every host and listing is reviewed before going live. Verified badge is awarded separately.',
    tagIcon: Check,
    tag: 'Reviewed Listings',
  },
];

const RING_ON_DARK = 'focus-visible:ring-white focus-visible:ring-offset-[#0F1320]';
const PRIMARY = cn(
  'min-h-11 whitespace-nowrap shadow-[0_8px_24px_rgba(91,74,246,0.42)] sm:min-h-12',
  RING_ON_DARK,
);
const TEXT_LINK =
  'inline-flex min-h-7 items-center sm:min-h-8 gap-1 rounded underline underline-offset-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white';

/** One account has one role, so students and administrators get a note instead of owner links. */
function BannerActions() {
  const role = useOptionalAuth()?.user?.role;
  if (role === 'owner')
    return (
      <div className="mt-4 flex flex-col gap-3 sm:mt-5 lg:mt-4 sm:flex-row sm:flex-wrap">
        <ActionLink to="/owner" className={PRIMARY}>
          Go to Owner Workspace
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </ActionLink>
        <ActionLink to={OWNER_APPLICATION_PATH} tone="onDark" className={RING_ON_DARK}>
          View Application
        </ActionLink>
      </div>
    );
  if (role)
    return (
      <p className="mt-4 max-w-md! sm:mt-5 border-l-2 border-white/30 pl-4 text-sm leading-relaxed text-white/85">
        {role === 'tenant' ? OWNER_ACCOUNT_NOTICE : 'Administrator accounts can’t list a property.'}
      </p>
    );
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-white/80 max-sm:justify-center sm:mt-5 sm:gap-x-5 sm:gap-y-2.5 sm:text-sm lg:mt-4">
      <ActionLink to="/signup?role=owner" className={cn(PRIMARY, 'max-sm:w-full')}>
        List Your Property
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </ActionLink>
      <p className="whitespace-nowrap">
        Already an owner?{' '}
        <Link to="/login" className={cn(TEXT_LINK, 'font-semibold text-white')}>
          Sign in
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </p>
      <Link
        to="/for-owners"
        className={cn(TEXT_LINK, 'decoration-white/30 hover:text-white hover:decoration-white')}
      >
        Owner guide
      </Link>
    </div>
  );
}

function FeatureCard({ icon: Icon, box, tint, title, text, tagIcon: TagIcon, tag }: Feature) {
  return (
    <li className="flex min-w-0 items-start gap-2.5 rounded-xl border border-white/14 bg-[#111526]/65 px-3 py-2.5 backdrop-blur-md transition-colors hover:border-white/25 sm:gap-3 sm:rounded-2xl sm:p-4 lg:px-3.5 lg:py-2.5">
      <span
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] sm:h-9 sm:w-9 sm:rounded-xl',
          box,
          tint,
        )}
      >
        <Icon className="h-4 w-4 sm:h-[18px] sm:w-[18px]" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <h3 className="text-[13px]! font-semibold! leading-tight! sm:text-sm! sm:leading-tight! text-white">
          {title}
        </h3>
        <p className="mt-0.5 text-[11.5px] leading-[1.35] text-white/80 sm:mt-1 sm:text-xs sm:leading-[1.45]">
          {text}
        </p>
        <p
          className={cn(
            'mt-1.5 hidden items-center gap-1.5 text-[11px] sm:flex lg:mt-1 font-medium leading-tight',
            tint,
          )}
        >
          {TagIcon ? (
            <TagIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
          ) : (
            <span className="h-1.5 w-1.5 rounded-full bg-[#34D399]" aria-hidden="true" />
          )}
          {tag}
        </p>
      </div>
    </li>
  );
}

export function OwnerCtaSection() {
  return (
    <section
      id="owner-cta"
      aria-labelledby="owner-cta-heading"
      className="bg-[#F8F7FB] py-7 sm:py-16 lg:py-20"
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-[28px] border border-[#1E2438] bg-[#0F1320] text-white shadow-[0_20px_50px_-20px_rgba(15,23,42,0.35)]">
          <picture aria-hidden="true">
            <source
              media="(max-width: 1023px)"
              srcSet="/assets/owner-banner-bg-mobile.webp"
              width={768}
              height={604}
            />
            <img
              src="/assets/owner-banner-bg.webp"
              alt=""
              width={1344}
              height={604}
              loading="lazy"
              decoding="async"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center lg:object-right"
            />
          </picture>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(10,13,24,0.72)_0%,rgba(10,13,24,0.84)_100%)] lg:bg-[linear-gradient(90deg,rgba(10,13,24,0.92)_0%,rgba(10,13,24,0.68)_50%,rgba(10,13,24,0.15)_84%)] lg:max-[1279px]:bg-[linear-gradient(90deg,rgba(10,13,24,0.92)_0%,rgba(10,13,24,0.74)_58%,rgba(10,13,24,0.18)_90%)]"
          />

          <div className="relative px-4 py-5 sm:p-10 lg:px-12 lg:py-6">
            <div className="flex items-center gap-3">
              <span className="h-px w-6 bg-white/25 max-[359px]:hidden sm:w-8" aria-hidden="true" />
              <p className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-white/20 bg-[#0A0D18]/60 px-3.5 py-[7px] text-[11px] font-semibold uppercase leading-none tracking-[0.12em] text-white/90">
                <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                FOR PROPERTY OWNERS
              </p>
              <span className="h-px w-6 bg-white/25 max-[359px]:hidden sm:w-8" aria-hidden="true" />
            </div>
            <h2
              id="owner-cta-heading"
              className="mt-2.5 font-heading text-[28px]! sm:mt-3.5 lg:mt-3 font-semibold leading-[1.08]! tracking-tight text-white sm:text-[40px]! sm:leading-[1.08]! lg:text-[44px]! lg:leading-[1.08]!"
            >
              Your property. <br />
              Their next <span className="italic">home.</span>
            </h2>
            <p className="mt-2 max-w-lg! text-[13px] leading-[1.45] text-white/80 max-sm:text-balance sm:mt-3 sm:text-[15px] sm:leading-relaxed lg:mt-2.5 lg:leading-normal">
              Own a PG, hostel, or <span className="whitespace-nowrap">co-living</span> space in
              Sikkim? Connect with students searching near SMIT, Sikkim University, ICFAI, and
              Gangtok.
            </p>
            <ul className="mt-3.5 grid max-w-[600px] grid-cols-1 gap-2 sm:mt-5 sm:grid-cols-2 sm:gap-3.5 lg:mt-3.5 lg:gap-2.5">
              {FEATURES.map((feature) => (
                <FeatureCard key={feature.title} {...feature} />
              ))}
            </ul>
            <BannerActions />
          </div>

          <div className="absolute bottom-6 right-6 hidden w-[250px] flex-col gap-2 rounded-2xl border border-white/15 bg-[#101424]/65 p-3.5 text-[11px] font-medium leading-tight shadow-[0_12px_32px_rgba(0,0,0,0.28)] backdrop-blur-md lg:flex">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-semibold text-white">Dormio Host Hub</p>
              <p className="rounded-full bg-white/10 px-2 py-1 text-white/80">Overview</p>
            </div>
            <p className="rounded-lg bg-[#10B981]/15 px-2.5 py-2 text-[#A7F3D0]">
              Reviewed listings · Update free beds
            </p>
            <p className="rounded-lg bg-white/10 px-2.5 py-2 text-white/85">
              Direct visits · Phone shared on accept
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
