import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { MapPin } from 'lucide-react';
import { usePublicMasterData } from '../../lib/master-data-api';
import { buildSearchPath } from '../../lib/search-params';

const PRIORITY_NAMES = [
  'gangtok',
  'tadong',
  'sichey',
  'deorali',
  'ranipool',
  'namchi',
  'jorethang',
  'singtam',
  'gyalshing',
  'rangpo',
  'majitar',
];

export function BrowseByLocationSection() {
  const { locations: locationsQuery } = usePublicMasterData(['locations']);
  const locations = locationsQuery.data ?? [];
  const isError = locationsQuery.isError;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const unitTrackRef = useRef<HTMLUListElement | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [repeatCount, setRepeatCount] = useState(4);
  const [durationSec, setDurationSec] = useState(32);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const orderedLocations = locations
    .filter((loc) => loc.type === 'city' || loc.type === 'neighbourhood')
    .slice()
    .sort((a, b) => {
      const aIdx = PRIORITY_NAMES.indexOf(a.name.toLowerCase());
      const bIdx = PRIORITY_NAMES.indexOf(b.name.toLowerCase());
      if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
      if (aIdx !== -1) return -1;
      if (bIdx !== -1) return 1;
      return a.display_order - b.display_order || a.name.localeCompare(b.name);
    });

  useEffect(() => {
    const container = containerRef.current;
    const unitTrack = unitTrackRef.current;
    if (!container || !unitTrack || orderedLocations.length === 0) return;

    const measure = () => {
      const containerWidth = container.clientWidth || 1440;
      const unitWidth = unitTrack.scrollWidth || 400;
      const needed = Math.max(2, Math.ceil(containerWidth / unitWidth) + 1);
      setRepeatCount(needed);
      const halfWidth = needed * unitWidth;
      // Calm ~42px/s constant scroll speed across any viewport width
      setDurationSec(Math.max(18, Math.round(halfWidth / 42)));
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    ro.observe(unitTrack);
    return () => ro.disconnect();
  }, [orderedLocations.length]);

  if (isError || orderedLocations.length === 0) {
    return null;
  }

  const extraCopies = Array.from({ length: Math.max(0, repeatCount - 1) }, (_, idx) => idx);

  const renderCapsule = (loc: (typeof orderedLocations)[number], hidden: boolean, key: string) => (
    <Link
      key={key}
      to={buildSearchPath({ location_id: loc.id })}
      tabIndex={hidden ? -1 : undefined}
      className="inline-flex h-[42px] shrink-0 items-center gap-2 rounded-full border border-[#C4B5FD]/30 bg-white/[0.06] px-4 text-sm font-medium text-white transition-all hover:border-[#C4B5FD]/75 hover:bg-[#6D4AFF]/30 focus-visible:border-[#C4B5FD] focus-visible:bg-[#6D4AFF]/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
    >
      <MapPin className="h-3.5 w-3.5 shrink-0 text-[#C4B5FD]" aria-hidden="true" />
      <span>{loc.name}</span>
    </Link>
  );

  return (
    <section
      id="browse-locations"
      aria-label="Browse stays by location"
      className="relative w-full border-t border-white/10 bg-[#0B0D17]/88 text-white backdrop-blur-md"
    >
      {!prefersReducedMotion && (
        <button
          type="button"
          onClick={() => setIsPaused((prev) => !prev)}
          aria-pressed={isPaused}
          aria-label={isPaused ? 'Resume location marquee' : 'Pause location marquee'}
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-1/2 focus:z-30 focus:-translate-y-1/2 focus:rounded-full focus:bg-[#18133A] focus:px-3.5 focus:py-1.5 focus:text-xs focus:font-semibold focus:text-white focus:ring-2 focus:ring-[#C4B5FD]"
        >
          {isPaused ? 'Resume locations' : 'Pause locations'}
        </button>
      )}

      <div
        ref={containerRef}
        className="w-full overflow-x-auto py-3 no-scrollbar"
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
        onFocusCapture={() => setIsPaused(true)}
        onBlurCapture={() => setIsPaused(false)}
      >
        <div
          className={
            prefersReducedMotion
              ? 'flex items-center px-4 whitespace-nowrap'
              : 'animate-marquee-rtl items-center whitespace-nowrap'
          }
          style={prefersReducedMotion ? undefined : { animationDuration: `${durationSec}s` }}
          data-paused={isPaused ? 'true' : 'false'}
        >
          {/* Primary keyboard-accessible location sequence */}
          <ul ref={unitTrackRef} className="flex shrink-0 items-center gap-3.5 pr-3.5">
            {orderedLocations.map((loc) => (
              <li key={loc.id} className="shrink-0">
                {renderCapsule(loc, false, `primary-${loc.id}`)}
              </li>
            ))}
          </ul>

          {/* Visual-only repetitions to keep the full viewport populated seamlessly */}
          {!prefersReducedMotion && (
            <div aria-hidden="true" className="flex shrink-0 items-center">
              {extraCopies.map((copyIdx) => (
                <div
                  key={`half1-copy-${copyIdx}`}
                  className="flex shrink-0 items-center gap-3.5 pr-3.5"
                >
                  {orderedLocations.map((loc) =>
                    renderCapsule(loc, true, `half1-${copyIdx}-${loc.id}`),
                  )}
                </div>
              ))}

              {/* Exact second half matching (1 + extraCopies) * unitWidth for -50% seamless loop */}
              <div className="flex shrink-0 items-center gap-3.5 pr-3.5">
                {orderedLocations.map((loc) => renderCapsule(loc, true, `half2-0-${loc.id}`))}
              </div>
              {extraCopies.map((copyIdx) => (
                <div
                  key={`half2-copy-${copyIdx}`}
                  className="flex shrink-0 items-center gap-3.5 pr-3.5"
                >
                  {orderedLocations.map((loc) =>
                    renderCapsule(loc, true, `half2-${copyIdx + 1}-${loc.id}`),
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
