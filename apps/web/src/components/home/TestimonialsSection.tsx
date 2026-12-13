import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Info, MapPin, MessageSquareQuote, Star } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface TestimonialItem {
  id: string;
  displayName: string;
  quote: string;
  institution?: string | undefined;
  locationLabel?: string | undefined;
  avatarUrl?: string | undefined;
  rating?: number | undefined;
  isPlaceholder?: boolean | undefined;
}

export interface TestimonialsSectionProps {
  testimonials: TestimonialItem[];
}

const AVATAR_TONES = [
  'bg-gradient-to-br from-[#EDE9FE] to-[#DDD6FE] text-[#312E81]',
  'bg-gradient-to-br from-[#E0E7FF] to-[#C7D2FE] text-[#312E81]',
  'bg-gradient-to-br from-[#F3E8FF] to-[#E9D5FF] text-[#4C1D95]',
  'bg-gradient-to-br from-[#DCFCE7] to-[#BBF7D0] text-[#14532D]',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export function TestimonialsSection({ testimonials }: TestimonialsSectionProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [activeOffset, setActiveOffset] = useState(0);
  const [isDesktop, setIsDesktop] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
    return window.matchMedia('(min-width: 1024px)').matches;
  });
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mqMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mqDesk = window.matchMedia('(min-width: 1024px)');
    const onMotion = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    const onDesk = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mqMotion.addEventListener?.('change', onMotion);
    mqDesk.addEventListener?.('change', onDesk);
    return () => {
      mqMotion.removeEventListener?.('change', onMotion);
      mqDesk.removeEventListener?.('change', onDesk);
    };
  }, []);

  if (testimonials.length === 0) {
    return null;
  }

  const total = testimonials.length;
  const maxDesktopOffset = Math.max(0, total - 3);
  const maxOffset = isDesktop ? maxDesktopOffset : Math.max(0, total - 1);
  const clampedOffset = Math.max(0, Math.min(maxOffset, activeOffset));
  const highlightedIndex =
    isDesktop && total >= 3 ? Math.min(total - 1, clampedOffset + 1) : clampedOffset;
  const hasPlaceholders = testimonials.some((t) => t.isPlaceholder);

  const scrollToOffset = (nextOffset: number) => {
    const track = trackRef.current;
    const target = Math.max(0, Math.min(maxOffset, nextOffset));
    if (track) {
      const cardEl = track.children[target] as HTMLElement | undefined;
      if (cardEl) {
        track.scrollTo?.({
          left: cardEl.offsetLeft,
          behavior: prefersReducedMotion ? 'auto' : 'smooth',
        });
      }
    }
    setActiveOffset(target);
  };

  const handleScrollSync = () => {
    const track = trackRef.current;
    if (!track || track.children.length === 0) return;
    const first = track.children[0] as HTMLElement;
    const step = first.offsetWidth + 20;
    if (step <= 0) return;
    const idx = Math.round(track.scrollLeft / step);
    setActiveOffset(Math.max(0, Math.min(maxOffset, idx)));
  };

  return (
    <section
      id="testimonials"
      aria-labelledby="testimonials-heading"
      className="border-b border-border bg-canvas py-14 sm:py-16"
    >
      <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
        {/* Centered Heading */}
        <div className="mx-auto mb-10 flex max-w-2xl flex-col items-center text-center">
          <div className="flex items-center justify-center gap-3">
            <span className="h-px w-10 bg-border-strong sm:w-14" aria-hidden="true" />
            <span className="inline-flex items-center gap-2 rounded-full bg-[#F3EEFF] px-3.5 py-1 text-[11px] font-bold uppercase tracking-[0.2em] text-primary-900">
              <MessageSquareQuote className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
              <span>TENANT EXPERIENCES</span>
            </span>
            <span className="h-px w-10 bg-border-strong sm:w-14" aria-hidden="true" />
          </div>

          <h2
            id="testimonials-heading"
            className="mt-3 font-heading text-3xl font-semibold tracking-tight text-primary-950 sm:text-[40px] sm:leading-tight"
          >
            What Our <span className="italic text-[#6D4AFF]">Tenants Say</span>
          </h2>

          <p className="mt-2 text-sm text-muted sm:text-base">
            Discover student experiences with finding their next home through DormioStay.
          </p>
        </div>

        {/* Carousel with External Circular Arrows */}
        <div className="relative flex items-center gap-3">
          {total > 1 && (
            <button
              type="button"
              onClick={() => scrollToOffset(clampedOffset - 1)}
              disabled={clampedOffset <= 0}
              aria-label="Previous testimonials"
              className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full border border-primary-200 bg-surface text-primary-950 shadow-sm transition-colors hover:border-primary-500 hover:bg-primary-100/40 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 md:inline-flex"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          <div
            ref={trackRef}
            onScroll={handleScrollSync}
            className="flex flex-1 gap-5 overflow-x-auto py-2 snap-x snap-mandatory scroll-smooth no-scrollbar"
          >
            {testimonials.map((item, idx) => {
              const isHighlighted = idx === highlightedIndex;
              const avatarTone = AVATAR_TONES[idx % AVATAR_TONES.length]!;
              return (
                <article
                  key={item.id}
                  className={cn(
                    'flex min-h-[252px] w-[88%] shrink-0 snap-start flex-col justify-between rounded-[22px] border p-6 transition-all duration-400 sm:w-[calc((100%-20px)/2)] lg:w-[calc((100%-40px)/3)]',
                    isHighlighted
                      ? 'border-[#C4B5FD] bg-[#F5F1FF] shadow-[0_14px_34px_rgba(109,74,255,0.10)] motion-safe:-translate-y-0.5'
                      : 'border-border bg-surface shadow-card',
                  )}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <span
                          aria-hidden="true"
                          className="font-heading text-4xl leading-none font-bold text-[#C4B5FD] select-none"
                        >
                          &ldquo;
                        </span>
                        {typeof item.rating === 'number' && !item.isPlaceholder && (
                          <div
                            className="flex items-center gap-0.5 text-amber-500"
                            aria-label={`Rated ${item.rating} out of 5`}
                          >
                            {Array.from({ length: item.rating }).map((_, i) => (
                              <Star
                                key={i}
                                className="h-3.5 w-3.5 fill-current"
                                aria-hidden="true"
                              />
                            ))}
                          </div>
                        )}
                      </div>

                      {item.isPlaceholder && (
                        <span className="rounded-full bg-[#EDE9FE] px-2.5 py-0.5 text-[11px] font-semibold text-primary-900">
                          Sample Review
                        </span>
                      )}
                    </div>

                    <p className="mt-2 text-sm leading-relaxed text-ink/90">
                      &ldquo;{item.quote}&rdquo;
                    </p>
                  </div>

                  <div className="mt-5 flex items-center justify-between gap-3 border-t border-border/70 pt-4">
                    <div className="flex items-center gap-3 min-w-0">
                      {item.avatarUrl ? (
                        <img
                          src={item.avatarUrl}
                          alt={item.displayName}
                          width={60}
                          height={60}
                          loading="lazy"
                          decoding="async"
                          className="h-14 w-14 shrink-0 rounded-full object-cover ring-2 ring-white sm:h-[60px] sm:w-[60px]"
                        />
                      ) : (
                        <span
                          className={cn(
                            'flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-sm font-bold ring-2 ring-white sm:h-[60px] sm:w-[60px]',
                            avatarTone,
                          )}
                        >
                          {getInitials(item.displayName)}
                        </span>
                      )}
                      <div className="min-w-0">
                        <h3 className="truncate font-heading text-base font-bold text-primary-950">
                          {item.displayName}
                        </h3>
                        {item.institution && (
                          <p className="truncate text-xs text-muted">{item.institution}</p>
                        )}
                      </div>
                    </div>

                    {item.locationLabel && (
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary-900">
                        <MapPin className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
                        <span>{item.locationLabel}</span>
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {total > 1 && (
            <button
              type="button"
              onClick={() => scrollToOffset(clampedOffset + 1)}
              disabled={clampedOffset >= maxOffset}
              aria-label="Next testimonials"
              className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-[#7C5CFC] to-[#6D4AFF] text-white shadow-md transition-all hover:from-[#6D4AFF] hover:to-[#5B38F5] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 md:inline-flex"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Pagination Dots */}
        {maxOffset > 0 && (
          <div
            className="mt-5 flex items-center justify-center gap-2"
            aria-label="Testimonial pages"
          >
            {Array.from({ length: maxOffset + 1 }).map((_, idx) => (
              <button
                key={`test-dot-${idx}`}
                type="button"
                aria-label={`Show testimonial group ${idx + 1}`}
                aria-current={idx === clampedOffset ? 'true' : undefined}
                onClick={() => scrollToOffset(idx)}
                className={cn(
                  'h-2 rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600',
                  idx === clampedOffset
                    ? 'w-5 bg-[#6D4AFF]'
                    : 'w-2 bg-[#C4B5FD] hover:bg-[#A78BFA]',
                )}
              />
            ))}
          </div>
        )}

        {/* Concise section-level diagnostic notice when placeholder items are shown */}
        {hasPlaceholders && (
          <div className="mt-6 flex justify-center">
            <p className="inline-flex items-center gap-2 rounded-full border border-primary-200/80 bg-[#F3EEFF]/80 px-4 py-1.5 text-center text-xs font-medium text-primary-900">
              <Info className="h-3.5 w-3.5 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
              <span>
                These are sample testimonials for design demonstration only, not actual tenant
                endorsements.
              </span>
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
