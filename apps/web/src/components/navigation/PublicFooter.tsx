import { Link } from 'react-router';
import {
  ArrowRight,
  ArrowUp,
  Building2,
  Compass,
  GraduationCap,
  Info,
  Lock,
  MapPin,
  Mountain,
  User,
  type LucideIcon,
} from 'lucide-react';
import { LEGAL_DOCUMENTS, SUPPORT_EMAIL } from '../../../../legal-content';
import { BrandWordmark } from '../brand/BrandWordmark';
import { useOptionalAuth } from '../../lib/auth-store';
import { OWNER_ACCOUNT_NOTICE, ownerEntryPath, roleHomePath } from '../../lib/auth-api';
import { FOOTER_AREAS, useLocalityHref } from '../../lib/use-locality-href';
import { cn } from '../../lib/utils';

interface FooterLink {
  label: string;
  to: string;
  /** Homepage sections use a plain link, so the browser scrolls to them from any page. */
  isAnchor?: boolean;
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2';
const PILL =
  'inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E3E0F0] bg-white/95 px-3 text-xs max-sm:text-[11.5px] font-semibold text-[#1E1B4B] shadow-[0_2px_8px_-4px_rgba(30,27,75,0.2)] sm:h-10 sm:px-4 sm:text-[13px]';
const LEGAL_LINK = cn(
  'inline-flex min-h-7 items-center rounded font-medium underline-offset-4 sm:min-h-8 transition-colors hover:text-[#5B38F5] hover:underline',
  FOCUS_RING,
);

const VALUES = [
  { icon: GraduationCap, label: 'Student-Focused', tone: 'bg-[#EEF2FF] text-[#3730A3]' },
  { icon: Lock, label: 'Privacy-Conscious', tone: 'bg-[#F3EFFF] text-[#5B21B6]' },
  { icon: Mountain, label: 'Across Sikkim', tone: 'bg-[#FEF5E0] text-[#854D0E]' },
] as const;

const EXPLORE: readonly FooterLink[] = [
  { label: 'Home', to: '/' },
  { label: 'Explore Stays', to: '/search' },
  { label: 'Verified Stays', to: '/search?verified_only=true' },
  { label: 'Budget-Friendly Stays', to: '/search?max_rent=8000&sort=price_asc' },
];

const HELP: readonly FooterLink[] = [
  { label: 'About Us', to: LEGAL_DOCUMENTS.about.path },
  { label: 'FAQ', to: LEGAL_DOCUMENTS.faq.path },
  { label: 'Contact', to: LEGAL_DOCUMENTS.contact.path },
  { label: 'How It Works', to: '/#how-it-works', isAnchor: true },
  { label: 'DormioStay Standard', to: '/#dormiostay-standard', isAnchor: true },
];

const POLICIES = [LEGAL_DOCUMENTS.terms, LEGAL_DOCUMENTS.privacy, LEGAL_DOCUMENTS.guidelines];

function ColumnLink({ label, to, isAnchor }: FooterLink) {
  const className = cn(
    'group inline-flex min-h-[34px] items-center rounded text-[12.5px] leading-snug text-[#475569] transition-colors hover:text-[#5B38F5] sm:min-h-9 sm:text-sm sm:leading-snug lg:min-h-8 lg:max-[1179px]:text-[13px]',
    FOCUS_RING,
  );
  // The arrow stays with the last word, so it never wraps onto a line of its own. Phones hide it.
  const lastWord = label.lastIndexOf(' ') + 1;
  const content = (
    <span>
      {label.slice(0, lastWord)}
      <span className="whitespace-nowrap">
        {label.slice(lastWord)}
        <ArrowRight
          className="ml-1 hidden h-3 w-3 align-[-1px] opacity-70 transition-transform group-hover:translate-x-0.5 sm:inline"
          aria-hidden="true"
        />
      </span>
    </span>
  );
  return isAnchor ? (
    <a href={to} className={className}>
      {content}
    </a>
  ) : (
    <Link to={to} className={className}>
      {content}
    </Link>
  );
}

function LinkColumn({
  icon: Icon,
  tone,
  title,
  links,
  note,
}: {
  icon: LucideIcon;
  tone: string;
  title: string;
  links: readonly FooterLink[];
  note?: string | undefined;
}) {
  return (
    <div className="min-w-0">
      <span
        className={cn('flex h-7 w-7 items-center justify-center rounded-full sm:h-8 sm:w-8', tone)}
      >
        <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
      </span>
      <h2 className="mt-2 whitespace-nowrap font-heading text-[16px]! font-semibold! sm:mt-3 sm:text-[18px]! leading-snug! text-[#1E1B4B]">
        {title}
      </h2>
      <span
        aria-hidden="true"
        className="mb-1.5 mt-1.5 block h-[2px] sm:mb-3 sm:mt-2 w-6 rounded-full bg-[#6D4AFF]/80"
      />
      <ul>
        {links.map((link) => (
          <li key={link.label}>
            <ColumnLink {...link} />
          </li>
        ))}
      </ul>
      {note && <p className="mt-2 max-w-[150px]! text-xs leading-relaxed text-[#5B6478]">{note}</p>}
    </div>
  );
}

/** Pale enough for the small print to stay readable where it crosses a ridge. */
function MistyRidges() {
  return (
    <svg
      viewBox="0 0 1440 130"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-[110px] w-full sm:h-[130px]"
    >
      <defs>
        <linearGradient id="footer-ridge" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#DAD5F0" />
          <stop offset="1" stopColor="#F4F2FC" />
        </linearGradient>
      </defs>
      <g fill="url(#footer-ridge)">
        <path
          opacity="0.6"
          d="M0 82 90 58l60 14 95-38 45 20 60-26 70 34 85-12 80 26 95-36 60 18 100-44 45 24 40-14 85 42 75-20 95 30 80-34 65 22 115-30v96H0Z"
        />
        <path
          opacity="0.8"
          d="M0 100c90-26 170-30 270-10s190 18 290-6 190-22 300 2 190 14 290-8 200-16 290 6v46H0Z"
        />
        <path d="M0 116c130-20 260-18 400-4s270 10 420-6 260-12 380 2 170 8 240-2v24H0Z" />
      </g>
    </svg>
  );
}

export function PublicFooter() {
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const localityHref = useLocalityHref();

  const ownerHref = ownerEntryPath(user?.role);
  const ownerLinks: FooterLink[] = [{ label: 'For Owners', to: '/for-owners' }];
  if (user && ownerHref)
    ownerLinks.push(
      { label: 'List Your Property', to: ownerHref },
      { label: 'Owner Workspace', to: ownerHref },
    );
  else if (!user)
    ownerLinks.push(
      { label: 'List Your Property', to: '/signup?role=owner' },
      { label: 'Owner Sign In', to: '/login' },
    );
  ownerLinks.push({ label: 'Listing Verification', to: LEGAL_DOCUMENTS.verification.path });

  const accountLinks: FooterLink[] = user
    ? [{ label: 'My Workspace', to: roleHomePath(user.role, auth?.adminMfaVerified ?? false) }]
    : [
        { label: 'Sign In', to: '/login' },
        { label: 'Create Account', to: '/signup' },
      ];

  const handleBackToTop = () => {
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  };

  return (
    <footer role="contentinfo" className="border-t border-[#E7E5F0] bg-white text-[#475569]">
      <div className="mx-auto max-w-[1280px] px-4 pb-5 pt-8 sm:px-6 sm:pb-6 sm:pt-10 lg:px-8 lg:pt-12">
        <div className="grid grid-cols-1 gap-6 sm:gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div className="border-[#ECEAF3] max-sm:border-b max-sm:pb-6 lg:border-r lg:border-[#E7E5F0] lg:pr-8">
            <Link
              to="/"
              className={cn('inline-flex max-w-full items-center gap-2.5 rounded-lg', FOCUS_RING)}
            >
              <img
                src="/assets/dormiostay-logo.png"
                alt=""
                width={40}
                height={40}
                loading="lazy"
                decoding="async"
                className="h-10 w-10 rounded-full object-cover ring-1 ring-[#E7E5F0]"
              />
              <span className="flex flex-col leading-none">
                <BrandWordmark variant="light" size="sm" showPeriod />
                <span className="sr-only"> home</span>
                <span
                  aria-hidden="true"
                  className="mt-1 text-[10px] font-medium tracking-[0.12em] text-[#5B6478]"
                >
                  PGS · HOSTELS · CO-LIVING
                </span>
              </span>
            </Link>
            <p className="mt-4 font-heading text-[22px] font-semibold leading-[1.15] tracking-tight text-[#1E1B4B] sm:mt-5 sm:text-[26px] sm:leading-[1.15]">
              Find a place that <br />
              feels like <span className="italic text-[#6D4AFF]">home.</span>
            </p>
            <p className="mt-2.5 max-w-[400px]! text-[13px] leading-[1.5] sm:mt-3 sm:text-sm sm:leading-relaxed">
              Student-focused accommodation discovery across Sikkim, with transparent monthly rent,
              privacy-safe locations, and reviewed listings.
            </p>
            <ul
              aria-label="What we focus on"
              className="mt-3.5 flex flex-wrap gap-1.5 sm:mt-4 sm:gap-2"
            >
              {VALUES.map(({ icon: Icon, label, tone }) => (
                <li
                  key={label}
                  className={cn(
                    'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs font-medium leading-none',
                    tone,
                  )}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {label}
                </li>
              ))}
            </ul>
          </div>

          <nav
            aria-label="Footer navigation"
            className="grid grid-cols-2 gap-x-5 gap-y-6 sm:gap-y-8 md:grid-cols-[repeat(4,auto)] md:justify-between md:gap-x-4"
          >
            <LinkColumn
              icon={Compass}
              tone="bg-[#F3EFFF] text-[#5B38F5]"
              title="Explore"
              links={EXPLORE}
            />
            <LinkColumn
              icon={Building2}
              tone="bg-[#FEF5E0] text-[#92600A]"
              title="For Owners"
              links={ownerLinks}
              note={user?.role === 'tenant' ? OWNER_ACCOUNT_NOTICE : undefined}
            />
            <LinkColumn
              icon={Info}
              tone="bg-[#E8F4FD] text-[#0369A1]"
              title="Help & Info"
              links={HELP}
            />
            <LinkColumn
              icon={User}
              tone="bg-[#E7F8F1] text-[#047857]"
              title="Account"
              links={accountLinks}
            />
          </nav>
        </div>

        <nav
          aria-labelledby="footer-areas-heading"
          className="mt-6 flex flex-col gap-2.5 border-t border-[#ECEAF3] pt-5 sm:mt-8 sm:gap-3 sm:pt-6 lg:flex-row lg:items-center lg:gap-5"
        >
          <h2
            id="footer-areas-heading"
            className="shrink-0 font-sans text-[11px]! font-semibold! uppercase leading-none! tracking-[0.12em] text-[#5B6478]"
          >
            Popular Areas
          </h2>
          <ul className="flex flex-wrap gap-1.5 sm:gap-2">
            {FOOTER_AREAS.map(({ name, label }) => (
              <li key={name}>
                <Link
                  to={localityHref(name)}
                  className={cn(
                    'inline-flex min-h-8 items-center whitespace-nowrap rounded-full border border-[#E7E5F0] bg-[#FAF9FC] px-2.5 text-[13px] max-sm:text-xs sm:min-h-9 sm:px-3 font-medium transition-colors hover:border-[#C9BFFF] hover:text-[#5B38F5] lg:min-h-8',
                    FOCUS_RING,
                  )}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="relative min-h-[150px] overflow-hidden bg-[linear-gradient(180deg,#FFFFFF_0%,#F7F6FC_100%)] sm:min-h-[175px]">
        <MistyRidges />
        <div className="relative mx-auto flex max-w-[1280px] flex-wrap items-center justify-center gap-x-2 gap-y-3 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 sm:justify-between sm:gap-y-4 sm:px-6 sm:pb-8 sm:pt-4 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:gap-x-4 lg:px-8 lg:pt-8">
          <p className={cn(PILL, 'lg:justify-self-start')}>
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
            Built for Students in Sikkim
          </p>
          <div className="flex w-full flex-col items-center gap-1 text-center text-xs max-sm:text-[11.5px] max-sm:leading-normal max-lg:order-last lg:w-auto">
            <nav
              aria-label="Policies"
              className="flex max-w-[440px] flex-wrap justify-center gap-x-3 sm:max-w-none sm:gap-x-4 lg:max-[1279px]:max-w-[440px]"
            >
              {POLICIES.map((doc) => (
                <Link key={doc.id} to={doc.path} className={LEGAL_LINK}>
                  {doc.title}
                </Link>
              ))}
              <a href={`mailto:${SUPPORT_EMAIL}`} className={LEGAL_LINK}>
                {SUPPORT_EMAIL}
              </a>
            </nav>
            <p>© {new Date().getFullYear()} DormioStay. All rights reserved.</p>
            <p className="max-sm:text-balance">
              Accepting a visit request shares only the owner’s phone number.
            </p>
          </div>
          <button
            type="button"
            onClick={handleBackToTop}
            className={cn(
              PILL,
              'min-h-0! transition-colors hover:border-[#C9BFFF] hover:text-[#5B38F5] lg:justify-self-end',
              FOCUS_RING,
            )}
          >
            <ArrowUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Back to Top
          </button>
        </div>
      </div>
    </footer>
  );
}
