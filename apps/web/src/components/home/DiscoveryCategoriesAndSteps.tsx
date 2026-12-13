import { Link } from 'react-router';
import { ArrowRight, Zap } from 'lucide-react';

function StepOneIllustration() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 220 150"
      className="h-32 w-full max-w-[210px] drop-shadow-[0_10px_18px_rgba(49,46,129,0.12)] animate-float-subtle"
    >
      <defs>
        <linearGradient id="s1-screen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#F3EEFF" />
        </linearGradient>
        <linearGradient id="s1-pin" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#5B21B6" />
        </linearGradient>
      </defs>
      {/* Soft studio shadow */}
      <ellipse cx="110" cy="134" rx="80" ry="9" fill="#DDD6FE" opacity="0.65" />
      {/* Potted indoor plant on left */}
      <path d="M32 104 L48 104 L45 128 L35 128 Z" fill="#E2E8F0" />
      <path d="M40 104 C30 92 26 80 35 76 C40 84 40 94 40 104 Z" fill="#4ADE80" />
      <path d="M40 104 C48 88 55 78 46 72 C41 82 40 94 40 104 Z" fill="#22C55E" />
      {/* Open 3D laptop */}
      <rect x="54" y="34" width="110" height="72" rx="8" fill="#1E1B4B" />
      <rect x="58" y="38" width="102" height="64" rx="5" fill="url(#s1-screen)" />
      {/* Stylized DormioStay search bar inside screen */}
      <circle cx="88" cy="52" r="4" fill="#6D4AFF" />
      <rect x="96" y="49" width="40" height="6" rx="3" fill="#312E81" opacity="0.85" />
      <rect
        x="68"
        y="64"
        width="82"
        height="16"
        rx="8"
        fill="#FFFFFF"
        stroke="#DDD6FE"
        strokeWidth="1.5"
      />
      <rect x="74" y="70" width="38" height="4" rx="2" fill="#CBD5E1" />
      <rect x="128" y="67" width="18" height="10" rx="5" fill="#6D4AFF" />
      <rect x="68" y="86" width="36" height="8" rx="4" fill="#EDE9FE" />
      <rect x="108" y="86" width="42" height="8" rx="4" fill="#EDE9FE" />
      {/* Laptop base */}
      <path d="M42 106 L176 106 L166 122 L52 122 Z" fill="#E2E8F0" />
      <rect x="94" y="110" width="30" height="4" rx="2" fill="#CBD5E1" />
      {/* Large 3D purple location pin */}
      <path
        d="M174 62 C161 62 151 72 151 85 C151 102 174 126 174 126 C174 126 197 102 197 85 C197 72 187 62 174 62 Z"
        fill="url(#s1-pin)"
      />
      <circle cx="174" cy="84" r="8" fill="#FFFFFF" />
    </svg>
  );
}

function StepTwoIllustration() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 220 150"
      className="h-32 w-full max-w-[210px] drop-shadow-[0_10px_18px_rgba(49,46,129,0.12)] animate-float-subtle"
    >
      <defs>
        <linearGradient id="s2-shield" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#5B21B6" />
        </linearGradient>
        <linearGradient id="s2-sky" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#312E81" />
          <stop offset="100%" stopColor="#7C5CFC" />
        </linearGradient>
      </defs>
      <ellipse cx="110" cy="134" rx="82" ry="9" fill="#DDD6FE" opacity="0.65" />
      {/* Back stacked listing cards */}
      <rect x="44" y="42" width="84" height="66" rx="10" fill="#EDE9FE" stroke="#DDD6FE" />
      <rect x="58" y="34" width="90" height="72" rx="10" fill="#F5F3FF" stroke="#DDD6FE" />
      {/* Front main listing card */}
      <rect
        x="74"
        y="26"
        width="102"
        height="84"
        rx="12"
        fill="#FFFFFF"
        stroke="#C4B5FD"
        strokeWidth="1.5"
      />
      <rect x="81" y="33" width="88" height="44" rx="8" fill="url(#s2-sky)" />
      {/* Miniature sunlit residence inside card */}
      <path d="M98 77 L98 56 L124 46 L150 56 L150 77 Z" fill="#1E1B4B" />
      <rect x="108" y="60" width="10" height="10" rx="2" fill="#FDE68A" />
      <rect x="128" y="60" width="10" height="10" rx="2" fill="#FDE68A" />
      <circle cx="158" cy="43" r="6" fill="#FFFFFF" opacity="0.9" />
      {/* Card UI lines */}
      <rect x="82" y="84" width="52" height="6" rx="3" fill="#6D4AFF" opacity="0.85" />
      <rect x="82" y="94" width="38" height="5" rx="2.5" fill="#CBD5E1" />
      {/* 3D verification shield badge */}
      <path
        d="M168 72 L190 80 L190 98 C190 112 168 122 168 122 C168 122 146 112 146 98 L146 80 Z"
        fill="url(#s2-shield)"
      />
      <path
        d="M160 97 L166 103 L177 91"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function StepThreeIllustration() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 220 150"
      className="h-32 w-full max-w-[210px] drop-shadow-[0_10px_18px_rgba(49,46,129,0.12)] animate-float-subtle"
    >
      <defs>
        <linearGradient id="s3-pin" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#5B21B6" />
        </linearGradient>
        <linearGradient id="s3-wall" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F8FAFC" />
          <stop offset="100%" stopColor="#E2E8F0" />
        </linearGradient>
      </defs>
      <ellipse cx="110" cy="134" rx="82" ry="9" fill="#DDD6FE" opacity="0.65" />
      {/* Surrounding green trees */}
      <circle cx="174" cy="96" r="14" fill="#22C55E" />
      <circle cx="164" cy="102" r="11" fill="#4ADE80" />
      <rect x="171" y="108" width="5" height="16" fill="#78350F" />
      {/* Miniature 3D multi-storey hillside residence */}
      <rect x="72" y="54" width="88" height="70" rx="6" fill="url(#s3-wall)" />
      <polygon points="64,56 116,28 168,56" fill="#312E81" />
      {/* Warmly illuminated windows */}
      <rect x="84" y="66" width="16" height="18" rx="3" fill="#FDE68A" />
      <rect x="108" y="66" width="16" height="18" rx="3" fill="#FDE68A" />
      <rect x="132" y="66" width="16" height="18" rx="3" fill="#FBBF24" />
      <rect x="84" y="94" width="16" height="18" rx="3" fill="#FBBF24" />
      <rect x="108" y="94" width="16" height="30" rx="3" fill="#4C1D95" />
      <rect x="132" y="94" width="16" height="18" rx="3" fill="#FDE68A" />
      {/* Large 3D violet location pin */}
      <path
        d="M58 60 C45 60 35 70 35 83 C35 100 58 124 58 124 C58 124 81 100 81 83 C81 70 71 60 58 60 Z"
        fill="url(#s3-pin)"
      />
      <circle cx="58" cy="82" r="8" fill="#FFFFFF" />
    </svg>
  );
}

export function DiscoveryCategoriesAndSteps() {
  const steps = [
    {
      number: '01',
      title: 'Search Your Way',
      description:
        'Choose your institution, preferred area, monthly budget and accommodation requirements.',
      Illustration: StepOneIllustration,
    },
    {
      number: '02',
      title: 'Explore & Compare',
      description:
        'Discover properties and compare rent, amenities, verification status and bed availability.',
      Illustration: StepTwoIllustration,
    },
    {
      number: '03',
      title: 'Connect & Stay',
      description:
        'Explore property information and connect with hosts through supported visit options when available.',
      Illustration: StepThreeIllustration,
    },
  ];

  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="relative overflow-hidden bg-canvas"
    >
      {/* Subtle lavender Himalayan silhouettes along the bottom */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 110"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-20 w-full text-[#EDE9FE]/70 sm:h-24"
      >
        <path
          d="M0 110 L0 76 Q160 32 340 68 Q520 26 740 64 Q960 22 1180 62 Q1320 38 1440 54 L1440 110 Z"
          fill="currentColor"
          opacity="0.6"
        />
        <path
          d="M0 110 L0 90 Q240 54 480 86 Q740 48 1000 84 Q1240 50 1440 76 L1440 110 Z"
          fill="currentColor"
        />
      </svg>

      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12">
        {/* Left 28–30% Full-Height Cinematic Sikkim Landscape with Curved Ivory Transition */}
        <div className="relative h-56 w-full overflow-hidden sm:h-64 lg:col-span-3 lg:h-auto lg:min-h-[600px]">
          <img
            src="/assets/hero-sikkim-desktop.webp"
            alt="Evening Himalayan mountains, Sikkim hillside residences, and pink rhododendrons"
            width={1024}
            height={576}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover object-right"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#1E1B4B]/40 via-transparent to-[#1E1B4B]/20"
          />
          {/* Desktop curved right transition into warm ivory */}
          <svg
            aria-hidden="true"
            viewBox="0 0 100 600"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-y-0 right-0 hidden h-full w-16 text-canvas lg:block"
          >
            <path d="M52 0 C12 180 12 420 68 600 L100 600 L100 0 Z" fill="#EDE9FE" opacity="0.9" />
            <path d="M62 0 C22 180 22 420 78 600 L100 600 L100 0 Z" fill="#FAF9F6" />
          </svg>
          {/* Mobile curved bottom transition into warm ivory */}
          <svg
            aria-hidden="true"
            viewBox="0 0 400 48"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 w-full text-canvas lg:hidden"
          >
            <path d="M0 16 Q200 48 400 12 L400 48 L0 48 Z" fill="#EDE9FE" opacity="0.9" />
            <path d="M0 24 Q200 52 400 20 L400 48 L0 48 Z" fill="#FAF9F6" />
          </svg>
        </div>

        {/* Right 70–75% Centered Heading, Three Illustrated Cards & Primary CTA */}
        <div className="px-4 py-12 sm:px-8 lg:col-span-9 lg:px-12 lg:py-16">
          <div className="mx-auto max-w-[960px]">
            {/* Centered Heading */}
            <div className="flex flex-col items-center text-center">
              <div className="flex items-center justify-center gap-3">
                <span className="h-px w-10 bg-border-strong sm:w-14" aria-hidden="true" />
                <span className="inline-flex items-center gap-2 rounded-full bg-[#F3EEFF] px-3.5 py-1 text-[11px] font-bold uppercase tracking-[0.2em] text-primary-900">
                  <Zap className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
                  <span>HOW DORMIOSTAY WORKS</span>
                </span>
                <span className="h-px w-10 bg-border-strong sm:w-14" aria-hidden="true" />
              </div>

              <h2
                id="how-it-works-heading"
                className="mt-3 font-heading text-3xl font-semibold tracking-tight text-primary-950 sm:text-[40px] sm:leading-tight"
              >
                Find Your Next Home in{' '}
                <span className="italic text-[#6D4AFF]">Three Simple Steps</span>
              </h2>

              <p className="mt-2 text-sm text-muted sm:text-base">
                Less searching. More discovering. A simpler way to find your student stay in Sikkim.
              </p>
            </div>

            {/* Three Illustrated Step Cards with Connected Dotted Journey */}
            <div className="relative mt-12 grid grid-cols-1 gap-8 md:grid-cols-3 md:gap-6">
              {/* Desktop curved dotted connectors between cards 01 -> 02 -> 03 */}
              <svg
                aria-hidden="true"
                viewBox="0 0 800 60"
                className="pointer-events-none absolute top-[115px] right-[16%] left-[16%] hidden h-12 w-[68%] md:block"
              >
                <path
                  d="M20 38 Q160 4 300 38"
                  fill="none"
                  stroke="#A78BFA"
                  strokeWidth="2.5"
                  strokeDasharray="5 6"
                  className="animate-dash-flow"
                />
                <path
                  d="M500 38 Q640 4 780 38"
                  fill="none"
                  stroke="#A78BFA"
                  strokeWidth="2.5"
                  strokeDasharray="5 6"
                  className="animate-dash-flow"
                />
              </svg>

              {steps.map((step, idx) => {
                const Illustration = step.Illustration;
                return (
                  <div key={step.number} className="relative flex flex-col items-center">
                    <article className="relative flex h-full w-full flex-col items-center rounded-[24px] border border-[#E5DEFF] bg-white/95 px-5 pt-9 pb-6 text-center shadow-[0_14px_34px_rgba(49,46,129,0.06)] transition-all duration-300 hover:border-[#C4B5FD] motion-safe:hover:-translate-y-1">
                      {/* Violet numbered marker above card */}
                      <span className="absolute -top-4 left-1/2 flex h-9 min-w-[44px] -translate-x-1/2 items-center justify-center rounded-xl bg-gradient-to-b from-[#7C5CFC] to-[#6D4AFF] px-3 text-sm font-bold text-white shadow-md shadow-[#6D4AFF]/25">
                        {step.number}
                      </span>

                      <div className="flex h-34 w-full items-center justify-center">
                        <Illustration />
                      </div>

                      <h3 className="mt-3 font-heading text-xl font-semibold text-primary-950">
                        {step.title}
                      </h3>

                      <p className="mt-2 text-xs leading-relaxed text-muted sm:text-sm">
                        {step.description}
                      </p>
                    </article>

                    {/* Mobile vertical dotted connector */}
                    {idx < steps.length - 1 && (
                      <div
                        aria-hidden="true"
                        className="my-1 h-7 border-l-2 border-dashed border-[#A78BFA] md:hidden"
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Primary CTA */}
            <div className="mt-9 flex justify-center">
              <Link
                to="/search"
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#7C5CFC] to-[#6D4AFF] px-8 py-3.5 text-sm font-semibold text-white shadow-lg shadow-[#6D4AFF]/25 transition-all hover:from-[#6D4AFF] hover:to-[#5B38F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 sm:w-auto sm:text-base"
              >
                <span>Explore Student Stays</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
