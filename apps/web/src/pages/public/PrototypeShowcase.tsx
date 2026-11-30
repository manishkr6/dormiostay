import { useState, useMemo } from 'react';
import { Link } from 'react-router';
import { Layers } from 'lucide-react';
import { PageHead } from '../../components/seo/PageHead';
import { PublicSiteHeader } from '../../components/navigation/PublicSiteHeader';
import { HomepageHero } from '../../components/home/HomepageHero';
import { FeaturedResidencesSection } from '../../components/home/FeaturedResidencesSection';
import { StayCategoriesSection } from '../../components/home/StayCategoriesSection';
import { HandpickedSection } from '../../components/home/HandpickedSection';
import { TrustSafetySection } from '../../components/home/TrustSafetySection';
import { PropertyCard } from '../../components/property/PropertyCard';
import { PropertyCardSkeleton } from '../../components/property/PropertyCardSkeleton';
import { SearchBar } from '../../components/search/SearchBar';
import { type FilterState, INITIAL_FILTERS } from '../../components/search/filter-types';
import { AuthPageShell, type AuthScreenMode } from '../../components/auth/AuthPageShell';
import { type UserRoleChoice } from '../../components/auth/SignupForm';
import { Modal } from '../../components/ui/modal';
import { Button } from '../../components/ui/button';
import { Switch } from '../../components/ui/switch';
import { EmptyState } from '../../components/ui/empty-state';
import { useToast } from '../../lib/toast-context';
import { MOCK_LISTINGS } from '../../fixtures/mock-listings';
import { cn } from '../../lib/utils';

export function PrototypeShowcase() {
  const toast = useToast();

  // Search & Filter state
  const [filters, setFilters] = useState<FilterState>(INITIAL_FILTERS);
  const [showSkeletons, setShowSkeletons] = useState(false);
  const [simulateEmpty, setSimulateEmpty] = useState(false);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set(['prop-pg-001']));

  // Auth Modal State
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authScreen, setAuthScreen] = useState<AuthScreenMode>('login');
  const [authRole, setAuthRole] = useState<UserRoleChoice>('tenant');

  // Filter listings based on criteria
  const filteredListings = useMemo(() => {
    if (simulateEmpty) return [];

    return MOCK_LISTINGS.filter((listing) => {
      // Area filter
      if (filters.area !== 'All Areas' && listing.area !== filters.area) {
        return false;
      }
      // Sharing filter
      if (
        filters.sharing !== 'All' &&
        !listing.sharingTypes.includes(filters.sharing as 'Single' | 'Double' | 'Triple')
      ) {
        return false;
      }
      // Budget filter
      if (filters.maxBudget > 0 && listing.monthlyRent > filters.maxBudget) {
        return false;
      }
      // Gender filter
      if (
        filters.gender !== 'All' &&
        listing.gender !== filters.gender &&
        listing.gender !== 'Co-ed'
      ) {
        return false;
      }
      // Verified only
      if (filters.verifiedOnly && !listing.isVerified) {
        return false;
      }
      // Amenities filter
      if (filters.amenities.length > 0) {
        const hasAllAmenities = filters.amenities.every((a) =>
          listing.amenities.some((item) => item.toLowerCase().includes(a.toLowerCase())),
        );
        if (!hasAllAmenities) return false;
      }

      return true;
    }).sort((a, b) => {
      if (filters.sortBy === 'price-asc') return a.monthlyRent - b.monthlyRent;
      if (filters.sortBy === 'price-desc') return b.monthlyRent - a.monthlyRent;
      if (filters.sortBy === 'distance') return a.distanceMeters - b.distanceMeters;
      return b.rating - a.rating;
    });
  }, [filters, simulateEmpty]);

  const handleToggleSave = (id: string) => {
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        toast({ message: 'Removed from saved stays', tone: 'info' });
      } else {
        next.add(id);
        toast({ message: 'Saved to your favorites', tone: 'success' });
      }
      return next;
    });
  };

  const handleQuickFilter = (type: 'area' | 'sharing' | 'budget' | 'verified', value: string) => {
    if (type === 'area') setFilters((prev) => ({ ...prev, area: value }));
    if (type === 'sharing') setFilters((prev) => ({ ...prev, sharing: value }));
    if (type === 'budget') setFilters((prev) => ({ ...prev, maxBudget: Number(value) }));
    if (type === 'verified') setFilters((prev) => ({ ...prev, verifiedOnly: true }));

    const el = document.getElementById('explore-listings');
    el?.scrollIntoView({ behavior: 'smooth' });
  };

  const openAuth = (mode: AuthScreenMode, role: UserRoleChoice = 'tenant') => {
    setAuthScreen(mode);
    setAuthRole(role);
    setAuthModalOpen(true);
  };

  return (
    <>
      <PageHead
        title="DormioStay — Student Accommodations in Sikkim"
        description="Find verified student stays, PGs, and hostels near ICFAI University Sikkim and Gangtok campuses."
        noIndex
      />

      {/* DEDICATED DEVELOPER EVALUATION TOOLS RIBBON (Solid Dark Theme, High Contrast) */}
      <div
        className="border-b border-slate-800 bg-[#0f1026] py-2 px-4 text-white text-xs shadow-md"
        style={{ backgroundColor: '#0f1026', color: '#ffffff' }}
      >
        <div className="mx-auto max-w-[1240px] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-2 w-2 rounded-full bg-accent animate-pulse" />
            <strong className="tracking-wide text-white">PROTOTYPE EVALUATION:</strong>
            <span className="text-white/80 hidden sm:inline">
              Fictional East Sikkim listings & simulated flows
            </span>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-white [&_label]:text-white [&_label]:font-medium [&_label]:text-xs">
              <Switch
                label="Show Skeletons"
                checked={showSkeletons}
                onCheckedChange={setShowSkeletons}
              />
            </div>

            <button
              type="button"
              onClick={() => setSimulateEmpty(!simulateEmpty)}
              className={cn(
                'rounded-md px-2.5 py-1 font-semibold transition-colors text-xs border',
                simulateEmpty
                  ? 'bg-error border-error text-white'
                  : 'bg-white/20 hover:bg-white/30 text-white border-white/20',
              )}
            >
              {simulateEmpty ? 'Reset Empty' : 'Simulate 0 Results'}
            </button>

            <span className="text-white/40">|</span>

            <button
              type="button"
              onClick={() => openAuth('login')}
              className="font-semibold text-white hover:text-accent underline text-xs transition-colors"
            >
              Test Auth Dialog
            </button>

            <Link
              to="/showcase"
              className="font-medium text-white/90 hover:text-white underline inline-flex items-center gap-1 text-xs transition-colors"
            >
              <Layers className="h-3 w-3" aria-hidden="true" />
              <span>UI Kit</span>
            </Link>
          </div>
        </div>
      </div>

      {/* SURFACE A: Public Site Header */}
      <PublicSiteHeader
        onOpenAuth={(mode) => openAuth(mode)}
        onNavigateSection={(id) => {
          document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
        }}
      />

      <main id="main-content" tabIndex={-1} className="focus:outline-none">
        {/* SURFACE B: Homepage Hero with Floating Search Panel */}
        <HomepageHero
          onSearchClick={() => {
            document.getElementById('explore-listings')?.scrollIntoView({ behavior: 'smooth' });
          }}
          onQuickFilter={handleQuickFilter}
          onOwnerClick={() => openAuth('signup', 'owner')}
        >
          {/* Primary Floating Search Panel */}
          <div className="mx-auto max-w-4xl text-ink">
            <SearchBar
              filters={filters}
              onFilterChange={setFilters}
              onSearchSubmit={() => {
                toast({
                  message: `Showing ${filteredListings.length} matching stays`,
                  tone: 'info',
                });
                document.getElementById('explore-listings')?.scrollIntoView({ behavior: 'smooth' });
              }}
              totalCount={filteredListings.length}
            />
          </div>
        </HomepageHero>

        {/* SURFACE B2: Featured Residences Carousel (Sponsored Promoted Highlights) */}
        <FeaturedResidencesSection
          onViewResidence={(listing) => {
            toast({
              message: `Viewing details for ${listing.name}`,
              tone: 'info',
            });
          }}
          onToggleSave={handleToggleSave}
          savedIds={savedIds}
        />

        {/* SURFACE B3: Stay Categories (Boys PG, Girls PG, Co-living, Hostels) */}
        <StayCategoriesSection
          onSelectCategory={(category) => {
            if (category.id === 'cat-boys') setFilters((prev) => ({ ...prev, gender: 'Boys' }));
            if (category.id === 'cat-girls') setFilters((prev) => ({ ...prev, gender: 'Girls' }));
            if (category.id === 'cat-coliving')
              setFilters((prev) => ({ ...prev, gender: 'Co-ed' }));
            if (category.id === 'cat-hostels')
              setFilters((prev) => ({ ...prev, sharing: 'Double' }));
            document.getElementById('explore-listings')?.scrollIntoView({ behavior: 'smooth' });
          }}
        />

        {/* SURFACE B4: Handpicked for you (Curated high-rated student stays) */}
        <HandpickedSection
          onSelectProperty={(property) => {
            toast({
              message: `Viewing details for ${property.name}`,
              tone: 'info',
            });
          }}
          onToggleSave={handleToggleSave}
          savedIds={savedIds}
          onSeeAll={() => {
            document.getElementById('explore-listings')?.scrollIntoView({ behavior: 'smooth' });
          }}
        />

        {/* SURFACE D & C: Property Listings Section */}
        <section
          id="explore-listings"
          aria-labelledby="listings-heading"
          className="mx-auto max-w-[1240px] px-4 py-12 sm:px-6 lg:px-8"
        >
          {/* Clean Consumer Section Header (No debug switches cluttering the feed) */}
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-border/60 pb-5">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-primary-600 mb-1">
                Student Accommodations in East Sikkim
              </p>
              <h2
                id="listings-heading"
                className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-primary-900"
              >
                Explore Stays Near Campus
              </h2>
            </div>

            <div className="flex items-center gap-3 text-xs text-muted">
              <span>
                Showing{' '}
                <strong className="text-ink font-semibold">
                  {showSkeletons ? '6' : filteredListings.length}
                </strong>{' '}
                stays near campus
              </span>

              <span className="text-border-strong">•</span>

              <div className="flex items-center gap-1.5">
                <span>Sorted by:</span>
                <span className="font-semibold text-primary-900">
                  {filters.sortBy === 'recommended' && 'Recommended'}
                  {filters.sortBy === 'price-asc' && 'Price: Low to High'}
                  {filters.sortBy === 'price-desc' && 'Price: High to Low'}
                  {filters.sortBy === 'distance' && 'Campus Distance'}
                </span>
              </div>
            </div>
          </div>

          {/* Skeletons View */}
          {showSkeletons ? (
            <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3, 4, 5, 6].map((key) => (
                <PropertyCardSkeleton key={key} />
              ))}
            </div>
          ) : filteredListings.length > 0 ? (
            /* Actual Property Cards Grid (Surface C) */
            <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {filteredListings.map((listing) => (
                <PropertyCard
                  key={listing.id}
                  listing={listing}
                  isSaved={savedIds.has(listing.id)}
                  onToggleSave={handleToggleSave}
                  onClick={(item) => {
                    toast({ message: `Opening ${item.name} details`, tone: 'info' });
                  }}
                />
              ))}
            </div>
          ) : (
            /* Empty State when no results match */
            <div className="mt-8 py-14 rounded-2xl border border-dashed border-border bg-surface text-center">
              <EmptyState
                title="No accommodations found matching filters"
                description="Try broadening your search budget, selecting 'All Areas', or clearing selected amenities."
                action={
                  <Button
                    variant="primary"
                    onClick={() => {
                      setFilters(INITIAL_FILTERS);
                      setSimulateEmpty(false);
                    }}
                  >
                    Reset all filters
                  </Button>
                }
              />
            </div>
          )}
        </section>

        {/* SURFACE B5: Trust and Safety (The DormioStay Promise) */}
        <TrustSafetySection />

        {/* SURFACE E: Authentication & Onboarding Experience Preview */}
        <section
          id="auth-preview"
          aria-labelledby="auth-preview-heading"
          className="bg-surface-muted/60 border-t border-border/80 py-16"
        >
          <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center mb-10">
              <p className="text-xs font-bold uppercase tracking-wider text-primary-600 mb-2">
                Authentication Design Blueprint
              </p>
              <h2
                id="auth-preview-heading"
                className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-primary-900"
              >
                Authentication & Onboarding Experience
              </h2>
              <p className="mt-2 text-xs sm:text-sm text-muted">
                DormioStay student and host onboarding preview. Real server authentication activates
                under ticket T-06; security endpoints remain safely locked.
              </p>
            </div>

            <div className="mx-auto max-w-md rounded-2xl border border-border bg-surface p-6 sm:p-8 shadow-card">
              <AuthPageShell initialScreen={authScreen} initialRole={authRole} />
            </div>
          </div>
        </section>
      </main>

      {/* Top Global Auth Dialog Modal */}
      <Modal
        trigger={
          <button className="hidden" aria-hidden="true" tabIndex={-1}>
            Auth Dialog Trigger
          </button>
        }
        open={authModalOpen}
        onOpenChange={setAuthModalOpen}
        title="DormioStay Authentication"
        description="Student and Property Owner Access Preview"
      >
        <div className="p-1">
          <AuthPageShell initialScreen={authScreen} initialRole={authRole} />
          <div className="mt-4 pt-3 border-t border-border text-center">
            <Button
              variant="ghost"
              size="small"
              onClick={() => setAuthModalOpen(false)}
              className="text-xs text-muted hover:text-ink"
              aria-label="Close authentication preview"
            >
              Close authentication preview
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
