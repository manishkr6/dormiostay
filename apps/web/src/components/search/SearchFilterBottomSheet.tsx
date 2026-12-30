import { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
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
  /** Real room rents from loaded listings for the price histogram. */
  priceSamples?: readonly number[];
}

function countDraftFilters(draft: PublicPropertySearchParams): number {
  let count = 0;
  if (draft.location_id) count += 1;
  if (draft.location_query?.trim()) count += 1;
  if (draft.areas && draft.areas.length > 0) count += draft.areas.length;
  if (draft.institution_id) count += 1;
  if (draft.min_rent !== null && draft.min_rent !== undefined) count += 1;
  if (draft.max_rent !== null && draft.max_rent !== undefined) count += 1;
  if (draft.sharing_type) count += 1;
  if (draft.gender_policy) count += 1;
  if (draft.available_only) count += 1;
  if (draft.verified_only) count += 1;
  count += draft.amenities?.length ?? 0;
  return count;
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
  priceSamples = [],
}: SearchFilterBottomSheetProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<PublicPropertySearchParams>(filters);

  const draftCount = useMemo(() => countDraftFilters(draft), [draft]);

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
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Trigger asChild>
        <Button
          type="button"
          variant="secondary"
          className="h-10 min-h-0 gap-2 rounded-full border-[#E6E2F2] bg-white px-4 text-sm font-semibold text-[#1E1B4B] transition-all hover:border-[#C4B5FD] hover:bg-[#FAF8FF] pointer-coarse:h-11"
        >
          <SlidersHorizontal className="h-4 w-4 text-[#5B3FF6]" aria-hidden="true" />
          <span>Filters</span>{' '}
          {activeFilterCount > 0 && (
            <span className="rounded-full bg-[#5B3FF6] px-2 py-0.5 text-[11px] font-bold tabular-nums text-white">
              {activeFilterCount}
            </span>
          )}
        </Button>
      </Dialog.Trigger>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#18133A]/45 backdrop-blur-xs" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex max-h-[90svh] w-full flex-col overflow-hidden rounded-t-[28px] border border-[#EAE7F2] bg-white shadow-[0_24px_64px_-16px_rgba(35,30,92,0.28)] focus:outline-none sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-h-[86vh] sm:w-[calc(100%-2rem)] sm:max-w-[580px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl">
          {/* Mobile-only sheet drag indicator */}
          <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
            <span className="h-1 w-10 rounded-full bg-[#DDD8EA]" />
          </div>

          {/* Single crisp header */}
          <div className="flex items-start justify-between gap-4 border-b border-[#EFEBF7] px-5 pt-3.5 pb-3.5 sm:px-6 sm:pt-5 sm:pb-4">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EFEBFD] text-[#5B3FF6]">
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Dialog.Title className="font-sans! text-lg! font-bold! leading-snug! text-[#231E5C]">
                    Filter stays
                  </Dialog.Title>
                  {draftCount > 0 && (
                    <span className="inline-flex items-center rounded-full bg-[#EFEBFD] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#5B3FF6]">
                      {draftCount} selected
                    </span>
                  )}
                </div>
                <Dialog.Description className="mt-0.5 text-xs text-[#64748B] sm:text-[13px]">
                  Refine stays by location, rent, room type, and amenities.
                </Dialog.Description>
              </div>
            </div>

            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close dialog"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#EAE7F2] bg-white text-[#64748B] transition hover:border-[#C4B5FD] hover:bg-[#F7F6FB] hover:text-[#231E5C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>

          {/* Scrollable filter body */}
          <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">
            <SearchFiltersPanel
              value={draft}
              onChange={setDraft}
              onClearAll={() => setDraft({ sort: 'relevance', page: 1 })}
              locations={locations}
              institutions={institutions}
              amenities={amenities}
              amenitiesError={amenitiesError}
              priceSamples={priceSamples}
              mode="draft"
              hideHeader
            />
          </div>

          {/* Single crisp sticky footer */}
          <div className="flex items-center justify-between gap-2 border-t border-[#EFEBF7] bg-[#FAF9FE] px-4 pt-3 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:gap-3 sm:px-6 sm:py-4">
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold text-[#64748B] transition hover:bg-[#EFEBFD] hover:text-[#5B3FF6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:px-3 sm:text-sm"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Clear all
            </button>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex h-10 items-center justify-center rounded-full border border-[#E6E2F2] bg-white px-3.5 text-[13px] font-semibold text-[#231E5C] transition hover:border-[#C4B5FD] hover:bg-[#F7F6FB] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:px-4 sm:text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApply}
                className="inline-flex h-10 items-center justify-center whitespace-nowrap rounded-full bg-[#5B3FF6] px-4 text-[13px] font-semibold text-white shadow-[0_6px_16px_-6px_rgba(91,63,246,0.7)] transition hover:bg-[#4B31E0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] focus-visible:ring-offset-2 sm:px-5 sm:text-sm"
              >
                Apply filters
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
