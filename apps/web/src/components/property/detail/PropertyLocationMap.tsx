// T-27 property location map. Reuses the T-26 MapLibre canvas (OSM Bright Smooth style, required
// attribution, WebGL and configuration checks). The heavy chunk loads only when the section nears
// the viewport, and every failure degrades to a notice: the text location beside the map is the
// accessible non-map alternative and is always shown.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapPinOff, RefreshCw } from 'lucide-react';
import type { MapPropertyPoint } from '../../../../../discovery-map';
import {
  isWebGLAvailable,
  resolveMapConfiguration,
  type MapConfiguration,
} from '../../../lib/map/map-config';
import type { MapCanvasStatus, PropertyMapCanvasProps } from '../../map/PropertyMapCanvas';
import { MapChunkBoundary } from '../../map/SearchMapPanel';
import { cn } from '../../../lib/utils';

const PropertyMapCanvas = lazy(() => import('../../map/PropertyMapCanvas'));
const noop = () => {};

export interface PropertyLocationMapProps {
  propertyId: string;
  propertyName: string;
  latitude: number;
  longitude: number;
  isExactLocation: boolean;
  startingMonthlyRent: number | null;
  className?: string;
  /** Dependency injection for deterministic tests. */
  configuration?: MapConfiguration;
  webglAvailable?: boolean;
  loadMapLibre?: PropertyMapCanvasProps['loadMapLibre'];
}

function useNearViewport<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (near) return;
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: '400px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [near]);
  return [ref, near];
}

export function PropertyLocationMap(props: PropertyLocationMapProps) {
  const { propertyId, propertyName, latitude, longitude, isExactLocation, startingMonthlyRent } =
    props;
  const configuration = useMemo(
    () => props.configuration ?? resolveMapConfiguration(),
    [props.configuration],
  );
  const [webgl] = useState(() => props.webglAvailable ?? isWebGLAvailable());
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [ref, near] = useNearViewport<HTMLDivElement>();

  const points = useMemo<MapPropertyPoint[]>(
    () => [
      {
        id: propertyId,
        name: propertyName,
        latitude,
        longitude,
        isExactLocation,
        startingMonthlyRent,
        item: {
          id: propertyId,
          name: propertyName,
          starting_monthly_rent: startingMonthlyRent,
          location: {
            public_latitude: latitude,
            public_longitude: longitude,
            is_exact_location: isExactLocation,
          },
        },
      },
    ],
    [propertyId, propertyName, latitude, longitude, isExactLocation, startingMonthlyRent],
  );

  const handleStatus = useCallback((next: MapCanvasStatus) => {
    if (next.kind === 'ready') setStatus('ready');
    else if (next.kind === 'failed') setStatus('failed');
  }, []);

  const frame = cn(
    'relative overflow-hidden rounded-2xl border border-border bg-surface-muted',
    props.className,
  );

  if (!configuration.ok || !webgl) {
    return (
      <div className={cn(frame, 'flex items-center gap-3 p-5')} role="note">
        <MapPinOff className="h-5 w-5 shrink-0 text-primary-600" aria-hidden="true" />
        <p className="text-sm text-muted">
          <span className="block font-semibold text-primary-900">Map unavailable</span>
          {!configuration.ok
            ? 'The interactive map is not configured in this environment.'
            : 'This browser cannot display the interactive map (WebGL is unavailable).'}{' '}
          The location details are listed alongside.
        </p>
      </div>
    );
  }

  if (status === 'failed') {
    return (
      <div className={cn(frame, 'flex items-center gap-3 p-5')} role="note">
        <MapPinOff className="h-5 w-5 shrink-0 text-primary-600" aria-hidden="true" />
        <div className="text-sm text-muted">
          <p className="font-semibold text-primary-900">The map could not be loaded</p>
          <p>The location details are listed alongside.</p>
          <button
            type="button"
            onClick={() => {
              setStatus('loading');
              setAttempt((n) => n + 1);
            }}
            className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border border-primary-600/40 bg-surface px-4 text-sm font-semibold text-primary-900 hover:bg-primary-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Retry map
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={ref}
      role="region"
      aria-label={`Map showing the ${isExactLocation ? 'location' : 'approximate area'} of ${propertyName}`}
      className={frame}
    >
      {near && (
        <MapChunkBoundary key={attempt} onError={() => setStatus('failed')}>
          <Suspense fallback={null}>
            <PropertyMapCanvas
              styleUrl={configuration.styleUrl}
              points={points}
              fitKey={`${propertyId}:${attempt}`}
              committedBounds={null}
              selectedId={null}
              highlightedId={null}
              onSelect={noop}
              onHover={noop}
              onUnhover={noop}
              onShowGroup={noop}
              onViewportChange={noop}
              onStatus={handleStatus}
              {...(props.loadMapLibre ? { loadMapLibre: props.loadMapLibre } : {})}
            />
          </Suspense>
        </MapChunkBoundary>
      )}
      {status === 'loading' && (
        <div
          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-surface-muted"
          role="status"
        >
          <p className="rounded-full bg-surface px-4 py-2 text-xs font-semibold text-primary-900 shadow-sm">
            Loading map…
          </p>
        </div>
      )}
    </div>
  );
}
