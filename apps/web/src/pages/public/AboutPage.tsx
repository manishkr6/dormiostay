import { Link } from 'react-router';
import {
  ArrowRight,
  Building2,
  CalendarCheck,
  FileCheck2,
  GraduationCap,
  Handshake,
  LayoutList,
  Lock,
  Mail,
  MapPin,
  Scale,
  Search,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { LEGAL_DOCUMENTS, SUPPORT_EMAIL } from '../../../../legal-content';
import {
  ActionLink,
  CARD,
  ClosingBand,
  Eyebrow,
  FeatureGrid,
  IconBox,
  PageTitle,
  Section,
  SectionTitle,
  type Feature,
} from '../../components/marketing/parts';
import { PageHead } from '../../components/seo/PageHead';
import { ownerEntryPath } from '../../lib/auth-api';
import { useOptionalAuth } from '../../lib/auth-store';
import { useLocalityHref } from '../../lib/use-locality-href';
import { cn } from '../../lib/utils';

const PILLARS: readonly Feature[] = [
  {
    icon: ShieldCheck,
    title: 'Reviewed Listings',
    text: 'Our team reviews every host application and every listing before it goes live.',
  },
  {
    icon: Wallet,
    title: 'Transparent Rent',
    text: 'Monthly rent, sharing type, rules and available beds are shown on the listing, so you know what to ask before you visit.',
  },
  {
    icon: Handshake,
    title: 'Zero Brokerage',
    text: 'You deal with the property owner directly. DormioStay does not collect rent or deposits.',
  },
  {
    icon: GraduationCap,
    title: 'Campus-Focused',
    text: 'Built around student life near SMIT, Sikkim University, ICFAI and the Gangtok hubs.',
  },
];

const JOURNEYS = [
  {
    title: 'For Students',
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
  { name: 'Tadong', note: 'Gangtok area' },
  { name: 'Majitar', label: 'Majitar (SMIT)', note: 'Around the SMIT campus' },
  { name: 'Gangtok', note: 'The capital' },
  { name: 'MG Marg', note: 'Central Gangtok' },
  { name: 'Deorali', note: 'Gangtok area' },
  { name: 'Ranipool', note: 'South of Gangtok' },
  { name: 'Sichey', note: 'Gangtok area' },
  { name: 'Rangpo', note: 'Near the state border' },
] as const;

const TEXT_LINK =
  'rounded font-semibold text-[#6D4AFF] underline underline-offset-4 hover:text-[#4C2FD0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]';

export function AboutPage() {
  const user = useOptionalAuth()?.user;
  const localityHref = useLocalityHref();

  return (
    <>
      <PageHead
        title="About Us"
        description="DormioStay helps students in Sikkim find reviewed PGs, hostels and co-living stays with clear rent and direct visit requests."
      />

      <section aria-labelledby="about-title" className="mx-auto max-w-[1210px] px-4 sm:px-6">
        <div className="grid items-center gap-10 py-10 lg:grid-cols-2 lg:gap-14 lg:py-16">
          <div>
            <Eyebrow>About DormioStay</Eyebrow>
            <PageTitle id="about-title">
              Helping students in Sikkim find stays that feel like{' '}
              <span className="italic text-[#6D4AFF]">home.</span>
            </PageTitle>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#475569] sm:text-lg">
              DormioStay connects students with reviewed PGs, hostels and co-living spaces across
              Sikkim, with clear rent and room details and a direct way to ask for a visit.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <ActionLink to="/search">
                Explore Stays
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </ActionLink>
              <ActionLink to="/for-owners" tone="secondary">
                For Property Owners
              </ActionLink>
            </div>
          </div>
          <img
            src="/assets/hero-bg.webp"
            alt=""
            width={1344}
            height={756}
            decoding="async"
            className="aspect-[4/3] w-full rounded-3xl border border-[#E7E5F0] object-cover object-right shadow-[0_20px_50px_rgba(15,23,42,0.12)]"
          />
        </div>
      </section>

      <Section labelledBy="mission-title" tone="white">
        <div className="grid gap-8 lg:grid-cols-[5fr_7fr] lg:gap-16">
          <SectionTitle
            id="mission-title"
            eyebrow="Why we built it"
            title="Finding a room should not be the hardest part of starting college."
          />
          <div className="space-y-5 text-base leading-relaxed text-[#334155] sm:text-lg">
            <p>
              Looking for a room near a campus in Sikkim often means a long list of phone numbers.
              Rules and extra charges come up late, photos may not match the room, and a broker may
              want a cut. If you are moving from another town, you have to sort all of this out
              before you have even seen the place.
            </p>
            <p>
              DormioStay puts the details in one place: the monthly rent, the room type, the house
              rules and the area. When a stay looks right, you ask the owner for a visit from the
              same page.
            </p>
            <p>
              We still ask you to see a property and read any agreement before you pay anyone. A
              good listing helps you choose what to visit. It does not replace the visit.
            </p>
          </div>
        </div>
      </Section>

      <Section labelledBy="pillars-title">
        <SectionTitle
          id="pillars-title"
          eyebrow="What we stand for"
          title="Four things you can expect"
        />
        <FeatureGrid items={PILLARS} className="sm:grid-cols-2 lg:grid-cols-4" />
      </Section>

      <Section labelledBy="journey-title" tone="white">
        <SectionTitle
          id="journey-title"
          eyebrow="How DormioStay works"
          title="One platform, two simple journeys"
        />
        <div className="mt-10 grid gap-5 lg:grid-cols-2">
          {JOURNEYS.map((journey) => (
            <div key={journey.title} className={cn(CARD, 'flex flex-col p-6 sm:p-8')}>
              <h3 className="font-heading text-2xl! font-semibold! text-[#1E1B4B]">
                {journey.title}
              </h3>
              <ol className="mt-6 flex-1 space-y-6">
                {journey.steps.map((step, index) => (
                  <li key={step.title} className="flex gap-4">
                    <IconBox icon={step.icon} />
                    <div>
                      <p className="font-semibold text-[#1E1B4B]">
                        {index + 1}. {step.title}
                      </p>
                      <p className="mt-1 text-sm leading-relaxed text-[#475569]">{step.text}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <ActionLink to={journey.to} tone="secondary" className="mt-8 self-start">
                {journey.action}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </ActionLink>
            </div>
          ))}
        </div>
      </Section>

      <Section labelledBy="places-title">
        <SectionTitle
          id="places-title"
          eyebrow="Campuses & localities"
          title="Where we help you look"
          intro="Pick a place to see the stays listed there now."
        />
        <ul className="mt-10 grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
          {PLACES.map((place) => (
            <li key={place.name}>
              <Link
                to={localityHref(place.name)}
                className={cn(
                  CARD,
                  'group flex items-center gap-3 p-4 transition-colors hover:border-[#C4B5FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]',
                )}
              >
                <IconBox icon={MapPin} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-[#1E1B4B]">
                    {'label' in place ? place.label : place.name}
                  </span>
                  <span className="block text-xs text-[#64748B]">{place.note}</span>
                </span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-[#64748B] group-hover:text-[#6D4AFF]"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <Section labelledBy="trust-title" tone="white">
        <SectionTitle
          id="trust-title"
          eyebrow="Trust, safety & support"
          title="Private things stay private"
        />
        <div className="mt-10 grid gap-8 md:grid-cols-3">
          <div>
            <IconBox icon={Lock} />
            <p className="mt-4 text-sm leading-relaxed text-[#475569]">
              Host documents are kept in private storage. Only the owner who sent them and the
              administrators who review them can open them. An owner’s phone number is shared only
              for a visit they have accepted.
            </p>
          </div>
          <div>
            <IconBox icon={ShieldCheck} />
            <p className="mt-4 text-sm leading-relaxed text-[#475569]">
              The Verified badge is awarded by our team and cannot be bought. It is not a guarantee,
              so always visit first. Read{' '}
              <Link to={LEGAL_DOCUMENTS.verification.path} className={TEXT_LINK}>
                how verification works
              </Link>
              .
            </p>
          </div>
          <div>
            <IconBox icon={Mail} />
            <p className="mt-4 text-sm leading-relaxed text-[#475569]">
              Questions or a problem with a listing? Write to{' '}
              <a href={`mailto:${SUPPORT_EMAIL}`} className={TEXT_LINK}>
                {SUPPORT_EMAIL}
              </a>
              . See also our{' '}
              <Link to={LEGAL_DOCUMENTS.terms.path} className={TEXT_LINK}>
                Terms of Use
              </Link>{' '}
              and{' '}
              <Link to={LEGAL_DOCUMENTS.privacy.path} className={TEXT_LINK}>
                Privacy Policy
              </Link>
              .
            </p>
          </div>
        </div>
      </Section>

      <div className="pt-14 lg:pt-20">
        <ClosingBand
          id="about-cta-title"
          title="Ready to look around?"
          text="Browse stays without an account, or list a property you own."
        >
          <ActionLink to="/search">Explore Stays</ActionLink>
          <ActionLink to={ownerEntryPath(user?.role) ?? '/for-owners'} tone="onDark">
            List Your Property
          </ActionLink>
        </ClosingBand>
      </div>
    </>
  );
}
