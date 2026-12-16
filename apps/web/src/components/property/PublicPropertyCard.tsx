import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  ArrowUpRight,
  Bath,
  CheckCircle2,
  Flame,
  Heart,
  Home,
  MapPin,
  Shield,
  Utensils,
  Wifi,
  Zap,
} from 'lucide-react';
import { Badge } from '../ui/badge';
import { cn } from '../../lib/utils';
import { formatRupees, type GenderPolicy } from '../../lib/properties-api';
import type { PublicPropertySearchItem } from '../../lib/public-discovery-api';
import { formatStraightLineDistance } from '../../lib/distance-text';
import { propertyDetailPath } from '../../lib/property-detail-api';

export interface PublicPropertyCardProps {
  item: PublicPropertySearchItem;
  hasActiveRoomFilters?: boolean;
  isLcpPriority?: boolean;
  headingLevel?: 'h2' | 'h3';
  onSaveAttempt?: ((item: PublicPropertySearchItem) => void) | undefined;
  className?: string | undefined;
  /** Institution selected in discovery, carried into the details page for its distance (T-27). */
  institutionId?: string | null | undefined;
}

function formatGenderLabel(policy: GenderPolicy | null): string | null {
  if (policy === 'boys') return 'Boys';
  if (policy === 'girls') return 'Girls';
  if (policy === 'coed') return 'Co-ed';
  return null;
}

function formatUpdatedAgo(iso: string | null): string {
  if (!iso) return 'Recently updated';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Recently updated';
  const diffMs = Math.max(0, Date.now() - ts);
  const diffHours = Math.floor(diffMs / 3_600_000);
  if (diffHours < 1) return 'Updated just now';
  if (diffHours < 24) return `Updated ${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Updated 1 day ago';
  if (diffDays < 30) return `Updated ${diffDays} days ago`;
  const diffMonths = Math.floor(diffDays / 30);
  return diffMonths === 1 ? 'Updated 1 month ago' : `Updated ${diffMonths} months ago`;
}

function getAmenityIcon(name: string): ReactNode {
  const lower = name.toLowerCase();
  if (lower.includes('wifi') || lower.includes('wi-fi')) {
    return <Wifi className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (lower.includes('meal') || lower.includes('food')) {
    return <Utensils className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (lower.includes('washroom') || lower.includes('bath')) {
    return <Bath className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (lower.includes('power') || lower.includes('backup')) {
    return <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  if (lower.includes('geyser') || lower.includes('hot')) {
    return <Flame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
  return <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

function isKnownBedCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function bedsLabel(count: number, matching: boolean) {
  return `${count} ${matching ? 'matching ' : ''}${count === 1 ? 'bed' : 'beds'} left`;
}

/**
 * Availability badge. `total_available_beds` covers the whole listing; `matching_available_beds`
 * only the rooms matching the active room filters. Unknown counts are never shown as zero, and
 * an unknown matching count under active filters shows no badge (the total is not a substitute).
 */
function describeAvailability(
  item: Pick<PublicPropertySearchItem, 'matching_available_beds' | 'total_available_beds'>,
  hasActiveRoomFilters: boolean,
): { label: string; tone: 'success' | 'warning' } | null {
  const total = item.total_available_beds;
  const matching = item.matching_available_beds;
  if (isKnownBedCount(total) && total === 0) return { label: 'Currently full', tone: 'warning' };
  if (hasActiveRoomFilters) {
    if (!isKnownBedCount(matching)) return null;
    return matching > 0
      ? { label: bedsLabel(matching, true), tone: 'success' }
      : { label: 'No matching beds available', tone: 'warning' };
  }
  if (isKnownBedCount(total)) return { label: bedsLabel(total, false), tone: 'success' };
  return null;
}

export function PublicPropertyCard({
  item,
  hasActiveRoomFilters = false,
  isLcpPriority = false,
  headingLevel = 'h3',
  onSaveAttempt,
  className,
  institutionId,
}: PublicPropertyCardProps) {
  const [imageError, setImageError] = useState(false);
  const [heartPulse, setHeartPulse] = useState(0);
  const HeadingTag = headingLevel;

  const areaLabel = item.location?.public_address_text || item.location?.location_name || 'Sikkim';
  const genderLabel = formatGenderLabel(item.gender_policy);
  const displayedAmenities = item.amenities.slice(0, 4);
  const overflowAmenities = Math.max(0, item.amenities.length - displayedAmenities.length);

  const availability = describeAvailability(item, hasActiveRoomFilters);

  const freshnessLabel = formatUpdatedAgo(item.last_availability_update_at ?? item.updated_at);

  // Shared with the map preview: omitted, null or non-finite distances show nothing.
  const distanceText = formatStraightLineDistance(item);

  return (
    <article
      className={cn(
        'group relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-border bg-surface shadow-card transition-[transform,box-shadow,border-color] duration-200 motion-safe:hover:-translate-y-1 hover:border-primary-600/50 hover:shadow-pop focus-within:ring-2 focus-within:ring-primary-600 focus-within:ring-offset-2',
        className,
      )}
    >
      <div>
        <div className="relative aspect-[4/3] w-full overflow-hidden bg-surface-muted">
          {item.cover_image && !imageError ? (
            <img
              src={item.cover_image.url}
              alt={item.cover_image.alt_text || `${item.name} in ${areaLabel}`}
              width={400}
              height={300}
              loading={isLcpPriority ? 'eager' : 'lazy'}
              {...(isLcpPriority ? { fetchPriority: 'high' as const } : {})}
              decoding={isLcpPriority ? 'sync' : 'async'}
              onError={() => setImageError(true)}
              className="h-full w-full object-cover transition-transform duration-500 ease-out motion-safe:group-hover:scale-110"
            />
          ) : (
            <div
              className="flex h-full w-full flex-col items-center justify-center bg-surface-muted p-4 text-center text-slate-600"
              role="img"
              aria-label={`Photo unavailable for ${item.name}`}
            >
              <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-primary-100 text-primary-700">
                <Home className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-xs font-semibold text-ink line-clamp-1">{item.name}</p>
              <p className="text-[11px] text-slate-600">{areaLabel}</p>
            </div>
          )}

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-primary-950/70 via-primary-950/10 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-3 left-3 z-10 inline-flex translate-y-2 items-center gap-1 rounded-full bg-white/95 px-3 py-1 text-[11px] font-semibold text-primary-900 opacity-0 shadow-sm transition-all duration-300 group-hover:translate-y-0 group-hover:opacity-100"
          >
            View details
            <ArrowUpRight className="h-3 w-3" />
          </span>

          <div className="pointer-events-none absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5">
            {item.verification_status === 'verified' && (
              <Badge
                tone="success"
                className="flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold shadow-sm"
              >
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                Verified
              </Badge>
            )}
            {genderLabel && (
              <span className="rounded-full bg-primary-950/85 px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-sm">
                {genderLabel}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setHeartPulse((n) => n + 1);
              onSaveAttempt?.(item);
            }}
            aria-label={`Save ${item.name}`}
            className="absolute top-2.5 right-2.5 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-surface/95 text-ink shadow-sm backdrop-blur transition-all hover:scale-110 hover:text-rose-500 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
          >
            <Heart
              key={heartPulse}
              className={cn('h-4.5 w-4.5', heartPulse > 0 && 'animate-heart-pop')}
              aria-hidden="true"
            />
          </button>
        </div>

        <div className="flex flex-col gap-2.5 p-4">
          <div>
            <HeadingTag className="font-heading text-base font-bold leading-snug text-primary-950 transition-colors line-clamp-2 group-hover:text-primary-700">
              <Link
                to={propertyDetailPath(item.slug, { institutionId })}
                className="after:absolute after:inset-0 after:z-0 focus-visible:outline-none"
              >
                {item.name}
              </Link>
            </HeadingTag>
            <p className="mt-1 flex items-center gap-1 text-xs font-medium text-muted line-clamp-1">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-primary-600" aria-hidden="true" />
              <span>{areaLabel}</span>
            </p>
            {distanceText && (
              <p className="mt-0.5 text-xs text-primary-800 font-medium">{distanceText}</p>
            )}
          </div>

          {displayedAmenities.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" aria-label="Key amenities">
              {displayedAmenities.map((amenity) => (
                <span
                  key={amenity.id}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink"
                >
                  {getAmenityIcon(amenity.name)}
                  <span>{amenity.name}</span>
                </span>
              ))}
              {overflowAmenities > 0 && (
                <span className="inline-flex items-center rounded-full bg-primary-100 px-2 py-0.5 text-[11px] font-semibold text-primary-900">
                  +{overflowAmenities}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-end justify-between gap-2 border-t border-border/70 px-4 py-3">
        <div>
          {item.starting_monthly_rent !== null ? (
            <>
              <p className="text-[11px] font-medium text-muted">Starting from</p>
              <p className="text-lg font-bold leading-tight text-primary-950">
                {formatRupees(item.starting_monthly_rent)}{' '}
                <span className="text-xs font-medium text-muted">/ month</span>
              </p>
            </>
          ) : (
            <p className="text-sm font-bold text-primary-950">Rent on request</p>
          )}
          <p className="mt-0.5 text-[11px] text-muted">{freshnessLabel}</p>
        </div>
        {availability && (
          <Badge tone={availability.tone} className="shrink-0">
            {availability.label}
          </Badge>
        )}
      </div>
    </article>
  );
}
