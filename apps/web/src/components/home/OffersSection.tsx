import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Gift,
  Info,
  Percent,
  ShieldCheck,
  Sparkles,
  Star,
  Ticket,
  TreePine,
  Users,
} from 'lucide-react';
import { Modal } from '../ui/modal';
import { cn } from '../../lib/utils';

export interface OfferCardItem {
  id: string;
  title: string;
  discountLabel?: string | undefined;
  description: string;
  eligibility?: string | undefined;
  validity?: string | undefined;
  code?: string | undefined;
  tone: 'lavender' | 'peach' | 'violet' | 'mint' | 'ivory';
  iconName?: 'star' | 'tree' | 'sparkles' | 'users' | undefined;
  artworkUrl?: string | undefined;
  href: string;
}

export interface OffersSectionProps {
  offers: OfferCardItem[];
}

const TONE_CLASSES: Record<OfferCardItem['tone'], string> = {
  lavender: 'from-[#F1ECFF] via-[#F7F4FF] to-[#EAE1FF] border-white text-primary-950',
  peach: 'from-[#FFF4EB] via-[#FFF9F4] to-[#FDE8D7] border-white text-[#3F1D0B]',
  violet: 'from-[#EDE7FF] via-[#F5F1FF] to-[#E2D6FF] border-white text-primary-950',
  mint: 'from-[#EAF9F2] via-[#F4FCF8] to-[#DCF3E8] border-white text-[#0F3325]',
  ivory: 'from-[#F5F1FF] via-[#FAF8FF] to-[#ECE4FF] border-white text-primary-950',
};

function OfferBadgeIcon({ iconName }: { iconName: OfferCardItem['iconName'] }) {
  if (iconName === 'tree')
    return <TreePine className="h-3.5 w-3.5 text-[#9A4D22]" aria-hidden="true" />;
  if (iconName === 'sparkles')
    return <Sparkles className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />;
  if (iconName === 'users')
    return <Users className="h-3.5 w-3.5 text-[#15803D]" aria-hidden="true" />;
  return <Star className="h-3.5 w-3.5 fill-[#6D4AFF] text-[#6D4AFF]" aria-hidden="true" />;
}

export function OffersSection({ offers }: OffersSectionProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [activeDot, setActiveDot] = useState(0);
  const [allOffersOpen, setAllOffersOpen] = useState(false);
  const [detailOffer, setDetailOffer] = useState<OfferCardItem | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (offers.length === 0) {
    return null;
  }

  const total = offers.length;
  const maxStepIndex = Math.max(0, total - 3);

  const handleCopy = async (offer: OfferCardItem) => {
    const code = offer.code;
    if (!code) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      }
    } catch {
      // Fallback gracefully in restricted environments while still showing preview feedback
    }
    setCopiedId(offer.id);
    setLiveAnnouncement(`Preview code ${code} copied to clipboard.`);
    if (typeof window !== 'undefined') {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
      }, 2000);
    }
  };

  const scrollToStep = (nextStep: number) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const clamped = Math.max(0, Math.min(total - 1, nextStep));
    const cardEl = scroller.children[clamped] as HTMLElement | undefined;
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (cardEl) {
      scroller.scrollTo({
        left: cardEl.offsetLeft,
        behavior: reduced ? 'auto' : 'smooth',
      });
    }
    setActiveDot(clamped);
  };

  const handleScrollSync = () => {
    const scroller = scrollerRef.current;
    if (!scroller || scroller.children.length === 0) return;
    const firstChild = scroller.children[0] as HTMLElement;
    const stepWidth = firstChild.offsetWidth + 16;
    if (stepWidth <= 0) return;
    const idx = Math.round(scroller.scrollLeft / stepWidth);
    setActiveDot(Math.max(0, Math.min(total - 1, idx)));
  };

  const benefits = [
    {
      icon: Percent,
      title: 'Student-Focused Offers',
      subtitle: 'Curated savings concepts for student stays',
    },
    {
      icon: Gift,
      title: 'Eligible Properties',
      subtitle: 'Applies only to qualifying T-49 listings',
    },
    {
      icon: Copy,
      title: 'Easy Code Copying',
      subtitle: 'Copy preview codes in one click',
    },
    {
      icon: ShieldCheck,
      title: 'Clear Offer Terms',
      subtitle: 'Transparent illustrative eligibility details',
    },
  ];

  return (
    <section
      id="offers"
      aria-labelledby="offers-heading"
      className="relative overflow-hidden bg-gradient-to-b from-[#F8F5FF] via-[#FBF9FF] to-[#F4EEFF] py-14 sm:py-16"
    >
      {/* Subtle misty Himalayan ridge artwork along section bottom */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 120"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-24 w-full text-[#DDD2FE]/55 sm:h-28"
      >
        <path
          d="M0 120 L0 86 Q180 42 360 78 Q540 34 740 72 Q960 28 1180 68 Q1320 42 1440 60 L1440 120 Z"
          fill="currentColor"
          opacity="0.55"
        />
        <path
          d="M0 120 L0 98 Q220 62 460 92 Q700 54 960 88 Q1200 50 1440 82 L1440 120 Z"
          fill="currentColor"
        />
      </svg>

      <div aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      <div className="relative z-10 mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
        {/* Section Heading */}
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#7C5CFC]/15 text-[#6D4AFF]">
                <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-primary-900">
                COUPONS &amp; OFFERS
              </p>
              <span className="h-px w-14 bg-primary-300/80" aria-hidden="true" />
            </div>
            <h2
              id="offers-heading"
              className="mt-2 font-heading text-3xl font-semibold tracking-tight text-primary-950 sm:text-[38px] sm:leading-tight"
            >
              Exclusive Offers for <span className="italic text-[#6D4AFF]">Students</span>
            </h2>
            <p className="mt-1.5 text-sm text-muted sm:text-[15px]">
              Discover special savings and seasonal offers for student accommodation across Sikkim.
            </p>
          </div>

          <Modal
            open={allOffersOpen}
            onOpenChange={setAllOffersOpen}
            title="All Diagnostic Preview Offers"
            description="Illustrative offer fixtures for T-49 design preview only. Copying a code does not apply a discount."
            trigger={
              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-full border border-primary-300 bg-white/85 px-5 py-2.5 text-xs font-semibold text-primary-950 shadow-xs transition-all hover:border-primary-600 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 sm:text-sm"
              >
                <Gift className="h-4 w-4 text-[#6D4AFF]" aria-hidden="true" />
                <span>View All Offers</span>
                <ArrowRight className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
              </button>
            }
          >
            <div className="mt-2 flex flex-col gap-3">
              {offers.map((offer) => (
                <div
                  key={`modal-${offer.id}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-canvas p-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-primary-950">
                      {offer.title}
                      {offer.discountLabel ? ` — ${offer.discountLabel}` : ''}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">{offer.description}</p>
                    {offer.eligibility && (
                      <p className="mt-1 text-[11px] text-primary-700">{offer.eligibility}</p>
                    )}
                  </div>
                  {offer.code && (
                    <button
                      type="button"
                      onClick={() => void handleCopy(offer)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-primary-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-primary-700"
                    >
                      {copiedId === offer.id ? 'Code copied!' : `Copy ${offer.code}`}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </Modal>
        </div>

        {/* Voucher Carousel with external Prev / Next circular buttons */}
        <div className="relative flex items-center gap-3">
          {total > 1 && (
            <button
              type="button"
              onClick={() => scrollToStep(Math.max(0, activeDot - 1))}
              aria-label="Previous offer"
              className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full border border-primary-200 bg-white text-primary-950 shadow-sm transition-colors hover:border-primary-500 hover:bg-primary-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 md:inline-flex"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          <div
            ref={scrollerRef}
            onScroll={handleScrollSync}
            className="flex flex-1 gap-4 overflow-x-auto pb-2 snap-x snap-mandatory scroll-smooth no-scrollbar"
          >
            {offers.map((offer) => {
              const isCopied = copiedId === offer.id;
              return (
                <article
                  key={offer.id}
                  className={cn(
                    'relative flex min-h-[246px] w-[88%] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-[22px] border-[1.5px] bg-gradient-to-br p-5 shadow-[0_14px_34px_rgba(49,46,129,0.08)] sm:w-[calc(50%-8px)] sm:p-6 lg:w-[calc((100%-32px)/3)]',
                    TONE_CLASSES[offer.tone],
                  )}
                >
                  {/* Decorative illustration (no text) anchored bottom-left */}
                  {offer.artworkUrl && (
                    <img
                      src={offer.artworkUrl}
                      alt=""
                      width={640}
                      height={360}
                      loading="lazy"
                      decoding="async"
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover object-left-bottom opacity-85"
                    />
                  )}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/35 via-white/10 to-transparent"
                  />

                  {/* Semicircular ticket cutouts + subtle dashed separator */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-4 top-[54%] border-t border-dashed border-primary-950/15"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -left-3 top-[54%] z-20 h-6 w-6 -translate-y-1/2 rounded-full border border-primary-200/70 bg-[#FAF7FF] shadow-inner"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-3 top-[54%] z-20 h-6 w-6 -translate-y-1/2 rounded-full border border-primary-200/70 bg-[#FAF7FF] shadow-inner"
                  />

                  {/* Top row: Offer pill + details trigger */}
                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/92 px-3 py-1 text-xs font-semibold text-primary-950 shadow-xs backdrop-blur-xs">
                      <OfferBadgeIcon iconName={offer.iconName} />
                      <span>{offer.title}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setDetailOffer(offer)}
                      aria-label={`Inspect terms for ${offer.title}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/80 text-primary-900/75 transition-colors hover:bg-white hover:text-primary-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
                    >
                      <Info className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Right-aligned headline & voucher action */}
                  <div className="relative z-10 mt-4 flex flex-col items-end text-right">
                    {offer.discountLabel && (
                      <h3 className="font-heading text-2xl font-bold tracking-tight sm:text-[26px]">
                        {offer.discountLabel}
                      </h3>
                    )}
                    <p className="mt-0.5 max-w-[210px] text-xs font-medium opacity-85">
                      {offer.description}
                    </p>

                    {offer.code && (
                      <div className="mt-3 flex flex-col items-end gap-2">
                        <div className="inline-flex items-center gap-2 rounded-lg border border-dashed border-primary-400/75 bg-white/95 px-3 py-1.5 text-xs font-medium text-primary-950 shadow-2xs">
                          <span>
                            Code: <strong className="font-bold tracking-wide">{offer.code}</strong>
                          </span>
                          <Copy className="h-3.5 w-3.5 text-primary-600" aria-hidden="true" />
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleCopy(offer)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#7C5CFC] to-[#6D4AFF] px-5 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:from-[#6D4AFF] hover:to-[#5B38F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Code copied!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Copy Code</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {total > 1 && (
            <button
              type="button"
              onClick={() => scrollToStep(Math.min(total - 1, activeDot + 1))}
              aria-label="Next offer"
              className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-[#7C5CFC] to-[#6D4AFF] text-white shadow-md transition-all hover:from-[#6D4AFF] hover:to-[#5B38F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 md:inline-flex"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Pagination indicators */}
        {total > 1 && (
          <div className="mt-4 flex items-center justify-center gap-2">
            {Array.from({ length: Math.max(2, maxStepIndex + 1) }, (_, idx) => (
              <button
                key={`offer-dot-${idx}`}
                type="button"
                aria-label={`Show offer set ${idx + 1}`}
                aria-current={activeDot === idx ? 'true' : undefined}
                onClick={() => scrollToStep(idx)}
                className={cn(
                  'h-2 rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600',
                  activeDot === idx ? 'w-5 bg-[#6D4AFF]' : 'w-2 bg-[#C4B5FD] hover:bg-[#A78BFA]',
                )}
              />
            ))}
          </div>
        )}

        {/* Four compact informational indicators */}
        <div className="mt-8 grid grid-cols-2 gap-4 border-t border-primary-200/70 pt-6 lg:grid-cols-4 lg:gap-0 lg:divide-x lg:divide-primary-200/80">
          {benefits.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="flex items-start gap-3 lg:px-5 first:lg:pl-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-primary-200 bg-white/85 text-[#6D4AFF]">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-primary-950 sm:text-sm">{item.title}</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-muted sm:text-xs">
                    {item.subtitle}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Accessible single-offer terms & eligibility modal */}
      <Modal
        open={detailOffer !== null}
        onOpenChange={(open) => {
          if (!open) setDetailOffer(null);
        }}
        trigger={<span className="hidden" aria-hidden="true" />}
        title={detailOffer?.title ?? 'Offer details'}
        description={detailOffer?.discountLabel ?? 'Illustrative diagnostic offer'}
      >
        {detailOffer && (
          <div className="mt-2 space-y-3 text-sm text-ink">
            <p>{detailOffer.description}</p>
            {detailOffer.code && (
              <p className="rounded-lg border border-dashed border-primary-300 bg-primary-50/50 px-3 py-2 text-xs">
                Preview code: <strong>{detailOffer.code}</strong>
              </p>
            )}
            <p className="text-xs leading-relaxed text-muted">
              {detailOffer.eligibility ??
                'Diagnostic preview fixture only. Actual offer activation and redemption belong to T-49.'}
            </p>
          </div>
        )}
      </Modal>
    </section>
  );
}
