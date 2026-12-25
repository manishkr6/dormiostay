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
            srcSet="/assets/owner-banner-bg-mobile.webp"
            type="image/webp"
          />
          <img
            src="/assets/owner-banner-bg.webp"
            alt=""
            width={1344}
            height={604}
            fetchPriority="high"
            decoding="async"
            className="absolute inset-0 -z-20 h-full w-full object-cover object-[70%_60%]"
          />
        </picture>
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgb(30_27_75/0.72)_0%,rgb(30_27_75/0.58)_55%,rgb(30_27_75/0.78)_100%)]"
        />
        <div className="mx-auto max-w-[1440px] px-4 text-center sm:px-6 lg:px-8">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-[#1E1B4B]/45 px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-white backdrop-blur-md">
            <Compass className="h-3.5 w-3.5 text-[#C4B5FD]" aria-hidden="true" />
            EXPLORE STAYS
          </p>
          <h1 className="mt-3 font-heading text-[2rem]! font-semibold! leading-[1.12]! tracking-tight text-white! sm:text-[44px]! lg:text-[52px]!">
            Explore student <span className="italic text-[#C4B5FD]">stays</span>
          </h1>
          <p className="mx-auto mt-2 text-sm text-white/90 sm:text-base">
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
