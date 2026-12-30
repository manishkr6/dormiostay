import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  BedDouble,
  BookOpen,
  Camera,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flame,
  Home,
  MapPin,
  Navigation,
  Shield,
  Shirt,
  UserRound,
  Users,
  Utensils,
  Wifi,
  Zap,
} from 'lucide-react';
import { describeAvailability, formatSharingLabel } from '../../../../discovery-search';
import { formatStraightLineDistance } from '../../lib/distance-text';
import { formatRupees, type GenderPolicy, type SharingType } from '../../lib/properties-api';
import { cloudinaryDisplayUrl, propertyDetailPath } from '../../lib/property-detail-api';
import type { PublicPropertySearchItem } from '../../lib/public-discovery-api';
import { cn } from '../../lib/utils';
import { SaveHeartButton } from './SaveHeartButton';

const MAX_AMENITY_CHIPS = 3;
const SHARING_ORDER: readonly SharingType[] = ['single', 'double', 'triple', 'four'];

const GENDER_BADGE: Record<GenderPolicy, { label: string; className: string; icon: ReactNode }> = {
  girls: {
    label: 'Girls',
    className: 'border-[#FBCFE8] bg-[#FDF2F8]/95 text-[#BE185D]',
    icon: <UserRound className="h-3 w-3 shrink-0" aria-hidden="true" />,
  },
  boys: {
    label: 'Boys',
    className: 'border-[#BFDBFE] bg-[#EFF6FF]/95 text-[#1D4ED8]',
    icon: <UserRound className="h-3 w-3 shrink-0" aria-hidden="true" />,
  },
  coed: {
    label: 'Co-ed',
    className: 'border-[#DDD6FE] bg-[#F5F3FF]/95 text-[#5B3FF6]',
    icon: <Users className="h-3 w-3 shrink-0" aria-hidden="true" />,
  },
};

function getAmenityChipStyle(name: string): { className: string; icon: ReactNode } {
  const lower = name.toLowerCase();
  if (lower.includes('cctv') || lower.includes('security')) {
    return {
      className: 'border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]',
      icon: <Camera className="h-3 w-3 shrink-0" aria-hidden="true" />,
    };
  }
  if (lower.includes('geyser') || lower.includes('hot')) {
    return {
      className: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
      icon: <Flame className="h-3 w-3 shrink-0" aria-hidden="true" />,
    };
  }
  if (lower.includes('power') || lower.includes('backup')) {
    return {
      className: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
      icon: <Zap className="h-3 w-3 shrink-0" aria-hidden="true" />,
    };
  }
  if (lower.includes('laundry') || lower.includes('wash')) {
    return {
      className: 'border-[#BAE6FD] bg-[#F0F9FF] text-[#0369A1]',
      icon: <Shirt className="h-3 w-3 shrink-0" aria-hidden="true" />,
    };
  }
  if (lower.includes('wifi') || lower.includes('wi-fi')) {
    return {
      className: 'border-[#BAE6FD] bg-[#F0F9FF] text-[#0369A1]',
      icon: <Wifi className="h-3 w-3 shrink-0" aria-hidden="true" />,
    };
  }
  if (lower.includes('meal') || lower.includes('food')) {
    return {
      className: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]',
      icon: <Utensils className="h-3 w-3 shrink-0" aria-hidden="true" />,
    };
  }
  if (lower.includes('parking')) {
    return {
      className: 'border-[#C7D2FE] bg-[#EEF2FF] text-[#3730A3]',
      icon: <Car className="h-3 w-3 shrink-0" aria-hidden="true" />,
    };
  }
  if (lower.includes('study') || lower.includes('desk')) {
    return {
      className: 'border-[#DDD6FE] bg-[#F5F3FF] text-[#6D28D9]',
      icon: <BookOpen className="h-3 w-3 shrink-0" aria-hidden="true" />,
    };
  }
  return {
    className: 'border-[#EAE7F2] bg-[#F7F6FB] text-[#475569]',
    icon: <Shield className="h-3 w-3 shrink-0" aria-hidden="true" />,
  };
}

function formatLandmark(raw: string | null | undefined, area: string): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .replace(/^(?:near(?:\s+|$))+/i, '')
    .trim();
  if (!cleaned) return null;
  if (area.toLowerCase().includes(cleaned.toLowerCase())) return null;
  return `Near ${cleaned}`;
}

function orderedSharingTypes(types: readonly SharingType[]): SharingType[] {
  return SHARING_ORDER.filter((type) => types.includes(type));
}

export interface UnifiedPropertyCardProps {
  item: PublicPropertySearchItem;
  id?: string | undefined;
  headingLevel?: 'h2' | 'h3';
  layout?: 'grid' | 'list';
  /** When true, bed availability uses `matching_available_beds` instead of `total_available_beds`. */
  hasActiveRoomFilters?: boolean;
  isLcpPriority?: boolean;
  /** Optional campus ID forwarded to the detail link for distance calculation. */
  institutionId?: string | null | undefined;
  /** Only used without the saved-properties provider (isolated previews and tests). */
  onSaveAttempt?: ((item: PublicPropertySearchItem) => void) | undefined;
  /** When provided, renders the bottom-left frosted `Show on map` pill (Explore split/map view). */
  onShowOnMap?: ((id: string) => void) | undefined;
  mapSelected?: boolean;
  mapHighlighted?: boolean;
  onMapHover?: ((id: string) => void) | undefined;
  onMapUnhover?: ((id: string) => void) | undefined;
  className?: string | undefined;
}

/**
 * Shared full-bleed property listing card used across Home, Explore Stays, and Saved Stays.
 * Every fact displayed comes directly from the API search/saved item payload.
 */
export function UnifiedPropertyCard({
  item,
  id,
  headingLevel = 'h3',
  layout = 'grid',
  hasActiveRoomFilters = false,
  isLcpPriority = false,
  institutionId,
  onSaveAttempt,
  onShowOnMap,
  mapSelected = false,
  mapHighlighted = false,
  onMapHover,
  onMapUnhover,
  className,
}: UnifiedPropertyCardProps) {
  const [activeSlide, setActiveSlide] = useState(0);
  const [failedUrls, setFailedUrls] = useState<ReadonlySet<string>>(() => new Set());
  const touchStartX = useRef<number | null>(null);
  const HeadingTag = headingLevel;
  const isList = layout === 'list';

  const area = item.location?.public_address_text || item.location?.location_name || 'Sikkim';
  const landmark = formatLandmark(item.location?.landmark, area);
  const distance = formatStraightLineDistance(item);
  const genderBadge = item.gender_policy ? GENDER_BADGE[item.gender_policy] : null;
  const availability = describeAvailability(item, hasActiveRoomFilters);
  const sharingTypes = orderedSharingTypes(item.sharing_types);
  const priceBySharing = new Map(
    (item.sharing_prices ?? []).map((entry) => [entry.sharing_type, entry.monthly_rent]),
  );
  const shownAmenities = item.amenities.slice(0, MAX_AMENITY_CHIPS);
  const overflowAmenities = Math.max(0, item.amenities.length - shownAmenities.length);
  const detailHref = propertyDetailPath(item.slug, { institutionId });

  const rawSlides =
    item.images && item.images.length > 0
      ? item.images
      : item.cover_image
        ? [item.cover_image]
        : [];
  const slides = rawSlides.filter((img) => !failedUrls.has(img.url));
  const slideCount = slides.length;
  const hasMultipleSlides = slideCount > 1;
  const currentSlide = slideCount > 0 ? activeSlide % slideCount : 0;

  const goToSlide = (next: number) => {
    if (slideCount <= 1) return;
    setActiveSlide(((next % slideCount) + slideCount) % slideCount);
  };

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (!hasMultipleSlides) return;
    touchStartX.current = event.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    if (!hasMultipleSlides || touchStartX.current === null) return;
    const endX = event.changedTouches[0]?.clientX;
    const startX = touchStartX.current;
    touchStartX.current = null;
    if (typeof endX !== 'number') return;
    const delta = endX - startX;
    if (Math.abs(delta) < 35) return;
    goToSlide(delta < 0 ? currentSlide + 1 : currentSlide - 1);
  };

  const markFailed = (url: string) => {
    setFailedUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  const hoverHandlers =
    onMapHover || onMapUnhover
      ? {
          onMouseEnter: onMapHover ? () => onMapHover(item.id) : undefined,
          onMouseLeave: onMapUnhover ? () => onMapUnhover(item.id) : undefined,
          onFocus: onMapHover ? () => onMapHover(item.id) : undefined,
          onBlur: onMapUnhover
            ? (event: React.FocusEvent<HTMLElement>) => {
                if (!event.currentTarget.contains(event.relatedTarget)) onMapUnhover(item.id);
              }
            : undefined,
        }
      : {};

  return (
    <article
      id={id}
      data-selected={mapSelected || undefined}
      {...hoverHandlers}
      className={cn(
        'group relative flex w-full scroll-mt-28 overflow-hidden rounded-2xl border bg-white transition-[transform,box-shadow,border-color] duration-200',
        isList ? 'flex-col sm:flex-row sm:items-stretch' : 'h-full flex-col',
        mapSelected
          ? 'border-[#5B3FF6] shadow-[0_0_0_1px_#5B3FF6,0_0_0_6px_rgb(91_63_246/0.14),0_14px_30px_-10px_rgb(35_30_92/0.14)]'
          : 'border-[#EAE7F2] shadow-[0_1px_3px_rgb(35_30_92/0.04),0_8px_24px_-12px_rgb(35_30_92/0.1)] hover:border-[#C4B5FD] hover:shadow-[0_14px_32px_-12px_rgb(35_30_92/0.16)] motion-safe:hover:-translate-y-0.5',
        !mapSelected && mapHighlighted && 'border-[#C4B5FD]',
        'has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-[#5B3FF6] has-[a:focus-visible]:ring-offset-2',
        className,
      )}
    >
      {/* Full-bleed photo flush with card edges */}
      <div
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={cn(
          'relative shrink-0 overflow-hidden bg-[#F4F2FA]',
          isList
            ? 'aspect-[4/3] w-full sm:w-64 sm:aspect-auto sm:min-h-[210px]'
            : 'aspect-[4/3] w-full',
        )}
      >
        {slides.length > 0 ? (
          <div
            className="flex h-full w-full transition-transform duration-300 ease-out"
            style={{ transform: `translateX(-${currentSlide * 100}%)` }}
          >
            {slides.map((slide, idx) => (
              <img
                key={`${slide.url}-${idx}`}
                src={cloudinaryDisplayUrl(slide.url, 800)}
                alt={slide.alt_text || `${item.name} in ${area}`}
                width={480}
                height={360}
                loading={isLcpPriority && idx === 0 ? 'eager' : 'lazy'}
                {...(isLcpPriority && idx === 0 ? { fetchPriority: 'high' as const } : {})}
                decoding={isLcpPriority && idx === 0 ? 'sync' : 'async'}
                onError={() => markFailed(slide.url)}
                draggable={false}
                className="h-full w-full shrink-0 select-none object-cover transition-transform duration-500 ease-out motion-safe:group-hover:scale-[1.03]"
              />
            ))}
          </div>
        ) : (
          <div
            role="img"
            aria-label={`Photo unavailable for ${item.name}`}
            className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#64748B]"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#EFEBFD] text-[#5B3FF6]">
              <Home className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
            </div>
            <p className="text-xs font-medium">
              {rawSlides.length > 0 ? 'Photo unavailable' : 'No photo yet'}
            </p>
          </div>
        )}

        {(onShowOnMap || availability || hasMultipleSlides) && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#231E5C]/35 via-[#231E5C]/10 to-transparent"
          />
        )}

        {hasMultipleSlides && (
          <>
            <button
              type="button"
              aria-label={`Previous photo of ${item.name}`}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                goToSlide(currentSlide - 1);
              }}
              className="absolute top-1/2 left-2.5 z-20 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/70 bg-white/90 text-[#231E5C] opacity-0 shadow-md backdrop-blur-xs transition-all duration-150 hover:bg-white hover:text-[#5B3FF6] focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] group-hover:opacity-100 sm:flex"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={`Next photo of ${item.name}`}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                goToSlide(currentSlide + 1);
              }}
              className="absolute top-1/2 right-2.5 z-20 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-white/70 bg-white/90 text-[#231E5C] opacity-0 shadow-md backdrop-blur-xs transition-all duration-150 hover:bg-white hover:text-[#5B3FF6] focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] group-hover:opacity-100 sm:flex"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <div
              role="group"
              aria-label={`Photos of ${item.name}`}
              className={cn(
                'absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-[#1E1B4B]/30 px-2 py-1 backdrop-blur-xs',
                onShowOnMap ? 'bottom-11' : 'bottom-3.5',
              )}
            >
              {slides.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`View photo ${idx + 1} of ${slideCount} for ${item.name}`}
                  aria-pressed={idx === currentSlide}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    goToSlide(idx);
                  }}
                  className={cn(
                    'h-1.5 rounded-full transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white',
                    idx === currentSlide ? 'w-4 bg-white' : 'w-1.5 bg-white/60 hover:bg-white/90',
                  )}
                />
              ))}
            </div>
          </>
        )}

        {/* Top-left overlays: Gender + Verified */}
        {(genderBadge || item.verification_status === 'verified') && (
          <div className="pointer-events-none absolute top-3 left-3 z-10 flex max-w-[calc(100%-4.5rem)] flex-wrap items-center gap-1.5">
            {genderBadge && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold shadow-sm backdrop-blur-xs',
                  genderBadge.className,
                )}
              >
                {genderBadge.icon}
                {genderBadge.label}
              </span>
            )}
            {item.verification_status === 'verified' && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#A7F3D0] bg-[#DCFCE7]/95 px-2.5 py-0.5 text-[11px] font-semibold text-[#047857] shadow-sm backdrop-blur-xs">
                <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                Verified
              </span>
            )}
          </div>
        )}

        {/* Top-right overlay: Save heart */}
        <SaveHeartButton
          propertyId={item.id}
          propertyName={item.name}
          onFallbackClick={() => onSaveAttempt?.(item)}
          className="border border-white/70 bg-white/95 shadow-sm"
        />

        {/* Bottom overlays: conditional Show on map (left) & beds left (right) */}
        {(onShowOnMap || availability) && (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex flex-wrap items-center justify-between gap-1.5">
            {onShowOnMap ? (
              <button
                type="button"
                aria-pressed={mapSelected}
                onClick={() => onShowOnMap(item.id)}
                className={cn(
                  'pointer-events-auto inline-flex min-h-8 items-center gap-1 rounded-full px-3 text-[11px] font-semibold shadow-sm backdrop-blur-sm transition-colors pointer-coarse:min-h-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] focus-visible:ring-offset-2',
                  mapSelected
                    ? 'bg-[#231E5C] text-white'
                    : 'border border-white/70 bg-white/95 text-[#231E5C] hover:bg-white hover:text-[#5B3FF6]',
                )}
              >
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {mapSelected ? 'Shown on map' : 'Show on map'}
                <span className="sr-only">: {item.name}</span>
              </button>
            ) : (
              <span aria-hidden="true" />
            )}

            {availability && (
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold shadow-sm backdrop-blur-sm',
                  availability.tone === 'success'
                    ? 'border-[#A7F3D0] bg-white/95 text-[#047857]'
                    : 'border-[#FDE68A] bg-[#FFFBEB]/95 text-[#B45309]',
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 shrink-0 rounded-full',
                    availability.tone === 'success' ? 'bg-[#10B981]' : 'bg-[#F59E0B]',
                  )}
                  aria-hidden="true"
                />
                {availability.label}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Card Body */}
      <div
        className={cn('flex flex-1 flex-col gap-2 px-5 pt-4 pb-4', isList && 'sm:justify-between')}
      >
        <div className="flex flex-col gap-2.5">
          <div className="space-y-1.5">
            <HeadingTag className="font-sans! text-[17px]! font-bold! leading-[1.32]! text-[#231E5C] transition-colors line-clamp-2 group-hover:text-[#5B3FF6]">
              <Link
                to={detailHref}
                className="after:absolute after:inset-0 after:z-0 focus-visible:outline-none"
              >
                {item.name}
              </Link>
            </HeadingTag>

            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-[13px] font-medium text-[#475569]">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#5B3FF6]" aria-hidden="true" />
                <span className="line-clamp-1">{area}</span>
              </p>
              {landmark && (
                <p className="flex items-center gap-1.5 text-xs text-[#64748B]">
                  <Navigation className="h-3 w-3 shrink-0 text-[#94A3B8]" aria-hidden="true" />
                  <span className="line-clamp-1">{landmark}</span>
                </p>
              )}
              {distance && <p className="pl-5 text-xs font-semibold text-[#5B3FF6]">{distance}</p>}
            </div>
          </div>

          {shownAmenities.length > 0 && (
            <ul className="flex flex-wrap items-center gap-1.5" aria-label="Key amenities">
              {shownAmenities.map((amenity) => {
                const style = getAmenityChipStyle(amenity.name);
                return (
                  <li
                    key={amenity.id}
                    className={cn(
                      'inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-tight',
                      style.className,
                    )}
                  >
                    {style.icon}
                    <span className="truncate">{amenity.name}</span>
                  </li>
                );
              })}
              {overflowAmenities > 0 && (
                <li className="inline-flex items-center rounded-full border border-[#DDD6FE] bg-[#EFEBFD] px-2.5 py-0.5 text-[11px] font-semibold leading-tight text-[#5B3FF6]">
                  +{overflowAmenities}
                  <span className="sr-only"> more</span>
                </li>
              )}
            </ul>
          )}

          {sharingTypes.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <BedDouble className="h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden="true" />
              {sharingTypes.map((type) => {
                const rent = priceBySharing.get(type);
                const hasRent = typeof rent === 'number' && Number.isFinite(rent);
                return (
                  <span
                    key={type}
                    className={cn(
                      'inline-flex flex-col rounded-lg border border-[#E6E2F2] bg-[#FAF9FE] px-2.5 py-1 leading-tight',
                      hasRent ? 'min-w-[64px]' : 'justify-center py-1.5',
                    )}
                  >
                    <span className="text-[10.5px] font-semibold text-[#64748B]">
                      {formatSharingLabel(type)}
                    </span>
                    {hasRent && (
                      <span className="mt-0.5 text-xs font-bold tabular-nums text-[#5B3FF6]">
                        {formatRupees(rent)}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="mt-auto pt-1">
          <div className="flex items-end justify-between gap-3 border-t border-[#EAE7F2] pt-3">
            {item.starting_monthly_rent !== null ? (
              <p className="min-w-0 truncate text-sm text-[#64748B]">
                <span className="block text-[11px] font-medium leading-tight text-[#64748B]">
                  From
                </span>{' '}
                <span className="text-lg font-bold tabular-nums text-[#231E5C]">
                  {formatRupees(item.starting_monthly_rent)}
                </span>{' '}
                <span className="text-xs font-medium text-[#64748B]">/mo</span>
              </p>
            ) : (
              <p className="text-sm font-bold text-[#231E5C]">Rent on request</p>
            )}
            {/* Visual pill cue; the card's title link covers the full article. */}
            <span
              aria-hidden="true"
              className={cn(
                'inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 text-xs font-semibold transition-colors duration-150',
                mapSelected
                  ? 'bg-[#5B3FF6] text-white shadow-[0_6px_14px_-6px_rgba(91,63,246,0.7)]'
                  : 'bg-[#EFEBFD] text-[#5B3FF6] group-hover:bg-[#5B3FF6] group-hover:text-white',
              )}
            >
              View stay
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
            </span>
          </div>
        </div>
      </div>
    </article>
  );
}

/** Matches `UnifiedPropertyCard` proportions so loading swaps in without layout shift. */
export function UnifiedPropertyCardSkeleton({ className }: { className?: string | undefined }) {
  const bar = 'rounded-md bg-[#ECEAF4]';
  return (
    <div
      aria-hidden="true"
      className={cn(
        'flex h-full flex-col overflow-hidden rounded-2xl border border-[#EAE7F2] bg-white motion-safe:animate-pulse',
        className,
      )}
    >
      <div className="aspect-[4/3] w-full bg-[#F1EFF7]" />
      <div className="flex flex-1 flex-col gap-2.5 p-5">
        <div className={cn(bar, 'h-5 w-3/4')} />
        <div className={cn(bar, 'h-3.5 w-1/2')} />
        <div className="flex gap-1.5 pt-1">
          <div className={cn(bar, 'h-5 w-16 rounded-full')} />
          <div className={cn(bar, 'h-5 w-20 rounded-full')} />
          <div className={cn(bar, 'h-5 w-14 rounded-full')} />
        </div>
        <div className="flex gap-1.5">
          <div className={cn(bar, 'h-9 w-16 rounded-lg')} />
          <div className={cn(bar, 'h-9 w-16 rounded-lg')} />
        </div>
        <div className="mt-auto pt-1">
          <div className="flex items-end justify-between border-t border-[#EAE7F2] pt-3">
            <div className="space-y-1.5">
              <div className={cn(bar, 'h-3 w-10')} />
              <div className={cn(bar, 'h-5 w-24')} />
            </div>
            <div className={cn(bar, 'h-9 w-24 rounded-full')} />
          </div>
        </div>
      </div>
    </div>
  );
}
