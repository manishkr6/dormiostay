import { Link } from 'react-router';
import { useLocalityHref } from '../../lib/use-locality-href';
import { cn } from '../../lib/utils';

const STATIC_LOCATIONS = [
  'GANGTOK',
  'TADONG',
  'SICHEY',
  'DEORALI',
  'RANIPOOL',
  'RANGPO',
  'MAJITAR',
  'MG MARG',
] as const;

export function BrowseByLocationSection() {
  const localityHref = useLocalityHref();

  // The row is drawn twice so that the loop has no gap. Only the first copy is for keyboards and
  // screen readers.
  const renderTowns = (duplicate: boolean) => (
    <ul
      aria-hidden={duplicate || undefined}
      className={cn(
        'flex min-w-[100vw] shrink-0 items-center py-2.5',
        duplicate && 'motion-reduce:hidden',
      )}
    >
      {STATIC_LOCATIONS.map((loc) => (
        <li key={loc} className="flex flex-1 items-center whitespace-nowrap">
          <Link
            to={localityHref(loc)}
            tabIndex={duplicate ? -1 : undefined}
            className="flex-1 px-5 text-center text-[11px] font-semibold uppercase tracking-[0.2em] text-white transition-colors hover:text-[#C4B5FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#C4B5FD] sm:px-7 sm:text-xs"
          >
            {loc}
          </Link>
          <span aria-hidden="true" className="text-white/40">
            ·
          </span>
        </li>
      ))}
    </ul>
  );

  return (
    <section
      id="browse-locations"
      aria-label="Browse stays by location"
      className="location-marquee w-full border-t border-white/15 bg-[#000000] text-white"
      onBlur={(event) => {
        // Keyboard focus may have scrolled the row. Undo that, or the loop would show a gap.
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.scrollLeft = 0;
      }}
    >
      <div className="location-marquee-track flex w-max">
        {renderTowns(false)}
        {renderTowns(true)}
      </div>
    </section>
  );
}
