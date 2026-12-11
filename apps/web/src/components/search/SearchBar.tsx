import { locationLabels } from '../../../../catalog-filters';
import { useState } from 'react';
import { Search, MapPin, Users, IndianRupee, X } from 'lucide-react';
import { Button } from '../ui/button';
import { SearchFilterSheet } from './SearchFilterSheet';
import { type FilterState, INITIAL_FILTERS } from './filter-types';
import { SHARING_TYPES } from '../../fixtures/mock-listings';
import { usePublicMasterData } from '../../lib/master-data-api';
import { cn } from '../../lib/utils';

export interface SearchBarProps {
  filters: FilterState;
  onFilterChange: (filters: FilterState) => void;
  onSearchSubmit?: () => void;
  totalCount?: number;
  className?: string;
}

export function SearchBar({
  filters,
  onFilterChange,
  onSearchSubmit,
  totalCount = 6,
  className,
}: SearchBarProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const { locations, institutions, categories } = usePublicMasterData([
    'locations',
    'institutions',
    'categories',
  ]);
  const rows = locations.isError ? [] : (locations.data ?? []);
  const labels = locationLabels(rows);
  const options = rows.filter((row) => row.type === 'city' || row.type === 'neighbourhood');
  const institutionByLoc = new Map<string, string>();
  for (const inst of institutions.data ?? []) {
    institutionByLoc.set(inst.location_id, inst.aliases[0] ?? inst.name);
  }
  const handleSharingChange = (sharing: string) => {
    onFilterChange({ ...filters, sharing });
  };

  const handleBudgetChange = (maxBudget: number) => {
    onFilterChange({ ...filters, maxBudget });
  };

  const clearFilter = <K extends keyof FilterState>(key: K, defaultValue: FilterState[K]) => {
    onFilterChange({ ...filters, [key]: defaultValue });
  };

  const activeChips: Array<{ label: string; onRemove: () => void }> = [];
  if (filters.locationId) {
    activeChips.push({
      label: `Area: ${labels.get(filters.locationId) ?? 'Unavailable location'}`,
      onRemove: () => clearFilter('locationId', null),
    });
  }
  if (filters.categoryId)
    activeChips.push({
      label: `Category: ${categories.data?.find((row) => row.id === filters.categoryId)?.name ?? 'Unavailable category'}`,
      onRemove: () => clearFilter('categoryId', null),
    });
  if (filters.sharing !== 'All') {
    activeChips.push({
      label: `${filters.sharing} Room`,
      onRemove: () => clearFilter('sharing', 'All'),
    });
  }
  if (filters.maxBudget > 0) {
    activeChips.push({
      label: `Max: ₹${filters.maxBudget.toLocaleString('en-IN')}`,
      onRemove: () => clearFilter('maxBudget', 0),
    });
  }
  if (filters.gender !== 'All') {
    activeChips.push({
      label: `${filters.gender} Only`,
      onRemove: () => clearFilter('gender', 'All'),
    });
  }
  if (filters.verifiedOnly) {
    activeChips.push({
      label: 'Verified Only',
      onRemove: () => clearFilter('verifiedOnly', false),
    });
  }
  filters.amenities.forEach((amenity) => {
    activeChips.push({
      label: amenity,
      onRemove: () =>
        onFilterChange({
          ...filters,
          amenities: filters.amenities.filter((a) => a !== amenity),
        }),
    });
  });

  return (
    <div className={cn('w-full', className)}>
      {/* Floating Premium Search Panel Container with Crisp Border */}
      <div className="rounded-2xl border-2 border-slate-300 bg-white p-3 sm:p-3.5 shadow-2xl transition-all focus-within:border-primary-600 focus-within:ring-4 focus-within:ring-primary-600/20">
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          {/* 1. Location / Campus Input */}
          <div className="flex flex-1 items-center gap-3 rounded-xl px-3 py-2 bg-slate-50 border border-slate-200/90 hover:bg-slate-100 transition-colors">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-100 text-primary-700 shrink-0">
              <MapPin className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="flex flex-1 flex-col text-left">
              <label
                htmlFor="search-area-select"
                className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500"
              >
                Location or Campus
              </label>
              {locations.isError && <p role="alert">Unable to load locations.</p>}
              <select
                id="search-area-select"
                value={filters.locationId ?? ''}
                onChange={(e) => onFilterChange({ ...filters, locationId: e.target.value || null })}
                className="w-full bg-transparent text-sm font-bold text-ink focus:outline-none cursor-pointer"
                aria-label="Filter by Sikkim location or campus proximity"
              >
                <option value="">All Areas</option>
                {options.map((loc) => {
                  const nearInst = institutionByLoc.get(loc.id);
                  const label = labels.get(loc.id);
                  return (
                    <option key={loc.id} value={loc.id}>
                      {nearInst ? `${label} (Near ${nearInst})` : label}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          <div className="hidden h-10 w-px bg-border/80 md:block" aria-hidden="true" />

          {/* 2. Sharing Type */}
          <div className="flex flex-1 items-center gap-3 rounded-xl px-3 py-2 bg-slate-50 border border-slate-200/90 hover:bg-slate-100 transition-colors">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary-100 text-primary-700 shrink-0">
              <Users className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="flex flex-1 flex-col text-left">
              <label
                htmlFor="search-sharing-select"
                className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500"
              >
                Room Sharing
              </label>
              <select
                id="search-sharing-select"
                value={filters.sharing}
                onChange={(e) => handleSharingChange(e.target.value)}
                className="w-full bg-transparent text-sm font-bold text-ink focus:outline-none cursor-pointer"
                aria-label="Filter by room sharing capacity"
              >
                {SHARING_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type === 'All' ? 'Any Sharing' : `${type} Sharing`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="hidden h-10 w-px bg-border/80 md:block" aria-hidden="true" />

          {/* 3. Max Budget */}
          <div className="flex flex-1 items-center gap-3 rounded-xl px-3 py-2 bg-slate-50 border border-slate-200/90 hover:bg-slate-100 transition-colors">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary-100 text-primary-700 shrink-0">
              <IndianRupee className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="flex flex-1 flex-col text-left">
              <label
                htmlFor="search-budget-select"
                className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500"
              >
                Max Monthly Rent
              </label>
              <select
                id="search-budget-select"
                value={filters.maxBudget}
                onChange={(e) => handleBudgetChange(Number(e.target.value))}
                className="w-full bg-transparent text-sm font-bold text-ink focus:outline-none cursor-pointer"
                aria-label="Filter by maximum monthly rent budget"
              >
                <option value={0}>Any Budget</option>
                <option value={6000}>Up to ₹6,000</option>
                <option value={8000}>Up to ₹8,000</option>
                <option value={10000}>Up to ₹10,000</option>
                <option value={12000}>Up to ₹12,000</option>
              </select>
            </div>
          </div>

          {/* Action Controls */}
          <div className="flex items-center gap-2 pt-1 md:pt-0">
            {/* Filter Sheet Trigger */}
            <SearchFilterSheet
              open={sheetOpen}
              onOpenChange={setSheetOpen}
              filters={filters}
              onApplyFilters={onFilterChange}
              onResetFilters={() => onFilterChange(INITIAL_FILTERS)}
              totalResultsCount={totalCount}
            />

            {/* Primary Search Button (Prominent Royal Violet) */}
            <Button
              variant="primary"
              size="default"
              onClick={onSearchSubmit}
              className="flex-1 md:flex-initial shadow-md hover:shadow-lg px-7 font-bold text-sm bg-primary-600 hover:bg-primary-700 text-white rounded-xl transition-all"
              aria-label="Search student stays"
            >
              <Search className="mr-2 h-4 w-4" aria-hidden="true" />
              <span>Search</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Active Filter Chips */}
      {activeChips.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-white/90 drop-shadow-sm">Active filters:</span>
          {activeChips.map((chip) => (
            <span
              key={chip.label}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-black/40 px-3 py-1 font-semibold text-white backdrop-blur-md shadow-sm"
            >
              <span>{chip.label}</span>
              <button
                type="button"
                onClick={chip.onRemove}
                className="rounded-full p-0.5 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white"
                aria-label={`Remove filter ${chip.label}`}
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </span>
          ))}

          <button
            type="button"
            onClick={() => onFilterChange(INITIAL_FILTERS)}
            className="text-xs font-bold text-accent hover:underline ml-1 drop-shadow-sm"
          >
            Clear all
          </button>
        </div>
      )}
    </div>
  );
}
