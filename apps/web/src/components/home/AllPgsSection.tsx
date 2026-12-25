import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  ChevronDown,
  IndianRupee,
  LayoutGrid,
  MapPin,
  SearchX,
  SlidersHorizontal,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { GenderPolicy } from '../../lib/properties-api';
import {
  isDiscoveryUnavailableError,
  usePublicPropertySearchPages,
  type PropertySearchSort,
  type PublicPropertySearchItem,
} from '../../lib/public-discovery-api';
import { buildSearchPath } from '../../lib/search-params';
import { POPULAR_AREAS, useLocalityHref } from '../../lib/use-locality-href';
import { cn } from '../../lib/utils';
import { ErrorState } from '../ui/error-state';
import { StayCard, StayCardSkeleton } from './StayCard';

export interface AllPgsSectionProps {
  budgetThreshold?: number;
  onSaveAttempt?: ((item: PublicPropertySearchItem) => void) | undefined;
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2';
const PILL = cn(
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border font-semibold transition-colors',
  FOCUS_RING,
);
const OUTLINE =
  'border-[#DCD9EA] bg-white text-[#1E1B4B] hover:border-[#B9AEF0] hover:bg-[#F7F5FF]';
const ACTION = cn(PILL, 'px-5 py-2.5 text-sm');
const CHIP = cn(PILL, 'px-3.5 py-2 text-[13px] sm:max-lg:px-3');
const GRID = 'grid grid-cols-1 gap-5 sm:gap-6 md:grid-cols-2 lg:grid-cols-3';

/** Icon color, and the tint of a chip that is switched on. */
const TONES = {
  navy: { icon: 'text-[#4C2FD9]', on: 'border-[#1E1B4B] bg-[#1E1B4B] text-white' },
  blue: { icon: 'text-[#1D4ED8]', on: 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]' },
  rose: { icon: 'text-[#BE185D]', on: 'border-[#FBCFE8] bg-[#FDF2F8] text-[#BE185D]' },
  violet: { icon: 'text-[#6D28D9]', on: 'border-[#DDD6FE] bg-[#F5F3FF] text-[#6D28D9]' },
  emerald: { icon: 'text-[#047857]', on: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]' },
  amber: { icon: 'text-[#B45309]', on: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]' },
} as const;

const GENDERS = [
  { policy: 'boys', label: 'Boys', icon: User, tone: 'blue' },
  { policy: 'girls', label: 'Girls', icon: User, tone: 'rose' },
  { policy: 'coed', label: 'Co-ed', icon: Users, tone: 'violet' },
] as const;

function FilterChip({
  icon: Icon,
  tone,
  selected,
  onClick,
  children,
}: {
  icon: LucideIcon;
  tone: keyof typeof TONES;
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(CHIP, selected ? TONES[tone].on : OUTLINE)}
    >
      <Icon className={cn('h-3.5 w-3.5', !selected && TONES[tone].icon)} aria-hidden="true" />
      {children}
    </button>
  );
}

/** Filter chips in one row. Where they do not fit, the row scrolls and fades at its right edge. */
function FilterStrip({ children }: { children: ReactNode }) {
  const strip = useRef<HTMLDivElement | null>(null);
  const [moreToRight, setMoreToRight] = useState(false);
  const measure = () => {
    const el = strip.current;
    if (el) setMoreToRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 8);
  };

  useEffect(() => {
    if (!strip.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(strip.current);
    return () => observer.disconnect();
  }, []);

  return (
    // The negative margins let the row reach the screen edges on phones.
    <div className="relative -mx-4 min-w-0 basis-[calc(100%+2rem)] sm:-mx-1 sm:flex-1 sm:basis-0 lg:mx-0 lg:flex-none lg:basis-auto">
      <div
        ref={strip}
        onScroll={measure}
        role="group"
        aria-label="Filter student stays"
        className="flex flex-nowrap items-center gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:px-1 lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </div>
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-[#FAF9FE] to-transparent transition-opacity duration-200 lg:hidden',
          !moreToRight && 'opacity-0',
        )}
      />
    </div>
  );
}

export function AllPgsSection({ budgetThreshold = 8000, onSaveAttempt }: AllPgsSectionProps) {
  const [genderPolicy, setGenderPolicy] = useState<GenderPolicy | null>(null);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [budgetOnly, setBudgetOnly] = useState(false);
  const [sort, setSort] = useState<PropertySearchSort>('relevance');

  const filters = {
    gender_policy: genderPolicy,
    verified_only: verifiedOnly,
    max_rent: budgetOnly ? budgetThreshold : null,
    sort,
  };
  const query = usePublicPropertySearchPages(filters);

  if (!query.data && isDiscoveryUnavailableError(query.error)) return null;

  // Listings can move between pages while a visitor loads more; each one is shown once.
  const stays = [
    ...new Map(
      (query.data?.pages ?? []).flatMap((page) => page.items).map((item) => [item.id, item]),
    ).values(),
  ];
  const budgetLabel = `Up to ₹${budgetThreshold.toLocaleString('en-IN')}`;
  const activeFilters = [
    GENDERS.find(({ policy }) => policy === genderPolicy)?.label,
    verifiedOnly && 'Verified',
    budgetOnly && budgetLabel,
  ].filter(Boolean);
  const searchHref = buildSearchPath(filters);

  const reset = () => {
    setGenderPolicy(null);
    setVerifiedOnly(false);
    setBudgetOnly(false);
  };

  return (
    <section
      id="all-pgs"
      aria-labelledby="all-pgs-heading"
      className="bg-[#FAF9FE] py-9 sm:py-16 lg:py-20"
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start gap-3 sm:gap-5 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="inline-flex items-center gap-1.5 rounded-full border border-[#DDD6FE] bg-[#F3F0FF] px-3 py-1.5 text-[11px] font-semibold uppercase leading-none tracking-[0.12em] text-[#4C2FD9]">
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              EXPLORE STUDENT STAYS
            </p>
            <h2
              id="all-pgs-heading"
              className="mt-2.5 font-heading text-[32px]! font-semibold leading-[1.15]! tracking-tight text-[#1E1B4B] sm:mt-4 sm:text-[42px]!"
            >
              All PGs in <span className="italic text-[#6D4AFF]">Sikkim</span>
            </h2>
            <p className="mt-1 text-[15px] leading-normal text-[#475569] sm:mt-2 sm:text-base sm:leading-relaxed">
              Thoughtfully listed PGs, hostels, and co-living spaces across Sikkim.
            </p>
          </div>
          <Link
            to={searchHref}
            className={cn(ACTION, OUTLINE, 'max-sm:h-9 max-sm:px-4 max-sm:py-0 max-sm:text-[13px]')}
          >
            View All Stays
            <ArrowRight className="h-4 w-4 text-[#6D4AFF]" aria-hidden="true" />
          </Link>
        </div>

        {/* Phones: chips, then Sort and Filters. Tablets: chips and Filters, then Sort. */}
        <div className="mt-4 flex flex-wrap items-center gap-2 sm:mt-7 sm:gap-y-3 lg:flex-nowrap">
          <FilterStrip>
            <FilterChip
              icon={LayoutGrid}
              tone="navy"
              selected={activeFilters.length === 0}
              onClick={reset}
            >
              All Stays
            </FilterChip>
            {GENDERS.map(({ policy, label, icon, tone }) => (
              <FilterChip
                key={policy}
                icon={icon}
                tone={tone}
                selected={genderPolicy === policy}
                onClick={() => setGenderPolicy((prev) => (prev === policy ? null : policy))}
              >
                {label}
              </FilterChip>
            ))}
            <FilterChip
              icon={BadgeCheck}
              tone="emerald"
              selected={verifiedOnly}
              onClick={() => setVerifiedOnly((prev) => !prev)}
            >
              Verified
            </FilterChip>
            <FilterChip
              icon={IndianRupee}
              tone="amber"
              selected={budgetOnly}
              onClick={() => setBudgetOnly((prev) => !prev)}
            >
              {budgetLabel}
            </FilterChip>
          </FilterStrip>
          <span className="mx-1 hidden h-6 w-px bg-[#E5E2F2] lg:block" aria-hidden="true" />
          <Link to={searchHref} className={cn(CHIP, OUTLINE, 'max-sm:order-last max-sm:ml-auto')}>
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
            Filters
          </Link>

          <div className="flex min-w-0 items-center gap-2 text-[13px] sm:max-lg:basis-full lg:ml-auto lg:shrink-0">
            <label htmlFor="all-pgs-sort" className="text-[#64748B] max-[359px]:sr-only">
              Sort:
            </label>
            <div className="relative min-w-0">
              <select
                id="all-pgs-sort"
                aria-label="Sort PGs"
                value={sort}
                onChange={(e) => setSort(e.target.value as PropertySearchSort)}
                className={cn(PILL, OUTLINE, 'max-w-full appearance-none py-2 pl-3.5 pr-9')}
              >
                {/* The API also sorts by distance, but only from a chosen campus. */}
                <option value="relevance">Most Relevant</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
                <option value="recent">Recently Updated</option>
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                aria-hidden="true"
              />
            </div>
          </div>
        </div>

        <div className="mt-4 sm:mt-7">
          {query.isPending ? (
            <div role="status" aria-label="Loading stays" className={GRID}>
              {Array.from({ length: 6 }, (_, i) => (
                <StayCardSkeleton key={i} className={i > 2 ? 'hidden md:flex' : undefined} />
              ))}
            </div>
          ) : !query.data ? (
            <ErrorState
              title="Could not load properties"
              description="We could not reach the property catalog right now. Please try again."
              onRetry={() => void query.refetch()}
            />
          ) : stays.length > 0 ? (
            <>
              <ul className={GRID}>
                {stays.map((item) => (
                  <li key={item.id} className="min-w-0">
                    <StayCard item={item} budgetActive={budgetOnly} onSaveAttempt={onSaveAttempt} />
                  </li>
                ))}
              </ul>
              {query.hasNextPage && (
                <div className="mt-9 flex flex-col items-center gap-3">
                  {query.isFetchNextPageError && (
                    <p role="alert" className="text-sm text-[#475569]">
                      More stays couldn’t load. Please try again.
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={query.isFetchingNextPage}
                    onClick={() => void query.fetchNextPage()}
                    className={cn(ACTION, OUTLINE, 'disabled:cursor-wait disabled:opacity-70')}
                  >
                    {query.isFetchingNextPage ? 'Loading…' : 'Load More Stays'}
                    <ChevronDown className="h-4 w-4 text-[#6D4AFF]" aria-hidden="true" />
                  </button>
                </div>
              )}
            </>
          ) : activeFilters.length > 0 ? (
            <FilteredEmpty
              filters={activeFilters.join(' + ')}
              searchHref={searchHref}
              onReset={reset}
            />
          ) : (
            <LaunchingSoon />
          )}
        </div>
      </div>
    </section>
  );
}

function EmptyIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#F3F0FF] text-[#6D4AFF] sm:h-14 sm:w-14">
      <Icon className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
    </span>
  );
}

const EMPTY_TITLE = 'font-heading font-semibold leading-tight! text-balance text-[#1E1B4B]';
const PRIMARY = 'border-[#6D4AFF] bg-[#6D4AFF] text-white hover:bg-[#5B38F5]';

function FilteredEmpty({
  filters,
  searchHref,
  onReset,
}: {
  filters: string;
  searchHref: string;
  onReset: () => void;
}) {
  return (
    <div className="rounded-2xl border border-[#E7E5F0] bg-white px-5 py-7 text-center sm:px-6 sm:py-10 shadow-[0_2px_12px_rgba(15,23,42,0.04)]">
      <EmptyIcon icon={SearchX} />
      <h3 className={cn(EMPTY_TITLE, 'mt-4 text-xl! sm:text-2xl!')}>
        No approved stays match “{filters}” yet
      </h3>
      <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-balance text-[#475569]">
        Try all stays, or use the full search to look by campus, area and room type.
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={onReset} className={cn(ACTION, PRIMARY)}>
          Reset Filters
        </button>
        <Link to={searchHref} className={cn(ACTION, OUTLINE)}>
          Open Full Search
          <ArrowRight className="h-4 w-4 text-[#6D4AFF]" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

function LaunchingSoon() {
  const localityHref = useLocalityHref();
  return (
    <div className="rounded-3xl border border-[#E7E5F0] bg-white px-5 py-7 text-center shadow-[0_4px_24px_rgba(15,23,42,0.04)] sm:px-8 sm:py-12 lg:px-6 lg:py-16">
      <EmptyIcon icon={Building2} />
      <h3
        className={cn(EMPTY_TITLE, 'mt-3 text-[22px]! sm:mt-5 sm:text-[30px]! sm:leading-[40px]!')}
      >
        Verified stays are launching soon
      </h3>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-pretty text-[#475569] sm:mt-3 sm:text-[15px]">
        We’re currently onboarding and reviewing PGs, hostels, and co-living spaces across Gangtok,
        Tadong, Majitar, Deorali, and Sichey.
      </p>
      <div className="mt-4 flex flex-col justify-center gap-2.5 sm:mt-7 sm:flex-row sm:gap-3">
        <Link to="/for-owners" className={cn(ACTION, PRIMARY)}>
          List Your Property
        </Link>
        <Link to="/about" className={cn(ACTION, OUTLINE)}>
          About DormioStay
        </Link>
      </div>
      <ul
        aria-label="Search by area"
        className="mx-auto mt-6 flex max-w-3xl flex-wrap justify-center gap-2 border-t border-[#F1EFF7] pt-5 sm:mt-9 sm:pt-6"
      >
        {POPULAR_AREAS.map(({ name, label }) => (
          <li key={name}>
            <Link
              to={localityHref(name)}
              className={cn(
                PILL,
                'border-[#E7E5F0] bg-[#F7F6FA] px-3 py-1.5 text-[12.5px] font-medium text-[#334155] hover:border-[#D4CCFA] hover:bg-[#EFEBFD]',
              )}
            >
              <MapPin className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
