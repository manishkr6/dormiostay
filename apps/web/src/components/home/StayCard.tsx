import { useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  BedDouble,
  BookOpen,
  Camera,
  Car,
  CircleCheck,
  Flame,
  Home,
  MapPin,
  Shirt,
  Tag,
  Utensils,
  Wifi,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { formatStraightLineDistance } from '../../lib/distance-text';
import { formatRupees, type GenderPolicy, type SharingType } from '../../lib/properties-api';
import { propertyDetailPath } from '../../lib/property-detail-api';
import type { PublicPropertySearchItem } from '../../lib/public-discovery-api';
import { cn } from '../../lib/utils';
import { SaveHeartButton } from '../property/SaveHeartButton';

const FRAME = 'flex h-full flex-col overflow-hidden rounded-2xl border border-[#E7E5F0] bg-white';
const BADGE =
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none text-white shadow-sm';

const GENDER_BADGES: Record<GenderPolicy, { color: string; label: (category: string) => string }> =
  {
    boys: { color: 'bg-[#2563EB]', label: (category) => `Boys ${category}` },
    girls: { color: 'bg-[#E11D48]', label: (category) => `Girls ${category}` },
    coed: { color: 'bg-[#6D28D9]', label: () => 'Co-ed Stay' },
  };

const SHARING: readonly { type: SharingType; label: string }[] = [
  { type: 'single', label: 'Single' },
  { type: 'double', label: 'Double' },
  { type: 'triple', label: 'Triple' },
  { type: 'four', label: 'Four' },
];

/** Icon keys of the amenity catalog. */
const AMENITY_ICONS: Record<string, LucideIcon> = {
  'book-open': BookOpen,
  camera: Camera,
  car: Car,
  flame: Flame,
  shirt: Shirt,
  utensils: Utensils,
  wifi: Wifi,
  zap: Zap,
};

function sharingText(types: readonly SharingType[]): string | null {
  const labels = SHARING.filter(({ type }) => types.includes(type)).map(({ label }) => label);
  if (labels.length === 0) return null;
  return labels.length === 1 && labels[0] === 'Single'
    ? 'Single room'
    : `${labels.join(' / ')} sharing`;
}

const DOT_TONES = {
  open: 'text-[#047857] [&>span]:bg-[#10B981]',
  low: 'text-[#B45309] [&>span]:bg-[#F59E0B]',
  none: 'text-[#64748B] [&>span]:bg-[#94A3B8]',
} as const;

/**
 * `total_available_beds` covers the listing and `matching_available_beds` only the rooms inside
 * the active budget. An unknown count says nothing, and is never shown as zero.
 */
function availabilityOf(
  item: PublicPropertySearchItem,
  budgetActive: boolean,
): { text: string; tone: keyof typeof DOT_TONES } | null {
  const known = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0;
  if (item.total_available_beds === 0) return { text: 'Currently full', tone: 'none' };
  const beds = budgetActive ? item.matching_available_beds : item.total_available_beds;
  if (!known(beds)) return null;
  if (beds === 0) return { text: 'No matching beds', tone: 'none' };
  return beds === 1
    ? { text: '1 bed left', tone: 'low' }
    : { text: `${beds} beds open`, tone: 'open' };
}

export interface StayCardProps {
  item: PublicPropertySearchItem;
  budgetActive?: boolean;
  /** Only used without the saved-properties provider (isolated previews and tests). */
  onSaveAttempt?: ((item: PublicPropertySearchItem) => void) | undefined;
}

/** Homepage listing card. It shows only what the search API returned for this listing. */
export function StayCard({ item, budgetActive = false, onSaveAttempt }: StayCardProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const area = item.location?.public_address_text || item.location?.location_name || 'Sikkim';
  const place = [area, item.location?.landmark].filter(Boolean).join(' · ');
  const distance = formatStraightLineDistance(item);
  const availability = availabilityOf(item, budgetActive);
  const badge = item.gender_policy ? GENDER_BADGES[item.gender_policy] : null;
  const sharing = sharingText(item.sharing_types);
  const facts = [
    ...(sharing ? [{ key: 'sharing', label: sharing, icon: BedDouble }] : []),
    ...item.amenities.slice(0, 3).map((amenity) => ({
      key: amenity.id,
      label: amenity.name,
      icon: AMENITY_ICONS[amenity.icon ?? ''] ?? Tag,
    })),
  ];

  return (
    <article
      className={cn(
        FRAME,
        'group relative shadow-[0_2px_12px_rgba(15,23,42,0.04)] transition duration-200 focus-within:ring-2 focus-within:ring-[#6D4AFF] focus-within:ring-offset-2 hover:shadow-[0_12px_32px_rgba(15,23,42,0.08)] motion-safe:hover:-translate-y-0.5',
      )}
    >
      <div className="relative aspect-[16/10] w-full shrink-0 overflow-hidden bg-[#F4F3F8]">
        {item.cover_image && !imageFailed ? (
          <img
            src={item.cover_image.url}
            alt={item.cover_image.alt_text || `${item.name} in ${area}`}
            width={480}
            height={300}
            loading="lazy"
            decoding="async"
            onError={() => setImageFailed(true)}
            className="h-full w-full object-cover transition-transform duration-500 ease-out motion-safe:group-hover:scale-[1.04]"
          />
        ) : (
          <div
            role="img"
            aria-label={`Photo unavailable for ${item.name}`}
            className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#64748B]"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#6D4AFF]">
              <Home className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-xs font-medium">No photo yet</span>
          </div>
        )}
        <div className="pointer-events-none absolute left-3 right-16 top-3 z-10 flex flex-wrap gap-1.5">
          <span className={cn(BADGE, badge?.color ?? 'bg-[#1E1B4B]')}>
            {badge?.label(item.category_name) ?? item.category_name}
          </span>
          {item.verification_status === 'verified' && (
            <span className={cn(BADGE, 'bg-[#047857]')}>
              <CircleCheck className="h-3 w-3" aria-hidden="true" />
              Verified
            </span>
          )}
        </div>
        <SaveHeartButton
          propertyId={item.id}
          propertyName={item.name}
          onFallbackClick={() => onSaveAttempt?.(item)}
        />
      </div>

      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <h3 className="min-w-0 flex-1 truncate font-body text-base! font-semibold leading-6! text-[#1E1B4B]">
            <Link
              to={propertyDetailPath(item.slug)}
              title={item.name}
              className="after:absolute after:inset-0 after:z-0 focus-visible:outline-none"
            >
              {item.name}
            </Link>
          </h3>
          {availability && (
            <p
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold',
                DOT_TONES[availability.tone],
              )}
            >
              <span className="h-1.5 w-1.5 rounded-full" aria-hidden="true" />
              {availability.text}
            </p>
          )}
        </div>

        <p className="mt-1 flex items-center gap-1.5 text-[13px] text-[#64748B]">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
          <span className="truncate" title={place}>
            {place}
          </span>
        </p>
        {distance && <p className="mt-0.5 pl-5 text-xs text-[#64748B]">{distance}</p>}

        {facts.length > 0 && (
          <ul
            aria-label="Room sharing and amenities"
            className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-[#475569]"
          >
            {facts.map(({ key, label, icon: Icon }) => (
              <li key={key} className="inline-flex items-center gap-1.5">
                <Icon className="h-3.5 w-3.5 shrink-0 text-[#7C6FA8]" aria-hidden="true" />
                {label}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-auto pt-4">
          <div className="flex items-center justify-between gap-3 border-t border-[#F1EFF7] pt-3">
            <div className="min-w-0">
              {item.starting_monthly_rent !== null ? (
                <>
                  <p className="text-[#1E1B4B]">
                    <span className="text-lg font-bold">
                      {formatRupees(item.starting_monthly_rent)}
                    </span>
                    <span className="text-xs text-[#64748B]"> /mo</span>
                  </p>
                  <p className="text-[11px] leading-4 text-[#64748B]">Starting rent</p>
                </>
              ) : (
                <p className="text-sm font-semibold text-[#1E1B4B]">Rent on request</p>
              )}
            </div>
            {/* The title link covers the whole card, so this is its visual cue, not a second link. */}
            <span
              aria-hidden="true"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#D4CCFA] bg-white px-4 py-2 text-[13px] font-semibold text-[#4C2FD9] transition-colors duration-200 group-hover:border-[#6D4AFF] group-hover:bg-[#6D4AFF] group-hover:text-white"
            >
              View Stay
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </div>
        </div>
      </div>
    </article>
  );
}

/** Same proportions as `StayCard`, so results replace it without a jump. */
export function StayCardSkeleton({ className }: { className?: string | undefined }) {
  const bar = 'rounded-md bg-[#ECEAF4]';
  return (
    <div aria-hidden="true" className={cn(FRAME, 'motion-safe:animate-pulse', className)}>
      <div className="aspect-[16/10] w-full bg-[#F1EFF7]" />
      <div className="p-4 sm:p-5">
        <div className="flex h-6 items-center justify-between gap-6">
          <div className={cn(bar, 'h-4 w-1/2')} />
          <div className={cn(bar, 'h-3 w-20')} />
        </div>
        <div className={cn(bar, 'mt-2 h-4 w-2/3')} />
        <div className={cn(bar, 'mt-4 h-4 w-5/6')} />
        <div className="mt-4 flex items-center justify-between border-t border-[#F1EFF7] pt-3">
          <div className={cn(bar, 'h-6 w-24')} />
          <div className="h-11 w-28 rounded-full bg-[#ECEAF4]" />
        </div>
      </div>
    </div>
  );
}
