import { useState, type ReactNode } from 'react';
import {
  Heart,
  CheckCircle2,
  MapPin,
  Wifi,
  Utensils,
  Bath,
  Zap,
  Flame,
  Shield,
  Home,
} from 'lucide-react';
import { Badge } from '../ui/badge';
import { cn } from '../../lib/utils';
import type { PropertyListing } from '../../fixtures/mock-listings';

export interface PropertyCardProps {
  listing: PropertyListing;
  isSaved?: boolean;
  onToggleSave?: (id: string) => void;
  onClick?: (listing: PropertyListing) => void;
  className?: string;
}

export function PropertyCard({
  listing,
  isSaved = false,
  onToggleSave,
  onClick,
  className,
}: PropertyCardProps) {
  const [imageError, setImageError] = useState(false);

  // Map amenities to appropriate Lucide icons
  const getAmenityIcon = (amenity: string): { icon: ReactNode; label: string } => {
    const lower = amenity.toLowerCase();
    if (lower.includes('wifi'))
      return { icon: <Wifi className="h-3.5 w-3.5" aria-hidden="true" />, label: 'WiFi' };
    if (lower.includes('meal') || lower.includes('food'))
      return { icon: <Utensils className="h-3.5 w-3.5" aria-hidden="true" />, label: 'Meals' };
    if (lower.includes('washroom') || lower.includes('bath'))
      return { icon: <Bath className="h-3.5 w-3.5" aria-hidden="true" />, label: 'Attached Bath' };
    if (lower.includes('power') || lower.includes('backup'))
      return { icon: <Zap className="h-3.5 w-3.5" aria-hidden="true" />, label: 'Power Backup' };
    if (lower.includes('geyser') || lower.includes('hot'))
      return { icon: <Flame className="h-3.5 w-3.5" aria-hidden="true" />, label: 'Geyser' };
    return { icon: <Shield className="h-3.5 w-3.5" aria-hidden="true" />, label: amenity };
  };

  const displayedAmenities = listing.amenities.slice(0, 4);
  const remainingCount = listing.amenities.length - displayedAmenities.length;

  const formattedRent = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(listing.monthlyRent);

  return (
    <article
      tabIndex={0}
      role="region"
      aria-label={`${listing.name}, ${listing.area}`}
      onClick={() => onClick?.(listing)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick?.(listing);
        }
      }}
      className={cn(
        'group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-300 bg-surface shadow-card transition-all duration-200 motion-safe:hover:-translate-y-1.5 hover:shadow-pop hover:border-primary-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2 cursor-pointer h-full',
        className,
      )}
    >
      <div>
        {/* 4:3 Aspect Ratio Image Frame with Subtle Zoom */}
        <div className="relative aspect-[4/3] w-full overflow-hidden bg-surface-muted">
          {!imageError ? (
            <img
              src={listing.coverImage}
              alt={listing.coverImageAlt || listing.name}
              loading="lazy"
              onError={() => setImageError(true)}
              className="h-full w-full object-cover transition-transform duration-300 motion-safe:group-hover:scale-105"
            />
          ) : (
            <div
              className="flex h-full w-full flex-col items-center justify-center bg-surface-muted p-4 text-center text-muted"
              aria-label="Image not available placeholder"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-100 text-primary-600 mb-2">
                <Home className="h-6 w-6" aria-hidden="true" />
              </div>
              <p className="text-xs font-semibold text-ink">{listing.name}</p>
              <p className="text-[11px] text-muted">Mountain view stay • Gangtok</p>
            </div>
          )}

          {/* Clean Badges Overlay */}
          <div className="absolute top-3 left-3 flex flex-wrap items-center gap-1.5 z-10">
            {listing.isVerified && (
              <Badge
                tone="success"
                className="shadow-sm font-semibold flex items-center gap-1 text-xs px-2.5 py-0.5 backdrop-blur-md"
              >
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                Verified
              </Badge>
            )}

            {listing.gender && (
              <span className="rounded-full bg-primary-950/80 px-2.5 py-0.5 text-[11px] font-bold text-white backdrop-blur-sm shadow-sm">
                {listing.gender}
              </span>
            )}
          </div>

          {/* Separate Favorite Action Button (44×44px Accessible Touch Target) */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSave?.(listing.id);
            }}
            aria-label={
              isSaved ? `Remove ${listing.name} from saved` : `Save ${listing.name} to favorites`
            }
            aria-pressed={isSaved}
            className="absolute top-3 right-3 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-surface/90 text-ink shadow-md backdrop-blur-md transition-all hover:bg-surface hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
          >
            <Heart
              className={cn(
                'h-5 w-5 transition-colors',
                isSaved ? 'fill-accent text-accent' : 'text-ink/70 group-hover:text-ink',
              )}
              aria-hidden="true"
            />
          </button>

          {/* Bottom Image Gradient & Sharing Types */}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-primary-950/85 via-primary-950/40 to-transparent p-3 pt-6 flex items-center justify-between text-white text-xs">
            <div className="flex items-center gap-1.5">
              {listing.sharingTypes.map((type) => (
                <span
                  key={type}
                  className="rounded-md bg-white/20 px-2 py-0.5 text-[11px] font-semibold backdrop-blur-md"
                >
                  {type}
                </span>
              ))}
            </div>

            <span className="text-[11px] font-semibold text-white/95">
              {listing.availableBeds > 0 ? `${listing.availableBeds} beds left` : 'Waitlist only'}
            </span>
          </div>
        </div>

        {/* Card Details Body */}
        <div className="p-4">
          {/* Title */}
          <h4 className="font-heading text-lg font-bold text-primary-900 line-clamp-1 group-hover:text-primary-600 transition-colors">
            {listing.name}
          </h4>

          {/* Campus & Distance */}
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span className="font-bold text-ink">{listing.area}</span>
            <span>•</span>
            <span className="line-clamp-1">{listing.distanceToCampus}</span>
          </p>

          {/* Clean Amenity Pills */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3">
            {displayedAmenities.map((amenity) => {
              const { icon, label } = getAmenityIcon(amenity);
              return (
                <span
                  key={amenity}
                  className="inline-flex items-center gap-1 rounded-md bg-surface-muted px-2 py-1 text-[11px] font-medium text-ink/80"
                  title={amenity}
                >
                  {icon}
                  <span>{label}</span>
                </span>
              );
            })}
            {remainingCount > 0 && (
              <span className="rounded-md bg-primary-100/70 px-1.5 py-1 text-[11px] font-bold text-primary-900">
                +{remainingCount}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Price & Availability Footer */}
      <div className="p-4 pt-0">
        <div className="flex items-center justify-between border-t border-border/60 pt-3">
          <div>
            <span className="text-[10px] uppercase font-bold tracking-wider text-muted block">
              Monthly Rent
            </span>
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-extrabold tracking-tight text-primary-900">
                {formattedRent}
              </span>
              <span className="text-xs text-muted font-medium">/ month</span>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1">
            <Badge
              tone={
                listing.availability.includes('Only') || listing.availability.includes('1')
                  ? 'warning'
                  : 'success'
              }
              className="text-xs font-semibold py-0.5 px-2.5"
            >
              {listing.availability}
            </Badge>
            <span className="text-[10px] text-muted font-medium tracking-tight">Demo Stay</span>
          </div>
        </div>
      </div>
    </article>
  );
}
