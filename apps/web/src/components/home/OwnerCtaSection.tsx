import { Link } from 'react-router';
import { ArrowRight, BedDouble, Building2, GraduationCap, Layers, ShieldCheck } from 'lucide-react';
import { useOptionalAuth } from '../../lib/auth-store';
import { OWNER_ACCOUNT_NOTICE, ownerEntryPath } from '../../lib/auth-api';

const OWNER_BENEFITS = [
  {
    icon: GraduationCap,
    label: 'Reach student audiences',
  },
  {
    icon: Layers,
    label: 'Manage your listings',
  },
  {
    icon: BedDouble,
    label: 'Update room availability',
  },
  {
    icon: ShieldCheck,
    label: 'Structured listing approval',
  },
] as const;

export function OwnerCtaSection() {
  const auth = useOptionalAuth();
  const status = auth?.status ?? 'guest';
  const user = auth?.user ?? null;

  const ownerHref = ownerEntryPath(user?.role);

  const ctaLabel = user?.role === 'owner' ? 'Manage Your Properties' : 'List Your Property';

  return (
    <section
      id="owner-cta"
      aria-labelledby="owner-cta-heading"
      className="bg-canvas px-4 py-10 sm:px-6 sm:py-14 lg:px-8"
    >
      <div className="relative mx-auto max-w-[1280px] overflow-hidden rounded-[28px] bg-[#140E33] text-white shadow-[0_24px_60px_rgba(17,12,46,0.20)]">
        {/* Full-container photographic backdrop keeping right-side buildings & peaks vivid */}
        <img
          src="/assets/hero-sikkim-desktop.webp"
          alt="Illuminated Sikkim hillside residences, pink rhododendrons, and snow-covered Himalayan mountains at dusk"
          width={1024}
          height={576}
          loading="lazy"
          decoding="async"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right"
        />

        {/* Localized left-to-right deep-indigo gradient for crisp text contrast */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(16,11,42,0.92)_0%,rgba(16,11,42,0.82)_62%,rgba(16,11,42,0.52)_100%)] md:bg-[linear-gradient(90deg,rgba(16,11,42,0.96)_0%,rgba(16,11,42,0.90)_44%,rgba(20,14,51,0.58)_68%,rgba(20,14,51,0.12)_100%)]"
        />

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12">
          <div className="p-6 sm:p-10 lg:col-span-7 lg:p-12">
            {/* Eyebrow */}
            <div className="flex items-center gap-3">
              <span className="hidden h-px w-8 bg-[#C4B5FD]/40 sm:block" aria-hidden="true" />
              <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3.5 py-1 text-[11px] font-bold uppercase tracking-[0.2em] text-[#E9D5FF] backdrop-blur-xs">
                <Building2 className="h-3.5 w-3.5 text-[#C4B5FD]" aria-hidden="true" />
                <span>FOR PROPERTY OWNERS</span>
              </span>
              <span className="hidden h-px w-8 bg-[#C4B5FD]/40 sm:block" aria-hidden="true" />
            </div>

            {/* Heading */}
            <h2
              id="owner-cta-heading"
              className="mt-4 font-heading text-3xl font-semibold leading-[1.08] tracking-tight text-white sm:text-4xl lg:text-[46px]"
            >
              Your property. <br />
              Their next <span className="italic text-[#C4B5FD]">home.</span>
            </h2>

            {/* Supporting description */}
            <p className="mt-3.5 max-w-xl text-sm leading-relaxed text-[#E2DCF8] sm:text-base">
              Own a PG, hostel or co-living space in Sikkim? Reach students looking for their next
              home through DormioStay.
            </p>

            {/* 2x2 Owner Benefits */}
            <div className="mt-6 grid max-w-xl grid-cols-1 gap-3 xs:grid-cols-2 sm:grid-cols-2">
              {OWNER_BENEFITS.map((benefit) => {
                const Icon = benefit.icon;
                return (
                  <div
                    key={benefit.label}
                    className="flex items-center gap-3 rounded-2xl border border-[#C4B5FD]/22 bg-[#1E164B]/74 px-3.5 py-3 backdrop-blur-sm transition-colors duration-200 hover:border-[#C4B5FD]/45"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#C4B5FD]/20 bg-[#6D4AFF]/25 text-[#C4B5FD]">
                      <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                    </span>
                    <span className="text-xs font-semibold leading-snug text-white sm:text-sm">
                      {benefit.label}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Primary CTA + Secondary Sign-In */}
            <div className="mt-7 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-5">
              {ownerHref ? (
                <Link
                  to={ownerHref}
                  className="group inline-flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#7C5CFC] to-[#6D4AFF] px-7 py-3.5 text-sm font-semibold text-white shadow-lg shadow-[#6D4AFF]/25 transition-all hover:from-[#6D4AFF] hover:to-[#5B38F5] motion-safe:hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD] sm:w-auto sm:text-base"
                >
                  <span>{ctaLabel}</span>
                  <ArrowRight
                    className="h-4 w-4 transition-transform duration-200 motion-safe:group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Link>
              ) : (
                user?.role === 'tenant' && (
                  <p className="max-w-xl text-sm text-[#E2DCF8]">{OWNER_ACCOUNT_NOTICE}</p>
                )
              )}

              {status !== 'authenticated' && (
                <>
                  <span className="hidden h-7 w-px bg-white/20 sm:block" aria-hidden="true" />
                  <p className="text-xs text-white/85 sm:text-sm">
                    Already an owner?{' '}
                    <Link
                      to="/login"
                      className="font-semibold text-[#C4B5FD] underline underline-offset-4 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD] rounded"
                    >
                      Sign in
                    </Link>
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="hidden lg:col-span-5 lg:block" aria-hidden="true" />
        </div>
      </div>
    </section>
  );
}
