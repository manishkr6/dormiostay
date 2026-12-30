import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BarChart3,
  CalendarCheck,
  LayoutGrid,
  List,
  Plus,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { Link } from 'react-router';
import { PageHead } from '../../components/seo/PageHead';
import { PortfolioInsights } from '../../components/owner/properties/PortfolioInsights';
import { PortfolioKpiStrip } from '../../components/owner/properties/PortfolioKpiStrip';
import { PropertyPortfolioCard } from '../../components/owner/properties/PropertyPortfolioCard';
import {
  matchesPropertyFilter,
  matchesPropertyQuery,
  summarizeProperties,
  type PropertyFilter,
} from '../../components/owner/properties/property-stats';
import { Card } from '../../components/ui/card';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { Skeleton } from '../../components/ui/skeleton';
import { ApiError } from '../../lib/api-client';
import { useAuth } from '../../lib/auth-store';
import { getMyProfileApi } from '../../lib/profile-api';
import { listOwnerProperties, ownerPropertiesQueryKey } from '../../lib/properties-api';
import { cn } from '../../lib/utils';

export function OwnerPropertiesPage() {
  const { user, status } = useAuth();
  if (status !== 'authenticated' || user?.role !== 'owner') return null;
  return <OwnerPropertiesContent key={user.id} ownerId={user.id} userStatus={user.status} />;
}

function OwnerPropertiesContent({ ownerId, userStatus }: { ownerId: string; userStatus: string }) {
  const [filter, setFilter] = useState<PropertyFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);
  const [showInsights, setShowInsights] = useState(true);

  const profileQuery = useQuery({
    queryKey: ['owner', ownerId, 'profile'],
    queryFn: ({ signal }) => getMyProfileApi(signal),
    retry: false,
  });
  const applicationStatus = profileQuery.data?.account.owner_application_status ?? null;
  const isApprovedOwner =
    userStatus === 'active' && profileQuery.isSuccess && applicationStatus === 'approved';

  const propertiesQuery = useQuery({
    enabled: !profileQuery.isLoading && isApprovedOwner,
    queryKey: ownerPropertiesQueryKey(ownerId),
    queryFn: ({ signal }) => listOwnerProperties(signal),
    retry: false,
  });

  const apiErr = propertiesQuery.error instanceof ApiError ? propertiesQuery.error : null;
  const notApproved =
    !isApprovedOwner || apiErr?.code === 'OWNER_NOT_APPROVED' || userStatus !== 'active';

  const properties = useMemo(() => propertiesQuery.data ?? [], [propertiesQuery.data]);
  const summary = useMemo(() => summarizeProperties(properties), [properties]);

  const filteredProperties = useMemo(
    () =>
      properties.filter(
        (prop) =>
          (!selectedPropertyId || prop.id === selectedPropertyId) &&
          matchesPropertyFilter(prop, filter) &&
          matchesPropertyQuery(prop, searchQuery),
      ),
    [properties, selectedPropertyId, filter, searchQuery],
  );

  const hasActiveFilters =
    filter !== 'all' || searchQuery.trim().length > 0 || selectedPropertyId !== null;

  const filterTabs: { id: PropertyFilter; label: string; count: number; idleTone: string }[] = [
    {
      id: 'all',
      label: 'All',
      count: summary.total,
      idleTone: 'border-[#E3DFEF] bg-white text-[#334155] hover:border-[#C7D2FE]',
    },
    {
      id: 'approved',
      label: 'Approved',
      count: summary.live,
      idleTone: 'border-[#A7F3D0]/80 bg-[#ECFDF5] text-[#047857] hover:border-[#34D399]',
    },
    {
      id: 'in_review',
      label: 'In review',
      count: summary.inReview,
      idleTone: 'border-[#FDE68A]/80 bg-[#FFFBEB] text-[#92400E] hover:border-[#FBBF24]',
    },
    {
      id: 'draft',
      label: 'Drafts',
      count: summary.drafts,
      idleTone: 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#CBD5E1]',
    },
  ];

  const heroTitle =
    summary.live === 0
      ? 'Ready to publish your first property'
      : `${summary.live} ${summary.live === 1 ? 'property' : 'properties'} live across Sikkim`;

  return (
    <div className="w-full space-y-5">
      <PageHead
        title="My Properties | DormioStay Owner"
        description="Create, resume, and manage your DormioStay property listings."
      />

      <header className="space-y-1.5">
        <nav aria-label="Breadcrumb" className="text-xs font-medium text-[#64748B]">
          <span>Owner workspace</span>
          <span className="mx-1.5 text-[#94A3B8]" aria-hidden="true">
            /
          </span>
          <span className="text-[#231E5C]">Properties</span>
        </nav>

        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-heading text-[28px]! font-semibold leading-9! text-[#231E5C] lg:text-[34px]! lg:leading-[40px]!">
            Your properties
          </h1>
          {!profileQuery.isLoading && isApprovedOwner && !notApproved && propertiesQuery.data ? (
            <span
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold',
                summary.live > 0
                  ? 'bg-[#DCFCE7] text-[#047857]'
                  : 'bg-[#F1F5F9] text-[#475569]',
              )}
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  summary.live > 0 ? 'bg-[#10B981]' : 'bg-[#64748B]',
                )}
                aria-hidden="true"
              />
              {summary.live} Live
            </span>
          ) : null}
        </div>
        <p className="max-w-none text-sm text-[#475569]">
          Manage listings, monitor open beds, and keep photos and pricing up to date.
        </p>
      </header>

      {profileQuery.isLoading ? (
        <div className="space-y-4">
          <Skeleton label="Checking owner eligibility" className="h-32 w-full rounded-2xl" />
          <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            <Skeleton label="Loading metrics" className="h-24 rounded-2xl" />
            <Skeleton label="Loading metrics" className="h-24 rounded-2xl" />
            <Skeleton label="Loading metrics" className="h-24 rounded-2xl" />
            <Skeleton label="Loading metrics" className="h-24 rounded-2xl" />
          </div>
          <Skeleton label="Loading properties" className="h-56 w-full rounded-2xl" />
        </div>
      ) : profileQuery.isError ? (
        <ErrorState
          title="Could not check host approval"
          onRetry={() => void profileQuery.refetch()}
        />
      ) : notApproved ? (
        <Card className="space-y-3 border border-[#FDE68A] bg-[#FFFBEB] p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#92400E]" aria-hidden="true" />
            <div className="space-y-1">
              <h2 className="font-heading text-lg font-semibold text-[#231E5C]">
                {userStatus !== 'active'
                  ? 'Account restricted'
                  : 'Host verification required before listing'}
              </h2>
              <p className="text-sm text-[#475569]">
                {userStatus !== 'active'
                  ? 'Your owner account is currently suspended or inactive and cannot create or edit properties.'
                  : 'Only approved hosts can create and manage property listings. Complete or check your host application first.'}
              </p>
            </div>
          </div>
          <div>
            <Link
              to="/owner/application"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#2E3268] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#231E5C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
            >
              Go to host application
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </Card>
      ) : propertiesQuery.isLoading ? (
        <div className="space-y-4">
          <Skeleton label="Loading portfolio summary" className="h-32 w-full rounded-2xl" />
          <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            <Skeleton label="Loading metrics" className="h-24 rounded-2xl" />
            <Skeleton label="Loading metrics" className="h-24 rounded-2xl" />
            <Skeleton label="Loading metrics" className="h-24 rounded-2xl" />
            <Skeleton label="Loading metrics" className="h-24 rounded-2xl" />
          </div>
          <div className="grid grid-cols-1 gap-5 min-[768px]:grid-cols-2">
            <Skeleton label="Loading property cards" className="h-72 rounded-2xl" />
            <Skeleton label="Loading property cards" className="h-72 rounded-2xl" />
          </div>
        </div>
      ) : propertiesQuery.error ? (
        <ErrorState
          title="Could not load your properties"
          description={
            propertiesQuery.error instanceof Error
              ? propertiesQuery.error.message
              : 'Please try again in a moment.'
          }
          onRetry={() => void propertiesQuery.refetch()}
        />
      ) : (
        <>
          {/* Executive Hero Banner */}
          <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1A1648] via-[#34258F] to-[#5B3FF6] p-5 text-white shadow-[0_18px_38px_-18px_rgba(35,30,92,0.5)] sm:px-7 sm:py-6">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-12 -top-16 h-56 w-56 rounded-full bg-[radial-gradient(circle,rgba(196,181,253,0.34),transparent_68%)]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-64 rounded-full bg-[radial-gradient(circle,rgba(30,158,137,0.2),transparent_70%)]"
            />
            {/* Subtle geometric line accent matching the executive banner */}
            <svg
              aria-hidden="true"
              viewBox="0 0 240 160"
              className="pointer-events-none absolute right-24 top-0 hidden h-full w-60 opacity-[0.09] sm:block"
              fill="none"
            >
              <rect
                x="40"
                y="20"
                width="96"
                height="96"
                rx="12"
                transform="rotate(45 88 68)"
                stroke="white"
                strokeWidth="1.5"
              />
              <rect
                x="110"
                y="40"
                width="74"
                height="74"
                rx="10"
                transform="rotate(45 147 77)"
                stroke="white"
                strokeWidth="1.25"
              />
            </svg>

            <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C4B5FD]">
                  Portfolio Console · Sikkim
                </p>
                <h2 className="font-heading text-[24px]! font-semibold leading-tight! text-white sm:text-[28px]!">
                  {heroTitle}
                </h2>
                <p className="max-w-none text-sm text-[#E0E7FF]">
                  {summary.totalBeds} total {summary.totalBeds === 1 ? 'bed' : 'beds'} ·{' '}
                  {summary.openBeds} open · {summary.roomTypes}{' '}
                  {summary.roomTypes === 1 ? 'room type' : 'room types'}
                </p>
              </div>

              <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:min-w-[205px] sm:shrink-0">
                <Link
                  to="/owner/properties/new"
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-white px-5 text-sm font-semibold text-[#1E1B4B] shadow-sm transition hover:-translate-y-0.5 hover:bg-[#F5F3FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#34258F] motion-reduce:transform-none sm:min-h-[42px]"
                >
                  <Plus className="h-4 w-4 text-[#5B3FF6]" aria-hidden="true" />
                  Add new property
                </Link>
                <Link
                  to="/owner/availability"
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-white/25 bg-white/12 px-4 text-xs font-semibold text-white backdrop-blur-sm transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#34258F] sm:min-h-[38px]"
                >
                  <CalendarCheck className="h-3.5 w-3.5 opacity-90" aria-hidden="true" />
                  Manage availability
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </section>

          {/* 4-Column Interactive Pastel KPI Strip */}
          <PortfolioKpiStrip
            properties={properties}
            summary={summary}
            isAllFilterActive={!hasActiveFilters}
            onShowAll={() => {
              setFilter('all');
              setSearchQuery('');
              setSelectedPropertyId(null);
              const list = document.getElementById('properties-list');
              if (typeof list?.scrollIntoView === 'function') {
                list.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }
            }}
          />

          {/* Interactive Portfolio Analytics Strip */}
          {showInsights && properties.length > 0 ? (
            <PortfolioInsights
              properties={properties}
              selectedPropertyId={selectedPropertyId}
              onSelectProperty={(id) => {
                setSelectedPropertyId(id);
                if (id) {
                  setFilter('all');
                  setSearchQuery('');
                }
              }}
            />
          ) : null}

          {properties.length === 0 ? (
            <EmptyState
              title="No property listings yet"
              description="Use our seven-step guided wizard to introduce your property, pin its location, add room pricing, and upload photos."
              action={
                <Link
                  to="/owner/properties/new"
                  className="mt-2 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#5B3FF6] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#4C32E0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Create your first property
                </Link>
              }
            />
          ) : (
            <>
              {/* Filter, Search & View Toolbar */}
              <div
                id="properties-list"
                className="flex scroll-mt-[calc(var(--nav-offset)+16px)] flex-col gap-3 xl:flex-row xl:items-center xl:justify-between"
              >
                <div className="relative min-w-0">
                  <div
                    role="group"
                    aria-label="Filter properties by status"
                    className="flex flex-nowrap gap-2 overflow-x-auto pb-1 pr-8 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden xl:pb-0 xl:pr-0"
                  >
                    {filterTabs.map((tab) => {
                      const active = filter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setFilter(tab.id)}
                          className={cn(
                            'inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                            active
                              ? 'border-[#2E3268] bg-[#2E3268] text-white shadow-sm'
                              : tab.idleTone,
                          )}
                        >
                          <span>{tab.label}</span>{' '}
                          <span className={active ? 'text-[#C7D2FE]' : 'opacity-80'}>
                            ({tab.count})
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[#F4F3FA] to-transparent sm:hidden"
                  />
                </div>

                <div className="flex items-center gap-2.5">
                  <div className="relative min-w-0 flex-1 xl:w-72 xl:flex-initial">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search property or locality..."
                      aria-label="Search by property or locality"
                      className={cn(
                        'h-10 w-full rounded-xl border border-[#DCD8EB] bg-white pl-9 text-base text-[#231E5C] placeholder:text-[#76728A] transition-colors focus:border-[#5B3FF6] focus:outline-none focus:ring-2 focus:ring-[#5B3FF6]/20 [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden sm:text-sm',
                        searchQuery ? 'pr-9' : 'pr-3',
                      )}
                    />
                    {searchQuery ? (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-1.5 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F3F1FE] hover:text-[#231E5C]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    aria-expanded={showInsights}
                    onClick={() => setShowInsights((v) => !v)}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#DCD8EB] bg-white px-3 text-xs font-semibold text-[#231E5C] shadow-xs transition-colors hover:border-[#C4B5FD] hover:bg-[#F8F7FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
                  >
                    <BarChart3 className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
                    <span className="hidden sm:inline">
                      {showInsights ? 'Hide charts' : 'Charts'}
                    </span>
                  </button>

                  <div
                    role="group"
                    aria-label="Property view layout"
                    className="inline-flex shrink-0 items-center rounded-xl border border-[#DCD8EB] bg-white p-1"
                  >
                    <button
                      type="button"
                      aria-label="Grid view"
                      aria-pressed={viewMode === 'grid'}
                      onClick={() => setViewMode('grid')}
                      className={cn(
                        'inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                        viewMode === 'grid'
                          ? 'bg-[#2E3268] text-white'
                          : 'text-[#64748B] hover:bg-[#F3F1FE] hover:text-[#231E5C]',
                      )}
                    >
                      <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="List view"
                      aria-pressed={viewMode === 'list'}
                      onClick={() => setViewMode('list')}
                      className={cn(
                        'inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                        viewMode === 'list'
                          ? 'bg-[#2E3268] text-white'
                          : 'text-[#64748B] hover:bg-[#F3F1FE] hover:text-[#231E5C]',
                      )}
                    >
                      <List className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>

              {filteredProperties.length === 0 ? (
                <div className="rounded-2xl border border-[#E3DFEF] bg-white p-8 text-center shadow-sm">
                  <p className="font-heading text-lg font-semibold text-[#231E5C]">
                    No properties match your filters
                  </p>
                  <p className="mx-auto mt-1 text-sm text-[#64748B]">
                    Try another status tab or clear your search term to see all listings.
                  </p>
                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={() => {
                        setFilter('all');
                        setSearchQuery('');
                        setSelectedPropertyId(null);
                      }}
                      className="mt-4 inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[#DCD8EB] bg-[#F8F7FD] px-4 text-xs font-semibold text-[#231E5C] transition-colors hover:border-[#C4B5FD] hover:bg-[#EFEAFE]"
                    >
                      Clear filters
                    </button>
                  ) : null}
                </div>
              ) : viewMode === 'grid' ? (
                <div className="grid grid-cols-1 gap-5 min-[768px]:grid-cols-2">
                  {filteredProperties.map((prop) => (
                    <PropertyPortfolioCard key={prop.id} prop={prop} layout="grid" />
                  ))}
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredProperties.map((prop) => (
                    <PropertyPortfolioCard key={prop.id} prop={prop} layout="list" />
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
