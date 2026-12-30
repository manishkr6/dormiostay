import { Check } from 'lucide-react';
import { amenityIcon } from '../../../lib/amenity-icons';
import { Skeleton } from '../../ui/skeleton';
import { ErrorState } from '../../ui/error-state';
import { EmptyState } from '../../ui/empty-state';
import type { PublicAmenity } from '../../../lib/master-data-api';
import { cn } from '../../../lib/utils';

export interface Step4AmenitiesProps {
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  amenities: PublicAmenity[];
  amenitiesLoading: boolean;
  amenitiesError: string | null;
  onRetryAmenities: () => void;
  stepError: string | null;
  disabled?: boolean;
}

export function Step4Amenities({
  selectedIds,
  onChange,
  amenities,
  amenitiesLoading,
  amenitiesError,
  onRetryAmenities,
  stepError,
  disabled = false,
}: Step4AmenitiesProps) {
  function toggleAmenity(id: string) {
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((item) => item !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  }

  return (
    <div className="space-y-5">
      {stepError ? (
        <div
          role="alert"
          className="rounded-xl border border-[#DC2626]/40 bg-[#FEE2E2] px-4 py-3 text-sm font-medium text-[#B91C1C]"
        >
          {stepError}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DCFB] bg-[#F5F3FF]/70 px-3.5 py-2.5 text-xs">
        <p className="text-[#475569]">
          Select every amenity currently available to residents.{' '}
          <span className="ml-1 inline-flex items-center rounded-full bg-[#4F46E5] px-2 py-0.5 text-[11px] font-bold tabular-nums text-white">
            {selectedIds.length} selected
          </span>
        </p>
        {selectedIds.length > 0 && !disabled ? (
          <button
            type="button"
            onClick={() => onChange([])}
            className="text-xs font-semibold text-[#5B3FF6] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
          >
            Clear all
          </button>
        ) : null}
      </div>

      {!amenitiesLoading &&
        !amenitiesError &&
        selectedIds
          .filter((id) => !amenities.some((a) => a.id === id))
          .map((id) => (
            <button
              key={id}
              type="button"
              className="min-h-11 underline"
              disabled={disabled}
              onClick={() => toggleAmenity(id)}
            >
              Remove unavailable saved amenity ({id.slice(0, 8)})
            </button>
          ))}
      {amenitiesLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton label="Loading amenities" className="h-14 w-full rounded-xl" />
          <Skeleton label="Loading amenities" className="h-14 w-full rounded-xl" />
          <Skeleton label="Loading amenities" className="h-14 w-full rounded-xl" />
        </div>
      ) : amenitiesError ? (
        <div className="space-y-3">
          <ErrorState
            title="Could not load amenities catalog"
            description={`${amenitiesError} Your previously saved selections (${selectedIds.length}) are preserved.`}
            onRetry={onRetryAmenities}
          />
        </div>
      ) : amenities.length === 0 ? (
        <EmptyState
          title="No amenities in catalog yet"
          description="You can still continue to the next step and add amenities later."
          action={null}
        />
      ) : (
        <div
          role="group"
          aria-label="Property amenities"
          className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {amenities.map((amenity) => {
            const checked = selectedIds.includes(amenity.id);
            const Icon = amenityIcon(amenity.name, amenity.icon);
            return (
              <label
                key={amenity.id}
                className={cn(
                  'group flex min-h-[54px] cursor-pointer items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 transition-all focus-within:ring-2 focus-within:ring-[#5B3FF6] focus-within:ring-offset-2 motion-reduce:transition-none',
                  checked
                    ? 'border-[#4F46E5] bg-gradient-to-r from-[#EEF2FF] to-[#F5F3FF] text-[#1E1B4B] shadow-xs ring-1 ring-[#4F46E5]/15'
                    : 'border-[#E3DFEF] bg-white text-[#1E1B4B] hover:border-[#C4B5FD] hover:bg-[#FAF9FE]',
                  disabled && 'cursor-not-allowed opacity-60',
                )}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => toggleAmenity(amenity.id)}
                  className="sr-only"
                />
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors',
                      checked
                        ? 'bg-gradient-to-br from-[#4F46E5] to-[#7C3AED] text-white shadow-xs'
                        : 'bg-[#F3F1FE] text-[#4338CA] group-hover:bg-[#E7E3FC]',
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="truncate text-sm font-medium">{amenity.name}</span>
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors',
                    checked
                      ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                      : 'border-[#CBD5E1] bg-white',
                  )}
                >
                  {checked ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
