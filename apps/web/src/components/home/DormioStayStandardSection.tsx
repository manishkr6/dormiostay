import { Link } from 'react-router';
import { BedDouble, GraduationCap, Lock, ShieldCheck, UserCheck, Wallet } from 'lucide-react';

const CARD_BASE =
  'group relative overflow-hidden rounded-[22px] border border-[#C4B5FD]/22 bg-[#20184E]/74 backdrop-blur-md shadow-[0_12px_36px_rgba(10,6,30,0.34)] transition-all duration-300 hover:border-[#C4B5FD]/45 motion-safe:hover:-translate-y-0.5';

export function DormioStayStandardSection() {
  return (
    <section
      id="dormiostay-standard"
      aria-labelledby="standard-heading"
      className="relative overflow-hidden bg-[#17113A] py-14 text-white sm:py-16 lg:py-20"
    >
      {/* Full-width Himalayan dusk backdrop */}
      <img
        src="/assets/trust-mountains.webp"
        alt=""
        width={1440}
        height={810}
        loading="lazy"
        decoding="async"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-90"
      />
      {/* Dusk violet/pink atmospheric sky glow + restrained deep-indigo overlay */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_72%_18%,rgba(196,181,253,0.22)_0%,transparent_55%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#1A1344]/62 via-[#231A56]/38 to-[#120D30]/82"
      />

      {/* Dark pine forest silhouettes along the bottom edge */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 90"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-16 w-full text-[#0D0924]/90 sm:h-20"
      >
        <path
          d="M0 90 L0 62 L24 44 L42 64 L66 36 L88 60 L118 42 L144 66 L172 34 L198 62 L228 46 L258 68 L292 38 L322 64 L356 48 L392 70 L432 42 L468 66 L510 50 L548 70 L592 46 L634 68 L680 42 L724 68 L772 48 L818 72 L866 44 L914 66 L962 40 L1008 64 L1054 46 L1098 68 L1146 38 L1194 62 L1242 44 L1288 66 L1336 36 L1382 62 L1416 46 L1440 60 L1440 90 Z"
          fill="currentColor"
        />
      </svg>

      <div className="relative z-10 mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
        {/* Centered Heading */}
        <div className="mx-auto flex max-w-2xl flex-col items-center text-center">
          <div className="flex items-center justify-center gap-3">
            <span className="h-px w-10 bg-white/25 sm:w-14" aria-hidden="true" />
            <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-[#E9D5FF]">
              <ShieldCheck className="h-4 w-4 text-[#C4B5FD]" aria-hidden="true" />
              <span>THE DORMIOSTAY STANDARD</span>
            </span>
            <span className="h-px w-10 bg-white/25 sm:w-14" aria-hidden="true" />
          </div>

          <h2
            id="standard-heading"
            className="mt-2.5 font-heading text-3xl font-semibold tracking-tight text-white drop-shadow-sm sm:text-[42px] sm:leading-tight"
          >
            Why Trust <span className="italic text-[#C4B5FD]">DormioStay?</span>
          </h2>

          <p className="mt-2.5 text-sm leading-relaxed text-[#E2DCF8] sm:text-base">
            Designed around student needs, transparent information and smarter accommodation
            discovery.
          </p>
        </div>

        {/* Asymmetric 6-Card Bento Grid */}
        <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12">
          {/* Card 1 — Left Column spanning both rows on desktop */}
          <article
            className={`${CARD_BASE} flex min-h-[320px] flex-col justify-end p-6 sm:p-7 md:col-span-2 lg:col-span-4 lg:min-h-[456px]`}
          >
            {/* Warmly illuminated Sikkim residential building SVG illustration */}
            <svg
              aria-hidden="true"
              viewBox="0 0 360 440"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
              preserveAspectRatio="xMinYMin slice"
            >
              <defs>
                <linearGradient id="bldg-sky" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#3B2B78" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#1B1342" stopOpacity="0.95" />
                </linearGradient>
                <linearGradient id="warm-win" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FDE68A" />
                  <stop offset="100%" stopColor="#F59E0B" />
                </linearGradient>
              </defs>
              <rect width="360" height="440" fill="url(#bldg-sky)" />
              {/* Distant mountain ridge */}
              <path
                d="M140 240 L215 140 L285 195 L360 120 L360 440 L140 440 Z"
                fill="#2E2261"
                opacity="0.65"
              />
              {/* Sikkim hillside building on left */}
              <g opacity="0.92">
                <polygon points="0,35 165,68 165,410 0,410" fill="#1C1438" />
                <polygon points="0,28 175,62 175,78 0,44" fill="#2D225A" />
                {/* Three warmly lit balcony floors */}
                {[95, 195, 295].map((y, idx) => (
                  <g key={idx}>
                    <rect
                      x="18"
                      y={y}
                      width="46"
                      height="58"
                      rx="4"
                      fill="url(#warm-win)"
                      opacity="0.9"
                    />
                    <rect
                      x="78"
                      y={y + 8}
                      width="52"
                      height="56"
                      rx="4"
                      fill="url(#warm-win)"
                      opacity="0.82"
                    />
                    {/* Balcony railing */}
                    <rect x="10" y={y + 52} width="145" height="6" fill="#140E2C" />
                  </g>
                ))}
              </g>
            </svg>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#140F34]/96 via-[#1B1445]/68 to-transparent"
            />

            <div className="relative z-10 flex flex-col items-start">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#C4B5FD]/30 bg-[#2E2368]/85 text-[#C4B5FD] shadow-sm">
                <ShieldCheck className="h-6 w-6" aria-hidden="true" />
              </span>

              <h3 className="mt-4 font-heading text-2xl font-semibold leading-snug text-white sm:text-[26px]">
                Listing Verification
              </h3>

              <p className="mt-2 text-sm leading-relaxed text-[#D8D1F2]">
                Identify properties that meet DormioStay&apos;s verification requirements.
              </p>

              <Link
                to="/search?verified_only=true"
                className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#D1FAE5] px-4 py-2 text-xs font-semibold text-[#065F46] shadow-sm transition-colors hover:bg-[#A7F3D0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Verified Listings</span>
              </Link>
            </div>
          </article>

          {/* Right Area: Top 2 Cards + Bottom 3 Cards on Desktop */}
          <div className="grid grid-cols-1 gap-4 md:col-span-2 md:grid-cols-2 lg:col-span-8 lg:flex lg:flex-col">
            {/* Top Row: 2 Equal Wide Cards */}
            <div className="grid grid-cols-1 gap-4 md:col-span-2 md:grid-cols-2">
              {/* Card 2 — Transparent Rent */}
              <article className={`${CARD_BASE} flex min-h-[212px] flex-col justify-between p-6`}>
                <img
                  src="/assets/trust-coins.webp"
                  alt=""
                  width={480}
                  height={270}
                  loading="lazy"
                  decoding="async"
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right opacity-85 mix-blend-lighten transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#1D1548]/95 via-[#1D1548]/70 to-transparent"
                />

                <div className="relative z-10 max-w-[68%]">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#C4B5FD]/25 bg-[#2E2368]/80 text-[#C4B5FD]">
                    <Wallet className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 font-heading text-xl font-semibold text-white">
                    Transparent Rent
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#D8D1F2] sm:text-sm">
                    Compare monthly rent and available room pricing.
                  </p>
                </div>
              </article>

              {/* Card 3 — Location Privacy */}
              <article className={`${CARD_BASE} flex min-h-[212px] flex-col justify-between p-6`}>
                <img
                  src="/assets/trust-map.webp"
                  alt=""
                  width={480}
                  height={270}
                  loading="lazy"
                  decoding="async"
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right opacity-85 mix-blend-lighten transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#1D1548]/95 via-[#1D1548]/70 to-transparent"
                />

                <div className="relative z-10 max-w-[68%]">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#C4B5FD]/25 bg-[#2E2368]/80 text-[#C4B5FD]">
                    <Lock className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 font-heading text-xl font-semibold text-white">
                    Location Privacy
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#D8D1F2] sm:text-sm">
                    Public-safe location information that protects private addresses and hidden
                    exact coordinates.
                  </p>
                </div>
              </article>
            </div>

            {/* Bottom Row: 2 columns on tablet, 3 columns on desktop */}
            <div className="grid grid-cols-1 gap-4 md:col-span-2 md:grid-cols-2 lg:grid-cols-3">
              {/* Card 4 — Campus-Focused Search */}
              <article
                className={`${CARD_BASE} flex min-h-[228px] flex-col justify-between p-5 sm:p-6`}
              >
                <img
                  src="/assets/trust-books.webp"
                  alt=""
                  width={480}
                  height={270}
                  loading="lazy"
                  decoding="async"
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right-bottom opacity-85 mix-blend-lighten transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#1D1548]/95 via-[#1D1548]/65 to-transparent"
                />

                <div className="relative z-10 max-w-[82%]">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#C4B5FD]/25 bg-[#2E2368]/80 text-[#C4B5FD]">
                    <GraduationCap className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-3.5 font-heading text-lg font-semibold leading-snug text-white sm:text-xl">
                    Campus-Focused Search
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#D8D1F2]">
                    Discover accommodation based on your institution, area and budget.
                  </p>
                </div>
              </article>

              {/* Card 5 — Approved Hosts */}
              <article
                className={`${CARD_BASE} flex min-h-[228px] flex-col justify-between p-5 sm:p-6`}
              >
                {/* Decorative glowing user profile silhouettes + checkmark SVG */}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 180 140"
                  className="pointer-events-none absolute right-1 bottom-1 h-28 w-36 opacity-85 transition-transform duration-500 motion-safe:group-hover:scale-[1.04]"
                >
                  <defs>
                    <linearGradient id="host-grad-1" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#DDD6FE" />
                      <stop offset="100%" stopColor="#7C5CFC" />
                    </linearGradient>
                    <linearGradient id="host-grad-2" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#C4B5FD" stopOpacity="0.65" />
                      <stop offset="100%" stopColor="#5B38F5" stopOpacity="0.45" />
                    </linearGradient>
                  </defs>
                  {/* Back user */}
                  <circle cx="88" cy="56" r="18" fill="url(#host-grad-2)" />
                  <path d="M56 118 C56 96 120 96 120 118 Z" fill="url(#host-grad-2)" />
                  {/* Front user */}
                  <circle cx="124" cy="48" r="20" fill="url(#host-grad-1)" />
                  <path d="M88 122 C88 94 160 94 160 122 Z" fill="url(#host-grad-1)" />
                  {/* Check badge */}
                  <circle cx="148" cy="108" r="16" fill="#C4B5FD" />
                  <path
                    d="M141 108 L146 113 L156 102"
                    fill="none"
                    stroke="#1D1548"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#1D1548]/92 via-[#1D1548]/45 to-transparent"
                />

                <div className="relative z-10 max-w-[82%]">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#C4B5FD]/25 bg-[#2E2368]/80 text-[#C4B5FD]">
                    <UserCheck className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-3.5 font-heading text-lg font-semibold leading-snug text-white sm:text-xl">
                    Approved Hosts
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#D8D1F2]">
                    Public listings from eligible property owners with approved host status.
                  </p>
                </div>
              </article>

              {/* Card 6 — Clear Availability */}
              <article
                className={`${CARD_BASE} flex min-h-[228px] flex-col justify-between p-5 sm:p-6`}
              >
                {/* Decorative student bedroom with warm lamp lighting SVG */}
                <svg
                  aria-hidden="true"
                  viewBox="0 0 220 150"
                  className="pointer-events-none absolute right-0 bottom-0 h-32 w-44 opacity-90 transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
                >
                  <defs>
                    <radialGradient id="lamp-glow" cx="72%" cy="34%" r="48%">
                      <stop offset="0%" stopColor="#FDE68A" stopOpacity="0.65" />
                      <stop offset="100%" stopColor="#1D1548" stopOpacity="0" />
                    </radialGradient>
                    <linearGradient id="bed-cover" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#A78BFA" />
                      <stop offset="100%" stopColor="#4C1D95" />
                    </linearGradient>
                  </defs>
                  <rect width="220" height="150" fill="url(#lamp-glow)" />
                  {/* Nightstand & warm bedside lamp */}
                  <rect x="148" y="88" width="44" height="54" rx="4" fill="#2A1F5D" />
                  <polygon points="154,50 186,50 180,30 160,30" fill="#FDE68A" opacity="0.92" />
                  <rect x="168" y="50" width="4" height="38" fill="#C4B5FD" opacity="0.7" />
                  {/* Cozy bed */}
                  <rect x="44" y="82" width="108" height="20" rx="6" fill="#DDD6FE" />
                  <rect x="52" y="72" width="32" height="14" rx="5" fill="#F5F3FF" />
                  <path d="M40 96 L156 96 L156 144 L40 144 Z" fill="url(#bed-cover)" />
                </svg>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#1D1548]/92 via-[#1D1548]/45 to-transparent"
                />

                <div className="relative z-10 max-w-[82%]">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#C4B5FD]/25 bg-[#2E2368]/80 text-[#C4B5FD]">
                    <BedDouble className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-3.5 font-heading text-lg font-semibold leading-snug text-white sm:text-xl">
                    Clear Availability
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#D8D1F2]">
                    Explore room-sharing options and current bed availability.
                  </p>
                </div>
              </article>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
