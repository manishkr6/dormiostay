import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowRight, Home, MapPin } from 'lucide-react';
import { describeAvailability, formatSharingLabel } from '../../../../discovery-search';
import { formatStraightLineDistance } from '../../lib/distance-text';
import { formatRupees } from '../../lib/properties-api';
import { propertyDetailPath } from '../../lib/property-detail-api';
import type { PublicPropertySearchItem } from '../../lib/public-discovery-api';
import { cn } from '../../lib/utils';
import { SaveHeartButton } from '../property/SaveHeartButton';
import { StayTags } from './stay-tags';

const MAX_CHIPS = 3;
const CHIP =
  'inline-flex max-w-full items-center rounded-full bg-[#F4F1FD] px-2.5 py-1 text-[11px] font-medium leading-none text-[#3B3663]';

/** Present only while a working map is on screen beside the card. */
export interface ExploreStayCardMap {
  selected: boolean;
  highlighted: boolean;
  onHover: (id: string) => void;
  onUnhover: (id: string) => void;
  onSelect: (id: string) => void;
}

export interface ExploreStayCardProps {
  item: PublicPropertySearchItem;
  hasActiveRoomFilters?: boolean;
  isLcpPriority?: boolean;
  /** Campus chosen in the search, carried into the details page for its distance. */
  institutionId?: string | null | undefined;
  /** Links the card to its pin. "Show on map" is the keyboard way to choose one. */
  map?: ExploreStayCardMap | undefined;
}

/** One stay on the Explore page. Every fact on it comes from the search result. */
export function ExploreStayCard({
  item,
  hasActiveRoomFilters = false,
  isLcpPriority = false,
  institutionId,
  map,
}: ExploreStayCardProps) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const area = item.location?.public_address_text || item.location?.location_name || 'Sikkim';
  const distance = formatStraightLineDistance(item);
  const availability = describeAvailability(item, hasActiveRoomFilters);
  const facts = [
    ...item.sharing_types.map((type) => ({ key: type, label: formatSharingLabel(type) })),
    ...item.amenities.map((amenity) => ({ key: amenity.id, label: amenity.name })),
  ];
  const more = facts.length - MAX_CHIPS;
  const selected = map?.selected ?? false;

  return (
    <article
      id={`property-card-${item.id}`}
      data-selected={selected || undefined}
      onMouseEnter={map ? () => map.onHover(item.id) : undefined}
      onMouseLeave={map ? () => map.onUnhover(item.id) : undefined}
      onFocus={map ? () => map.onHover(item.id) : undefined}
      onBlur={
        map
          ? (event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) map.onUnhover(item.id);
            }
          : undefined
      }
      className={cn(
        'group relative flex h-full scroll-mt-28 flex-col overflow-hidden rounded-[18px] border bg-white transition-[box-shadow,border-color] duration-200',
        selected
          ? 'border-[#6D4AFF] shadow-[0_0_0_1px_#6D4AFF,0_0_0_6px_rgb(109_74_255/0.14),0_12px_28px_rgb(30_27_75/0.1)]'
          : 'border-[#E6E2F2] shadow-[0_1px_2px_rgb(30_27_75/0.04),0_6px_18px_rgb(30_27_75/0.05)] hover:border-[#C4B5FD] hover:shadow-[0_12px_28px_rgb(30_27_75/0.1)]',
        !selected && map?.highlighted && 'border-[#C4B5FD]',
        'has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-[#6D4AFF] has-[a:focus-visible]:ring-offset-2',
      )}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#F4F2FA]">
        {item.cover_image && !photoFailed ? (
          <img
            src={item.cover_image.url}
            alt={item.cover_image.alt_text || `${item.name} in ${area}`}
            width={400}
            height={300}
            loading={isLcpPriority ? 'eager' : 'lazy'}
            decoding="async"
            onError={() => setPhotoFailed(true)}
            className="h-full w-full object-cover transition-transform duration-500 ease-out motion-safe:group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#5B5578]">
            <Home className="h-6 w-6 text-[#8B7BD8]" strokeWidth={1.6} aria-hidden="true" />
            <p className="text-xs font-medium">
              {photoFailed ? 'Photo unavailable' : 'No photo yet'}
            </p>
          </div>
        )}

        <div className="pointer-events-none absolute top-3 left-3 z-10 flex max-w-[calc(100%-4.5rem)] flex-wrap gap-1.5">
          <StayTags item={item} className="shadow-sm" />
        </div>
        <SaveHeartButton
          propertyId={item.id}
          propertyName={item.name}
          className="border border-white/60 bg-white/85"
        />
        {map && (
          <button
            type="button"
            aria-pressed={selected}
            onClick={() => map.onSelect(item.id)}
            className={cn(
              'absolute bottom-2.5 left-2.5 z-20 inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold shadow-sm backdrop-blur transition-colors pointer-coarse:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2',
              selected
                ? 'bg-[#1E1B4B] text-white'
                : 'bg-white/90 text-[#1E1B4B] hover:bg-white hover:text-[#4C28D4]',
            )}
          >
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            {selected ? 'Shown on map' : 'Show on map'}
            <span className="sr-only">: {item.name}</span>
          </button>
        )}
      </div>

      <div className="flex flex-1 flex-col p-4">
        <h2 className="text-base! font-bold! leading-snug! text-[#1E1B4B] line-clamp-2">
          <Link
            to={propertyDetailPath(item.slug, { institutionId })}
            className="after:absolute after:inset-0 after:z-0 focus-visible:outline-none"
          >
            {item.name}
          </Link>
        </h2>
        <p className="mt-1 flex items-center gap-1 text-[13px] text-[#5B5578]">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
          <span className="line-clamp-1">{area}</span>
        </p>
        {distance && <p className="mt-0.5 text-xs font-medium text-[#4A4470]">{distance}</p>}

        {(facts.length > 0 || availability?.tone === 'warning') && (
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Rooms and amenities">
            {availability?.tone === 'warning' && (
              <li className={cn(CHIP, 'bg-warning-bg text-warning-text')}>{availability.label}</li>
            )}
            {facts.slice(0, MAX_CHIPS).map((fact) => (
              <li key={fact.key} className={CHIP}>
                {fact.label}
              </li>
            ))}
            {more > 0 && (
              <li className={CHIP}>
                +{more}
                <span className="sr-only"> more</span>
              </li>
            )}
          </ul>
        )}

        <div className="mt-auto pt-4">
          <div className="flex min-h-9 items-center justify-between gap-2 border-t border-[#EFEBF7] pt-3">
            {item.starting_monthly_rent !== null ? (
              <p className="text-xs text-[#5B5578]">
                From{' '}
                <span className="text-lg font-bold tabular-nums text-[#1E1B4B]">
                  {formatRupees(item.starting_monthly_rent)}
                </span>{' '}
                /mo
              </p>
            ) : (
              <p className="text-sm font-bold text-[#1E1B4B]">Rent on request</p>
            )}
            {/* The whole card is the link; this only shows where it leads. */}
            <span
              aria-hidden="true"
              className={cn(
                'inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-full text-xs font-semibold transition-colors',
                selected
                  ? 'bg-[#6D4AFF] px-3.5 text-white'
                  : 'w-9 border border-[#E6E2F2] text-[#4C28D4] group-hover:border-[#C4B5FD] group-hover:bg-[#F4F1FD]',
              )}
            >
              {selected && 'View'}
              <ArrowRight className="h-4 w-4" />
            </span>
          </div>
        </div>
      </div>
    </article>
  );
}
