import { Suspense, lazy, useEffect, useState } from 'react';
import { PageHead } from '../../components/seo/PageHead';
import { DiscoveryHero } from '../../components/home/DiscoveryHero';
import { BrowseByLocationSection } from '../../components/home/BrowseByLocationSection';
import type { FeaturedStayItem } from '../../components/home/FeaturedStaySection';
import type { OfferCardItem } from '../../components/home/OffersSection';
import type { TestimonialItem } from '../../components/home/TestimonialsSection';
import { useOptionalAuth } from '../../lib/auth-store';
import { usePublicHomepage } from '../../lib/public-discovery-api';

const FeaturedStaySection = lazy(() =>
  import('../../components/home/FeaturedStaySection').then((m) => ({
    default: m.FeaturedStaySection,
  })),
);
const OffersSection = lazy(() =>
  import('../../components/home/OffersSection').then((m) => ({ default: m.OffersSection })),
);
const AllPgsSection = lazy(() =>
  import('../../components/home/AllPgsSection').then((m) => ({ default: m.AllPgsSection })),
);
const WhyTrustSection = lazy(() =>
  import('../../components/home/WhyTrustSection').then((m) => ({
    default: m.WhyTrustSection,
  })),
);
const TestimonialsSection = lazy(() =>
  import('../../components/home/TestimonialsSection').then((m) => ({
    default: m.TestimonialsSection,
  })),
);
const HowItWorksSection = lazy(() =>
  import('../../components/home/HowItWorksSection').then((m) => ({
    default: m.HowItWorksSection,
  })),
);
const OwnerCtaSection = lazy(() =>
  import('../../components/home/OwnerCtaSection').then((m) => ({ default: m.OwnerCtaSection })),
);

const IS_DIAGNOSTIC_PREVIEW = import.meta.env.VITE_DIAGNOSTIC_PREVIEW === 'true';

// Deferred sections hold anchor targets (#how-it-works, #offers, ...). The browser's
// initial fragment scroll runs before they exist, so re-apply it once they mount. Listings that
// load above the target change its position, so keep it in place until the visitor takes over.
const HASH_SETTLE_MS = 5000;
function DeferredHashScroll() {
  useEffect(() => {
    let id: string;
    try {
      id = decodeURIComponent(window.location.hash.slice(1));
    } catch {
      return; // Malformed fragment such as `#%`: nothing to scroll to.
    }
    const target = id ? document.getElementById(id) : null;
    if (!target) return;
    target.scrollIntoView();
    if (typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => target.scrollIntoView());
    observer.observe(document.body);
    const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    const stop = () => {
      observer.disconnect();
      clearTimeout(timer);
      inputs.forEach((name) => window.removeEventListener(name, stop));
    };
    const timer = setTimeout(stop, HASH_SETTLE_MS);
    inputs.forEach((name) => window.addEventListener(name, stop, { passive: true }));
    return stop;
  }, []);
  return null;
}

interface DiagnosticData {
  featured: FeaturedStayItem[];
  offers: OfferCardItem[];
  testimonials: TestimonialItem[];
}

export function HomePage() {
  const { data: homepage } = usePublicHomepage();
  // The auth provider clears the query cache whenever the visitor's identity settles or changes
  // (including the first guest check). Subscribing re-renders this page so its public queries
  // re-attach and refetch instead of staying on an orphaned request.
  useOptionalAuth();
  const [diagnosticData, setDiagnosticData] = useState<DiagnosticData>({
    featured: [],
    offers: [],
    testimonials: [],
  });

  useEffect(() => {
    if (!IS_DIAGNOSTIC_PREVIEW) return;
    let active = true;
    void import('../../fixtures/diagnostic-homepage').then((mod) => {
      if (!active) return;
      setDiagnosticData({
        featured: mod.DIAGNOSTIC_FEATURED_STAYS,
        offers: mod.DIAGNOSTIC_OFFERS,
        testimonials: mod.DIAGNOSTIC_TESTIMONIALS,
      });
    });
    return () => {
      active = false;
    };
  }, []);

  const budgetThreshold =
    typeof homepage?.budget_threshold === 'number' && homepage.budget_threshold > 0
      ? homepage.budget_threshold
      : 8000;

  return (
    <>
      <PageHead
        title="Find student PGs, hostels & co-living in Sikkim"
        description="Discover verified PGs, hostels, and student co-living stays across Gangtok and Sikkim campuses with transparent monthly rent."
        {...(typeof window !== 'undefined' ? { url: window.location.origin } : {})}
      />

      {/* 1. Full-screen cinematic hero + floating search panel + bottom location marquee */}
      <DiscoveryHero
        heroTitle={homepage?.hero_title}
        heroSubtitle={homepage?.hero_subtitle}
        bottomSlot={<BrowseByLocationSection />}
      />

      {/* Below-the-fold sections deferred so hero + marquee render immediately */}
      <Suspense fallback={null}>
        {/* 3. Split Featured PG showcase (dev diagnostic preview only until T-48) */}
        <FeaturedStaySection items={IS_DIAGNOSTIC_PREVIEW ? diagnosticData.featured : []} />

        {/* 4. Coupons & Offers (dev diagnostic preview only until T-49) */}
        <OffersSection offers={IS_DIAGNOSTIC_PREVIEW ? diagnosticData.offers : []} />

        {/* 5. All PGs in Sikkim: filter chips, listing grid and empty states */}
        <AllPgsSection budgetThreshold={budgetThreshold} />

        {/* 6. The DormioStay Standard: what is reviewed, costs, campuses, privacy and visits */}
        <WhyTrustSection />

        {/* 7. Testimonials (dev diagnostic placeholders only until genuine reviews exist) */}
        <TestimonialsSection
          testimonials={IS_DIAGNOSTIC_PREVIEW ? diagnosticData.testimonials : []}
        />

        {/* 8. How it works: three steps for students and for owners */}
        <HowItWorksSection />

        {/* 9. Cinematic Owner CTA */}
        <OwnerCtaSection />

        <DeferredHashScroll />
      </Suspense>
    </>
  );
}
