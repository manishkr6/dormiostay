import type { ReactNode } from 'react';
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
  IconBox,
  Section,
  SectionTitle,
  SupportLink,
} from '../../components/marketing/parts';
import { PageHead } from '../../components/seo/PageHead';
import { ownerEntryPath } from '../../lib/auth-api';
import { useOptionalAuth } from '../../lib/auth-store';
import { useLocalityHref } from '../../lib/use-locality-href';
import { cn } from '../../lib/utils';

const TEXT_LINK =
  'rounded font-semibold text-[#4C28D4] underline underline-offset-4 hover:text-[#1E1B4B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]';
/** Taller to tap on a phone, with no change to the layout. */
const TAP = 'max-sm:-my-3 max-sm:inline-flex max-sm:py-3';
const LIFT =
  'transition-[transform,border-color,box-shadow] duration-200 hover:border-[#C4B5FD] hover:shadow-[0_14px_32px_rgb(30_27_75/0.1)] motion-safe:hover:-translate-y-0.5';

const JOURNEYS = [
  {
    title: 'For Students',
    value: 'students',
    label: 'Discovery',
    badge: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]',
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
    badge: 'border-[#DCD6F7] bg-[#F2EFFB] text-[#4C28D4]',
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
  { name: 'Tadong', note: 'Near Sikkim University and ICFAI' },
  { name: 'Majitar', label: 'Majitar (SMIT)', note: 'Around the SMIT campus' },
  { name: 'Gangtok', note: 'The capital' },
  { name: 'MG Marg', note: 'Central Gangtok' },
  { name: 'Deorali', note: 'Gangtok area' },
  { name: 'Ranipool', note: 'South of Gangtok' },
  { name: 'Sichey', note: 'Gangtok area' },
  { name: 'Rangpo', note: 'Near the state border' },
] as const;

function Hero() {
  return (
    <section
      id="about"
      aria-labelledby="about-title"
      className="-mt-[var(--page-inset)] bg-[#F8F7FC] pt-24 pb-11 sm:pt-32 sm:pb-20"
    >
      <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-8 px-4 sm:gap-10 sm:px-6 lg:grid-cols-12 lg:gap-14">
        <div className="min-w-0 lg:col-span-6">
          <p className="inline-flex items-center gap-2 rounded-full border border-[#DCD6F7] bg-[#F2EFFB] px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#6D4AFF]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#6D4AFF]" aria-hidden="true" />
            ABOUT DORMIOSTAY
          </p>
          <h1
            id="about-title"
            className="mt-5 font-heading text-[2.1rem]! font-semibold! leading-[1.12]! tracking-tight text-[#1E1B4B] sm:text-[2.75rem]! lg:text-[3.25rem]!"
          >
            Helping students in Sikkim find stays that feel like{' '}
            <span className="italic text-[#6D4AFF]">home.</span>
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-[#475569] sm:text-lg">
            DormioStay connects students with reviewed PGs, hostels and co-living spaces across
            Sikkim, with clear rent and room details and a direct way to ask for a visit.
          </p>
          <div className="mt-6 flex flex-wrap gap-2.5 max-sm:[&>a]:flex-auto max-sm:[&>a]:px-4 sm:mt-8 sm:gap-3">
            <ActionLink to="/search">
              Explore Stays
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </ActionLink>
            <ActionLink to="/for-owners" tone="secondary">
              For Property Owners
            </ActionLink>
          </div>
        </div>
        <div className="relative aspect-[4/3] min-w-0 overflow-hidden rounded-3xl border border-[#E6E2F2] bg-[#ECEBF5] shadow-lg sm:aspect-[16/11] lg:col-span-6">
          <img
            src="/assets/house-dusk-bg.webp"
            alt="A modern house with its lights on at dusk, seen from the garden"
            fetchPriority="high"
            decoding="async"
            className="h-full w-full object-cover object-[30%_50%]"
          />
          <p className="absolute bottom-4 left-4 flex max-w-[calc(100%-2rem)] items-center gap-2 rounded-full border border-white/70 bg-white/90 px-3.5 py-2 text-xs font-semibold text-[#1E1B4B] backdrop-blur-md sm:bottom-5 sm:left-5 sm:text-[13px]">
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-[#059669] ring-4 ring-[#059669]/15"
              aria-hidden="true"
            />
            Sikkim’s Student Stay Standard
          </p>
        </div>
      </div>
    </section>
  );
}

/** One audience's three steps. Alone in the row, the card lays its steps side by side. */
function JourneyCard({ journey, wide }: { journey: (typeof JOURNEYS)[number]; wide: boolean }) {
  return (
    <div className={cn(CARD, 'flex min-w-0 flex-col bg-[#F8F7FC] p-5 sm:p-8')}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-heading text-xl! sm:text-2xl! font-semibold! text-[#1E1B4B]">
          {journey.title}
        </h3>
        <span className={cn('rounded-full border px-3 py-1 text-xs font-semibold', journey.badge)}>
          {journey.label}
        </span>
      </div>
      <ol
        className={cn(
          'mt-5 grid flex-1 content-start gap-4 sm:mt-6 sm:gap-6',
          wide && 'lg:grid-cols-3 lg:gap-8',
        )}
      >
        {journey.steps.map((step, index) => (
          <li key={step.title} className="flex gap-3 sm:gap-4">
            <IconBox icon={step.icon} />
            <div className="min-w-0">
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
        className="mt-6 sm:mt-8 sm:self-start"
      >
        {journey.action}
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </ActionLink>
    </div>
  );
}

const CHIP = 'rounded-full border border-[#DCD6F7] bg-[#F2EFFB] px-2.5 py-1 text-xs font-semibold';
const ACTION_CHIP =
  'inline-flex min-h-11 items-center rounded-full border border-[#DCD6F7] bg-white px-4 text-sm font-semibold text-[#4C28D4] transition-colors hover:border-[#6D4AFF] hover:bg-[#F2EFFB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2';

/** A card about trust. `foot` sits at its lower edge, level with its neighbours. */
function TrustCard({
  icon: Icon,
  tile,
  tag,
  title,
  text,
  foot,
  dark = false,
  className,
}: {
  icon: LucideIcon;
  tile: string;
  tag: string;
  title: string;
  text: ReactNode;
  foot: ReactNode;
  dark?: boolean;
  className: string;
}) {
  return (
    <li
      className={cn(
        CARD,
        LIFT,
        'relative isolate grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[auto_1fr_auto] items-start gap-x-3 overflow-hidden p-5 sm:grid-rows-[auto_auto_1fr_auto] sm:p-7',
        dark &&
          'border-[#1E1B4B] bg-[#1E1B4B] shadow-[0_18px_40px_-16px_rgb(30_27_75/0.5)] hover:border-[#1E1B4B]',
        className,
      )}
    >
      {dark && (
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_100%_0%,rgb(109_74_255/0.38),transparent_55%)]"
        />
      )}
      <span
        className={cn(
          'col-start-1 row-start-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl sm:h-12 sm:w-12',
          tile,
        )}
      >
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <span
        className={cn(
          CHIP,
          'col-start-3 row-start-1',
          dark ? 'border-white/20 bg-white/10 text-[#A7F3D0]' : 'text-[#4C28D4]',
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
          'col-span-3 mt-3 max-w-none text-sm sm:mt-2 leading-relaxed sm:text-[15px] sm:leading-relaxed',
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
      <Check className="h-4 w-4 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
      <span className="min-w-0 flex-1">{children}</span>
    </>
  );
}

function Expectations() {
  return (
    <ul className="mt-7 grid grid-cols-1 gap-3 sm:mt-10 sm:grid-cols-2 sm:gap-5 lg:grid-cols-12">
      <TrustCard
        dark
        icon={ShieldCheck}
        tile="bg-[#ECFDF5]/10 text-[#34D399]"
        tag="Trust"
        title="An Honest Verified Badge"
        text="Awarded by our team, and it cannot be purchased. The Verified badge is not an in-person inspection."
        foot={
          <Link
            to={LEGAL_DOCUMENTS.verification.path}
            className="inline-flex items-center gap-2 rounded underline decoration-white/50 max-sm:-my-3 max-sm:py-3 underline-offset-4 hover:decoration-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD] focus-visible:ring-offset-4 focus-visible:ring-offset-[#1E1B4B]"
          >
            Read how verification works
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        }
        className="lg:col-span-5"
      />
      <TrustCard
        icon={FileCheck2}
        tile="bg-[#6D4AFF] text-white shadow-[0_10px_24px_-8px_rgb(109_74_255/0.6)]"
        tag="Review"
        title="Reviewed Listings"
        text="Our team reviews every host application and every listing before it goes live."
        foot={<Label>Every host &amp; listing checked before going live</Label>}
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
        className="lg:col-span-4"
      />
      <TrustCard
        icon={Lock}
        tile="bg-[#EFEBFD] text-[#6D4AFF]"
        tag="Privacy"
        title="Private Documents"
        text="Host documents are kept in private storage. Only the owner who sent them and the administrators who review them can open them."
        foot={<Label>Owner &amp; reviewers only</Label>}
        className="lg:col-span-4"
      />
      <TrustCard
        icon={Eye}
        tile="bg-[#ECFDF5] text-[#059669]"
        tag="Safety"
        title="Visit Before You Pay"
        text="See the property and read any agreement before you pay anyone. There is no brokerage, and DormioStay does not collect rent or deposits."
        foot={<Label>Direct owner visits</Label>}
        className="sm:col-span-2 lg:col-span-4"
      />
      <li
        className={cn(
          CARD,
          LIFT,
          'flex min-w-0 flex-col justify-between gap-4 p-5 sm:col-span-2 sm:gap-5 sm:p-7 lg:col-span-12 lg:flex-row lg:items-center',
        )}
      >
        <div className="flex min-w-0 items-start gap-3 sm:items-center sm:gap-5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F2EFFB] sm:h-12 sm:w-12 text-[#6D4AFF]">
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
  );
}

/** Quieter than the grid above: these cards change colour on hover but do not move. */
const CALM =
  'shadow-sm transition-colors min-[768px]:max-lg:p-5 hover:border-[#DCD6F7] hover:shadow-sm motion-safe:hover:translate-y-0';

function PrivacyCards() {
  return (
    <ul className="mt-7 grid grid-cols-1 gap-3 sm:mt-10 sm:gap-5 min-[768px]:grid-cols-3">
      <TrustCard
        icon={Lock}
        tile="bg-[#F2EFFB] text-[#6D4AFF]"
        tag="Storage"
        title="Documents and phone numbers"
        text="Host documents are kept in private storage. Only the owner who sent them and the administrators who review them can open them. Accepting a visit request shares only the owner’s phone number, and only with that student."
        foot={<Label>Phone only for accepted visits</Label>}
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
        className={CALM}
      />
    </ul>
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
        <SectionTitle
          id="journey-title"
          eyebrow="How DormioStay works"
          title={
            <>
              One platform, <span className="italic text-[#6D4AFF]">two simple journeys</span>
            </>
          }
        />
        <Tabs.List
          aria-label="Choose a journey"
          className="flex w-full shrink-0 rounded-full border border-[#E6E2F2] bg-[#F4F2FB] p-1 sm:w-fit"
        >
          {VIEWS.map((view) => (
            <Tabs.Trigger
              key={view.value}
              value={view.value}
              className="min-h-11 flex-1 cursor-pointer rounded-full px-2 text-[13px] font-semibold whitespace-nowrap text-[#5B5578] transition-colors hover:text-[#1E1B4B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] data-[state=active]:bg-[#1E1B4B] data-[state=active]:text-white data-[state=active]:shadow-sm sm:px-5 sm:text-sm"
            >
              {view.label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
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
              'mt-5 grid animate-featured-fade gap-3 sm:mt-8 sm:gap-5 rounded-3xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-4',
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

export function AboutPage() {
  const user = useOptionalAuth()?.user;
  const localityHref = useLocalityHref();

  return (
    <>
      <PageHead
        title="About Us"
        description="DormioStay helps students in Sikkim find reviewed PGs, hostels and co-living stays with clear rent and direct visit requests."
      />
      <Hero />

      <Section
        labelledBy="mission-title"
        tone="white"
        className="max-w-6xl py-12 sm:py-24 lg:py-24"
      >
        <div className="grid items-start gap-5 sm:gap-8 lg:grid-cols-12 lg:gap-14">
          <SectionTitle
            id="mission-title"
            eyebrow="Why we built it"
            title={
              <>
                Finding a room should not be the{' '}
                <span className="italic text-[#6D4AFF]">hardest part</span> of starting college.
              </>
            }
            className="lg:col-span-5"
          />
          <div className="min-w-0 space-y-4 text-[15px] leading-relaxed sm:space-y-5 text-[#475569] sm:text-lg sm:leading-relaxed lg:col-span-7">
            <p>
              Looking for a room near a campus in Sikkim often means a long list of phone numbers.
              Rules and extra charges come up late, photos may not match the room, and a broker may
              want a cut.
            </p>
            <p>
              DormioStay puts the details in one place: the monthly rent, the room type, the house
              rules and the area. When a stay looks right, you ask the owner for a visit from the
              same page.
            </p>
            <p className="font-semibold text-[#1E1B4B]">
              A good listing helps you choose what to visit. It does not replace the visit, so see
              the place before you pay anyone.
            </p>
          </div>
        </div>
      </Section>

      <Section labelledBy="expect-title" className="max-w-6xl max-sm:py-11">
        <SectionTitle
          id="expect-title"
          eyebrow="Trust & how we work"
          title={
            <>
              What you can <span className="italic text-[#6D4AFF]">expect from us</span>
            </>
          }
        />
        <Expectations />
      </Section>

      <Section labelledBy="journey-title" tone="white" className="max-w-6xl max-sm:py-11">
        <Journeys />
      </Section>

      <Section labelledBy="places-title" className="max-w-6xl max-sm:py-11">
        <SectionTitle
          id="places-title"
          eyebrow="Campuses & localities"
          title={
            <>
              Where we help you <span className="italic text-[#6D4AFF]">look</span>
            </>
          }
          intro="Pick a place to see the stays listed there now."
        />
        <ul className="mt-6 grid grid-cols-2 gap-2.5 sm:mt-8 sm:gap-4 lg:grid-cols-4">
          {PLACES.map((place) => (
            <li key={place.name} className="min-w-0">
              <Link
                to={localityHref(place.name)}
                className={cn(
                  CARD,
                  LIFT,
                  'group flex h-full items-start gap-2 rounded-2xl p-3 sm:items-center sm:gap-3.5 sm:p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2',
                )}
              >
                <span className="mt-0.5 flex shrink-0 items-center justify-center text-[#6D4AFF] sm:mt-0 sm:h-11 sm:w-11 sm:rounded-xl sm:bg-[#EFEBFD]">
                  <MapPin className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-[#1E1B4B] max-sm:text-sm">
                    {'label' in place ? place.label : place.name}
                  </span>
                  <span className="mt-0.5 block text-xs leading-snug sm:text-[13px] text-[#5B5578]">
                    {place.note}
                  </span>
                </span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 max-sm:hidden text-[#8B84A8] transition-[transform,color] duration-200 group-hover:text-[#6D4AFF] motion-safe:group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <Section labelledBy="privacy-title" tone="white" className="max-w-6xl max-sm:py-11">
        <SectionTitle
          id="privacy-title"
          eyebrow="Trust & privacy"
          title={
            <>
              Private things stay <span className="italic text-[#6D4AFF]">private</span>
            </>
          }
        />
        <PrivacyCards />
      </Section>

      <ClosingBand
        id="about-cta-title"
        title="Ready to look around?"
        text="Browse stays without an account, or list a property you own."
        className="max-w-6xl py-11 sm:py-20"
      >
        <ActionLink to="/search">
          Explore Stays
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </ActionLink>
        <ActionLink
          to={ownerEntryPath(user?.role) ?? '/for-owners'}
          tone="onDark"
          className="border-white/30 bg-white/10 text-white"
        >
          List Your Property
        </ActionLink>
      </ClosingBand>
    </>
  );
}
