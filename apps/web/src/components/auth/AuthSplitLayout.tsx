import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, MapPin, ShieldCheck, Users } from 'lucide-react';
import { PageHead } from '../seo/PageHead';
import { BrandWordmark } from '../brand/BrandWordmark';

export interface AuthSplitLayoutProps {
  pageTitle: string;
  pageDescription?: string;
  heading: string;
  headingHighlight?: string;
  subheading: string;
  children: ReactNode;
}

const FEATURE_HIGHLIGHTS = [
  { icon: ShieldCheck, line1: 'Verified', line2: 'Properties' },
  { icon: MapPin, line1: 'Prime', line2: 'Locations' },
  { icon: Users, line1: 'Students', line2: '& Owners' },
] as const;

export function AuthSplitLayout({
  pageTitle,
  pageDescription = 'DormioStay secure authentication',
  heading,
  headingHighlight,
  subheading,
  children,
}: AuthSplitLayoutProps) {
  return (
    <div className="min-h-screen bg-canvas lg:grid lg:grid-cols-2">
      <PageHead title={pageTitle} description={pageDescription} />

      {/* Mobile Compact Scenic Brand Header (<1024px) */}
      <div className="relative overflow-hidden bg-primary-950 px-5 pt-5 pb-6 text-white lg:hidden">
        <img
          src="/assets/sikkim-auth-bg.webp"
          alt=""
          width={758}
          height={1024}
          loading="eager"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover object-center opacity-75"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-[#1E1B4B]/45 via-[#312E81]/55 to-[#1E1B4B]/90"
        />
        <div className="relative z-10 flex items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <img
              src="/assets/dormiostay-logo.png"
              alt=""
              width={36}
              height={36}
              className="h-9 w-9 rounded-full object-contain ring-2 ring-white/30"
            />
            <span className="flex flex-col">
              <BrandWordmark variant="dark" size="sm" showPeriod />
              <span className="mt-1 text-[11px] font-medium text-white/85">
                PGs · Hostels · Co-living
              </span>
            </span>
          </Link>

          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white/95 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white motion-reduce:transition-none"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Home</span>
          </Link>
        </div>

        <p className="relative z-10 mt-4 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#DDD6FE]">
          Student Accommodation in Sikkim
        </p>
        <p className="relative z-10 mt-1 font-heading text-xl font-bold leading-snug text-white">
          Find your place. Feel at <span className="text-[#A78BFA]">home.</span>
        </p>
      </div>

      {/* Desktop Left Visual Panel (50% Split) */}
      <aside
        aria-label="DormioStay Sikkim overview"
        className="relative hidden lg:flex lg:min-h-screen flex-col justify-between overflow-hidden bg-primary-950 px-12 pt-10 pb-12 xl:px-16 xl:pt-12 xl:pb-14 text-white"
      >
        <img
          src="/assets/sikkim-auth-bg.webp"
          alt=""
          width={758}
          height={1024}
          loading="eager"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#1E1B4B]/45 via-transparent to-[#1E1B4B]/20"
        />

        {/* Upper-left Branding */}
        <div className="relative z-10">
          <Link
            to="/"
            className="inline-flex items-center gap-3 rounded-xl px-1 py-1 text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white motion-reduce:transition-none"
          >
            <img
              src="/assets/dormiostay-logo.png"
              alt=""
              width={44}
              height={44}
              className="h-11 w-11 rounded-full object-contain ring-2 ring-white/30 shadow-sm"
            />
            <span className="flex flex-col">
              <BrandWordmark variant="dark" size="md" showPeriod />
              <span className="mt-1 text-xs font-medium tracking-wide text-white/85">
                PGs · Hostels · Co-living
              </span>
            </span>
          </Link>
        </div>

        {/* Lower-left Editorial Content & 3 Feature Highlights */}
        <div className="relative z-10 max-w-[560px] space-y-7">
          <div className="space-y-4">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#DDD6FE]">
              STUDENT ACCOMMODATION IN SIKKIM
            </p>
            <h2 className="font-heading text-4xl lg:text-[48px] xl:text-[54px] font-bold leading-[1.1] tracking-tight text-white">
              Find your place.
              <br />
              Feel at{' '}
              <span className="relative inline-block text-[#A78BFA]">
                home.
                <svg
                  aria-hidden="true"
                  viewBox="0 0 140 14"
                  fill="none"
                  className="absolute -bottom-2.5 left-0 w-full h-3.5 text-[#A78BFA]/90"
                  preserveAspectRatio="none"
                >
                  <path
                    d="M3 10.5C38 3.5 96 2.5 137 9.5"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            </h2>
            <p className="max-w-lg pt-1 text-[15px] xl:text-[17px] leading-relaxed text-white/90">
              Verified PGs, hostels and co-living spaces for students and young professionals.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3.5 pt-1">
            {FEATURE_HIGHLIGHTS.map(({ icon: Icon, line1, line2 }) => (
              <div
                key={`${line1}-${line2}`}
                className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.08] px-3.5 py-3 backdrop-blur-sm"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-[#DDD6FE]">
                  <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                </span>
                <span className="text-xs font-semibold leading-snug text-white">
                  {line1}
                  <br />
                  {line2}
                </span>
              </div>
            ))}
          </div>
        </div>
      </aside>

      {/* Right Authentication Panel (Warm Ivory #FAF9F6) */}
      <div className="flex min-h-[calc(100vh-148px)] lg:min-h-screen flex-col bg-canvas">
        <header className="hidden lg:flex items-center justify-end px-8 pt-6 xl:px-12">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-primary-700 transition-colors hover:bg-surface-muted hover:text-primary-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 motion-reduce:transition-none"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Home</span>
          </Link>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="flex flex-1 items-center justify-center px-5 pt-4 pb-10 sm:px-8 lg:px-12 lg:pt-2 lg:pb-14 outline-none"
        >
          <div className="w-full max-w-[540px]">
            <div className="mb-7 text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-100 p-1.5 shadow-xs ring-1 ring-primary-600/15">
                <img
                  src="/assets/dormiostay-logo.png"
                  alt=""
                  width={44}
                  height={44}
                  className="h-10 w-10 rounded-full object-contain"
                />
              </div>
              <h1 className="font-heading text-2xl sm:text-[34px] font-bold leading-tight tracking-tight text-ink">
                {heading}
                {headingHighlight === 'DormioStay.' ? (
                  <BrandWordmark variant="light" size="xl" showPeriod />
                ) : (
                  headingHighlight && <span className="text-primary-600">{headingHighlight}</span>
                )}
              </h1>
              <p className="mt-2 text-sm text-muted">{subheading}</p>
            </div>

            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
