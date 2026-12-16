import { useEffect, useRef, useState, type TouchEvent } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flame,
  MapPin,
  ShieldCheck,
  Shirt,
  Sparkles,
  Utensils,
  Wifi,
} from 'lucide-react';
import { Badge } from '../ui/badge';
import { formatRupees } from '../../lib/properties-api';
import { propertyDetailPath } from '../../lib/property-detail-api';
import type { PublicPropertySearchItem } from '../../lib/public-discovery-api';
import { cn } from '../../lib/utils';

export interface FeaturedStayItem {
  property: PublicPropertySearchItem;
  isSponsored?: boolean;
  summary?: string | null;
}

export interface FeaturedStaySectionProps {
  items: FeaturedStayItem[];
}

function AmenityIcon({ icon, name }: { icon: string | null | undefined; name: string }) {
  const key = (icon || name).toLowerCase();
  if (key.includes('wifi') || key.includes('wi-fi') || key.includes('internet')) {
    return <Wifi className="h-3.5 w-3.5 text-primary-600" aria-hidden="true" />;
  }
  if (key.includes('utensil') || key.includes('meal') || key.includes('food')) {
    return <Utensils className="h-3.5 w-3.5 text-primary-600" aria-hidden="true" />;
  }
  if (key.includes('flame') || key.includes('geyser') || key.includes('hot')) {
    return <Flame className="h-3.5 w-3.5 text-primary-600" aria-hidden="true" />;
  }
  if (key.includes('study') || key.includes('book') || key.includes('desk')) {
    return <BookOpen className="h-3.5 w-3.5 text-primary-600" aria-hidden="true" />;
  }
  if (key.includes('laundry') || key.includes('wash')) {
    return <Shirt className="h-3.5 w-3.5 text-primary-600" aria-hidden="true" />;
  }
  if (key.includes('security') || key.includes('cctv') || key.includes('shield')) {
    return <ShieldCheck className="h-3.5 w-3.5 text-primary-600" aria-hidden="true" />;
  }
  return <Sparkles className="h-3.5 w-3.5 text-primary-600" aria-hidden="true" />;
}

export function FeaturedStaySection({ items }: FeaturedStaySectionProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isInteracting, setIsInteracting] = useState(false);
  const touchStartX = useRef<number | null>(null);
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

  const total = items.length;
  const safeIndex = total > 0 ? activeIndex % total : 0;

  useEffect(() => {
    if (prefersReducedMotion || isPaused || isInteracting || total <= 1) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % total);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [prefersReducedMotion, isPaused, isInteracting, total]);

  if (total === 0) {
    return null;
  }

  const current = items[safeIndex]!;
  const prop = current.property;
  const areaLabel = prop.location?.public_address_text || prop.location?.location_name || 'Sikkim';

  const handlePrev = () => setActiveIndex((prev) => (prev - 1 + total) % total);
  const handleNext = () => setActiveIndex((prev) => (prev + 1) % total);

  const handleTouchStart = (e: TouchEvent) => {
    touchStartX.current = e.changedTouches[0]?.clientX ?? null;
  };
  const handleTouchEnd = (e: TouchEvent) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = touchStartX.current - endX;
    if (delta > 40) handleNext();
    else if (delta < -40) handlePrev();
    touchStartX.current = null;
  };

  return (
    <section
      id="featured-stays"
      aria-labelledby="featured-stays-heading"
      className="relative bg-canvas py-12 sm:py-14"
      onMouseEnter={() => setIsInteracting(true)}
      onMouseLeave={() => setIsInteracting(false)}
      onFocusCapture={() => setIsInteracting(true)}
      onBlurCapture={() => setIsInteracting(false)}
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-primary-700">
                FEATURED PG
              </p>
              <span className="h-px w-14 bg-border-strong" aria-hidden="true" />
            </div>
            <h2
              id="featured-stays-heading"
              className="mt-1.5 font-heading text-2xl font-semibold tracking-tight text-primary-900 sm:text-[34px] sm:leading-tight"
            >
              Featured Stays
            </h2>
          </div>

          {total > 1 && (
            <div className="flex items-center gap-2.5">
              {!prefersReducedMotion && (
                <button
                  type="button"
                  onClick={() => setIsPaused((prev) => !prev)}
                  aria-pressed={isPaused}
                  aria-label={isPaused ? 'Resume featured stays' : 'Pause featured stays'}
                  className="sr-only focus:not-sr-only focus:rounded-full focus:border focus:border-primary-600 focus:bg-surface focus:px-3 focus:py-1.5 focus:text-xs focus:font-semibold focus:text-primary-900"
                >
                  {isPaused ? 'Resume' : 'Pause'}
                </button>
              )}
              <button
                type="button"
                onClick={handlePrev}
                aria-label="Previous featured stay"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-surface text-ink shadow-xs transition-colors hover:border-primary-300 hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                aria-label="Next featured stay"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-primary-600 bg-primary-600 text-white shadow-sm transition-colors hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* Main 55 / 45 horizontal split showcase */}
        <article
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="grid grid-cols-1 overflow-hidden rounded-3xl border border-border bg-surface shadow-card md:grid-cols-[55%_45%]"
        >
          <div className="relative aspect-[16/10] w-full overflow-hidden bg-surface-muted md:aspect-auto md:h-[360px] lg:h-[390px]">
            {prop.cover_image ? (
              <img
                key={`img-${prop.id}`}
                src={prop.cover_image.url}
                alt={prop.cover_image.alt_text || `${prop.name} in ${areaLabel}`}
                width={880}
                height={550}
                loading="lazy"
                decoding="async"
                className={cn(
                  'h-full w-full object-cover',
                  !prefersReducedMotion && 'animate-featured-fade',
                )}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-surface-muted text-sm text-muted">
                Photo unavailable
              </div>
            )}
          </div>

          <div
            key={`info-${prop.id}`}
            className={cn(
              'flex flex-col justify-between gap-4 p-6 sm:p-7 lg:p-8',
              !prefersReducedMotion && 'animate-featured-fade',
            )}
          >
            <div>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="font-heading text-2xl font-semibold leading-snug text-primary-900 sm:text-[26px]">
                  {prop.name}
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  {current.isSponsored && (
                    <Badge tone="info" className="flex items-center gap-1">
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      Sponsored
                    </Badge>
                  )}
                  {prop.verification_status === 'verified' && (
                    <Badge tone="success" className="flex items-center gap-1">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Verified Stay
                    </Badge>
                  )}
                </div>
              </div>

              <p className="mt-1.5 flex items-center gap-1.5 text-sm font-medium text-muted">
                <MapPin className="h-4 w-4 shrink-0 text-primary-600" aria-hidden="true" />
                <span>{areaLabel}</span>
              </p>

              <p className="mt-4 text-2xl font-bold tracking-tight text-primary-900 sm:text-[26px]">
                {prop.starting_monthly_rent !== null ? (
                  <>
                    {formatRupees(prop.starting_monthly_rent)}{' '}
                    <span className="text-sm font-medium text-muted">/ month</span>
                  </>
                ) : (
                  'Rent on request'
                )}
              </p>

              {prop.amenities.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {prop.amenities.slice(0, 5).map((am) => (
                    <span
                      key={am.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1 text-xs font-medium text-ink"
                    >
                      <AmenityIcon icon={am.icon} name={am.name} />
                      <span>{am.name}</span>
                    </span>
                  ))}
                </div>
              )}

              {current.summary && (
                <p className="mt-4 text-sm leading-relaxed text-muted line-clamp-3">
                  {current.summary}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <div className="flex items-center gap-2">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    prop.total_available_beds > 0 ? 'bg-success-text' : 'bg-warning-text'
                  }`}
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold text-ink">
                  {prop.total_available_beds > 0
                    ? `${prop.total_available_beds} ${
                        prop.total_available_beds === 1 ? 'bed' : 'beds'
                      } left`
                    : 'Currently full'}
                </span>
              </div>

              <Link
                to={propertyDetailPath(prop.slug)}
                className="inline-flex items-center gap-2 rounded-full bg-primary-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
              >
                <span>View Details</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </article>

        {/* Compact thumbnail preview cards below main showcase */}
        {total > 1 && (
          <div
            role="tablist"
            aria-label="Select featured stay"
            className="mt-4 flex gap-3 overflow-x-auto pb-1 no-scrollbar snap-x md:grid md:grid-cols-2 lg:grid-cols-3 md:overflow-visible md:pb-0"
          >
            {items.map((entry, idx) => {
              const itemProp = entry.property;
              const itemArea =
                itemProp.location?.public_address_text ||
                itemProp.location?.location_name ||
                'Sikkim';
              const isSelected = idx === safeIndex;

              return (
                <button
                  key={itemProp.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveIndex(idx)}
                  className={cn(
                    'flex min-w-[240px] shrink-0 snap-start items-center gap-3 rounded-2xl border p-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 md:min-w-0',
                    isSelected
                      ? 'border-primary-600 bg-[#F3EEFF] shadow-xs ring-1 ring-primary-600/25'
                      : 'border-border bg-surface hover:border-primary-300 hover:bg-surface-muted/60',
                  )}
                >
                  {itemProp.cover_image ? (
                    <img
                      src={itemProp.cover_image.url}
                      alt=""
                      width={64}
                      height={52}
                      loading="lazy"
                      decoding="async"
                      className="h-[52px] w-16 shrink-0 rounded-xl object-cover"
                    />
                  ) : (
                    <span className="flex h-[52px] w-16 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-[10px] text-muted">
                      PG
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        'block truncate text-sm font-semibold',
                        isSelected ? 'text-primary-900' : 'text-ink',
                      )}
                    >
                      {itemProp.name}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted">
                      <MapPin className="h-3 w-3 shrink-0 text-primary-600" aria-hidden="true" />
                      <span className="truncate">{itemArea}</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
