import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  ChevronsDown,
  Coins,
  GraduationCap,
  MapPin,
  Search,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { Button } from '../ui/button';
import { usePublicMasterData } from '../../lib/master-data-api';
import { buildSearchPath } from '../../lib/search-params';

export interface DiscoveryHeroProps {
  heroTitle?: string | null | undefined;
  heroSubtitle?: string | null | undefined;
  bottomSlot?: ReactNode;
}

export function DiscoveryHero({ heroTitle, heroSubtitle, bottomSlot }: DiscoveryHeroProps) {
  const navigate = useNavigate();
  const { locations, institutions } = usePublicMasterData(['locations', 'institutions']);

  const selectableLocations = useMemo(
    () =>
      (locations.isError ? [] : (locations.data ?? []))
        .filter((loc) => loc.type === 'city' || loc.type === 'neighbourhood')
        .slice()
        .sort((a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name)),
    [locations.data, locations.isError],
  );

  const selectableInstitutions = useMemo(
    () =>
      (institutions.isError ? [] : (institutions.data ?? []))
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name)),
    [institutions.data, institutions.isError],
  );

  const [selectedTarget, setSelectedTarget] = useState('');
  const [maxRent, setMaxRent] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsedBudget = maxRent ? Number(maxRent) : null;
    const validBudget =
      parsedBudget !== null && Number.isFinite(parsedBudget) && parsedBudget > 0
        ? Math.round(parsedBudget)
        : null;

    if (selectedTarget.startsWith('loc:')) {
      navigate(
        buildSearchPath({
          location_id: selectedTarget.slice(4),
          max_rent: validBudget,
        }),
      );
      return;
    }
    if (selectedTarget.startsWith('inst:')) {
      navigate(
        buildSearchPath({
          institution_id: selectedTarget.slice(5),
          max_rent: validBudget,
          sort: 'distance',
        }),
      );
      return;
    }
    navigate(buildSearchPath({ max_rent: validBudget }));
  };

  const handleScrollExplore = () => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const target = document.getElementById('featured-stay') ?? document.getElementById('all-pgs');
    if (!target) return;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  };

  return (
    <section
      aria-labelledby="hero-heading"
      className="relative flex min-h-[100svh] w-full flex-col justify-between overflow-hidden bg-[#0E0A2A] text-white"
    >
      <picture>
        <source media="(max-width: 639px)" srcSet="/assets/hero-sikkim-mobile.webp" />
        <img
          src="/assets/hero-sikkim-desktop.webp"
          alt="Panoramic snow-capped Himalayan mountains, pink rhododendrons, and hillside residences in Sikkim"
          width={1024}
          height={576}
          fetchPriority="high"
          decoding="sync"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
      </picture>

      {/* Localized left-to-right navy gradient behind text, keeping right peaks & foreground blossoms vivid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,rgba(14,10,42,0.84)_0%,rgba(14,10,42,0.6)_38%,rgba(14,10,42,0.18)_66%,transparent_100%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-[#0E0A2A]/70 via-[#0E0A2A]/25 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#0B0D17]/75 via-[#0B0D17]/25 to-transparent"
      />

      <div className="relative z-10 mx-auto flex w-full max-w-[1160px] flex-1 flex-col justify-center px-4 pt-24 pb-6 sm:px-6 md:pt-28 lg:px-8">
        <div className="max-w-3xl">
          <div className="flex items-center gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-white/90 sm:text-xs">
              STUDENT ACCOMMODATION IN SIKKIM
            </p>
            <span className="hidden h-px w-16 bg-white/35 sm:block" aria-hidden="true" />
          </div>

          <h1
            id="hero-heading"
            className="hero-display-title mt-3.5 min-h-[2.3em] font-heading font-semibold tracking-tight text-white drop-shadow-[0_2px_14px_rgba(0,0,0,0.38)]"
          >
            {heroTitle && heroTitle !== 'Find a place that feels like home.' ? (
              heroTitle
            ) : (
              <>
                Find a place that <br />
                feels like <span className="italic text-[#C4B5FD]">home.</span>
              </>
            )}
          </h1>

          <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-white/90 drop-shadow-[0_1px_8px_rgba(0,0,0,0.45)] sm:text-lg lg:text-[19px]">
            {heroSubtitle ??
              'PGs, hostels, and co-living spaces for students across Sikkim. Discover verified stays near your campus, within your budget.'}
          </p>

          {/* Three compact horizontal benefit indicators */}
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 sm:gap-x-6">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-6 w-6 shrink-0 text-[#C4B5FD]" aria-hidden="true" />
              <span className="text-xs font-medium leading-tight text-white/95 sm:text-sm">
                Verified <br className="hidden sm:inline" />
                Stays
              </span>
            </div>

            <span className="hidden h-7 w-px bg-white/25 sm:block" aria-hidden="true" />

            <div className="flex items-center gap-2.5">
              <Coins className="h-6 w-6 shrink-0 text-[#C4B5FD]" aria-hidden="true" />
              <span className="text-xs font-medium leading-tight text-white/95 sm:text-sm">
                Transparent <br className="hidden sm:inline" />
                Rent
              </span>
            </div>

            <span className="hidden h-7 w-px bg-white/25 sm:block" aria-hidden="true" />

            <div className="flex items-center gap-2.5">
              <GraduationCap className="h-6 w-6 shrink-0 text-[#C4B5FD]" aria-hidden="true" />
              <span className="text-xs font-medium leading-tight text-white/95 sm:text-sm">
                Campus-Focused <br className="hidden sm:inline" />
                Search
              </span>
            </div>
          </div>
        </div>

        {/* Centered floating white pill search panel */}
        <form
          onSubmit={handleSubmit}
          aria-label="Search student accommodations"
          className="mt-8 w-full rounded-2xl border border-white/30 bg-white/98 p-3 text-ink shadow-[0_20px_50px_rgba(11,8,34,0.45)] backdrop-blur-sm sm:mt-10 sm:rounded-full sm:py-2.5 sm:pl-4 sm:pr-2.5"
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 sm:items-center sm:gap-0 sm:divide-x sm:divide-slate-200">
            <div className="flex items-center gap-3 px-2 py-1 sm:col-span-5 sm:px-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#EDE9FE] text-[#6D4AFF]">
                <MapPin className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <label htmlFor="hero-area-institution" className="block text-xs font-bold text-ink">
                  Area / Institution
                </label>
                <select
                  id="hero-area-institution"
                  value={selectedTarget}
                  onChange={(e) => setSelectedTarget(e.target.value)}
                  className="mt-0.5 w-full truncate bg-transparent text-sm font-medium text-muted focus:text-ink focus:outline-none"
                >
                  <option value="">e.g. Gangtok, SMIT, Sikkim University</option>
                  {selectableLocations.length > 0 && (
                    <optgroup label="Areas & towns">
                      {selectableLocations.map((loc) => (
                        <option key={loc.id} value={`loc:${loc.id}`}>
                          {loc.name}
                          {loc.aliases.length > 0 ? ` (${loc.aliases[0]})` : ''}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {selectableInstitutions.length > 0 && (
                    <optgroup label="Campuses (sort by distance)">
                      {selectableInstitutions.map((inst) => (
                        <option key={inst.id} value={`inst:${inst.id}`}>
                          Near {inst.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-3 px-2 py-1 sm:col-span-4 sm:px-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#EDE9FE] text-[#6D4AFF]">
                <Wallet className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <label htmlFor="hero-max-rent" className="block text-xs font-bold text-ink">
                  Monthly Budget
                </label>
                <select
                  id="hero-max-rent"
                  value={maxRent}
                  onChange={(e) => setMaxRent(e.target.value)}
                  className="mt-0.5 w-full truncate bg-transparent text-sm font-medium text-muted focus:text-ink focus:outline-none"
                >
                  <option value="">Select budget range</option>
                  <option value="6000">Up to ₹6,000 / mo</option>
                  <option value="8000">Up to ₹8,000 / mo</option>
                  <option value="10000">Up to ₹10,000 / mo</option>
                  <option value="15000">Up to ₹15,000 / mo</option>
                </select>
              </div>
            </div>

            <div className="sm:col-span-3 sm:pl-3">
              <Button
                type="submit"
                className="h-12 w-full justify-center rounded-xl bg-gradient-to-r from-[#7C5CFC] to-[#6D4AFF] px-6 text-sm font-semibold text-white shadow-lg shadow-[#6D4AFF]/30 transition-all hover:from-[#6D4AFF] hover:to-[#5B38F5] sm:h-[66px] sm:rounded-full sm:text-base"
              >
                <Search className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
                <span>Search Stays</span>
              </Button>
            </div>
          </div>
        </form>
      </div>

      {/* Minimal Scroll-to-explore indicator above the bottom marquee */}
      <div className="relative z-10 flex justify-center pb-3">
        <button
          type="button"
          onClick={handleScrollExplore}
          className="group flex flex-col items-center gap-1 rounded-xl px-3 py-1.5 text-white/90 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
        >
          <span
            aria-hidden="true"
            className="flex h-7 w-[18px] justify-center rounded-full border-[1.75px] border-white/80 pt-1.5"
          >
            <span className="animate-scroll-dot h-1.5 w-1 rounded-full bg-white" />
          </span>
          <span className="text-[11px] font-medium tracking-wide text-white/85 group-hover:text-white">
            Scroll to explore
          </span>
          <ChevronsDown className="h-3.5 w-3.5 text-white/80" aria-hidden="true" />
        </button>
      </div>

      {bottomSlot ? <div className="relative z-20 shrink-0">{bottomSlot}</div> : null}
    </section>
  );
}
