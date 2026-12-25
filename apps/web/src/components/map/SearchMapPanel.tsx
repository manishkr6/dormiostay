// T-26 map panel. Small and eager: it decides whether a map can be shown at all and owns every
// map-specific failure notice, so a map failure never becomes a search-page failure. Page
// navigation (the mobile "Show list" control) is deliberately rendered by the page, outside this
// panel, so no map failure path can remove it. The heavy
// MapLibre canvas is a lazy chunk loaded only when this panel is actually displayed.
import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { Link } from 'react-router';
import { ArrowRight, Home, MapPinOff, RefreshCw, Search, X } from 'lucide-react';
import { describeAvailability } from '../../../../discovery-search';
import { formatStraightLineDistance } from '../../lib/distance-text';
import { formatRupees } from '../../lib/properties-api';
import { propertyDetailPath } from '../../lib/property-detail-api';
import type { PublicPropertySearchItem } from '../../lib/public-discovery-api';
import {
  normalizeViewportBounds,
  type BoundsValidation,
  type MapBounds,
} from '../../lib/map/map-bounds';
import {
  isWebGLAvailable,
  resolveMapConfiguration,
  type MapConfiguration,
} from '../../lib/map/map-config';
import { markerPriceLabel, type MapPropertyPoint } from '../../lib/map/map-features';
import type { MapCanvasStatus, PropertyMapCanvasProps } from './PropertyMapCanvas';
import { StayTags } from '../explore/stay-tags';
import { cn } from '../../lib/utils';

const PropertyMapCanvas = lazy(() => import('./PropertyMapCanvas'));

export class MapChunkBoundary extends Component<
  { onError: () => void; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    this.props.onError();
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

export interface SearchMapPanelProps {
  points: readonly MapPropertyPoint[];
  /** What the map shows, for layouts without a list beside it. */
  summary?: ReactNode;
  fitKey: string | null;
  /** Counts requests to show every marker again. */
  fitRequest?: number;
  committedBounds: MapBounds | null;
  viewportSearchSupported: boolean;
  isSearching: boolean;
  selectedId: string | null;
  highlightedId: string | null;
  selectedItem: PublicPropertySearchItem | null;
  /** A card under the pointer: previewed while nothing is selected. */
  hoveredItem?: PublicPropertySearchItem | null;
  hasActiveRoomFilters: boolean;
  onSelect: (id: string) => void;
  onHover: (id: string) => void;
  onUnhover: (id: string) => void;
  onClearSelection: () => void;
  onSearchArea: (bounds: MapBounds) => void;
  /** The visible area, once the map has come to rest. */
  onViewSettled?: (bounds: MapBounds) => void;
  /** Reports whether a usable map is (or may become) available, so list controls can adapt. */
  onAvailabilityChange?: (available: boolean) => void;
  className?: string;
  /** Institution selected in discovery, carried into the details page (T-27). */
  institutionId?: string | null | undefined;
  /** Dependency injection for deterministic tests. */
  configuration?: MapConfiguration;
  webglAvailable?: boolean;
  loadMapLibre?: PropertyMapCanvasProps['loadMapLibre'];
}

/** Everything inside an area that was already searched is loaded, or offered as more stays. */
const contains = (outer: MapBounds, inner: MapBounds) =>
  inner.west >= outer.west &&
  inner.south >= outer.south &&
  inner.east <= outer.east &&
  inner.north <= outer.north;

type PanelStatus = 'loading' | 'ready' | 'failed';

interface Draft {
  validation: BoundsValidation;
  userMoved: boolean;
}

export function SearchMapPanel(props: SearchMapPanelProps) {
  const {
    points,
    summary,
    fitKey,
    fitRequest = 0,
    committedBounds,
    viewportSearchSupported,
    isSearching,
    selectedId,
    highlightedId,
    selectedItem,
    hoveredItem = null,
    hasActiveRoomFilters,
    onSelect,
    onHover,
    onUnhover,
    onClearSelection,
    onSearchArea,
    className,
    onAvailabilityChange,
  } = props;
  const configuration = useMemo(
    () => props.configuration ?? resolveMapConfiguration(),
    [props.configuration],
  );
  const [webgl] = useState(() => props.webglAvailable ?? isWebGLAvailable());
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<PanelStatus>('loading');
  const [tilesDegraded, setTilesDegraded] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [groupIds, setGroupIds] = useState<string[] | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const focusPreviewFor = useRef<string | null>(null);

  // A new committed result set resets the draft: only later user movement offers a new search.
  const shown = `${fitKey}|${fitRequest}`;
  const [prevShown, setPrevShown] = useState(shown);
  if (shown !== prevShown) {
    setPrevShown(shown);
    setDraft(null);
    setGroupIds(null);
  }

  const unavailable = !configuration.ok || !webgl;
  useEffect(() => {
    if (unavailable) onAvailabilityChange?.(false);
  }, [unavailable, onAvailabilityChange]);

  const retry = () => {
    onAvailabilityChange?.(true);
    setStatus('loading');
    setTilesDegraded(false);
    setAttempt((n) => n + 1);
  };

  const handleStatus = useCallback(
    (next: MapCanvasStatus) => {
      if (next.kind === 'ready') {
        setStatus('ready');
        onAvailabilityChange?.(true);
      } else if (next.kind === 'failed') {
        setStatus('failed');
        onAvailabilityChange?.(false);
      } else {
        setTilesDegraded(true);
      }
    },
    [onAvailabilityChange],
  );

  const handleViewportChange = useCallback((raw: MapBounds, userInitiated: boolean) => {
    setDraft((prev) => ({
      validation: normalizeViewportBounds(raw),
      userMoved: userInitiated || (prev?.userMoved ?? false),
    }));
  }, []);

  const handleMarkerSelect = useCallback(
    (id: string) => {
      focusPreviewFor.current = id;
      setGroupIds(null);
      onSelect(id);
    },
    [onSelect],
  );

  useEffect(() => {
    if (selectedItem && focusPreviewFor.current === selectedItem.id) {
      focusPreviewFor.current = null;
      previewRef.current?.focus();
    }
  }, [selectedItem]);

  const closePreview = () => {
    const id = selectedId;
    onClearSelection();
    if (id) {
      const markers = rootRef.current?.querySelectorAll<HTMLButtonElement>(
        'button[data-property-id]',
      );
      [...(markers ?? [])].find((el) => el.dataset.propertyId === id)?.focus();
    }
  };

  if (unavailable) {
    return (
      <MapNotice className={className}>
        <MapPinOff className="h-5 w-5 shrink-0 text-primary-600" aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-primary-900">Map unavailable</p>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            {!configuration.ok
              ? 'The interactive map is not configured in this environment.'
              : 'This browser cannot display the interactive map (WebGL is unavailable).'}{' '}
            The property list, filters and pagination still work.
          </p>
        </div>
      </MapNotice>
    );
  }

  if (status === 'failed') {
    return (
      <MapNotice className={className}>
        <MapPinOff className="h-5 w-5 shrink-0 text-primary-600" aria-hidden="true" />
        <div>
          <p className="text-sm font-semibold text-primary-900">The map could not be loaded</p>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            The property list, filters and pagination still work.
          </p>
          <button
            type="button"
            onClick={retry}
            className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border border-primary-600/40 bg-surface px-4 text-sm font-semibold text-primary-900 hover:bg-primary-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry map
          </button>
        </div>
      </MapNotice>
    );
  }

  const areaValidation = draft?.validation;
  const showAreaControl =
    viewportSearchSupported &&
    status === 'ready' &&
    draft?.userMoved === true &&
    !(areaValidation?.ok && committedBounds && contains(committedBounds, areaValidation.bounds));
  const groupItems = groupIds
    ? groupIds
        .map((id) => points.find((p) => p.id === id))
        .filter((p): p is MapPropertyPoint => p !== undefined)
    : [];

  return (
    <div
      ref={rootRef}
      role="region"
      aria-label="Map of stays on this results page"
      className={cn(
        'relative overflow-hidden rounded-[18px] border border-[#E6E2F2] bg-[#EEF4ED]',
        className,
      )}
    >
      <MapChunkBoundary
        key={attempt}
        onError={() => handleStatus({ kind: 'failed', reason: 'init' })}
      >
        <Suspense fallback={null}>
          <PropertyMapCanvas
            styleUrl={configuration.styleUrl}
            points={points}
            fitKey={fitKey}
            fitRequest={fitRequest}
            tinted
            committedBounds={committedBounds}
            selectedId={selectedId}
            highlightedId={highlightedId}
            onSelect={handleMarkerSelect}
            onHover={onHover}
            onUnhover={onUnhover}
            onShowGroup={setGroupIds}
            onViewportChange={handleViewportChange}
            onStatus={handleStatus}
            {...(props.onViewSettled ? { onViewSettled: props.onViewSettled } : {})}
            {...(props.loadMapLibre ? { loadMapLibre: props.loadMapLibre } : {})}
          />
        </Suspense>
      </MapChunkBoundary>

      {status === 'loading' && (
        <div
          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#F8F7FB]"
          role="status"
        >
          <p className="rounded-full bg-surface px-4 py-2 text-xs font-semibold text-primary-900 shadow-sm">
            Loading map…
          </p>
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-col items-start gap-2 pr-12">
        {summary && (
          <div className="pointer-events-auto max-w-full rounded-2xl border border-[#E6E2F2] bg-white/95 px-3.5 py-2 text-xs text-[#1E1B4B] shadow-card">
            {summary}
          </div>
        )}
        {tilesDegraded && (
          <div
            role="status"
            className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-xl bg-warning-bg px-3 py-1.5 text-[11px] font-semibold text-warning-text shadow-sm"
          >
            <span>Some map tiles could not be loaded.</span>
            <button type="button" onClick={retry} className="underline underline-offset-2">
              Retry map
            </button>
            <button
              type="button"
              onClick={() => setTilesDegraded(false)}
              aria-label="Dismiss map tile notice"
              className="inline-flex h-6 w-6 items-center justify-center"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
        {showAreaControl && (
          <div className="pointer-events-auto self-center">
            {areaValidation?.ok ? (
              <button
                type="button"
                disabled={isSearching}
                onClick={() => onSearchArea(areaValidation.bounds)}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-surface px-5 text-sm font-semibold text-primary-900 shadow-card hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2 disabled:opacity-70"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
                Search this area
              </button>
            ) : (
              <p className="rounded-full border border-border bg-surface px-4 py-2 text-xs font-semibold text-primary-900 shadow-card">
                {areaValidation?.reason === 'too-large'
                  ? 'Zoom in to search this area'
                  : 'Move the map to choose an area to search'}
              </p>
            )}
          </div>
        )}
      </div>

      {groupItems.length > 0 && (
        <div
          role="group"
          aria-label="Stays at this map location"
          className="absolute inset-x-3 bottom-[calc(7rem+env(safe-area-inset-bottom))] z-20 max-h-[50%] overflow-y-auto lg:bottom-12 rounded-2xl border border-border bg-surface p-3 shadow-pop sm:left-auto sm:w-[340px]"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-primary-900">
              {groupItems.length} stays at this location
            </p>
            <button
              type="button"
              onClick={() => setGroupIds(null)}
              aria-label="Close stays at this location"
              className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-primary-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <ul className="space-y-1">
            {groupItems.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => handleMarkerSelect(p.id)}
                  className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-sm hover:bg-primary-100/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
                >
                  <span className="font-medium text-ink">{p.name}</span>
                  <span className="shrink-0 font-semibold text-primary-900">
                    {markerPriceLabel(p.startingMonthlyRent)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!selectedItem && hoveredItem && groupItems.length === 0 && (
        <MapPropertyPreview
          item={hoveredItem}
          hasActiveRoomFilters={hasActiveRoomFilters}
          institutionId={props.institutionId}
        />
      )}
      {selectedItem && (
        <MapPropertyPreview
          ref={previewRef}
          item={selectedItem}
          hasActiveRoomFilters={hasActiveRoomFilters}
          onClose={closePreview}
          institutionId={props.institutionId}
        />
      )}
    </div>
  );
}

function MapNotice({
  className,
  children,
}: {
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div
      role="status"
      className={cn(
        'flex items-start gap-3 rounded-2xl border border-[#E7E5F0] bg-[#F8F7FB] p-5',
        className,
      )}
    >
      {children}
    </div>
  );
}

interface MapPropertyPreviewProps {
  item: PublicPropertySearchItem;
  hasActiveRoomFilters: boolean;
  /** Left out for a card that is only hovered: the card itself already offers all of this. */
  onClose?: () => void;
  ref?: Ref<HTMLDivElement>;
  institutionId?: string | null | undefined;
}

function MapPropertyPreview({
  item,
  hasActiveRoomFilters,
  onClose,
  ref,
  institutionId,
}: MapPropertyPreviewProps) {
  const [photoFailed, setPhotoFailed] = useState<string | null>(null);
  const availability = describeAvailability(item, hasActiveRoomFilters);
  const area = item.location?.public_address_text || item.location?.location_name || 'Sikkim';
  const distance = formatStraightLineDistance(item);
  const headingId = `map-preview-${item.id}`;
  const photo = item.cover_image && photoFailed !== item.id ? item.cover_image.url : null;
  return (
    <div
      ref={ref}
      {...(onClose
        ? {
            tabIndex: -1,
            role: 'dialog',
            'aria-modal': false,
            'aria-labelledby': headingId,
            onKeyDown: (event) => {
              if (event.key !== 'Escape') return;
              event.stopPropagation();
              onClose();
            },
          }
        : { inert: true, 'data-testid': 'map-hover-preview' })}
      className="absolute inset-x-3 bottom-[calc(7rem+env(safe-area-inset-bottom))] z-20 flex gap-3 rounded-2xl border border-[#E6E2F2] bg-white p-2.5 shadow-pop focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] sm:right-auto sm:w-[340px] sm:max-w-[calc(100%-1.5rem)] lg:bottom-12"
    >
      {photo ? (
        <img
          src={photo}
          alt=""
          width={92}
          height={104}
          onError={() => setPhotoFailed(item.id)}
          className="h-[104px] w-[92px] shrink-0 rounded-xl bg-[#F4F2FA] object-cover"
        />
      ) : (
        <div
          aria-hidden="true"
          className="flex h-[104px] w-[92px] shrink-0 items-center justify-center rounded-xl bg-[#F4F2FA] text-[#8B7BD8]"
        >
          <Home className="h-6 w-6" strokeWidth={1.6} />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-1">
          <p
            id={headingId}
            className="pt-0.5 text-sm font-bold leading-snug text-[#1E1B4B] line-clamp-2"
          >
            {item.name}
          </p>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close preview of ${item.name}`}
              className="-mt-1.5 -mr-1.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#1E1B4B] hover:bg-[#F4F1FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
        <p className="text-xs text-[#5B5578] line-clamp-1">{area}</p>
        {item.location && !item.location.is_exact_location && (
          <p className="text-[11px] text-[#5B5578]">Approximate location shown</p>
        )}
        {distance && <p className="text-[11px] text-[#5B5578] line-clamp-1">{distance}</p>}
        <div className="mt-1.5 flex flex-wrap gap-1">
          <StayTags item={item} className="px-2 text-[10px]" />
          {availability?.tone === 'warning' && (
            <span className="rounded-full bg-warning-bg px-2 py-0.5 text-[10px] font-semibold text-warning-text">
              {availability.label}
            </span>
          )}
        </div>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-2 pt-1">
          <p className="text-sm font-bold tabular-nums text-[#1E1B4B]">
            {item.starting_monthly_rent !== null
              ? `${formatRupees(item.starting_monthly_rent)} /mo`
              : 'Rent on request'}
          </p>
          <Link
            to={propertyDetailPath(item.slug, { institutionId })}
            className="inline-flex min-h-9 items-center gap-1 rounded text-xs font-semibold text-[#4C28D4] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] pointer-coarse:min-h-11"
          >
            View stay<span className="sr-only">: {item.name}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );
}
