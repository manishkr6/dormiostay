import type { ReactNode } from 'react';
import {
  ArrowUpDown,
  BadgeCheck,
  ChevronDown,
  LayoutGrid,
  List,
  Map as MapIcon,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import type { GenderPolicy } from '../../lib/properties-api';
import type {
  PropertySearchSort,
  PublicPropertySearchParams,
} from '../../lib/public-discovery-api';
import { cn } from '../../lib/utils';

const FOCUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] focus-visible:ring-offset-2';
const PILL = cn(
  'inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] font-semibold transition-all duration-150 sm:px-3.5 sm:text-sm pointer-coarse:h-11',
  FOCUS,
);
const PILL_ON =
  'border-[#1E1B4B] bg-[#1E1B4B] text-white shadow-[0_6px_14px_-8px_rgba(30,27,75,0.65)]';
const PILL_OFF =
  'border-[#E6E2F2] bg-white text-[#1E1B4B] hover:border-[#C4B5FD] hover:bg-[#FAF8FF]';

const STAY_TYPES: GenderPolicy[] = ['girls', 'boys', 'coed'];

const GENDER_FILTER_META: Record<
  GenderPolicy,
  { label: string; iconTone: string; activeTone: string; hoverTone: string; icon: ReactNode }
> = {
  girls: {
    label: 'Girls',
    iconTone: 'text-[#EC4899]',
    activeTone:
      'border-[#DB2777] bg-[#DB2777] text-white shadow-[0_6px_14px_-8px_rgba(219,39,119,0.65)]',
    hoverTone: 'hover:border-[#F9A8D4] hover:bg-[#FDF2F8]',
    icon: <UserRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
  },
  boys: {
    label: 'Boys',
    iconTone: 'text-[#2563EB]',
    activeTone:
      'border-[#1D4ED8] bg-[#1D4ED8] text-white shadow-[0_6px_14px_-8px_rgba(29,78,216,0.65)]',
    hoverTone: 'hover:border-[#93C5FD] hover:bg-[#EFF6FF]',
    icon: <UserRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
  },
  coed: {
    label: 'Co-ed',
    iconTone: 'text-[#7C3AED]',
    activeTone:
      'border-[#5B3FF6] bg-[#5B3FF6] text-white shadow-[0_6px_14px_-8px_rgba(91,63,246,0.65)]',
    hoverTone: 'hover:border-[#C4B5FD] hover:bg-[#F5F3FF]',
    icon: <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
  },
};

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
    <div className="flex flex-col gap-3 rounded-2xl border border-[#EAE7F2] bg-white/95 p-2.5 shadow-[0_2px_14px_-6px_rgba(35,30,92,0.08)] backdrop-blur-sm sm:p-3 xl:flex-row xl:items-center xl:justify-between">
      <div className="relative min-w-0">
        <div
          role="group"
          aria-label="Quick filters"
          className="flex snap-x snap-mandatory items-center gap-1.5 overflow-x-auto py-0.5 pr-6 [scrollbar-width:none] sm:flex-wrap sm:gap-2 sm:overflow-visible sm:pr-0 [&::-webkit-scrollbar]:hidden"
        >
          <button
            type="button"
            aria-pressed={all}
            onClick={() => apply({ gender_policy: null, verified_only: false })}
            className={cn(PILL, all ? PILL_ON : PILL_OFF)}
          >
            <LayoutGrid
              className={cn('h-3.5 w-3.5 shrink-0', all ? 'text-[#C4B5FD]' : 'text-[#64748B]')}
              aria-hidden="true"
            />
            All
          </button>
          {STAY_TYPES.map((policy) => {
            const meta = GENDER_FILTER_META[policy];
            const on = filters.gender_policy === policy;
            return (
              <button
                key={policy}
                type="button"
                aria-pressed={on}
                onClick={() => apply({ gender_policy: on ? null : policy })}
                className={cn(
                  PILL,
                  on
                    ? meta.activeTone
                    : cn('border-[#E6E2F2] bg-white text-[#1E1B4B]', meta.hoverTone),
                )}
              >
                <span className={cn('flex items-center', on ? 'text-white' : meta.iconTone)}>
                  {meta.icon}
                </span>
                {meta.label}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={Boolean(filters.verified_only)}
            onClick={() => apply({ verified_only: !filters.verified_only })}
            className={cn(
              PILL,
              filters.verified_only
                ? 'border-[#047857] bg-[#047857] text-white shadow-[0_6px_14px_-8px_rgba(4,120,87,0.65)]'
                : 'border-[#E6E2F2] bg-white text-[#1E1B4B] hover:border-[#6EE7B7] hover:bg-[#ECFDF5]',
            )}
          >
            <BadgeCheck
              className={cn(
                'h-4 w-4 shrink-0',
                filters.verified_only ? 'text-white' : 'text-[#10B981]',
              )}
              aria-hidden="true"
            />
            Verified
          </button>
          {mapAreaLabel && (
            <button
              type="button"
              onClick={onRemoveMapArea}
              className={cn(
                PILL,
                'border-[#C4B5FD] bg-[#F4F1FD] text-[#4C28D4] hover:bg-[#EAE4FD]',
              )}
            >
              {mapAreaLabel}
              <span className="sr-only"> (remove filter)</span>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-white/95 to-transparent sm:hidden"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 xl:shrink-0 xl:justify-end">
        <div
          role="group"
          aria-label="Results view"
          className="hidden items-center rounded-full border border-[#E6E2F2] bg-[#F7F6FB] p-1 lg:inline-flex"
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
                'inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition-all duration-150',
                FOCUS,
                view === value
                  ? 'bg-[#1E1B4B] text-white shadow-xs'
                  : 'text-[#475569] hover:bg-white hover:text-[#1E1B4B]',
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 items-center justify-between gap-2 lg:flex-initial lg:justify-end">
          {filterControl}
          <div className="relative min-w-0 flex-1 sm:flex-initial">
            <label htmlFor="search-sort-select" className="sr-only">
              Sort by
            </label>
            <ArrowUpDown
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#5B3FF6]"
              aria-hidden="true"
            />
            <select
              id="search-sort-select"
              value={filters.sort}
              onChange={(event) => apply({ sort: event.target.value as PropertySearchSort })}
              className={cn(
                PILL,
                PILL_OFF,
                'w-full appearance-none truncate pl-9 pr-9 sm:max-w-[13.5rem] sm:pl-9 sm:pr-9',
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
    </div>
  );
}
