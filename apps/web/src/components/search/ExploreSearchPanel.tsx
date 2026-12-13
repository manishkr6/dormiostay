import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Building2, MapPin, Search, X } from 'lucide-react';
import type { PublicInstitution, PublicLocation } from '../../lib/master-data-api';
import type { PublicPropertySearchParams } from '../../lib/public-discovery-api';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';

export interface ExploreSearchPanelProps {
  params: PublicPropertySearchParams;
  locations: PublicLocation[];
  institutions: PublicInstitution[];
  onApply: (next: PublicPropertySearchParams) => void;
  className?: string;
}

type SuggestionItem =
  | { kind: 'location'; id: string; label: string; subtitle: string }
  | { kind: 'institution'; id: string; label: string; subtitle: string };

function deriveDisplayText(
  params: PublicPropertySearchParams,
  locations: PublicLocation[],
  institutions: PublicInstitution[],
): string {
  if (params.location_query) return params.location_query;
  if (params.institution_id) {
    const inst = institutions.find((item) => item.id === params.institution_id);
    if (inst) return inst.name;
  }
  if (params.location_id) {
    const loc = locations.find((item) => item.id === params.location_id);
    if (loc) return loc.name;
  }
  return '';
}

export function ExploreSearchPanel({
  params,
  locations,
  institutions,
  onApply,
  className,
}: ExploreSearchPanelProps) {
  const inputId = useId();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const syncedText = useMemo(
    () => deriveDisplayText(params, locations, institutions),
    [params, locations, institutions],
  );
  const [draft, setDraft] = useState<{ synced: string; value: string } | null>(null);
  const query = draft && draft.synced === syncedText ? draft.value : syncedText;
  const setQuery = (nextValue: string) => setDraft({ synced: syncedText, value: nextValue });
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [open]);

  const suggestions = useMemo<SuggestionItem[]>(() => {
    const needle = query.trim().toLowerCase();
    const locItems: SuggestionItem[] = locations
      .filter((loc) => loc.type === 'city' || loc.type === 'neighbourhood')
      .filter((loc) => !needle || loc.name.toLowerCase().includes(needle))
      .slice(0, 5)
      .map((loc) => ({
        kind: 'location',
        id: loc.id,
        label: loc.name,
        subtitle: loc.type === 'city' ? 'City' : 'Area in Sikkim',
      }));

    const instItems: SuggestionItem[] = institutions
      .filter(
        (inst) =>
          !needle ||
          inst.name.toLowerCase().includes(needle) ||
          inst.aliases.some((alias) => alias.toLowerCase().includes(needle)),
      )
      .slice(0, 5)
      .map((inst) => ({
        kind: 'institution',
        id: inst.id,
        label: inst.name,
        subtitle: inst.aliases[0] ? `Campus (${inst.aliases[0]})` : 'Campus / Institution',
      }));

    return [...locItems, ...instItems].slice(0, 8);
  }, [query, locations, institutions]);

  const handleSelectSuggestion = (item: SuggestionItem) => {
    setQuery(item.label);
    setOpen(false);
    setActiveIndex(-1);
    if (item.kind === 'location') {
      onApply({
        ...params,
        location_id: item.id,
        location_query: null,
        page: 1,
      });
    } else {
      onApply({
        ...params,
        institution_id: item.id,
        location_query: null,
        page: 1,
      });
    }
  };

  const handleClear = () => {
    setQuery('');
    setOpen(false);
    setActiveIndex(-1);
    onApply({
      ...params,
      location_query: null,
      location_id: null,
      institution_id: null,
      sort: params.sort === 'distance' ? 'relevance' : (params.sort ?? 'relevance'),
      page: 1,
    });
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (open && activeIndex >= 0 && suggestions[activeIndex]) {
      handleSelectSuggestion(suggestions[activeIndex]);
      return;
    }
    const cleaned = query.trim().replace(/\s+/g, ' ');
    setOpen(false);
    setActiveIndex(-1);
    if (!cleaned) {
      handleClear();
      return;
    }
    // If the text matches a selected location/institution display name without modification, keep that structured ID
    if (
      params.location_id &&
      locations.some(
        (loc) => loc.id === params.location_id && loc.name.toLowerCase() === cleaned.toLowerCase(),
      )
    ) {
      onApply({ ...params, location_query: null, page: 1 });
      return;
    }
    if (
      params.institution_id &&
      institutions.some(
        (inst) =>
          inst.id === params.institution_id && inst.name.toLowerCase() === cleaned.toLowerCase(),
      )
    ) {
      onApply({ ...params, location_query: null, page: 1 });
      return;
    }
    onApply({
      ...params,
      location_query: cleaned,
      page: 1,
    });
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      setOpen(true);
      setActiveIndex(0);
      return;
    }
    if (!open || suggestions.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (event.key === 'Escape') {
      setOpen(false);
      setActiveIndex(-1);
    }
  };

  return (
    <div ref={containerRef} className={cn('relative z-30 mx-auto w-full max-w-[820px]', className)}>
      <form
        onSubmit={handleSubmit}
        role="search"
        aria-label="Search student stays"
        className="flex flex-col gap-2 rounded-2xl border border-[#E5DEFF] bg-white p-2 shadow-[0_20px_50px_rgba(24,19,58,0.16)] sm:flex-row sm:items-center sm:gap-2 sm:rounded-full sm:p-2 sm:pl-5"
      >
        <div className="relative flex min-w-0 flex-1 items-center gap-3 px-2 sm:px-0">
          <Search className="h-5 w-5 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
          <label htmlFor={inputId} className="sr-only">
            Search by area or institution
          </label>
          <input
            id={inputId}
            type="text"
            role="combobox"
            aria-expanded={open && suggestions.length > 0}
            aria-controls={listboxId}
            aria-activedescendant={
              open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
            }
            aria-autocomplete="list"
            value={query}
            maxLength={120}
            placeholder="Search by area or institution..."
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
              setActiveIndex(-1);
            }}
            onKeyDown={handleKeyDown}
            className="h-11 w-full min-w-0 bg-transparent text-sm font-medium text-[#18133A] placeholder:text-[#6E6A88] focus:outline-none sm:text-[15px]"
          />
          {query && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear search"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#6E6A88] transition-colors hover:bg-[#F3EEFF] hover:text-[#18133A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <Button
          type="submit"
          className="h-11 w-full shrink-0 rounded-xl bg-gradient-to-r from-[#5B35EB] to-[#6D4AFF] px-6 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(91,53,235,0.28)] transition-all hover:from-[#4C28D4] hover:to-[#5B35EB] sm:w-auto sm:rounded-full"
        >
          Search Stays
        </Button>
      </form>

      {open && suggestions.length > 0 && (
        <ul
          id={listboxId}
          role="listbox"
          aria-label="Suggested locations and institutions"
          className="absolute left-0 right-0 top-[calc(100%+8px)] z-40 max-h-72 overflow-y-auto rounded-2xl border border-[#E5DEFF] bg-white p-2 shadow-[0_20px_50px_rgba(24,19,58,0.16)]"
        >
          {suggestions.map((item, idx) => {
            const isActive = idx === activeIndex;
            const Icon = item.kind === 'location' ? MapPin : Building2;
            return (
              <li
                key={`${item.kind}-${item.id}`}
                id={`${listboxId}-opt-${idx}`}
                role="option"
                aria-selected={isActive}
              >
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleSelectSuggestion(item)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors',
                    isActive ? 'bg-[#F3EEFF] text-[#18133A]' : 'text-[#18133A] hover:bg-[#FAF7FF]',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F3EEFF] text-[#6D4AFF]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-[#18133A]">
                        {item.label}
                      </span>
                      <span className="block truncate text-xs text-[#6E6A88]">{item.subtitle}</span>
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full border border-[#E5DEFF] bg-[#FAF7FF] px-2.5 py-0.5 text-[11px] font-medium text-[#5B35EB]">
                    {item.kind === 'location' ? 'Area' : 'Campus'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
