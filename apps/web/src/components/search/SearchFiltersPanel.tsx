import { useId, useState } from 'react';
import {
  BedDouble,
  GraduationCap,
  IndianRupee,
  ListChecks,
  MapPin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { Switch } from '../ui/switch';
import type { PublicAmenity, PublicInstitution, PublicLocation } from '../../lib/master-data-api';
import type { GenderPolicy, SharingType } from '../../lib/properties-api';
import type { PublicPropertySearchParams } from '../../lib/public-discovery-api';
import { cn } from '../../lib/utils';

export interface SearchFiltersPanelProps {
  value: PublicPropertySearchParams;
  onChange: (next: PublicPropertySearchParams) => void;
  onClearAll: () => void;
  locations: PublicLocation[];
  institutions: PublicInstitution[];
  amenities: PublicAmenity[];
  amenitiesError?: boolean;
  mode?: 'live' | 'draft';
  className?: string;
}

const SHARING_OPTIONS: Array<{ value: SharingType | ''; label: string }> = [
  { value: '', label: 'Any' },
  { value: 'single', label: 'Single' },
  { value: 'double', label: 'Double' },
  { value: 'triple', label: 'Triple' },
  { value: 'four', label: 'Four' },
];

const GENDER_OPTIONS: Array<{ value: GenderPolicy | ''; label: string }> = [
  { value: '', label: 'Any' },
  { value: 'boys', label: 'Boys' },
  { value: 'girls', label: 'Girls' },
  { value: 'coed', label: 'Co-ed' },
];

export function SearchFiltersPanel({
  value,
  onChange,
  onClearAll,
  locations,
  institutions,
  amenities,
  amenitiesError = false,
  mode = 'live',
  className,
}: SearchFiltersPanelProps) {
  const idPrefix = useId();
  const [queryText, setQueryText] = useState(value.location_query ?? '');
  const [prevPropQuery, setPrevPropQuery] = useState(value.location_query ?? '');
  const [sliderValue, setSliderValue] = useState<number>(value.max_rent ?? 25000);
  const [prevPropMaxRent, setPrevPropMaxRent] = useState<number | null>(value.max_rent ?? null);
  const [minInput, setMinInput] = useState(
    value.min_rent !== null && value.min_rent !== undefined ? String(value.min_rent) : '',
  );
  const [maxInput, setMaxInput] = useState(
    value.max_rent !== null && value.max_rent !== undefined ? String(value.max_rent) : '',
  );
  const [prevPropMinRent, setPrevPropMinRent] = useState<number | null>(value.min_rent ?? null);

  if ((value.location_query ?? '') !== prevPropQuery) {
    setPrevPropQuery(value.location_query ?? '');
    setQueryText(value.location_query ?? '');
  }
  if ((value.max_rent ?? null) !== prevPropMaxRent) {
    setPrevPropMaxRent(value.max_rent ?? null);
    setSliderValue(value.max_rent ?? 25000);
    setMaxInput(
      value.max_rent !== null && value.max_rent !== undefined ? String(value.max_rent) : '',
    );
  }
  if ((value.min_rent ?? null) !== prevPropMinRent) {
    setPrevPropMinRent(value.min_rent ?? null);
    setMinInput(
      value.min_rent !== null && value.min_rent !== undefined ? String(value.min_rent) : '',
    );
  }

  const parsedMin = minInput.trim() === '' ? null : Number(minInput);
  const parsedMax = maxInput.trim() === '' ? null : Number(maxInput);
  const rentError =
    parsedMin !== null &&
    parsedMax !== null &&
    Number.isFinite(parsedMin) &&
    Number.isFinite(parsedMax) &&
    parsedMax < parsedMin
      ? 'Maximum rent must be at least the minimum rent.'
      : null;

  const selectableLocations = locations
    .filter((loc) => loc.type === 'city' || loc.type === 'neighbourhood')
    .slice()
    .sort((a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name));

  const sortedInstitutions = institutions.slice().sort((a, b) => a.name.localeCompare(b.name));

  const commitRent = (nextMin: number | null, nextMax: number | null) => {
    if (nextMin !== null && nextMax !== null && nextMax < nextMin) return;
    onChange({
      ...value,
      min_rent: nextMin !== null && nextMin >= 0 ? Math.round(nextMin) : null,
      max_rent: nextMax !== null && nextMax >= 0 ? Math.round(nextMax) : null,
      page: 1,
    });
  };

  const commitLocationQuery = (text: string) => {
    const cleaned = text.trim().replace(/\s+/g, ' ');
    const nextVal = cleaned ? cleaned.slice(0, 120) : null;
    if ((value.location_query ?? null) !== nextVal) {
      onChange({ ...value, location_query: nextVal, page: 1 });
    }
  };

  const selectedAmenities = new Set(value.amenities ?? []);
  const toggleAmenity = (amenityId: string) => {
    const next = selectedAmenities.has(amenityId)
      ? (value.amenities ?? []).filter((id) => id !== amenityId)
      : [...(value.amenities ?? []), amenityId].slice(0, 20);
    onChange({ ...value, amenities: next, page: 1 });
  };

  return (
    <div className={cn('flex flex-col gap-5', className)}>
      <div className="flex items-center justify-between border-b border-[#EFEAFF] pb-3.5">
        <h2 className="flex items-center gap-2 text-base font-bold text-[#18133A]">
          <SlidersHorizontal className="h-4 w-4 text-[#6D4AFF]" aria-hidden="true" />
          <span>Filters</span>
        </h2>
        <Button
          type="button"
          variant="ghost"
          onClick={onClearAll}
          className="h-8 rounded-full px-2.5 text-xs font-semibold text-[#5B35EB] hover:bg-[#F3EEFF] hover:text-[#4C28D4]"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Clear all
        </Button>
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-[#E5DEFF] bg-[#FAF7FF] p-3.5">
        <Switch
          label="Verified stays only"
          checked={Boolean(value.verified_only)}
          onCheckedChange={(checked) => onChange({ ...value, verified_only: checked, page: 1 })}
        />
        <p className="text-xs leading-relaxed text-[#5B5578]">
          The Verified badge is not an in-person inspection.
        </p>
        <Switch
          label="Available beds only"
          checked={Boolean(value.available_only)}
          onCheckedChange={(checked) => onChange({ ...value, available_only: checked, page: 1 })}
        />
      </div>

      <div>
        <label
          htmlFor={`${idPrefix}-location`}
          className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#5B5578]"
        >
          <MapPin className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
          <span>Area / Location</span>
        </label>
        <select
          id={`${idPrefix}-location`}
          value={value.location_id ?? ''}
          onChange={(e) =>
            onChange({
              ...value,
              location_id: e.target.value || null,
              page: 1,
            })
          }
          className="h-10 w-full rounded-xl border border-[#E5DEFF] bg-white px-3 text-sm text-[#18133A] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
        >
          <option value="">All locations</option>
          {selectableLocations.map((loc) => (
            <option key={loc.id} value={loc.id}>
              {loc.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label
          htmlFor={`${idPrefix}-query`}
          className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#5B5578]"
        >
          <Search className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
          <span>Search by area name</span>
        </label>
        <div className="flex gap-2">
          <input
            id={`${idPrefix}-query`}
            type="search"
            value={queryText}
            maxLength={120}
            placeholder="e.g. Tadong, Deorali"
            onChange={(e) => {
              setQueryText(e.target.value);
              if (mode === 'draft') {
                const cleaned = e.target.value.trim().replace(/\s+/g, ' ');
                onChange({ ...value, location_query: cleaned || null, page: 1 });
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && mode === 'live') {
                e.preventDefault();
                commitLocationQuery(queryText);
              }
            }}
            onBlur={() => {
              if (mode === 'live') commitLocationQuery(queryText);
            }}
            className="h-10 w-full rounded-xl border border-[#E5DEFF] bg-white px-3 text-sm text-[#18133A] transition-colors placeholder:text-[#8E89A6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
          />
          {mode === 'live' && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => commitLocationQuery(queryText)}
              className="h-10 shrink-0 rounded-xl border-[#E5DEFF] bg-[#FAF7FF] px-3 text-xs font-semibold text-[#5B35EB] hover:bg-[#F3EEFF]"
            >
              Go
            </Button>
          )}
        </div>
      </div>

      <div>
        <label
          htmlFor={`${idPrefix}-institution`}
          className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#5B5578]"
        >
          <GraduationCap className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
          <span>Near campus (enables distance sort)</span>
        </label>
        <select
          id={`${idPrefix}-institution`}
          value={value.institution_id ?? ''}
          onChange={(e) => {
            const nextInst = e.target.value || null;
            onChange({
              ...value,
              institution_id: nextInst,
              sort:
                !nextInst && value.sort === 'distance' ? 'relevance' : (value.sort ?? 'relevance'),
              page: 1,
            });
          }}
          className="h-10 w-full rounded-xl border border-[#E5DEFF] bg-white px-3 text-sm text-[#18133A] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
        >
          <option value="">Any campus</option>
          {sortedInstitutions.map((inst) => (
            <option key={inst.id} value={inst.id}>
              {inst.name}
            </option>
          ))}
        </select>
      </div>

      <div className="border-t border-[#EFEAFF] pt-4">
        <div className="mb-1.5 flex items-center justify-between">
          <label
            htmlFor={`${idPrefix}-budget-slider`}
            className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#5B5578]"
          >
            <IndianRupee className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
            <span>Monthly rent (₹)</span>
          </label>
          <span className="rounded-full bg-[#F3EEFF] px-2 py-0.5 text-[11px] font-semibold text-[#5B35EB]">
            {maxInput ? `Up to ₹${Number(maxInput).toLocaleString('en-IN')}` : 'Any max'}
          </span>
        </div>

        <input
          id={`${idPrefix}-budget-slider`}
          type="range"
          min={2000}
          max={25000}
          step={500}
          value={Math.min(25000, Math.max(2000, sliderValue))}
          aria-valuetext={`Maximum monthly rent ₹${sliderValue.toLocaleString('en-IN')}`}
          onChange={(e) => {
            const next = Number(e.target.value);
            setSliderValue(next);
            setMaxInput(String(next));
            if (mode === 'draft') {
              commitRent(parsedMin, next);
            }
          }}
          onMouseUp={() => {
            if (mode === 'live') commitRent(parsedMin, sliderValue);
          }}
          onTouchEnd={() => {
            if (mode === 'live') commitRent(parsedMin, sliderValue);
          }}
          onKeyUp={() => {
            if (mode === 'live') commitRent(parsedMin, sliderValue);
          }}
          className="h-8 w-full cursor-pointer accent-primary-600"
        />

        <div className="mt-2 grid grid-cols-2 gap-2">
          <div>
            <label htmlFor={`${idPrefix}-min-rent`} className="mb-1 block text-[11px] text-muted">
              Min rent
            </label>
            <input
              id={`${idPrefix}-min-rent`}
              type="number"
              min={0}
              step={500}
              placeholder="0"
              value={minInput}
              onChange={(e) => {
                setMinInput(e.target.value);
                if (mode === 'draft') {
                  const n = e.target.value.trim() === '' ? null : Number(e.target.value);
                  if (n === null || (Number.isFinite(n) && n >= 0)) commitRent(n, parsedMax);
                }
              }}
              onBlur={() => {
                if (mode === 'live') {
                  commitRent(
                    parsedMin !== null && Number.isFinite(parsedMin) ? parsedMin : null,
                    parsedMax !== null && Number.isFinite(parsedMax) ? parsedMax : null,
                  );
                }
              }}
              className="h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
            />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-max-rent`} className="mb-1 block text-[11px] text-muted">
              Max rent
            </label>
            <input
              id={`${idPrefix}-max-rent`}
              type="number"
              min={0}
              step={500}
              placeholder="Any"
              value={maxInput}
              onChange={(e) => {
                setMaxInput(e.target.value);
                if (mode === 'draft') {
                  const n = e.target.value.trim() === '' ? null : Number(e.target.value);
                  if (n === null || (Number.isFinite(n) && n >= 0)) commitRent(parsedMin, n);
                }
              }}
              onBlur={() => {
                if (mode === 'live') {
                  commitRent(
                    parsedMin !== null && Number.isFinite(parsedMin) ? parsedMin : null,
                    parsedMax !== null && Number.isFinite(parsedMax) ? parsedMax : null,
                  );
                }
              }}
              className="h-9 w-full rounded-lg border border-border bg-surface px-2.5 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
            />
          </div>
        </div>
        {rentError && (
          <p role="alert" className="mt-1.5 text-xs font-medium text-error-text">
            {rentError}
          </p>
        )}
      </div>

      <fieldset className="border-t border-[#EFEAFF] pt-4">
        <legend className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#5B5578]">
          <BedDouble className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
          <span>Room sharing</span>
        </legend>
        <div className="grid grid-cols-3 gap-1.5">
          {SHARING_OPTIONS.map((opt) => {
            const active = (value.sharing_type ?? '') === opt.value;
            return (
              <button
                key={opt.label}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  onChange({
                    ...value,
                    sharing_type: (opt.value || null) as SharingType | null,
                    page: 1,
                  })
                }
                className={cn(
                  'rounded-xl border px-2 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]',
                  active
                    ? 'border-[#6D4AFF] bg-[#6D4AFF] text-white shadow-sm'
                    : 'border-[#E5DEFF] bg-white text-[#18133A] hover:border-[#C4B5FD] hover:bg-[#FAF7FF]',
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="border-t border-[#EFEAFF] pt-4">
        <legend className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#5B5578]">
          <Users className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
          <span>Gender policy</span>
        </legend>
        <div className="grid grid-cols-2 gap-1.5">
          {GENDER_OPTIONS.map((opt) => {
            const active = (value.gender_policy ?? '') === opt.value;
            return (
              <button
                key={opt.label}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  onChange({
                    ...value,
                    gender_policy: (opt.value || null) as GenderPolicy | null,
                    page: 1,
                  })
                }
                className={cn(
                  'rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]',
                  active
                    ? 'border-[#6D4AFF] bg-[#6D4AFF] text-white shadow-sm'
                    : 'border-[#E5DEFF] bg-white text-[#18133A] hover:border-[#C4B5FD] hover:bg-[#FAF7FF]',
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="border-t border-[#EFEAFF] pt-4">
        <legend className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#5B5578]">
          <ListChecks className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
          <span>Amenities (must include all)</span>
        </legend>
        {amenitiesError ? (
          <p role="alert" className="text-xs text-error-text">
            Unable to load amenities.
          </p>
        ) : amenities.length === 0 ? (
          <p className="text-xs text-muted">No active amenities available.</p>
        ) : (
          <div className="flex max-h-52 flex-col gap-2 overflow-y-auto pr-1">
            {amenities.map((amenity) => (
              <Checkbox
                key={amenity.id}
                label={amenity.name}
                checked={selectedAmenities.has(amenity.id)}
                onChange={() => toggleAmenity(amenity.id)}
              />
            ))}
          </div>
        )}
      </fieldset>
    </div>
  );
}
