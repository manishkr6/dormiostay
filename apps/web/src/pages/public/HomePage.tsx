import { Suspense, lazy, useEffect, useState } from 'react';
import { PageHead } from '../../components/seo/PageHead';
import { DiscoveryHero } from '../../components/home/DiscoveryHero';
import { BrowseByLocationSection } from '../../components/home/BrowseByLocationSection';
import { AuthGateModal } from '../../components/property/AuthGateModal';
import type { FeaturedStayItem } from '../../components/home/FeaturedStaySection';
import type { OfferCardItem } from '../../components/home/OffersSection';
import type { TestimonialItem } from '../../components/home/TestimonialsSection';
import { useOptionalAuth } from '../../lib/auth-store';
import { useToast } from '../../lib/toast-context';
import { usePublicHomepage, type PublicPropertySearchItem } from '../../lib/public-discovery-api';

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
const DormioStayStandardSection = lazy(() =>
  import('../../components/home/DormioStayStandardSection').then((m) => ({
    default: m.DormioStayStandardSection,
  })),
);
const TestimonialsSection = lazy(() =>
  import('../../components/home/TestimonialsSection').then((m) => ({
    default: m.TestimonialsSection,
  })),
);
const DiscoveryCategoriesAndSteps = lazy(() =>
  import('../../components/home/DiscoveryCategoriesAndSteps').then((m) => ({
    default: m.DiscoveryCategoriesAndSteps,
  })),
);
const OwnerCtaSection = lazy(() =>
  import('../../components/home/OwnerCtaSection').then((m) => ({ default: m.OwnerCtaSection })),
);

const IS_DIAGNOSTIC_PREVIEW = import.meta.env.VITE_DIAGNOSTIC_PREVIEW === 'true';

// Deferred sections hold anchor targets (#how-it-works, #offers, ...). The browser's
// initial fragment scroll runs before they exist, so re-apply it once they mount.
function DeferredHashScroll() {
  useEffect(() => {
    let id: string;
    try {
      id = decodeURIComponent(window.location.hash.slice(1));
    } catch {
      return; // Malformed fragment such as `#%`: nothing to scroll to.
    }
    if (id) document.getElementById(id)?.scrollIntoView();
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
  const auth = useOptionalAuth();
  const toast = useToast();
  const [authGateProperty, setAuthGateProperty] = useState<string | null>(null);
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

  const handleSaveAttempt = (item: PublicPropertySearchItem) => {
    if (auth?.status === 'authenticated') {
      toast({ message: 'Saved properties are coming soon in T-28.', tone: 'info' });
      return;
    }
    setAuthGateProperty(item.name);
  };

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

        {/* 5. Compact 1-row All PGs in Sikkim with integrated Verified & Under ₹X tabs */}
        <AllPgsSection budgetThreshold={budgetThreshold} onSaveAttempt={handleSaveAttempt} />

        {/* 6. Full-width mountain-themed DormioStay Standard (6 pillars) */}
        <DormioStayStandardSection />

        {/* 7. Testimonials (dev diagnostic placeholders only until genuine reviews exist) */}
        <TestimonialsSection
          testimonials={IS_DIAGNOSTIC_PREVIEW ? diagnosticData.testimonials : []}
        />

        {/* 8. Illustrated How DormioStay works */}
        <DiscoveryCategoriesAndSteps />

        {/* 9. Cinematic Owner CTA */}
        <OwnerCtaSection />

        <DeferredHashScroll />
      </Suspense>

      <AuthGateModal
        open={authGateProperty !== null}
        onOpenChange={(open) => {
          if (!open) setAuthGateProperty(null);
        }}
        propertyName={authGateProperty}
      />
    </>
  );
}
