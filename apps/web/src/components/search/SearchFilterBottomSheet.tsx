import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { BottomSheet } from '../ui/bottom-sheet';
import { Button } from '../ui/button';
import type { PublicAmenity, PublicInstitution, PublicLocation } from '../../lib/master-data-api';
import type { PublicPropertySearchParams } from '../../lib/public-discovery-api';
import { SearchFiltersPanel } from './SearchFiltersPanel';

export interface SearchFilterBottomSheetProps {
  filters: PublicPropertySearchParams;
  onApply: (next: PublicPropertySearchParams) => void;
  onClearAll: () => void;
  locations: PublicLocation[];
  institutions: PublicInstitution[];
  amenities: PublicAmenity[];
  amenitiesError?: boolean;
  activeFilterCount: number;
}

export function SearchFilterBottomSheet({
  filters,
  onApply,
  onClearAll,
  locations,
  institutions,
  amenities,
  amenitiesError = false,
  activeFilterCount,
}: SearchFilterBottomSheetProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<PublicPropertySearchParams>(filters);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setDraft(filters);
    }
    setOpen(nextOpen);
  };

  const handleApply = () => {
    onApply({ ...draft, page: 1 });
    setOpen(false);
  };

  const handleClear = () => {
    const cleared: PublicPropertySearchParams = { sort: 'relevance', page: 1 };
    setDraft(cleared);
    onClearAll();
    setOpen(false);
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={handleOpenChange}
      title="Filter stays"
      description="Adjust filters and tap Apply to update search results."
      trigger={
        <Button
          type="button"
          variant="secondary"
          className="h-10 min-h-0 gap-2 rounded-full border-[#E6E2F2] bg-white px-4 text-sm font-semibold text-[#1E1B4B] hover:border-[#C4B5FD] hover:bg-white pointer-coarse:h-11"
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          <span>Filters</span>{' '}
          {activeFilterCount > 0 && (
            <span className="rounded-full bg-[#1E1B4B] px-2 py-0.5 text-xs font-bold text-white">
              {activeFilterCount}
            </span>
          )}
        </Button>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            onClick={() => setOpen(false)}
            className="px-2.5 text-xs"
          >
            Cancel
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={handleClear}
              className="px-3 text-xs"
            >
              Clear all
            </Button>
            <Button type="button" onClick={handleApply} className="px-3.5 text-xs">
              Apply filters
            </Button>
          </div>
        </div>
      }
    >
      <div className="max-h-[60vh] overflow-y-auto px-1 py-1">
        <SearchFiltersPanel
          value={draft}
          onChange={setDraft}
          onClearAll={() => setDraft({ sort: 'relevance', page: 1 })}
          locations={locations}
          institutions={institutions}
          amenities={amenities}
          amenitiesError={amenitiesError}
          mode="draft"
        />
      </div>
    </BottomSheet>
  );
}
