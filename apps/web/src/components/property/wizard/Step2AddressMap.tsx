import { Suspense, lazy, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { AlertTriangle, Loader2, MapPin, Search, ShieldCheck } from 'lucide-react';
import { Input } from '../../ui/input';
import { Select } from '../../ui/select';
import { Switch } from '../../ui/switch';
import { Skeleton } from '../../ui/skeleton';
import {
  assessSupportedArea,
  autocompleteGeo,
  formatGeoFallbackMessage,
  type GeoSuggestion,
} from '../../../lib/geo-api';
import type { PublicLocation } from '../../../lib/master-data-api';
import { cn } from '../../../lib/utils';

const LazyPropertyLocationMap = lazy(() =>
  import('./PropertyLocationMap').then((m) => ({ default: m.PropertyLocationMap })),
);

export interface Step2LocationValues {
  location_id: string;
  private_full_address: string;
  public_address_text: string;
  landmark: string;
  latitude: string;
  longitude: string;
  show_exact_location: boolean;
}

export interface Step2AddressMapProps {
  accountScope: string;
  values: Step2LocationValues;
  onChange: (next: Step2LocationValues) => void;
  errors: Partial<Record<keyof Step2LocationValues, string>>;
  locations: PublicLocation[];
  locationsLoading: boolean;
  locationsError: string | null;
  onRetryLocations: () => void;
  disabled?: boolean;
}

function matchCatalogLocation(
  suggestion: GeoSuggestion,
  locations: PublicLocation[],
): PublicLocation | null {
  const candidates = [suggestion.suburb, suggestion.city]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map((v) => v.trim().toLowerCase());
  if (candidates.length === 0) return null;

  for (const cand of candidates) {
    const found = locations.find(
      (loc) =>
        loc.name.trim().toLowerCase() === cand ||
        loc.aliases.some((alias) => alias.trim().toLowerCase() === cand),
    );
    if (found) return found;
  }
  return null;
}

export function Step2AddressMap({
  accountScope,
  values,
  onChange,
  errors,
  locations,
  locationsLoading,
  locationsError,
  onRetryLocations,
  disabled = false,
}: Step2AddressMapProps) {
  const listboxId = useId();
  const [searchQuery, setSearchQuery] = useState('');
  const [requestedQuery, setRequestedQuery] = useState('');
  const [suggestions, setSuggestions] = useState<GeoSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [selectedSuggestion, setSelectedSuggestion] = useState<GeoSuggestion | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    const trimmed = requestedQuery.trim();
    if (trimmed.replace(/\s/g, '').length < 3) {
      abortRef.current?.abort();
      return;
    }

    const timer = window.setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++requestSeqRef.current;

      setSearching(true);
      setSearchError(null);

      void autocompleteGeo(trimmed, accountScope, controller.signal)
        .then((res) => {
          if (controller.signal.aborted || seq !== requestSeqRef.current) return;
          setSuggestions(res.suggestions);
          setDropdownOpen(true);
          setActiveIndex(res.suggestions.length > 0 ? 0 : -1);
          setSearching(false);
        })
        .catch((err) => {
          if (controller.signal.aborted || seq !== requestSeqRef.current) return;
          setSuggestions([]);
          setDropdownOpen(false);
          setActiveIndex(-1);
          setSearchError(formatGeoFallbackMessage(err));
          setSearching(false);
        });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [requestedQuery, accountScope]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  function applySuggestion(suggestion: GeoSuggestion) {
    setSelectedSuggestion(suggestion);
    setSearchQuery(suggestion.formatted);
    setRequestedQuery('');
    setDropdownOpen(false);
    setActiveIndex(-1);

    const matchedLoc = matchCatalogLocation(suggestion, locations);
    const publicFallback =
      [suggestion.suburb, suggestion.city].filter(Boolean).join(', ') || values.public_address_text;

    onChange({
      ...values,
      location_id: matchedLoc?.id ?? values.location_id,
      private_full_address: suggestion.formatted,
      public_address_text:
        publicFallback !== suggestion.formatted ? publicFallback : values.public_address_text,
      latitude: String(suggestion.lat),
      longitude: String(suggestion.lon),
    });
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!dropdownOpen || suggestions.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (event.key === 'Enter' && activeIndex >= 0 && suggestions[activeIndex]) {
      event.preventDefault();
      applySuggestion(suggestions[activeIndex]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setDropdownOpen(false);
    }
  }

  const parsedLat = values.latitude.trim() === '' ? null : Number(values.latitude);
  const parsedLon = values.longitude.trim() === '' ? null : Number(values.longitude);
  const mapLat =
    parsedLat !== null && Number.isFinite(parsedLat) && parsedLat >= -90 && parsedLat <= 90
      ? parsedLat
      : 27.3314;
  const mapLon =
    parsedLon !== null && Number.isFinite(parsedLon) && parsedLon >= -180 && parsedLon <= 180
      ? parsedLon
      : 88.6138;

  const selectedLocation = locations.find((l) => l.id === values.location_id) ?? null;
  const areaAssessment = assessSupportedArea({
    latitude: parsedLat,
    longitude: parsedLon,
    selectedLocation,
    activeLocations: values.location_id && !selectedLocation ? [] : locations,
    selectedSuggestion,
  });

  const selectableLocations = locations.filter(
    (loc) => loc.type === 'neighbourhood' || loc.type === 'city',
  );
  const locationOptions = selectableLocations.length > 0 ? selectableLocations : locations;

  return (
    <div className="space-y-6">
      {/* Address autocomplete combobox */}
      <div className="relative space-y-1.5">
        <label htmlFor="wizard-geo-search" className="block text-sm font-medium text-[#171923]">
          Search building address
        </label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
            aria-hidden="true"
          />
          <input
            id="wizard-geo-search"
            type="search"
            maxLength={200}
            role="combobox"
            aria-expanded={dropdownOpen}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={
              dropdownOpen && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
            }
            disabled={disabled}
            value={searchQuery}
            placeholder="Type at least 3 characters (e.g., Tadong, Gangtok)"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              const next = e.target.value;
              setSearchQuery(next);
              setRequestedQuery(next);
              setSelectedSuggestion(null);
              setSuggestions([]);
              setSearching(false);
              setSearchError(null);
              setDropdownOpen(false);
              setActiveIndex(-1);
            }}
            onKeyDown={handleSearchKeyDown}
            className="control pl-10 pr-10 [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
          />
          {searching ? (
            <Loader2
              className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#6D4AFF]"
              aria-hidden="true"
            />
          ) : null}
        </div>
        <p className="text-xs text-[#64748B]">
          Powered by Geoapify. If search is unavailable, enter your address and coordinates manually
          below.
        </p>

        {searchError ? (
          <p
            role="status"
            className="rounded-xl border border-[#F59E0B]/40 bg-[#FEF3C7] px-3.5 py-2.5 text-xs font-medium text-[#92400E]"
          >
            {searchError}
          </p>
        ) : null}

        {dropdownOpen ? (
          <ul
            id={listboxId}
            role="listbox"
            aria-label="Address suggestions"
            className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-[12px] border border-[#E5E2DA] bg-white p-1.5 shadow-[0_8px_30px_rgba(23,25,35,0.14)]"
          >
            {suggestions.length === 0 ? (
              <li className="px-3 py-2.5 text-xs text-[#64748B]">
                No matching addresses found. Continue entering your address manually below.
              </li>
            ) : (
              suggestions.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <li
                    key={item.place_id ?? `${item.lat}-${item.lon}-${idx}`}
                    id={`${listboxId}-opt-${idx}`}
                    role="option"
                    aria-selected={isActive}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applySuggestion(item);
                    }}
                    className={cn(
                      'flex min-h-[44px] cursor-pointer items-start gap-2.5 rounded-lg px-3 py-2 text-sm',
                      isActive
                        ? 'bg-[#F3F0FF] text-[#312E81]'
                        : 'text-[#171923] hover:bg-[#FAF9F6]',
                    )}
                  >
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{item.formatted}</span>
                      {item.attribution ? (
                        <span className="block text-[11px] text-[#64748B]">{item.attribution}</span>
                      ) : null}
                    </span>
                  </li>
                );
              })
            )}
          </ul>
        ) : null}
      </div>

      {/* Supported-area contextual warning */}
      {areaAssessment.status === 'outside' && areaAssessment.message ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start gap-3 rounded-[12px] border border-[#F59E0B]/50 bg-[#FEF3C7] px-4 py-3 text-sm text-[#92400E]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-semibold">Pin is outside our active supported area</p>
            <p className="text-xs leading-relaxed">{areaAssessment.message}</p>
          </div>
        </div>
      ) : null}

      {areaAssessment.status === 'unverified_boundary' &&
      parsedLat !== null &&
      parsedLon !== null ? (
        <p role="status">
          Coverage could not be verified for this pin. You can still save your draft.
        </p>
      ) : null}

      {/* Lazy-loaded MapLibre map with manual-pin fallback */}
      <Suspense
        fallback={<Skeleton label="Loading map preview" className="h-64 w-full rounded-2xl" />}
      >
        <LazyPropertyLocationMap
          latitude={mapLat}
          longitude={mapLon}
          disabled={disabled}
          onPinChange={(lat, lon) => {
            setSelectedSuggestion(null);
            onChange({
              ...values,
              latitude: String(lat),
              longitude: String(lon),
            });
          }}
        />
      </Suspense>

      {/* Supported location catalog & manual coordinates */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          {locationsLoading ? (
            <Skeleton label="Loading supported locations" className="h-12 w-full rounded-xl" />
          ) : locationsError ? (
            <div className="space-y-2 rounded-xl border border-[#DC2626]/30 bg-[#FEE2E2] p-3 text-xs text-[#B91C1C]">
              <p>{locationsError}</p>
              <button
                type="button"
                onClick={onRetryLocations}
                className="font-semibold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
              >
                Retry loading locations
              </button>
            </div>
          ) : (
            <Select
              id="wizard-location-id"
              name="location_id"
              label="Supported area / neighbourhood"
              required
              disabled={disabled}
              value={values.location_id}
              {...(errors.location_id ? { error: errors.location_id } : {})}
              onChange={(e) => onChange({ ...values, location_id: e.target.value })}
            >
              <option value="">Select a location</option>
              {values.location_id && !selectedLocation && (
                <option value={values.location_id} disabled>
                  Previously saved area (unavailable)
                </option>
              )}
              {locationOptions.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name} ({loc.type})
                </option>
              ))}
            </Select>
          )}
        </div>

        <Input
          id="wizard-latitude"
          name="latitude"
          label="Pin latitude"
          required
          inputMode="decimal"
          disabled={disabled}
          value={values.latitude}
          {...(errors.latitude ? { error: errors.latitude } : {})}
          placeholder="e.g., 27.3314"
          onChange={(e) => {
            setSelectedSuggestion(null);
            onChange({ ...values, latitude: e.target.value });
          }}
        />

        <Input
          id="wizard-longitude"
          name="longitude"
          label="Pin longitude"
          required
          inputMode="decimal"
          disabled={disabled}
          value={values.longitude}
          {...(errors.longitude ? { error: errors.longitude } : {})}
          placeholder="e.g., 88.6138"
          onChange={(e) => {
            setSelectedSuggestion(null);
            onChange({ ...values, longitude: e.target.value });
          }}
        />
      </div>

      {/* Private vs public address privacy controls */}
      <div className="space-y-4 rounded-2xl border border-[#C7D2FE] border-l-4 border-l-[#0284C7] bg-gradient-to-b from-[#F0F9FF]/70 via-[#FAF9FE] to-white p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0284C7] to-[#2563EB] text-white shadow-xs">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="space-y-0.5">
            <p className="text-xs font-bold text-[#1E1B4B]">Address privacy protection</p>
            <p className="text-xs leading-relaxed text-[#475569]">
              Your <strong className="text-[#1E1B4B]">private full address</strong> is kept hidden
              from public search and previews and is only shared for approved visit coordination.
            </p>
          </div>
        </div>

        <Input
          id="wizard-private-address"
          name="private_full_address"
          label="Private full building address"
          required
          maxLength={500}
          disabled={disabled}
          value={values.private_full_address}
          {...(errors.private_full_address ? { error: errors.private_full_address } : {})}
          placeholder="House/Building no., street, floor, and PIN code"
          onChange={(e) => onChange({ ...values, private_full_address: e.target.value })}
        />

        <Input
          id="wizard-public-address"
          name="public_address_text"
          label="Public area label"
          required
          maxLength={300}
          disabled={disabled}
          value={values.public_address_text}
          {...(errors.public_address_text ? { error: errors.public_address_text } : {})}
          placeholder="e.g., Tadong, near ICFAI University"
          helper="Shown publicly on search cards and property previews. Omit house numbers."
          onChange={(e) => onChange({ ...values, public_address_text: e.target.value })}
        />

        <Input
          id="wizard-landmark"
          name="landmark"
          label="Nearby landmark (optional)"
          maxLength={200}
          disabled={disabled}
          value={values.landmark}
          {...(errors.landmark ? { error: errors.landmark } : {})}
          placeholder="e.g., 200m from NH-10 main gate"
          onChange={(e) => onChange({ ...values, landmark: e.target.value })}
        />

        <div className="pt-1">
          <Switch
            id="wizard-show-exact-location"
            checked={values.show_exact_location}
            disabled={disabled}
            label="Show exact map pin publicly (optional — recommended off for privacy)"
            onCheckedChange={(checked) => onChange({ ...values, show_exact_location: checked })}
          />
        </div>
      </div>
    </div>
  );
}
