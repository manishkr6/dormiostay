import { useId, useState, type ReactNode } from 'react';
import {
  BadgeCheck,
  BedDouble,
  BedSingle,
  BookOpen,
  Camera,
  Car,
  Check,
  ChevronDown,
  Flame,
  GraduationCap,
  Grid2x2,
  LayoutGrid,
  ListChecks,
  MapPin,
  RotateCcw,
  Search,
  Shield,
  Shirt,
  SlidersHorizontal,
  UserRound,
  Users,
  Utensils,
  Wifi,
  Zap,
} from 'lucide-react';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import type { PublicAmenity, PublicInstitution, PublicLocation } from '../../lib/master-data-api';
import type { GenderPolicy, SharingType } from '../../lib/properties-api';
import type { PublicPropertySearchParams } from '../../lib/public-discovery-api';
import { cn } from '../../lib/utils';
import { PriceRangeHistogram } from './PriceRangeHistogram';

export interface SearchFiltersPanelProps {
  value: PublicPropertySearchParams;
  onChange: (next: PublicPropertySearchParams) => void;
  onClearAll: () => void;
  locations: PublicLocation[];
  institutions: PublicInstitution[];
  amenities: PublicAmenity[];
  amenitiesError?: boolean;
  priceSamples?: readonly number[];
  mode?: 'live' | 'draft';
  hideHeader?: boolean;
  className?: string;
}

const SHARING_OPTIONS: Array<{ value: SharingType | ''; label: string; icon: ReactNode }> = [
  {
    value: '',
    label: 'Any',
    icon: <LayoutGrid className="h-4 w-4 shrink-0" aria-hidden="true" />,
  },
  {
    value: 'single',
    label: 'Single',
    icon: <BedSingle className="h-4 w-4 shrink-0" aria-hidden="true" />,
  },
  {
    value: 'double',
    label: 'Double',
    icon: <BedDouble className="h-4 w-4 shrink-0" aria-hidden="true" />,
  },
  {
    value: 'triple',
    label: 'Triple',
    icon: <Users className="h-4 w-4 shrink-0" aria-hidden="true" />,
  },
  {
    value: 'four',
    label: 'Four',
    icon: <Grid2x2 className="h-4 w-4 shrink-0" aria-hidden="true" />,
  },
];

const GENDER_OPTIONS: Array<{
  value: GenderPolicy | '';
  label: string;
  activeClass: string;
  iconTone: string;
  hoverClass: string;
  icon: ReactNode;
}> = [
  {
    value: '',
    label: 'Any',
    activeClass: 'border-[#231E5C] bg-[#231E5C] text-white shadow-xs',
    iconTone: 'text-[#64748B]',
    hoverClass: 'hover:border-[#C4B5FD] hover:bg-[#FAF8FF]',
    icon: null,
  },
  {
    value: 'girls',
    label: 'Girls',
    activeClass:
      'border-[#DB2777] bg-[#DB2777] text-white shadow-[0_6px_14px_-8px_rgba(219,39,119,0.65)]',
    iconTone: 'text-[#EC4899]',
    hoverClass: 'hover:border-[#F9A8D4] hover:bg-[#FDF2F8]',
    icon: <UserRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
  },
  {
    value: 'boys',
    label: 'Boys',
    activeClass: 'border-[#1D4ED8] bg-[#1D4ED8] text-white shadow-xs',
    iconTone: 'text-[#2563EB]',
    hoverClass: 'hover:border-[#93C5FD] hover:bg-[#EFF6FF]',
    icon: <UserRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
  },
  {
    value: 'coed',
    label: 'Co-ed',
    activeClass: 'border-[#5B3FF6] bg-[#5B3FF6] text-white shadow-xs',
    iconTone: 'text-[#7C3AED]',
    hoverClass: 'hover:border-[#C4B5FD] hover:bg-[#F5F3FF]',
    icon: <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
  },
];

function getAmenityChipStyle(name: string): {
  idle: string;
  active: string;
  icon: ReactNode;
} {
  const lower = name.toLowerCase();
  if (lower.includes('cctv') || lower.includes('security')) {
    return {
      idle: 'border-[#EAE7F2] bg-white text-[#334155] hover:border-[#FECDD3] hover:bg-[#FFF1F2]',
      active: 'border-[#F43F5E] bg-[#FFF1F2] text-[#BE123C] shadow-xs',
      icon: <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    };
  }
  if (lower.includes('geyser') || lower.includes('hot')) {
    return {
      idle: 'border-[#EAE7F2] bg-white text-[#334155] hover:border-[#FDE68A] hover:bg-[#FFFBEB]',
      active: 'border-[#F59E0B] bg-[#FFFBEB] text-[#B45309] shadow-xs',
      icon: <Flame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    };
  }
  if (lower.includes('power') || lower.includes('backup')) {
    return {
      idle: 'border-[#EAE7F2] bg-white text-[#334155] hover:border-[#FDE68A] hover:bg-[#FFFBEB]',
      active: 'border-[#F59E0B] bg-[#FFFBEB] text-[#B45309] shadow-xs',
      icon: <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    };
  }
  if (lower.includes('laundry') || lower.includes('wash')) {
    return {
      idle: 'border-[#EAE7F2] bg-white text-[#334155] hover:border-[#BAE6FD] hover:bg-[#F0F9FF]',
      active: 'border-[#0EA5E9] bg-[#F0F9FF] text-[#0369A1] shadow-xs',
      icon: <Shirt className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    };
  }
  if (lower.includes('wifi') || lower.includes('wi-fi')) {
    return {
      idle: 'border-[#EAE7F2] bg-white text-[#334155] hover:border-[#BAE6FD] hover:bg-[#F0F9FF]',
      active: 'border-[#0EA5E9] bg-[#F0F9FF] text-[#0369A1] shadow-xs',
      icon: <Wifi className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    };
  }
  if (lower.includes('meal') || lower.includes('food')) {
    return {
      idle: 'border-[#EAE7F2] bg-white text-[#334155] hover:border-[#A7F3D0] hover:bg-[#ECFDF5]',
      active: 'border-[#10B981] bg-[#ECFDF5] text-[#047857] shadow-xs',
      icon: <Utensils className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    };
  }
  if (lower.includes('parking')) {
    return {
      idle: 'border-[#EAE7F2] bg-white text-[#334155] hover:border-[#C7D2FE] hover:bg-[#EEF2FF]',
      active: 'border-[#6366F1] bg-[#EEF2FF] text-[#3730A3] shadow-xs',
      icon: <Car className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    };
  }
  if (lower.includes('study') || lower.includes('desk')) {
    return {
      idle: 'border-[#EAE7F2] bg-white text-[#334155] hover:border-[#DDD6FE] hover:bg-[#F5F3FF]',
      active: 'border-[#7C3AED] bg-[#F5F3FF] text-[#6D28D9] shadow-xs',
      icon: <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
    };
  }
  return {
    idle: 'border-[#EAE7F2] bg-white text-[#334155] hover:border-[#C4B5FD] hover:bg-[#FAF8FF]',
    active: 'border-[#5B3FF6] bg-[#EFEBFD] text-[#5B3FF6] shadow-xs',
    icon: <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
  };
}

export function SearchFiltersPanel({
  value,
  onChange,
  onClearAll,
  locations,
  institutions,
  amenities,
  amenitiesError = false,
  priceSamples = [],
  mode = 'live',
  hideHeader = false,
  className,
}: SearchFiltersPanelProps) {
  const idPrefix = useId();
  const [queryText, setQueryText] = useState(value.location_query ?? '');
  const [prevPropQuery, setPrevPropQuery] = useState(value.location_query ?? '');
  const [minInput, setMinInput] = useState(
    value.min_rent !== null && value.min_rent !== undefined ? String(value.min_rent) : '',
  );
  const [maxInput, setMaxInput] = useState(
    value.max_rent !== null && value.max_rent !== undefined ? String(value.max_rent) : '',
  );
  const [prevPropMinRent, setPrevPropMinRent] = useState<number | null>(value.min_rent ?? null);
  const [prevPropMaxRent, setPrevPropMaxRent] = useState<number | null>(value.max_rent ?? null);

  if ((value.location_query ?? '') !== prevPropQuery) {
    setPrevPropQuery(value.location_query ?? '');
    setQueryText(value.location_query ?? '');
  }
  if ((value.max_rent ?? null) !== prevPropMaxRent) {
    setPrevPropMaxRent(value.max_rent ?? null);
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
      {!hideHeader && (
        <div className="flex items-center justify-between border-b border-[#EFEBF7] pb-3.5">
          <h2 className="flex items-center gap-2 font-sans! text-base! font-bold! text-[#231E5C]">
            <SlidersHorizontal className="h-4 w-4 text-[#5B3FF6]" aria-hidden="true" />
            <span>Filters</span>
          </h2>
          <Button
            type="button"
            variant="ghost"
            onClick={onClearAll}
            className="h-8 rounded-full px-2.5 text-xs font-semibold text-[#5B3FF6] hover:bg-[#EFEBFD]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Clear all
          </Button>
        </div>
      )}

      {/* Quick Toggles */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div
          className={cn(
            'rounded-2xl border p-3.5 transition-colors',
            value.verified_only
              ? 'border-[#A7F3D0] bg-[#ECFDF5]/70'
              : 'border-[#EAE7F2] bg-[#FAF9FE]',
          )}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#047857]">
                <BadgeCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Verification</span>
              </div>
              <Switch
                label="Verified stays only"
                checked={Boolean(value.verified_only)}
                onCheckedChange={(checked) =>
                  onChange({ ...value, verified_only: checked, page: 1 })
                }
              />
            </div>
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-[#64748B]">
            The Verified badge is not an in-person inspection.
          </p>
        </div>

        <div
          className={cn(
            'rounded-2xl border p-3.5 transition-colors',
            value.available_only
              ? 'border-[#BAE6FD] bg-[#F0F9FF]/80'
              : 'border-[#EAE7F2] bg-[#FAF9FE]',
          )}
        >
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#0369A1]">
            <BedDouble className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Availability</span>
          </div>
          <Switch
            label="Available beds only"
            checked={Boolean(value.available_only)}
            onCheckedChange={(checked) => onChange({ ...value, available_only: checked, page: 1 })}
          />
          <p className="mt-1.5 text-[11px] leading-snug text-[#64748B]">
            Hide listings that are currently full.
          </p>
        </div>
      </div>

      {/* Location & Campus */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor={`${idPrefix}-location`}
            className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.07em] text-[#64748B]"
          >
            <MapPin className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
            <span>Area / Location</span>
          </label>
          <div className="relative">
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
              className="h-10 w-full appearance-none rounded-xl border border-[#E6E2F2] bg-white pr-9 pl-3 text-sm font-medium text-[#231E5C] transition hover:border-[#C4B5FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
            >
              <option value="">All locations</option>
              {selectableLocations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              aria-hidden="true"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-institution`}
            className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.07em] text-[#64748B]"
          >
            <GraduationCap className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
            <span>Near campus</span>
          </label>
          <div className="relative">
            <select
              id={`${idPrefix}-institution`}
              value={value.institution_id ?? ''}
              onChange={(e) => {
                const nextInst = e.target.value || null;
                onChange({
                  ...value,
                  institution_id: nextInst,
                  sort:
                    !nextInst && value.sort === 'distance'
                      ? 'relevance'
                      : (value.sort ?? 'relevance'),
                  page: 1,
                });
              }}
              className="h-10 w-full appearance-none rounded-xl border border-[#E6E2F2] bg-white pr-9 pl-3 text-sm font-medium text-[#231E5C] transition hover:border-[#C4B5FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
            >
              <option value="">Any campus</option>
              {sortedInstitutions.map((inst) => (
                <option key={inst.id} value={inst.id}>
                  {inst.name}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              aria-hidden="true"
            />
          </div>
        </div>
      </div>

      <div>
        <label
          htmlFor={`${idPrefix}-query`}
          className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.07em] text-[#64748B]"
        >
          <Search className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
          <span>Search by area name</span>
        </label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#94A3B8]"
              aria-hidden="true"
            />
            <input
              id={`${idPrefix}-query`}
              type="text"
              value={queryText}
              maxLength={120}
              placeholder="e.g. Tadong, Deorali, Majitar"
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
              className="h-10 w-full rounded-xl border border-[#E6E2F2] bg-white pr-3 pl-9 text-sm text-[#231E5C] transition placeholder:text-[#94A3B8] hover:border-[#C4B5FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
            />
          </div>
          {mode === 'live' && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => commitLocationQuery(queryText)}
              className="h-10 shrink-0 rounded-xl border-[#E6E2F2] bg-[#FAF9FE] px-3 text-xs font-semibold text-[#5B3FF6] hover:bg-[#EFEBFD]"
            >
              Go
            </Button>
          )}
        </div>
      </div>

      {/* Monthly Rent Budget Histogram */}
      <PriceRangeHistogram
        minRent={value.min_rent ?? null}
        maxRent={value.max_rent ?? null}
        minInput={minInput}
        maxInput={maxInput}
        priceSamples={priceSamples}
        onMinInputChange={setMinInput}
        onMaxInputChange={setMaxInput}
        onCommitRange={commitRent}
        mode={mode}
        rentError={rentError}
      />

      {/* Gender policy */}
      <fieldset className="border-t border-[#EFEBF7] pt-4">
        <legend className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.07em] text-[#64748B]">
          <Users className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
          <span>Gender policy</span>
        </legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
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
                  'inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                  active
                    ? opt.activeClass
                    : cn('border-[#E6E2F2] bg-white text-[#231E5C]', opt.hoverClass),
                )}
              >
                {opt.icon && (
                  <span className={active ? 'text-white' : opt.iconTone}>{opt.icon}</span>
                )}
                {opt.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* Room sharing */}
      <fieldset className="border-t border-[#EFEBF7] pt-4">
        <legend className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.07em] text-[#64748B]">
          <BedDouble className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
          <span>Room sharing</span>
        </legend>
        <div className="grid grid-cols-6 gap-2 sm:grid-cols-5">
          {SHARING_OPTIONS.map((opt, idx) => {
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
                  'inline-flex h-14 flex-col items-center justify-center gap-1 rounded-xl border px-2 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:col-span-1',
                  idx < 3 ? 'col-span-2' : 'col-span-3',
                  active
                    ? 'border-[#5B3FF6] bg-[#5B3FF6] text-white shadow-[0_6px_14px_-8px_rgba(91,63,246,0.65)]'
                    : 'border-[#E6E2F2] bg-white text-[#231E5C] hover:border-[#C4B5FD] hover:bg-[#FAF8FF]',
                )}
              >
                <span className={active ? 'text-white' : 'text-[#5B3FF6]'}>{opt.icon}</span>
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* Amenities */}
      <fieldset className="border-t border-[#EFEBF7] pt-4">
        <legend className="mb-2.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.07em] text-[#64748B]">
          <ListChecks className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
          <span>Amenities (must include all)</span>
        </legend>
        {amenitiesError ? (
          <p role="alert" className="text-xs text-error-text">
            Unable to load amenities.
          </p>
        ) : amenities.length === 0 ? (
          <p className="text-xs text-[#64748B]">No active amenities available.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {amenities.map((amenity) => {
              const checked = selectedAmenities.has(amenity.id);
              const style = getAmenityChipStyle(amenity.name);
              return (
                <button
                  key={amenity.id}
                  type="button"
                  aria-pressed={checked}
                  onClick={() => toggleAmenity(amenity.id)}
                  className={cn(
                    'inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                    checked ? style.active : style.idle,
                  )}
                >
                  {checked ? (
                    <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    style.icon
                  )}
                  <span>{amenity.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </fieldset>
    </div>
  );
}
