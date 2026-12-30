import type { ReactNode } from 'react';
import { Compass } from 'lucide-react';

/** The twilight banner. `children` (the search bar) straddles its lower edge. */
export function ExploreHero({ children }: { children: ReactNode }) {
  return (
    <>
      <section
        aria-label="Explore student stays"
        className="relative isolate -mt-[var(--page-inset)] overflow-hidden bg-[#1E1B4B] pt-[calc(var(--page-inset)+1.25rem)] pb-[4.5rem] sm:pt-[calc(var(--page-inset)+1.5rem)] sm:pb-20"
      >
        <picture>
          <source
            media="(max-width: 640px)"
            srcSet="/assets/explore-hero-bg-mobile.webp"
            type="image/webp"
          />
          <img
            src="/assets/explore-hero-bg.webp"
            alt=""
            width={1493}
            height={488}
            fetchPriority="high"
            decoding="async"
            className="absolute inset-0 -z-20 h-full w-full object-cover object-bottom"
          />
        </picture>
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-gradient-to-b from-black/35 via-black/20 to-black/40"
        />
        <div className="mx-auto max-w-[1440px] px-4 text-center sm:px-6 lg:px-8">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-black/30 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-white backdrop-blur-md">
            <Compass className="h-3.5 w-3.5 text-[#C4B5FD]" aria-hidden="true" />
            EXPLORE STAYS
          </p>
          <h1 className="mt-3 font-heading text-[2rem]! font-semibold! leading-[1.12]! tracking-tight text-white! drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)] sm:text-[44px]! lg:text-[52px]!">
            Explore student <span className="italic text-[#DDD6FE]">stays</span>
          </h1>
          <p className="mx-auto mt-2 text-sm text-white/95 drop-shadow-[0_1px_6px_rgba(0,0,0,0.45)] sm:text-base">
            Find your next home in Sikkim.
          </p>
        </div>
      </section>
      <div className="relative z-30 mx-auto -mt-9 max-w-[1440px] px-4 sm:px-6 lg:px-8">
        {children}
      </div>
    </>
  );
}
