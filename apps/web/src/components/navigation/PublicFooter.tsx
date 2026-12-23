import { Link } from 'react-router';
import {
  ArrowRight,
  ArrowUp,
  Building2,
  GraduationCap,
  Home,
  Info,
  Lock,
  MapPin,
  Mountain,
  User,
} from 'lucide-react';
import { LEGAL_DOCUMENTS, SUPPORT_EMAIL } from '../../../../legal-content';
import { BrandWordmark } from '../brand/BrandWordmark';
import { useOptionalAuth } from '../../lib/auth-store';
import { OWNER_ACCOUNT_NOTICE, ownerEntryPath, roleHomePath } from '../../lib/auth-api';

interface FooterNavItem {
  label: string;
  to: string;
  isAnchor?: boolean;
}

export function PublicFooter() {
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const adminMfaVerified = auth?.adminMfaVerified ?? false;
  const ownerHref = ownerEntryPath(user?.role);

  const handleBackToTop = () => {
    if (typeof window === 'undefined') return;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  };

  const navGroups: Array<{
    title: string;
    icon: typeof Home;
    items: FooterNavItem[];
    note?: string | undefined;
  }> = [
    {
      title: 'Explore',
      icon: Home,
      items: [
        { label: 'Home', to: '/' },
        { label: 'Explore Stays', to: '/search' },
        { label: 'Verified Stays', to: '/search?verified_only=true' },
        { label: 'Budget-Friendly Stays', to: '/search?max_rent=8000&sort=price_asc' },
      ],
    },
    {
      title: 'For Owners',
      icon: Building2,
      items: [
        ...(ownerHref
          ? [
              { label: 'List Your Property', to: ownerHref },
              { label: user ? 'Owner Workspace' : 'Owner Sign In', to: ownerHref },
              { label: 'Host Onboarding', to: ownerHref },
            ]
          : []),
        { label: 'Listing Verification', to: LEGAL_DOCUMENTS.verification.path },
      ],
      note: user?.role === 'tenant' ? OWNER_ACCOUNT_NOTICE : undefined,
    },
    {
      title: 'Help & Information',
      icon: Info,
      items: [
        { label: 'About DormioStay', to: LEGAL_DOCUMENTS.about.path },
        { label: 'FAQ', to: LEGAL_DOCUMENTS.faq.path },
        { label: 'Contact', to: LEGAL_DOCUMENTS.contact.path },
        { label: 'How It Works', to: '/#how-it-works', isAnchor: true },
        { label: 'The DormioStay Standard', to: '/#dormiostay-standard', isAnchor: true },
      ],
    },
    {
      title: 'Your Account',
      icon: User,
      items: user
        ? [{ label: 'My Workspace', to: roleHomePath(user.role, adminMfaVerified) }]
        : [
            { label: 'Sign In', to: '/login' },
            { label: 'Create Account', to: '/signup' },
          ],
    },
  ];

  const linkClass =
    'group inline-flex max-w-full flex-wrap items-center gap-1.5 text-xs sm:text-[13px] text-white/80 transition-colors hover:text-[#C4B5FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD] rounded break-words';

  return (
    <footer role="contentinfo" className="relative overflow-hidden bg-[#140B33] text-white">
      {/* Curved decorative top transition from warm ivory */}
      <div className="w-full overflow-hidden bg-canvas leading-none" aria-hidden="true">
        <svg viewBox="0 0 1440 72" preserveAspectRatio="none" className="block h-10 w-full sm:h-14">
          <path
            d="M0 72 L0 44 Q360 8 720 38 Q1080 68 1440 24 L1440 72 Z"
            fill="#6D4AFF"
            opacity="0.28"
          />
          <path d="M0 72 L0 52 Q360 18 720 46 Q1080 72 1440 34 L1440 72 Z" fill="#140B33" />
        </svg>
      </div>

      {/* Supplied panoramic Himalayan dusk landscape seamlessly masked into #140B33 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[220px] overflow-hidden sm:h-[280px] lg:h-[310px]"
        style={{
          maskImage: 'linear-gradient(to bottom, transparent 0%, black 34%, black 100%)',
          WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, black 34%, black 100%)',
        }}
      >
        <img
          src="/assets/footer-sikkim-panorama.webp"
          alt=""
          width={1024}
          height={341}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover object-bottom"
        />
      </div>

      <div className="relative z-10 mx-auto max-w-[1280px] px-4 pt-10 pb-28 sm:px-6 sm:pb-36 lg:px-8 lg:pt-12 lg:pb-44">
        {/* 5-Column Composition: Brand Area + 4 Navigation Groups */}
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-8">
          {/* Left Brand Area */}
          <div className="lg:col-span-4 lg:border-r lg:border-white/12 lg:pr-8">
            <Link
              to="/"
              className="inline-flex max-w-full flex-wrap items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
            >
              <img
                src="/assets/dormiostay-logo.png"
                alt=""
                width={38}
                height={38}
                loading="lazy"
                className="h-9.5 w-9.5 rounded-xl bg-white/10 object-contain p-0.5"
              />
              <span className="flex flex-col leading-none">
                <BrandWordmark variant="dark" size="sm" showPeriod />
                <span className="sr-only"> home</span>
                <span
                  aria-hidden="true"
                  className="mt-0.5 text-[10px] font-medium tracking-wide text-[#C4B5FD]/85"
                >
                  PGs · Hostels · Co-living
                </span>
              </span>
            </Link>

            <p className="mt-5 font-heading text-2xl font-semibold leading-tight text-white sm:text-[26px]">
              Find a place that <br />
              feels like{' '}
              <span className="relative inline-block italic text-[#C4B5FD]">
                home.
                <span
                  aria-hidden="true"
                  className="absolute -bottom-1 left-0 h-0.5 w-full rounded-full bg-gradient-to-r from-[#7C5CFC] to-[#C4B5FD]/40"
                />
              </span>
            </p>

            <p className="mt-4 max-w-sm text-xs leading-relaxed text-white/75 sm:text-[13px]">
              Student-focused accommodation discovery across Sikkim, with transparent monthly rent,
              privacy-safe locations and verified options.
            </p>

            {/* Three non-interactive benefit capsules */}
            <div className="mt-5 flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C4B5FD]/25 bg-white/[0.05] px-3 py-1 text-[11px] font-medium text-white/90">
                <GraduationCap className="h-3.5 w-3.5 text-[#C4B5FD]" aria-hidden="true" />
                <span>Student-Focused</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C4B5FD]/25 bg-white/[0.05] px-3 py-1 text-[11px] font-medium text-white/90">
                <Lock className="h-3.5 w-3.5 text-[#C4B5FD]" aria-hidden="true" />
                <span>Privacy-Conscious</span>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C4B5FD]/25 bg-white/[0.05] px-3 py-1 text-[11px] font-medium text-white/90">
                <Mountain className="h-3.5 w-3.5 text-[#C4B5FD]" aria-hidden="true" />
                <span>Across Sikkim</span>
              </span>
            </div>
          </div>

          {/* Right Four Navigation Columns */}
          <nav
            aria-label="Footer navigation"
            className="grid grid-cols-1 gap-8 min-[360px]:grid-cols-2 sm:grid-cols-4 lg:col-span-8 lg:pl-4"
          >
            {navGroups.map((group) => {
              const Icon = group.icon;
              return (
                <div key={group.title} className="min-w-0">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#C4B5FD]/20 bg-white/[0.07] text-[#C4B5FD] transition-colors">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <h2 className="mt-3 font-heading text-base font-semibold text-white">
                    {group.title}
                  </h2>
                  <span
                    aria-hidden="true"
                    className="mt-1.5 block h-0.5 w-7 rounded-full bg-[#7C5CFC]"
                  />

                  <ul className="mt-4 flex flex-col gap-2.5">
                    {group.items.map((item) => (
                      <li key={item.label}>
                        {item.isAnchor ? (
                          <a href={item.to} className={linkClass}>
                            <span className="underline-offset-4 group-hover:underline">
                              {item.label}
                            </span>
                            <ArrowRight
                              className="h-3 w-3 text-[#C4B5FD]/70 transition-transform duration-200 motion-safe:group-hover:translate-x-0.5"
                              aria-hidden="true"
                            />
                          </a>
                        ) : (
                          <Link to={item.to} className={linkClass}>
                            <span className="underline-offset-4 group-hover:underline">
                              {item.label}
                            </span>
                            <ArrowRight
                              className="h-3 w-3 text-[#C4B5FD]/70 transition-transform duration-200 motion-safe:group-hover:translate-x-0.5"
                              aria-hidden="true"
                            />
                          </Link>
                        )}
                      </li>
                    ))}
                  </ul>
                  {group.note && (
                    <p className="mt-2.5 text-xs leading-relaxed text-white/70">{group.note}</p>
                  )}
                </div>
              );
            })}
          </nav>
        </div>

        {/* Horizontal Divider + Centered Regional Identity + Centered Copyright + Back to Top */}
        <div className="relative mt-10 border-t border-white/12 pt-8">
          <div className="flex items-center justify-center gap-4">
            <span className="hidden h-px w-16 bg-white/15 sm:block" aria-hidden="true" />
            <span className="inline-flex items-center gap-2 rounded-full border border-[#C4B5FD]/25 bg-[#1C1647]/80 px-4 py-1.5 text-xs font-medium text-white shadow-sm backdrop-blur-xs">
              <MapPin className="h-3.5 w-3.5 text-[#C4B5FD]" aria-hidden="true" />
              <span>Built for Students in Sikkim</span>
            </span>
            <span className="hidden h-px w-16 bg-white/15 sm:block" aria-hidden="true" />
          </div>

          <nav
            aria-label="Policies"
            className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2"
          >
            {[LEGAL_DOCUMENTS.terms, LEGAL_DOCUMENTS.privacy, LEGAL_DOCUMENTS.guidelines].map(
              (doc) => (
                <Link key={doc.id} to={doc.path} className={linkClass}>
                  {doc.title}
                </Link>
              ),
            )}
            <a href={`mailto:${SUPPORT_EMAIL}`} className={linkClass}>
              {SUPPORT_EMAIL}
            </a>
          </nav>

          <div className="mt-4 flex flex-col items-center gap-1 text-center text-xs text-white/80">
            <p>© {new Date().getFullYear()} DormioStay. All rights reserved.</p>
            <p className="text-[11px] text-white/65">
              Exact property addresses are shared only after approved visit requests.
            </p>
          </div>

          <div className="mt-4 flex justify-center sm:absolute sm:top-7 sm:right-0 sm:mt-0">
            <button
              type="button"
              onClick={handleBackToTop}
              aria-label="Back to top"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#C4B5FD]/30 bg-[#1C1647]/85 px-4 py-2 text-xs font-semibold text-white transition-all hover:border-[#C4B5FD]/65 hover:bg-[#6D4AFF]/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
            >
              <ArrowUp className="h-3.5 w-3.5 text-[#C4B5FD]" aria-hidden="true" />
              <span>Back to Top</span>
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
