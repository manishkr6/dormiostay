import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  CalendarClock,
  Check,
  ChevronDown,
  FilterX,
  HeartOff,
  LayoutGrid,
  List,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { PageHead } from '../../components/seo/PageHead';
import { SavedPropertyCard } from '../../components/tenant/SavedPropertyCard';
import { PropertyCardSkeleton } from '../../components/property/PropertyCardSkeleton';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { formatRupees } from '../../lib/properties-api';
import { useSavedProperties } from '../../lib/saved-properties-store';
import { SAVED_PROPERTY_LIMIT, type SavedPropertyEntry } from '../../lib/saved-properties-api';
import { cn } from '../../lib/utils';

type SavedFilter = 'all' | 'verified' | 'coed' | 'boys' | 'girls';
type SavedSort = 'recent' | 'price_asc' | 'price_desc';

const savedDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

function formatSavedDate(iso: string): string {
  const ts = Date.parse(iso);
  return Number.isNaN(ts) ? 'recently' : savedDate.format(ts);
}

function UnavailableSavedCard({
  entry,
  onRemove,
  pending,
}: {
  entry: SavedPropertyEntry;
  onRemove: () => void;
  pending: boolean;
}) {
  const when = formatSavedDate(entry.saved_at);
  return (
    <article
      className="flex h-full w-full flex-col justify-between gap-4 rounded-2xl border border-dashed border-[#D6D1E6] bg-white/85 p-5 shadow-[0_1px_3px_rgba(35,30,92,0.03)]"
      aria-label="Saved property no longer available"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F4F3F8] text-[#64748B]">
          <HeartOff className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-sans! text-base! font-semibold! leading-6! text-[#231E5C]">
            No longer available
          </h2>
          <p className="mt-1 text-sm text-[#64748B]">
            This stay was removed or is not listed right now. You saved it on {when}.
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={onRemove}
        disabled={pending}
        aria-label={`Remove the unavailable property you saved on ${when}`}
        className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-xl border border-[#EAE7F2] bg-white px-4 text-sm font-semibold text-[#231E5C] transition hover:bg-[#F7F6FB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] disabled:cursor-not-allowed disabled:opacity-60"
      >
        <Trash2 className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
        Remove
      </button>
    </article>
  );
}

const FILTER_OPTIONS: ReadonlyArray<{
  id: Exclude<SavedFilter, 'all'>;
  label: string;
  dot: string;
}> = [
  { id: 'verified', label: 'Verified', dot: 'bg-[#10B981]' },
  { id: 'coed', label: 'Co-ed', dot: 'bg-[#7C3AED]' },
  { id: 'boys', label: 'Boys', dot: 'bg-[#2563EB]' },
  { id: 'girls', label: 'Girls', dot: 'bg-[#E11D48]' },
];

export function SavedPropertiesPage() {
  const saved = useSavedProperties();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [announcement, setAnnouncement] = useState('');
  const [activeFilter, setActiveFilter] = useState<SavedFilter>('all');
  const [sortBy, setSortBy] = useState<SavedSort>('recent');
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const list = saved?.list;
  const entries = useMemo(
    () => (list?.data?.items ?? []).filter((entry) => saved?.isSaved(entry.property_id) ?? false),
    [list?.data, saved],
  );

  // When a saved entry disappears while it had focus (Remove or un-saving its heart), keep
  // keyboard and screen-reader users oriented instead of dropping focus to the page body.
  const previousCount = useRef(entries.length);
  useEffect(() => {
    const removed = entries.length < previousCount.current;
    previousCount.current = entries.length;
    if (!removed) return;
    setAnnouncement('Removed from your saved properties.');
    if (typeof document !== 'undefined' && document.activeElement === document.body) {
      headingRef.current?.focus();
    }
  }, [entries.length]);

  const total = entries.length;
  const atLimit = total >= SAVED_PROPERTY_LIMIT;

  const verifiedCount = useMemo(
    () =>
      entries.filter((e) => e.available && e.property?.verification_status === 'verified').length,
    [entries],
  );

  const rentRangeLabel = useMemo(() => {
    const rents = entries
      .map((e) => (e.available ? e.property?.starting_monthly_rent : null))
      .filter((r): r is number => typeof r === 'number' && Number.isFinite(r) && r >= 0);
    if (rents.length === 0) return null;
    const min = Math.min(...rents);
    const max = Math.max(...rents);
    return min === max
      ? `${formatRupees(min)} /mo`
      : `${formatRupees(min)} – ${formatRupees(max)} /mo`;
  }, [entries]);

  const trimmedQuery = searchTerm.trim().toLowerCase();

  const visibleEntries = useMemo(() => {
    const filtered = entries.filter((entry) => {
      if (activeFilter !== 'all') {
        if (!entry.available || !entry.property) return false;
        if (activeFilter === 'verified' && entry.property.verification_status !== 'verified') {
          return false;
        }
        if (activeFilter !== 'verified' && entry.property.gender_policy !== activeFilter) {
          return false;
        }
      }
      if (trimmedQuery) {
        if (!entry.available || !entry.property) return false;
        const p = entry.property;
        const hay =
          `${p.name} ${p.location?.location_name ?? ''} ${p.location?.public_address_text ?? ''}`.toLowerCase();
        if (!hay.includes(trimmedQuery)) return false;
      }
      return true;
    });

    if (sortBy === 'recent') return filtered;

    return [...filtered].sort((a, b) => {
      const rentA = a.available ? a.property?.starting_monthly_rent : null;
      const rentB = b.available ? b.property?.starting_monthly_rent : null;
      const hasA = typeof rentA === 'number' && Number.isFinite(rentA);
      const hasB = typeof rentB === 'number' && Number.isFinite(rentB);
      if (hasA && hasB) return sortBy === 'price_asc' ? rentA - rentB : rentB - rentA;
      if (hasA) return -1;
      if (hasB) return 1;
      return 0;
    });
  }, [entries, activeFilter, sortBy, trimmedQuery]);

  let body;
  if (!saved || !list || list.status === 'idle' || list.status === 'loading') {
    body = (
      <div role="status" aria-live="polite">
        <span className="sr-only">Loading your saved properties…</span>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <PropertyCardSkeleton key={i} className={i > 0 ? 'hidden sm:flex' : ''} />
          ))}
        </div>
      </div>
    );
  } else if (list.status === 'error') {
    body = (
      <ErrorState
        title="Your saved properties couldn’t load"
        description="Check your connection and try again. Nothing in your saved list has changed."
        onRetry={list.refetch}
      />
    );
  } else if (total === 0) {
    body = (
      <EmptyState
        title="No saved properties yet"
        description="Tap the heart on any stay to keep it here while you compare options."
        action={
          <Link
            to="/search"
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#5B3FF6] px-5 text-sm font-semibold text-white transition hover:bg-[#4B31E0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] focus-visible:ring-offset-2"
          >
            Browse stays
          </Link>
        }
      />
    );
  } else if (visibleEntries.length === 0) {
    body = (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D6D1E6] bg-white px-6 py-12 text-center shadow-[0_1px_3px_rgba(35,30,92,0.03)]">
        <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#EFEBFD] text-[#5B3FF6]">
          <FilterX className="h-5 w-5" aria-hidden="true" />
        </span>
        <h2 className="font-sans! text-base! font-semibold! leading-6! text-[#231E5C]">
          No saved stays match this filter
        </h2>
        <p className="mt-1 max-w-sm text-sm text-[#64748B]">
          Try switching to another filter or clear your selection to see all {total} saved stays.
        </p>
        <button
          type="button"
          onClick={() => {
            setActiveFilter('all');
            setSearchTerm('');
          }}
          className="mt-4 inline-flex min-h-10 items-center justify-center rounded-xl border border-[#DDD6FE] bg-[#EFEBFD] px-4 text-sm font-semibold text-[#5B3FF6] transition hover:bg-[#E5DDFD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
        >
          Reset filter
        </button>
      </div>
    );
  } else {
    body = (
      <ul
        className={
          viewMode === 'grid'
            ? 'grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3'
            : 'flex flex-col gap-4'
        }
        aria-label="Saved properties"
      >
        {visibleEntries.map((entry) => (
          <li key={entry.property_id} className="flex min-w-0">
            {entry.available && entry.property ? (
              <SavedPropertyCard item={entry.property} headingLevel="h2" layout={viewMode} />
            ) : (
              <UnavailableSavedCard
                entry={entry}
                pending={saved.isPending(entry.property_id)}
                onRemove={() => saved.remove({ id: entry.property_id, name: null })}
              />
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section aria-labelledby="saved-heading" className="mx-auto w-full max-w-[1200px]">
      <PageHead title="Saved Stays" description="Your saved DormioStay properties." noIndex />

      {/* Header & Action Row */}
      <div className="mb-5 space-y-2">
        <nav
          aria-label="Breadcrumb"
          className="flex flex-wrap items-center gap-1.5 text-xs text-[#64748B]"
        >
          <Link to="/search" className="font-medium hover:text-[#231E5C] hover:underline">
            Explore Stays
          </Link>
          <span aria-hidden="true">/</span>
          <Link to="/tenant/profile" className="font-medium hover:text-[#231E5C] hover:underline">
            Student account
          </Link>
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-[#231E5C]">Saved stays</span>
        </nav>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1
                id="saved-heading"
                ref={headingRef}
                tabIndex={-1}
                className="font-sans text-[28px]! font-bold! leading-tight! tracking-tight text-[#231E5C] focus:outline-none sm:text-[32px]!"
              >
                Saved Stays
              </h1>
              {list?.status === 'success' && (
                <>
                  <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-[#DDD6FE] bg-[#EFEBFD] px-3 py-1 text-xs font-semibold tabular-nums text-[#5B3FF6]">
                    {total} / {SAVED_PROPERTY_LIMIT} saved
                  </span>
                  {verifiedCount > 0 && (
                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#A7F3D0] bg-[#DCFCE7] px-3 py-1 text-xs font-semibold tabular-nums text-[#047857]">
                      <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />
                      {verifiedCount} Verified
                    </span>
                  )}
                </>
              )}
              {list?.status === 'success' && list.isFetching && (
                <span className="text-xs text-[#64748B]" role="status">
                  Updating…
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-[#64748B]">
              Your shortlisted student accommodations across Sikkim
            </p>
          </div>

          <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <Link
              to="/tenant/visits"
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#EAE7F2] bg-white px-4 text-sm font-semibold text-[#231E5C] shadow-xs transition hover:border-[#D4CDEE] hover:bg-[#F7F6FB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:w-auto"
            >
              <CalendarClock className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
              <span>My visits</span>
            </Link>
            <Link
              to="/search"
              className="group inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#5B3FF6] px-4 text-sm font-semibold text-white shadow-[0_6px_16px_-8px_rgba(91,63,246,0.7)] transition hover:bg-[#4B31E0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] focus-visible:ring-offset-2 sm:w-auto"
            >
              <span>Explore more stays</span>
              <ArrowRight
                className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
          </div>
        </div>
      </div>

      {/* Client-Side Filter, Search, Sort & View Toolbar */}
      {list?.status === 'success' && total > 0 && (
        <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-[#EAE7F2] bg-white p-3 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_10px_24px_-16px_rgba(35,30,92,0.12)] lg:flex-row lg:items-center lg:justify-between lg:px-3.5 lg:py-2.5">
          <div className="relative min-w-0 sm:flex-1">
            <div
              role="group"
              aria-label="Filter saved stays"
              className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pr-7 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:pr-0"
            >
              <button
                type="button"
                aria-pressed={activeFilter === 'all'}
                onClick={() => setActiveFilter('all')}
                className={cn(
                  'inline-flex min-h-[34px] shrink-0 items-center whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                  activeFilter === 'all'
                    ? 'border-[#5B3FF6] bg-[#5B3FF6] text-white shadow-xs'
                    : 'border-[#EAE7F2] bg-[#F7F6FB] text-[#334155] hover:border-[#D4CDEE] hover:bg-white hover:text-[#231E5C]',
                )}
              >
                All ({total})
              </button>

              {FILTER_OPTIONS.map(({ id, label, dot }) => {
                const active = activeFilter === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActiveFilter(active ? 'all' : id)}
                    className={cn(
                      'inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                      active
                        ? 'border-[#5B3FF6] bg-[#5B3FF6] text-white shadow-xs'
                        : 'border-[#EAE7F2] bg-white text-[#334155] hover:border-[#D4CDEE] hover:bg-[#F7F6FB] hover:text-[#231E5C]',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn('h-1.5 w-1.5 rounded-full', active ? 'bg-white' : dot)}
                    />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-white to-transparent sm:hidden"
            />
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
            <div className="relative w-full sm:w-48">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
              />
              <label htmlFor="saved-search-input" className="sr-only">
                Search saved stays
              </label>
              <input
                id="saved-search-input"
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search saved…"
                className="min-h-[34px] w-full rounded-xl border border-[#EAE7F2] bg-[#F7F6FB] pl-8 pr-7 text-xs font-medium text-[#231E5C] placeholder:text-[#64748B] transition focus:border-[#5B3FF6] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#5B3FF6]/20"
              />
              {searchTerm && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#64748B] hover:bg-[#EAE7F2] hover:text-[#231E5C]"
                >
                  <X aria-hidden="true" className="h-3 w-3" />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 sm:justify-end">
              {rentRangeLabel && (
                <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-[#DDD6FE] bg-[#EFEBFD] px-3 py-1 text-xs font-semibold tabular-nums text-[#5B3FF6]">
                  {rentRangeLabel}
                </span>
              )}

              <div className="relative inline-flex items-center">
                <label htmlFor="saved-sort-select" className="sr-only">
                  Sort saved stays
                </label>
                <select
                  id="saved-sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SavedSort)}
                  className="min-h-[34px] cursor-pointer appearance-none rounded-xl border border-[#EAE7F2] bg-white pl-3 pr-8 text-xs font-semibold text-[#231E5C] transition hover:border-[#D4CDEE] hover:bg-[#F7F6FB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
                >
                  <option value="recent">Sort: Recently updated</option>
                  <option value="price_asc">Sort: Price: Low to High</option>
                  <option value="price_desc">Sort: Price: High to Low</option>
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[#64748B]"
                />
              </div>

              <div
                role="group"
                aria-label="View layout"
                className="hidden shrink-0 items-center rounded-xl border border-[#EAE7F2] bg-[#F7F6FB] p-0.5 sm:inline-flex"
              >
                <button
                  type="button"
                  aria-label="Grid view"
                  aria-pressed={viewMode === 'grid'}
                  onClick={() => setViewMode('grid')}
                  className={cn(
                    'inline-flex h-[30px] w-[30px] items-center justify-center rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                    viewMode === 'grid'
                      ? 'bg-white text-[#5B3FF6] shadow-xs'
                      : 'text-[#64748B] hover:text-[#231E5C]',
                  )}
                >
                  <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="List view"
                  aria-pressed={viewMode === 'list'}
                  onClick={() => setViewMode('list')}
                  className={cn(
                    'inline-flex h-[30px] w-[30px] items-center justify-center rounded-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                    viewMode === 'list'
                      ? 'bg-white text-[#5B3FF6] shadow-xs'
                      : 'text-[#64748B] hover:text-[#231E5C]',
                  )}
                >
                  <List className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {atLimit && list?.status === 'success' && (
        <p
          role="note"
          className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          You’ve reached the limit of {SAVED_PROPERTY_LIMIT} saved properties. Remove one to save
          another.
        </p>
      )}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      {body}
    </section>
  );
}
