import { useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  IndianRupee,
  LayoutGrid,
  MapPin,
  Mountain,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';
import { PublicPropertyCard } from '../property/PublicPropertyCard';
import { PropertyCardSkeleton } from '../property/PropertyCardSkeleton';
import { ErrorState } from '../ui/error-state';
import {
  FIXED_PUBLIC_SEARCH_PAGE_SIZE,
  isDiscoveryUnavailableError,
  usePublicPropertySearch,
  type PropertySearchSort,
  type PublicPropertySearchItem,
} from '../../lib/public-discovery-api';
import { type GenderPolicy } from '../../lib/properties-api';
import { buildSearchPath } from '../../lib/search-params';
import { cn } from '../../lib/utils';

export interface AllPgsSectionProps {
  budgetThreshold?: number;
  onSaveAttempt?: ((item: PublicPropertySearchItem) => void) | undefined;
}

export function AllPgsSection({ budgetThreshold = 8000, onSaveAttempt }: AllPgsSectionProps) {
  const [genderPolicy, setGenderPolicy] = useState<GenderPolicy | null>(null);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [budgetOnly, setBudgetOnly] = useState(false);
  const [sort, setSort] = useState<PropertySearchSort>('relevance');
  const [page, setPage] = useState(1);
  const [activeSlide, setActiveSlide] = useState(0);
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const queryParams = {
    gender_policy: genderPolicy,
    verified_only: verifiedOnly,
    max_rent: budgetOnly ? budgetThreshold : null,
    sort,
    page,
  };

  const { data, isLoading, isError, error, refetch } = usePublicPropertySearch(queryParams);

  const discoveryDisabled = isError && isDiscoveryUnavailableError(error);
  const items = data?.items ?? [];
  const totalItems = data?.total ?? items.length;
  const totalServerPages = Math.max(1, Math.ceil(totalItems / FIXED_PUBLIC_SEARCH_PAGE_SIZE));
  const totalLocalGroups = Math.max(1, Math.ceil(items.length / 4));

  if (discoveryDisabled) {
    return null;
  }

  const isAllStaysActive = genderPolicy === null && !verifiedOnly && !budgetOnly;

  const viewAllHref = buildSearchPath({
    gender_policy: genderPolicy,
    verified_only: verifiedOnly,
    max_rent: budgetOnly ? budgetThreshold : null,
    ...(sort === 'relevance' ? {} : { sort }),
  });

  const resetCarouselPosition = () => {
    setPage(1);
    setActiveSlide(0);
    scrollerRef.current?.scrollTo?.({ left: 0, behavior: 'auto' });
  };

  const handleAllStays = () => {
    setGenderPolicy(null);
    setVerifiedOnly(false);
    setBudgetOnly(false);
    resetCarouselPosition();
  };

  const handleGenderToggle = (policy: GenderPolicy) => {
    setGenderPolicy((prev) => (prev === policy ? null : policy));
    resetCarouselPosition();
  };

  const handleVerifiedToggle = () => {
    setVerifiedOnly((prev) => !prev);
    resetCarouselPosition();
  };

  const handleBudgetToggle = () => {
    setBudgetOnly((prev) => !prev);
    resetCarouselPosition();
  };

  const scrollToGroup = (groupIdx: number) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const clamped = Math.max(0, Math.min(totalLocalGroups - 1, groupIdx));
    const cardIdx = clamped * 4;
    const cardEl = scroller.children[cardIdx] as HTMLElement | undefined;
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (cardEl) {
      scroller.scrollTo?.({
        left: cardEl.offsetLeft,
        behavior: reduced ? 'auto' : 'smooth',
      });
    }
    setActiveSlide(clamped);
  };

  const handlePrev = () => {
    if (activeSlide > 0) {
      scrollToGroup(activeSlide - 1);
      return;
    }
    if (page > 1) {
      setPage((p) => p - 1);
      setActiveSlide(0);
      scrollerRef.current?.scrollTo?.({ left: 0, behavior: 'auto' });
    }
  };

  const handleNext = () => {
    if (activeSlide < totalLocalGroups - 1) {
      scrollToGroup(activeSlide + 1);
      return;
    }
    if (page < totalServerPages) {
      setPage((p) => p + 1);
      setActiveSlide(0);
      scrollerRef.current?.scrollTo?.({ left: 0, behavior: 'auto' });
    }
  };

  const handleScrollSync = () => {
    const scroller = scrollerRef.current;
    if (!scroller || scroller.clientWidth <= 0) return;
    const groupIdx = Math.round(scroller.scrollLeft / scroller.clientWidth);
    setActiveSlide(Math.max(0, Math.min(totalLocalGroups - 1, groupIdx)));
  };

  const filterPillClass = (selected: boolean) =>
    cn(
      'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600',
      selected
        ? 'border-[#6D4AFF] bg-gradient-to-r from-[#7C5CFC] to-[#6D4AFF] text-white shadow-sm'
        : 'border-primary-200/80 bg-[#F3EEFF]/70 text-primary-950 hover:border-primary-300 hover:bg-[#EDE9FE]',
    );

  const canGoPrev = activeSlide > 0 || page > 1;
  const canGoNext = activeSlide < totalLocalGroups - 1 || page < totalServerPages;
  const budgetLabel = `Up to ₹${budgetThreshold.toLocaleString('en-IN')}`;

  return (
    <section id="all-pgs" aria-labelledby="all-pgs-heading" className="bg-canvas py-12 sm:py-14">
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
        {/* Heading Row */}
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <Mountain className="h-4 w-4 text-[#6D4AFF]" aria-hidden="true" />
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-primary-900">
                EXPLORE STUDENT STAYS
              </p>
              <span className="h-px w-14 bg-border-strong" aria-hidden="true" />
            </div>
            <h2
              id="all-pgs-heading"
              className="mt-1.5 font-heading text-3xl font-semibold tracking-tight text-primary-950 sm:text-[38px] sm:leading-tight"
            >
              All PGs in <span className="italic text-[#6D4AFF]">Sikkim</span>
            </h2>
            <p className="mt-1.5 text-sm text-muted sm:text-[15px]">
              Discover PGs, hostels and co-living spaces across Gangtok and nearby areas.
            </p>
          </div>

          <Link
            to={viewAllHref}
            className="inline-flex items-center gap-2 rounded-full border border-primary-300 bg-surface px-5 py-2.5 text-xs font-semibold text-primary-950 shadow-xs transition-colors hover:border-primary-600 hover:bg-primary-100/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 sm:text-sm"
          >
            <MapPin className="h-4 w-4 text-[#6D4AFF]" aria-hidden="true" />
            <span>View All PGs</span>
            <ArrowRight className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
          </Link>
        </div>

        {/* Interactive Filter Capsules + Sort Row */}
        <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="group"
            aria-label="Filter student stays"
            className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar md:flex-wrap md:overflow-visible md:pb-0"
          >
            <button
              type="button"
              aria-pressed={isAllStaysActive}
              onClick={handleAllStays}
              className={filterPillClass(isAllStaysActive)}
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              <span>All Stays</span>
            </button>

            <button
              type="button"
              aria-pressed={genderPolicy === 'boys'}
              onClick={() => handleGenderToggle('boys')}
              className={filterPillClass(genderPolicy === 'boys')}
            >
              <User className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Boys</span>
            </button>

            <button
              type="button"
              aria-pressed={genderPolicy === 'girls'}
              onClick={() => handleGenderToggle('girls')}
              className={filterPillClass(genderPolicy === 'girls')}
            >
              <User className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Girls</span>
            </button>

            <button
              type="button"
              aria-pressed={genderPolicy === 'coed'}
              onClick={() => handleGenderToggle('coed')}
              className={filterPillClass(genderPolicy === 'coed')}
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Co-ed</span>
            </button>

            <button
              type="button"
              aria-pressed={verifiedOnly}
              onClick={handleVerifiedToggle}
              className={filterPillClass(verifiedOnly)}
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Verified</span>
            </button>

            <button
              type="button"
              aria-pressed={budgetOnly}
              onClick={handleBudgetToggle}
              className={filterPillClass(budgetOnly)}
            >
              <IndianRupee className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{budgetLabel}</span>
            </button>
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <label htmlFor="all-pgs-sort" className="text-xs font-medium text-muted">
              Sort By:
            </label>
            <select
              id="all-pgs-sort"
              aria-label="Sort PGs"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as PropertySearchSort);
                resetCarouselPosition();
              }}
              className="rounded-full border border-primary-200 bg-surface px-3.5 py-2 text-xs font-semibold text-primary-950 shadow-2xs focus:border-primary-600 focus:outline-none focus:ring-2 focus:ring-primary-600/30"
            >
              <option value="relevance">Most Relevant</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="recent">Recently Updated</option>
            </select>
          </div>
        </div>

        {/* Discovery Carousel */}
        {isLoading ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <PropertyCardSkeleton />
            <PropertyCardSkeleton />
            <PropertyCardSkeleton />
            <PropertyCardSkeleton />
          </div>
        ) : isError ? (
          <ErrorState
            title="Could not load properties"
            description="We could not reach the property catalog right now. Please try again."
            onRetry={() => void refetch()}
          />
        ) : items.length === 0 ? (
          <p className="rounded-2xl border border-border bg-surface p-6 text-sm text-muted">
            No approved properties match this quick filter right now.{' '}
            <Link to="/search" className="font-semibold text-primary-700 underline">
              Explore all search filters
            </Link>
            .
          </p>
        ) : (
          <>
            <div className="relative flex items-center gap-3">
              {(totalLocalGroups > 1 || totalServerPages > 1) && (
                <button
                  type="button"
                  onClick={handlePrev}
                  disabled={!canGoPrev}
                  aria-label="Previous properties"
                  className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full border border-primary-200 bg-surface text-primary-950 shadow-sm transition-colors hover:border-primary-500 hover:bg-primary-100/40 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 md:inline-flex"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
              )}

              <div
                ref={scrollerRef}
                onScroll={handleScrollSync}
                className="flex flex-1 gap-5 overflow-x-auto pb-2 snap-x snap-mandatory scroll-smooth no-scrollbar"
              >
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="w-[86%] shrink-0 snap-start sm:w-[calc((100%-20px)/2)] md:w-[calc((100%-40px)/3)] lg:w-[calc((100%-60px)/4)]"
                  >
                    <PublicPropertyCard
                      item={item}
                      hasActiveRoomFilters={budgetOnly}
                      onSaveAttempt={onSaveAttempt}
                    />
                  </div>
                ))}
              </div>

              {(totalLocalGroups > 1 || totalServerPages > 1) && (
                <button
                  type="button"
                  onClick={handleNext}
                  disabled={!canGoNext}
                  aria-label="Next properties"
                  className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-[#7C5CFC] to-[#6D4AFF] text-white shadow-md transition-all hover:from-[#6D4AFF] hover:to-[#5B38F5] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 md:inline-flex"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            {(totalLocalGroups > 1 || totalServerPages > 1) && (
              <div
                className="mt-4 flex items-center justify-center gap-2"
                aria-label="Property row pages"
              >
                {Array.from({ length: totalLocalGroups }).map((_, idx) => (
                  <button
                    key={`pg-dot-${idx}`}
                    type="button"
                    aria-label={`Show property group ${idx + 1}`}
                    aria-current={idx === activeSlide ? 'true' : undefined}
                    onClick={() => scrollToGroup(idx)}
                    className="group inline-flex h-6 min-w-6 items-center justify-center rounded-full p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'block h-2 rounded-full transition-all',
                        idx === activeSlide
                          ? 'w-5 bg-[#6D4AFF]'
                          : 'w-2 bg-[#C4B5FD] group-hover:bg-[#A78BFA]',
                      )}
                    />
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
