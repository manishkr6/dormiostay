import { useState, useEffect, useRef, useCallback, type TouchEvent } from 'react';
import {
  Heart,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Wifi,
  Utensils,
  Bath,
  Zap,
  Flame,
  Shield,
  ArrowRight,
  Sparkles,
  Home,
} from 'lucide-react';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { cn } from '../../lib/utils';
import { MOCK_LISTINGS, type PropertyListing } from '../../fixtures/mock-listings';

export interface FeaturedResidencesSectionProps {
  onViewResidence?: (listing: PropertyListing) => void;
  onToggleSave?: (listingId: string) => void;
  savedIds?: Set<string>;
  className?: string;
}

export function FeaturedResidencesSection({
  onViewResidence,
  onToggleSave,
  savedIds = new Set(),
  className,
}: FeaturedResidencesSectionProps) {
  // Filter demo listings marked as featured
  const featuredListings = MOCK_LISTINGS.filter((l) => l.isFeatured);
  const total = featuredListings.length;

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [imageErrors, setImageErrors] = useState<Record<string, boolean>>({});

  // Touch tracking for mobile swipe
  const touchStartXRef = useRef<number | null>(null);
  const touchEndXRef = useRef<number | null>(null);

  // Check prefers-reduced-motion
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    const listener = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };
    mediaQuery.addEventListener?.('change', listener);
    return () => mediaQuery.removeEventListener?.('change', listener);
  }, []);

  // Safe navigation handlers
  const handleNext = useCallback(() => {
    setCurrentIndex((prev) => (prev + 1) % total);
  }, [total]);

  const handlePrev = useCallback(() => {
    setCurrentIndex((prev) => (prev - 1 + total) % total);
  }, [total]);

  const handleGoToSlide = useCallback((index: number) => {
    setCurrentIndex(index);
  }, []);

  // Autoplay timer with 5.5s interval
  useEffect(() => {
    if (prefersReducedMotion || isHovered || isFocused || total <= 1) {
      return;
    }

    let isVisible = true;
    const handleVisibilityChange = () => {
      isVisible = !document.hidden;
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const interval = setInterval(() => {
      if (isVisible) {
        setCurrentIndex((prev) => (prev + 1) % total);
      }
    }, 3000);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [prefersReducedMotion, isHovered, isFocused, total, currentIndex]);

  // Touch swipe handling
  const handleTouchStart = (e: TouchEvent) => {
    touchStartXRef.current = e.targetTouches[0]?.clientX ?? null;
  };

  const handleTouchMove = (e: TouchEvent) => {
    touchEndXRef.current = e.targetTouches[0]?.clientX ?? null;
  };

  const handleTouchEnd = () => {
    if (touchStartXRef.current === null || touchEndXRef.current === null) return;
    const diff = touchStartXRef.current - touchEndXRef.current;
    // 40px threshold for swipe
    if (diff > 40) {
      handleNext();
    } else if (diff < -40) {
      handlePrev();
    }
    touchStartXRef.current = null;
    touchEndXRef.current = null;
  };

  if (total === 0) return null;

  const currentListing = featuredListings[currentIndex]!;
  const isSaved = savedIds.has(currentListing.id);

  // Icon mapping for up to 4 key amenities
  const getAmenityIcon = (amenity: string) => {
    const lower = amenity.toLowerCase();
    if (lower.includes('wifi')) return <Wifi className="h-4 w-4" aria-hidden="true" />;
    if (lower.includes('meal') || lower.includes('food'))
      return <Utensils className="h-4 w-4" aria-hidden="true" />;
    if (lower.includes('washroom') || lower.includes('bath'))
      return <Bath className="h-4 w-4" aria-hidden="true" />;
    if (lower.includes('power') || lower.includes('backup'))
      return <Zap className="h-4 w-4" aria-hidden="true" />;
    if (lower.includes('geyser') || lower.includes('hot'))
      return <Flame className="h-4 w-4" aria-hidden="true" />;
    return <Shield className="h-4 w-4" aria-hidden="true" />;
  };

  const formattedRent = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(currentListing.monthlyRent);

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Featured Residences"
      className={cn('w-full bg-[#FAF9F6] py-12 sm:py-16 transition-colors', className)}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-8">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-primary-600 bg-primary-100/60 px-3 py-1 rounded-full mb-2">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Promoted Accommodations</span>
            </div>
            <h2 className="font-heading text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
              Featured Residences
            </h2>
            <p className="text-sm sm:text-base text-slate-600 mt-1 max-w-xl leading-relaxed">
              Discover highlighted student stays selected for greater visibility.
            </p>
          </div>

          {/* Carousel Navigation Arrow Controls (Accessible, 44x44px touch targets) */}
          <div className="flex items-center gap-3 shrink-0">
            <span
              className="text-xs font-semibold text-slate-600 hidden sm:inline"
              aria-live="polite"
            >
              {currentIndex + 1} of {total}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Previous featured residence"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 shadow-sm transition-all hover:bg-slate-50 hover:text-primary-600 hover:border-primary-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 active:scale-95 cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Next featured residence"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 shadow-sm transition-all hover:bg-slate-50 hover:text-primary-600 hover:border-primary-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 active:scale-95 cursor-pointer"
              >
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* MANDATORY HORIZONTAL SHOWCASE CARD (Desktop: Image LEFT 45% / Info RIGHT 55% inside ONE card) */}
        <div
          role="group"
          aria-roledescription="slide"
          aria-label={`${currentIndex + 1} of ${total}: ${currentListing.name}`}
          className="relative mx-auto max-w-[1180px] overflow-hidden rounded-[24px] border border-slate-200/90 bg-white shadow-[0_12px_36px_rgba(15,23,42,0.08)] transition-all duration-300 hover:shadow-[0_16px_44px_rgba(15,23,42,0.12)]"
        >
          <div className="flex flex-col lg:flex-row min-h-[420px]">
            {/* 1. LEFT IMAGE SECTION (Desktop: ~45% width, fill with object-cover) */}
            <div className="relative w-full lg:w-[45%] shrink-0 overflow-hidden bg-slate-100 min-h-[260px] sm:min-h-[320px] lg:min-h-full">
              {!imageErrors[currentListing.id] ? (
                <img
                  src={currentListing.coverImage}
                  alt={currentListing.coverImageAlt || currentListing.name}
                  loading="eager"
                  onError={() => setImageErrors((prev) => ({ ...prev, [currentListing.id]: true }))}
                  className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
                />
              ) : (
                <div
                  className="flex h-full w-full min-h-[260px] flex-col items-center justify-center bg-slate-100 p-6 text-center text-slate-500"
                  aria-label="Image not available"
                >
                  <Home className="h-12 w-12 text-primary-500 mb-2" aria-hidden="true" />
                  <p className="text-sm font-bold text-slate-800">{currentListing.name}</p>
                  <p className="text-xs text-slate-600 mt-0.5">{currentListing.area}, Sikkim</p>
                </div>
              )}

              {/* Clear SPONSORED Badge (Promoted Listing Indicator) */}
              <div className="absolute top-4 left-4 z-10">
                <span
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-900/85 backdrop-blur-md px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-amber-300 shadow-md border border-amber-300/30"
                  aria-label="Sponsored promotional listing"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                  <span>Sponsored</span>
                </span>
              </div>

              {/* Room Sharing Tag Overlay on Image Bottom-Left */}
              <div className="absolute bottom-4 left-4 z-10 flex flex-wrap gap-1.5">
                {currentListing.sharingTypes.map((type) => (
                  <span
                    key={type}
                    className="inline-flex items-center rounded-md bg-black/60 backdrop-blur-md px-2.5 py-1 text-xs font-semibold text-white border border-white/20"
                  >
                    {type} Sharing
                  </span>
                ))}
              </div>
            </div>

            {/* 2. RIGHT INFORMATION SECTION (Desktop: ~55% width, clear hierarchy & spacing) */}
            <div className="flex w-full lg:w-[55%] flex-col justify-between p-6 sm:p-8 lg:p-10 bg-white">
              <div>
                {/* Locality & Campus Proximity + Accessible Isolated Save Button */}
                <div className="flex items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-600">
                    <MapPin className="h-4 w-4 text-rose-500 shrink-0" aria-hidden="true" />
                    <span className="font-extrabold text-slate-900">{currentListing.area}</span>
                    <span className="text-slate-600">•</span>
                    <span className="text-slate-600">{currentListing.distanceToCampus}</span>
                  </div>

                  {/* Separate Accessible Save Action (Heart button) */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSave?.(currentListing.id);
                    }}
                    aria-label={
                      isSaved
                        ? `Remove ${currentListing.name} from saved`
                        : `Save ${currentListing.name} to favorites`
                    }
                    aria-pressed={isSaved}
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm transition-all hover:bg-rose-50 hover:border-rose-200 hover:text-rose-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 active:scale-92 cursor-pointer shrink-0"
                  >
                    <Heart
                      className={cn(
                        'h-5 w-5 transition-transform',
                        isSaved ? 'fill-rose-500 text-rose-500 scale-110' : 'text-slate-600',
                      )}
                      aria-hidden="true"
                    />
                  </button>
                </div>

                {/* Property Name */}
                <h3
                  onClick={() => onViewResidence?.(currentListing)}
                  className="font-heading text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 mt-2.5 leading-snug cursor-pointer hover:text-primary-600 transition-colors"
                >
                  {currentListing.name}
                </h3>

                {/* Short Accommodation Description */}
                <p className="text-slate-600 text-sm sm:text-base leading-relaxed mt-2.5">
                  {currentListing.tagline}
                </p>

                {/* Key Amenities (Up to 4 with clean icons) */}
                <div className="mt-5">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                    Key Residence Amenities
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {currentListing.amenities.slice(0, 4).map((amenity) => (
                      <span
                        key={amenity}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        <span className="text-primary-600">{getAmenityIcon(amenity)}</span>
                        <span>{amenity}</span>
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Bottom Divider & Pricing / Action Section */}
              <div className="mt-6 pt-5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="space-y-1">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    Monthly Rent
                  </span>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                      {formattedRent}
                    </span>
                    <span className="text-xs sm:text-sm font-semibold text-slate-500">/ month</span>
                  </div>
                  {currentListing.availability && (
                    <div className="pt-0.5">
                      <Badge
                        tone={
                          currentListing.availability.includes('Only') ||
                          currentListing.availability.includes('1')
                            ? 'warning'
                            : 'success'
                        }
                      >
                        {currentListing.availability}
                      </Badge>
                    </div>
                  )}
                </div>

                {/* Primary Action Button: "View residence" */}
                <Button
                  variant="primary"
                  size="large"
                  onClick={() => onViewResidence?.(currentListing)}
                  className="w-full sm:w-auto px-7 py-3.5 text-base font-bold bg-primary-600 hover:bg-primary-700 text-white shadow-md hover:shadow-primary-600/30 transition-all rounded-xl inline-flex items-center justify-center gap-2"
                  aria-label={`View residence details for ${currentListing.name}`}
                >
                  <span>View residence</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>
          </div>
        </div>

        {/* Pagination Dots Indicator */}
        <div
          role="tablist"
          aria-label="Featured residences pagination"
          className="mt-6 flex items-center justify-center gap-2"
        >
          {featuredListings.map((item, idx) => {
            const isActive = currentIndex === idx;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={`Go to slide ${idx + 1}: ${item.name}`}
                onClick={() => handleGoToSlide(idx)}
                className={cn(
                  'h-2.5 rounded-full transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 cursor-pointer',
                  isActive
                    ? 'w-8 bg-primary-600 shadow-sm'
                    : 'w-2.5 bg-slate-300 hover:bg-slate-400',
                )}
              />
            );
          })}
        </div>
      </div>
    </section>
  );
}
