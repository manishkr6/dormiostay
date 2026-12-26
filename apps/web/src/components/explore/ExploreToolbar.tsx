import type { ReactNode } from 'react';
import { ArrowUpDown, BadgeCheck, ChevronDown, List, Map as MapIcon, X } from 'lucide-react';
import type { GenderPolicy } from '../../lib/properties-api';
import type {
  PropertySearchSort,
  PublicPropertySearchParams,
} from '../../lib/public-discovery-api';
import { cn } from '../../lib/utils';

const FOCUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2';
const PILL = cn(
  'inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors pointer-coarse:h-11',
  FOCUS,
);
const PILL_ON = 'border-[#1E1B4B] bg-[#1E1B4B] text-white';
const PILL_OFF = 'border-[#E6E2F2] bg-white text-[#1E1B4B] hover:border-[#C4B5FD]';

const STAY_TYPES: { label: string; policy: GenderPolicy }[] = [
  { label: 'Girls', policy: 'girls' },
  { label: 'Boys', policy: 'boys' },
  { label: 'Co-ed', policy: 'coed' },
];

export type ExploreView = 'list' | 'split';

export interface ExploreToolbarProps {
  filters: PublicPropertySearchParams;
  onChange: (next: PublicPropertySearchParams) => void;
  /** The searched map area's chip, when there is one. */
  mapAreaLabel: string | null;
  onRemoveMapArea: () => void;
  view: ExploreView;
  onViewChange: (view: ExploreView) => void;
  /** The Filters button with its drawer. */
  filterControl: ReactNode;
}

export function ExploreToolbar({
  filters,
  onChange,
  mapAreaLabel,
  onRemoveMapArea,
  view,
  onViewChange,
  filterControl,
}: ExploreToolbarProps) {
  const apply = (next: PublicPropertySearchParams) => onChange({ ...filters, ...next, page: 1 });
  const all = !filters.gender_policy && !filters.verified_only;
  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div
        role="group"
        aria-label="Quick filters"
        className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
      >
        <button
          type="button"
          aria-pressed={all}
          onClick={() => apply({ gender_policy: null, verified_only: false })}
          className={cn(PILL, all ? PILL_ON : PILL_OFF)}
        >
          All
        </button>
        {STAY_TYPES.map(({ label, policy }) => {
          const on = filters.gender_policy === policy;
          return (
            <button
              key={policy}
              type="button"
              aria-pressed={on}
              onClick={() => apply({ gender_policy: on ? null : policy })}
              className={cn(PILL, on ? PILL_ON : PILL_OFF)}
            >
              {label}
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={Boolean(filters.verified_only)}
          onClick={() => apply({ verified_only: !filters.verified_only })}
          className={cn(PILL, filters.verified_only ? PILL_ON : PILL_OFF)}
        >
          <BadgeCheck
            className={cn('h-4 w-4', filters.verified_only ? 'text-white' : 'text-[#16865B]')}
            aria-hidden="true"
          />
          Verified
        </button>
        {mapAreaLabel && (
          <button
            type="button"
            onClick={onRemoveMapArea}
            className={cn(PILL, 'border-[#C4B5FD] bg-[#F4F1FD] text-[#4C28D4] hover:bg-[#EAE4FD]')}
          >
            {mapAreaLabel}
            <span className="sr-only"> (remove filter)</span>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
        <div
          role="group"
          aria-label="Results view"
          className="hidden items-center rounded-full border border-[#E6E2F2] bg-white p-1 lg:inline-flex"
        >
          {(
            [
              ['list', 'List', List],
              ['split', 'List and map', MapIcon],
            ] as const
          ).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => onViewChange(value)}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-colors',
                FOCUS,
                view === value ? 'bg-[#1E1B4B] text-white' : 'text-[#1E1B4B] hover:bg-[#F4F1FD]',
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        {filterControl}
        <div className="relative min-w-0">
          <label htmlFor="search-sort-select" className="sr-only">
            Sort by
          </label>
          <ArrowUpDown
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#6D4AFF]"
            aria-hidden="true"
          />
          <select
            id="search-sort-select"
            value={filters.sort}
            onChange={(event) => apply({ sort: event.target.value as PropertySearchSort })}
            className={cn(
              PILL,
              PILL_OFF,
              'w-full max-w-[13.5rem] appearance-none truncate pr-9 pl-9',
            )}
          >
            <option value="relevance">Most Relevant</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="recent">Recently Updated</option>
            <option value="distance" disabled={!filters.institution_id}>
              {filters.institution_id
                ? 'Distance (Nearest to Campus)'
                : 'Distance (Select Campus First)'}
            </option>
          </select>
          <ChevronDown
            className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-[#5B5578]"
            aria-hidden="true"
          />
        </div>
      </div>
    </div>
  );
}
