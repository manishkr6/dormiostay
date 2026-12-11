import { useState } from 'react';
import { SlidersHorizontal, RotateCcw, Check } from 'lucide-react';
import { BottomSheet } from '../ui/bottom-sheet';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Switch } from '../ui/switch';
import { usePublicMasterData } from '../../lib/master-data-api';
import { type FilterState, INITIAL_FILTERS } from './filter-types';
import { cn } from '../../lib/utils';

export interface SearchFilterSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: FilterState;
  onApplyFilters: (newFilters: FilterState) => void;
  onResetFilters: () => void;
  totalResultsCount?: number;
}

interface FilterFormContentProps {
  filters: FilterState;
  onApply: (filters: FilterState) => void;
  onReset: () => void;
  totalCount: number;
}

function FilterFormContent({ filters, onApply, onReset, totalCount }: FilterFormContentProps) {
  const [draft, setDraft] = useState<FilterState>(filters);
  const { amenities } = usePublicMasterData(['amenities']);
  const amenityNames = (amenities.isError ? [] : (amenities.data ?? [])).map((item) => item.name);

  const toggleAmenity = (amenity: string) => {
    setDraft((prev) => {
      const exists = prev.amenities.includes(amenity);
      return {
        ...prev,
        amenities: exists
          ? prev.amenities.filter((a) => a !== amenity)
          : [...prev.amenities, amenity],
      };
    });
  };

  return (
    <>
      <div className="flex flex-col gap-6 py-2 text-ink max-h-[65vh] overflow-y-auto px-1">
        {amenities.isError && <p role="alert">Unable to load amenities.</p>}
        <div className="rounded-xl border border-primary-600/20 bg-primary-100/40 p-4">
          <Switch
            label="Verified stays only (physically inspected)"
            checked={draft.verifiedOnly}
            onCheckedChange={(checked) => setDraft((prev) => ({ ...prev, verifiedOnly: checked }))}
          />
          <p className="mt-1 text-xs text-muted pl-11">
            Show only accommodations verified by our campus team.
          </p>
        </div>

        {/* Gender Preference */}
        <div>
          <label className="text-xs font-bold uppercase tracking-wider text-muted block mb-2">
            Hostel / PG Type
          </label>
          <div className="grid grid-cols-4 gap-2">
            {(['All', 'Boys', 'Girls', 'Co-ed'] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setDraft((prev) => ({ ...prev, gender: type }))}
                className={cn(
                  'rounded-xl border py-2.5 text-xs font-semibold transition-all',
                  draft.gender === type
                    ? 'border-primary-600 bg-primary-600 text-white shadow-sm'
                    : 'border-border bg-surface text-ink hover:bg-surface-muted',
                )}
              >
                {type}
              </button>
            ))}
          </div>
        </div>

        {/* Room Sharing Type */}
        <div>
          <label className="text-xs font-bold uppercase tracking-wider text-muted block mb-2">
            Room Sharing
          </label>
          <div className="grid grid-cols-4 gap-2">
            {(['All', 'Single', 'Double', 'Triple'] as const).map((sharing) => (
              <button
                key={sharing}
                type="button"
                onClick={() => setDraft((prev) => ({ ...prev, sharing }))}
                className={cn(
                  'rounded-xl border py-2.5 text-xs font-semibold transition-all',
                  draft.sharing === sharing
                    ? 'border-primary-600 bg-primary-600 text-white shadow-sm'
                    : 'border-border bg-surface text-ink hover:bg-surface-muted',
                )}
              >
                {sharing}
              </button>
            ))}
          </div>
        </div>

        {/* Maximum Monthly Budget */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-bold uppercase tracking-wider text-muted">
              Monthly Budget (Max)
            </label>
            <span className="text-xs font-bold text-primary-900">
              {draft.maxBudget > 0
                ? `Up to ₹${draft.maxBudget.toLocaleString('en-IN')}`
                : 'Any budget'}
            </span>
          </div>

          <div className="grid grid-cols-4 gap-2">
            {[0, 6000, 8000, 11000].map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setDraft((prev) => ({ ...prev, maxBudget: b }))}
                className={cn(
                  'rounded-xl border py-2 text-xs font-semibold transition-all',
                  draft.maxBudget === b
                    ? 'border-primary-600 bg-primary-100 text-primary-900 font-bold'
                    : 'border-border bg-surface text-ink hover:bg-surface-muted',
                )}
              >
                {b === 0 ? 'Any' : `≤ ₹${(b / 1000).toFixed(0)}k`}
              </button>
            ))}
          </div>
        </div>

        {/* Amenities Selection */}
        <div>
          <label className="text-xs font-bold uppercase tracking-wider text-muted block mb-2">
            Essential Amenities
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {amenityNames.length === 0 ? (
              <p className="text-xs text-muted col-span-full">No active amenities available.</p>
            ) : (
              amenityNames.map((amenity) => (
                <Checkbox
                  key={amenity}
                  label={amenity}
                  checked={draft.amenities.includes(amenity)}
                  onChange={() => toggleAmenity(amenity)}
                />
              ))
            )}
          </div>
        </div>

        {/* Sort Order */}
        <div>
          <label className="text-xs font-bold uppercase tracking-wider text-muted block mb-2">
            Sort Listings
          </label>
          <div className="grid grid-cols-2 gap-2">
            {[
              { id: 'recommended', label: 'Recommended' },
              { id: 'price-asc', label: 'Price: Low to High' },
              { id: 'price-desc', label: 'Price: High to Low' },
              { id: 'distance', label: 'Distance to Campus' },
            ].map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    sortBy: option.id as FilterState['sortBy'],
                  }))
                }
                className={cn(
                  'flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium transition-all text-left',
                  draft.sortBy === option.id
                    ? 'border-primary-600 bg-primary-100/50 text-primary-900 font-semibold'
                    : 'border-border bg-surface text-ink hover:bg-surface-muted',
                )}
              >
                <span>{option.label}</span>
                {draft.sortBy === option.id && (
                  <Check className="h-3.5 w-3.5 text-primary-600" aria-hidden="true" />
                )}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex w-full items-center justify-between gap-3 pt-3 border-t border-border mt-3">
        <Button
          variant="ghost"
          onClick={() => {
            setDraft(INITIAL_FILTERS);
            onReset();
          }}
          className="text-xs font-semibold text-muted hover:text-ink"
        >
          <RotateCcw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Clear all
        </Button>

        <Button variant="primary" onClick={() => onApply(draft)} className="flex-1 max-w-[200px]">
          Show {totalCount} stays
        </Button>
      </div>
    </>
  );
}

export function SearchFilterSheet({
  open,
  onOpenChange,
  filters,
  onApplyFilters,
  onResetFilters,
  totalResultsCount = 6,
}: SearchFilterSheetProps) {
  const activeCount =
    (filters.locationId ? 1 : 0) +
    (filters.categoryId ? 1 : 0) +
    (filters.sharing !== 'All' ? 1 : 0) +
    (filters.maxBudget > 0 ? 1 : 0) +
    (filters.gender !== 'All' ? 1 : 0) +
    (filters.verifiedOnly ? 1 : 0) +
    filters.amenities.length;

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Filter PGs & Stays"
      description="Refine stays by campus distance, room sharing, budget, and amenities."
      trigger={
        <Button
          variant="secondary"
          size="default"
          className="relative inline-flex items-center gap-2"
          aria-label="Open filter options"
        >
          <SlidersHorizontal className="h-4 w-4 text-primary-600" aria-hidden="true" />
          <span>Filters</span>
          {activeCount > 0 && (
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary-600 text-[11px] font-bold text-white">
              {activeCount}
            </span>
          )}
        </Button>
      }
    >
      {open ? (
        <FilterFormContent
          filters={filters}
          onApply={(updated) => {
            onApplyFilters(updated);
            onOpenChange(false);
          }}
          onReset={() => {
            onResetFilters();
            onOpenChange(false);
          }}
          totalCount={totalResultsCount}
        />
      ) : null}
    </BottomSheet>
  );
}
