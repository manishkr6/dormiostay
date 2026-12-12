import { Check, Sparkles, Wifi, Zap, Shield, Utensils, Car, Droplets } from 'lucide-react';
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

function amenityIcon(name: string, iconHint: string | null) {
  const key = `${name} ${iconHint ?? ''}`.toLowerCase();
  if (key.includes('wifi') || key.includes('internet')) return Wifi;
  if (key.includes('power') || key.includes('backup') || key.includes('electric')) return Zap;
  if (key.includes('cctv') || key.includes('security') || key.includes('guard')) return Shield;
  if (key.includes('meal') || key.includes('food') || key.includes('kitchen')) return Utensils;
  if (key.includes('park')) return Car;
  if (key.includes('water') || key.includes('geyser') || key.includes('hot')) return Droplets;
  return Sparkles;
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

      <p className="text-xs text-[#64748B]">
        Select every amenity currently available to residents.{' '}
        <span className="font-semibold text-[#312E81]">{selectedIds.length} selected</span>.
      </p>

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
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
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
          className="grid gap-3 sm:grid-cols-2 md:grid-cols-3"
        >
          {amenities.map((amenity) => {
            const checked = selectedIds.includes(amenity.id);
            const Icon = amenityIcon(amenity.name, amenity.icon);
            return (
              <label
                key={amenity.id}
                className={cn(
                  'flex min-h-[52px] cursor-pointer items-center justify-between gap-3 rounded-[12px] border px-3.5 py-2.5 transition-colors focus-within:ring-2 focus-within:ring-[#6D4AFF] focus-within:ring-offset-2 motion-reduce:transition-none',
                  checked
                    ? 'border-[#6D4AFF] bg-[#F3F0FF] text-[#312E81]'
                    : 'border-[#E5E2DA] bg-white text-[#171923] hover:border-[#CFCABD]',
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
                <span className="flex items-center gap-2.5">
                  <span
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                      checked ? 'bg-[#6D4AFF] text-white' : 'bg-[#F3F1EC] text-[#312E81]',
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="text-sm font-medium">{amenity.name}</span>
                </span>
                {checked ? (
                  <Check className="h-4 w-4 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
                ) : null}
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
