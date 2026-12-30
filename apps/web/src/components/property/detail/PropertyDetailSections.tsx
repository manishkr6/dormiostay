// T-27 property detail sections. Every value shown comes from the public details response or the
// public catalog/search APIs; missing information is stated honestly and nothing is invented.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  BadgeCheck,
  BedDouble,
  BedSingle,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Cigarette,
  Clock,
  Flag,
  GraduationCap,
  Grid2x2,
  Info,
  MapPin,
  Navigation,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  UtensilsCrossed,
  UserRound,
} from 'lucide-react';
import { amenityIcon } from '../../../lib/amenity-icons';
import { formatStraightLineDistance } from '../../../lib/distance-text';
import type { PublicInstitution } from '../../../lib/master-data-api';
import {
  formatRupees,
  sharingLabel,
  type GenderPolicy,
  type RoomConfiguration,
  type SharingType,
} from '../../../lib/properties-api';
import type { PublicPropertyDetail } from '../../../lib/property-detail-api';
import {
  foodPolicyLabel,
  genderPolicyLabel,
  smokingPolicyLabel,
  visitorPolicyLabel,
} from '../../../lib/property-policy-labels';
import type { PublicPropertySearchItem } from '../../../lib/public-discovery-api';
import { cn } from '../../../lib/utils';
import { Badge } from '../../ui/badge';
import { UnifiedPropertyCard, UnifiedPropertyCardSkeleton } from '../UnifiedPropertyCard';
import { SaveHeartButton } from '../SaveHeartButton';
import { PropertyLocationMap } from './PropertyLocationMap';
import {
  formatCurfew,
  localityText,
  rentText,
  scrollBehavior,
  type PropertySummary,
} from '../../../lib/property-detail-format';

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

function genderBadgeTone(policy: GenderPolicy | null): string {
  if (policy === 'girls') return 'border-[#FBCFE8] bg-[#FDF2F8] text-[#BE185D]';
  if (policy === 'boys') return 'border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8]';
  if (policy === 'coed') return 'border-[#DDD6FE] bg-[#F5F3FF] text-[#5B3FF6]';
  return 'border-[#EAE7F2] bg-[#F7F6FB] text-[#475569]';
}

function getAmenityTone(name: string): { icon: string; hover: string } {
  const lower = name.toLowerCase();
  if (lower.includes('cctv') || lower.includes('security')) {
    return {
      icon: 'bg-[#FFE4E6] text-[#BE123C] ring-[#FECDD3]',
      hover: 'hover:border-[#FDA4AF]',
    };
  }
  if (
    lower.includes('geyser') ||
    lower.includes('hot') ||
    lower.includes('power') ||
    lower.includes('backup')
  ) {
    return {
      icon: 'bg-[#FEF3C7] text-[#B45309] ring-[#FDE68A]',
      hover: 'hover:border-[#FCD34D]',
    };
  }
  if (
    lower.includes('laundry') ||
    lower.includes('wash') ||
    lower.includes('wifi') ||
    lower.includes('wi-fi')
  ) {
    return {
      icon: 'bg-[#E0F2FE] text-[#0369A1] ring-[#BAE6FD]',
      hover: 'hover:border-[#7DD3FC]',
    };
  }
  if (lower.includes('meal') || lower.includes('food')) {
    return {
      icon: 'bg-[#DCFCE7] text-[#047857] ring-[#A7F3D0]',
      hover: 'hover:border-[#6EE7B7]',
    };
  }
  if (lower.includes('parking')) {
    return {
      icon: 'bg-[#E0E7FF] text-[#3730A3] ring-[#C7D2FE]',
      hover: 'hover:border-[#A5B4FC]',
    };
  }
  if (lower.includes('study') || lower.includes('desk')) {
    return {
      icon: 'bg-[#EDE9FE] text-[#6D28D9] ring-[#DDD6FE]',
      hover: 'hover:border-[#C4B5FD]',
    };
  }
  return {
    icon: 'bg-[#EFEBFD] text-[#5B3FF6] ring-[#DDD6FE]',
    hover: 'hover:border-[#C4B5FD]',
  };
}

function SharingIcon({ type }: { type: SharingType }) {
  if (type === 'single') return <BedSingle className="h-5 w-5" aria-hidden="true" />;
  if (type === 'triple') return <Users className="h-5 w-5" aria-hidden="true" />;
  if (type === 'four') return <Grid2x2 className="h-5 w-5" aria-hidden="true" />;
  return <BedDouble className="h-5 w-5" aria-hidden="true" />;
}

// ---------------------------------------------------------------------------------------------
// Shared layout pieces
// ---------------------------------------------------------------------------------------------

export function DetailSection({
  id,
  title,
  description,
  children,
  className,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className={cn(
        'scroll-mt-4 rounded-3xl border border-[#EAE7F2] bg-white p-5 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_10px_28px_-16px_rgba(35,30,92,0.1)] sm:p-7 lg:scroll-mt-[68px]',
        className,
      )}
    >
      <h2
        id={`${id}-heading`}
        tabIndex={-1}
        className="font-heading text-[22px]! font-bold! leading-tight! text-[#231E5C] focus:outline-none sm:text-[25px]!"
      >
        {title}
      </h2>
      {description && <p className="mt-1 text-sm text-[#64748B]">{description}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

const SECTION_LINKS = [
  { id: 'overview', label: 'Overview', icon: Info },
  { id: 'rooms', label: 'Rooms', icon: BedDouble },
  { id: 'amenities', label: 'Amenities', icon: Sparkles },
  { id: 'house-rules', label: 'House rules', icon: ShieldCheck },
  { id: 'location', label: 'Location', icon: MapPin },
  { id: 'reviews', label: 'Reviews', icon: Star },
] as const;

type SectionId = (typeof SECTION_LINKS)[number]['id'];

/** In-page frosted navigation pill rail clearing the sticky header with live active scroll-spy. */
export function SectionNav({ showReviews = true }: { showReviews?: boolean }) {
  const links = showReviews ? SECTION_LINKS : SECTION_LINKS.filter((link) => link.id !== 'reviews');
  const [activeId, setActiveId] = useState<SectionId>('overview');
  const isProgrammaticRef = useRef(false);
  const unlockTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let rafId: number | null = null;
    const updateActive = () => {
      rafId = null;
      if (isProgrammaticRef.current) return;
      const offset = 200;
      const nearBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 40;
      if (nearBottom) {
        const lastAvailable = [...SECTION_LINKS]
          .reverse()
          .find((link) => document.getElementById(link.id));
        if (lastAvailable) setActiveId(lastAvailable.id);
        return;
      }
      let current: SectionId = SECTION_LINKS[0].id;
      for (const link of SECTION_LINKS) {
        const el = document.getElementById(link.id);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= offset) {
          current = link.id;
        }
      }
      setActiveId(current);
    };
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateActive);
    };
    const onScrollEnd = () => {
      isProgrammaticRef.current = false;
      if (unlockTimerRef.current !== null) {
        window.clearTimeout(unlockTimerRef.current);
        unlockTimerRef.current = null;
      }
      updateActive();
    };
    updateActive();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('scrollend', onScrollEnd, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('scrollend', onScrollEnd);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (unlockTimerRef.current !== null) window.clearTimeout(unlockTimerRef.current);
    };
  }, []);

  const go = (id: SectionId) => {
    setActiveId(id);
    isProgrammaticRef.current = true;
    if (unlockTimerRef.current !== null) window.clearTimeout(unlockTimerRef.current);
    unlockTimerRef.current = window.setTimeout(() => {
      isProgrammaticRef.current = false;
      unlockTimerRef.current = null;
    }, 800);
    const section = document.getElementById(id);
    if (!section) return;
    section.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    document.getElementById(`${id}-heading`)?.focus({ preventScroll: true });
  };
  return (
    <nav
      aria-label="Property sections"
      className="z-20 rounded-2xl border border-[#EAE7F2] bg-white/95 p-1.5 shadow-[0_4px_18px_-8px_rgba(35,30,92,0.12)] backdrop-blur-md lg:sticky lg:top-[96px]"
    >
      <ul className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {links.map((link) => {
          const Icon = link.icon;
          const isActive = activeId === link.id;
          return (
            <li key={link.id} className="shrink-0 sm:flex-auto">
              <a
                href={`#${link.id}`}
                aria-current={isActive ? 'location' : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  go(link.id);
                }}
                className={cn(
                  'inline-flex min-h-10 w-full items-center justify-center gap-1 rounded-xl px-2.5 text-[13px] font-semibold whitespace-nowrap transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] xl:gap-1.5 xl:px-3.5 xl:text-sm',
                  isActive
                    ? 'bg-[#EFEBFD] text-[#5B3FF6] shadow-[0_1px_2px_rgba(91,63,246,0.12)]'
                    : 'text-[#475569] hover:bg-[#F7F6FB] hover:text-[#231E5C]',
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {link.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function PropertyBadges({ detail }: { detail: PublicPropertyDetail }) {
  const gender = genderPolicyLabel(detail.gender_policy);
  const ratingCount = detail.rating_count ?? 0;
  const ratingAvg = detail.rating_avg;
  const showRating =
    !detail.is_preview && ratingCount > 0 && ratingAvg !== null && ratingAvg !== undefined;
  const jumpToReviews = () => {
    const section = document.getElementById('reviews');
    if (!section) return;
    section.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    document.getElementById('reviews-heading')?.focus({ preventScroll: true });
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      {detail.verification_status === 'verified' && (
        <span className="inline-flex items-center gap-1 rounded-full border border-[#A7F3D0] bg-[#DCFCE7] px-2.5 py-0.5 text-xs font-semibold text-[#047857]">
          <BadgeCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Verified
        </span>
      )}
      {detail.category_name && (
        <span className="inline-flex items-center gap-1 rounded-full border border-[#DDD6FE] bg-[#EFEBFD] px-2.5 py-0.5 text-xs font-semibold text-[#5B3FF6]">
          <Building2 className="h-3 w-3 shrink-0" aria-hidden="true" />
          {detail.category_name}
        </span>
      )}
      {gender && (
        <span
          className={cn(
            'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold',
            genderBadgeTone(detail.gender_policy),
          )}
        >
          {detail.gender_policy === 'coed' ? (
            <Users className="h-3 w-3 shrink-0" aria-hidden="true" />
          ) : (
            <UserRound className="h-3 w-3 shrink-0" aria-hidden="true" />
          )}
          {gender}
        </span>
      )}
      {showRating && (
        <button
          type="button"
          onClick={jumpToReviews}
          className="inline-flex items-center gap-1 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#B45309] transition hover:bg-[#FEF3C7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]"
          aria-label={`Rated ${ratingAvg.toFixed(1)} out of 5 from ${ratingCount} ${ratingCount === 1 ? 'review' : 'reviews'}. Jump to reviews.`}
        >
          <Star className="h-3 w-3 fill-[#F59E0B] text-[#F59E0B]" aria-hidden="true" />
          {ratingAvg.toFixed(1)} ({ratingCount})
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Info card (desktop) and sticky action bar (mobile)
// ---------------------------------------------------------------------------------------------

export interface PropertyActionsProps {
  /** Null for owners: only student accounts can request visits. */
  onRequestVisit: (() => void) | null;
  onShare: (() => void) | null;
  onReport: () => void;
  /** Show the T-28 Save control (never on Owner/Admin previews). */
  canSave?: boolean;
}

export function PropertyInfoCard({
  detail,
  summary,
  actions,
}: {
  detail: PublicPropertyDetail;
  summary: PropertySummary;
  actions: PropertyActionsProps;
}) {
  const rent = rentText(summary);
  const locality = localityText(detail);
  const landmark = formatLandmark(detail.location?.landmark, locality ?? '');
  const openPct =
    summary.totalBeds > 0
      ? Math.min(100, Math.round((summary.availableBeds / summary.totalBeds) * 100))
      : 0;
  return (
    <div className="overflow-hidden rounded-3xl border border-[#E6E2F5] bg-white shadow-[0_4px_14px_rgba(35,30,92,0.05),0_22px_48px_-20px_rgba(35,30,92,0.18)]">
      <div
        aria-hidden="true"
        className="h-1.5 w-full bg-gradient-to-r from-[#5B3FF6] via-[#8B5CF6] to-[#10B981]"
      />
      <div className="p-5 sm:p-6">
        <PropertyBadges detail={detail} />
        <h1 className="mt-3.5 font-heading text-[25px]! font-bold! leading-tight! text-[#231E5C]">
          {detail.name}
        </h1>
        {(locality || landmark) && (
          <div className="mt-2 space-y-1">
            {locality && (
              <p className="flex items-start gap-1.5 text-sm font-medium text-[#475569]">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#5B3FF6]" aria-hidden="true" />
                <span>{locality}</span>
              </p>
            )}
            {landmark && (
              <p className="flex items-start gap-1.5 text-xs font-medium text-[#64748B]">
                <Navigation
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#94A3B8]"
                  aria-hidden="true"
                />
                <span>{landmark}</span>
              </p>
            )}
          </div>
        )}

        <div className="mt-5 rounded-2xl border border-[#E2DCFB] bg-gradient-to-br from-[#FAF9FF] via-[#F5F2FF] to-[#EEF2FF]/70 p-4">
          {rent ? (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.05em] text-[#5B3FF6]/85">
                Monthly rent
              </p>
              <p className="mt-1 font-sans text-[26px] font-bold leading-tight tracking-tight tabular-nums text-[#231E5C]">
                {rent}
                <span className="ml-1.5 text-sm font-medium tracking-normal text-[#64748B]">
                  / month
                </span>
              </p>
            </div>
          ) : (
            <p className="text-sm font-semibold text-[#231E5C]">Rent not listed yet</p>
          )}

          {summary.totalBeds > 0 && (
            <div className="mt-3.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                {summary.availability ? (
                  <Badge tone={summary.availability.tone}>{summary.availability.label}</Badge>
                ) : (
                  <span className="text-[#64748B]">Availability</span>
                )}
                <span className="font-semibold tabular-nums text-[#475569]">
                  {summary.availableBeds} of {summary.totalBeds} beds
                </span>
              </div>
              <div
                aria-hidden="true"
                className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/90 ring-1 ring-inset ring-[#DDD6FE]/80"
              >
                <div
                  style={{ width: `${openPct}%` }}
                  className={cn(
                    'h-full rounded-full transition-all',
                    summary.availableBeds > 0 ? 'bg-[#10B981]' : 'bg-[#F59E0B]',
                  )}
                />
              </div>
            </div>
          )}

          <p className="mt-3 flex items-center gap-1.5 border-t border-[#E2DCFB]/80 pt-2.5 text-xs font-medium text-[#64748B]">
            <Clock className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" aria-hidden="true" />
            {summary.freshness.text}
          </p>
        </div>

        <div className="mt-5 space-y-2.5">
          {actions.onRequestVisit && (
            <button
              type="button"
              onClick={actions.onRequestVisit}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#5B3FF6] to-[#4F46E5] px-6 text-sm font-semibold text-white shadow-[0_10px_24px_-10px_rgba(91,63,246,0.72)] transition duration-200 hover:-translate-y-0.5 hover:from-[#4C32E0] hover:to-[#4338CA] hover:shadow-[0_14px_28px_-10px_rgba(91,63,246,0.82)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#5B3FF6]/35 active:translate-y-0"
            >
              <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
              Request a visit
            </button>
          )}
          {(actions.canSave || actions.onShare) && (
            <div
              className={cn(
                'grid gap-2.5',
                actions.canSave && actions.onShare ? 'grid-cols-2' : 'grid-cols-1',
              )}
            >
              {actions.canSave && (
                <SaveHeartButton
                  propertyId={detail.id}
                  propertyName={detail.name}
                  variant="full"
                  className="min-h-11 rounded-2xl border-[#E6E2F5] bg-[#FCFBFD] px-4 hover:border-[#C4B5FD] hover:bg-white"
                />
              )}
              {actions.onShare && (
                <button
                  type="button"
                  onClick={actions.onShare}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-2xl border border-[#E6E2F5] bg-[#FCFBFD] px-4 text-sm font-semibold text-[#231E5C] transition hover:border-[#C4B5FD] hover:bg-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#5B3FF6]/35"
                >
                  <Share2 className="h-4 w-4 shrink-0 text-[#5B3FF6]" aria-hidden="true" />
                  Share
                </button>
              )}
            </div>
          )}
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#EAE7F2] bg-[#F7F6FB] px-3.5 py-2.5 text-xs leading-relaxed text-[#475569]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
          <p className="max-w-none">
            No booking or payment on DormioStay — talk to the owner before you decide.
          </p>
        </div>
      </div>
    </div>
  );
}

function AvailabilityLine({
  summary,
  className,
}: {
  summary: PropertySummary;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-sm', className)}>
      {summary.availability ? (
        <Badge tone={summary.availability.tone}>{summary.availability.label}</Badge>
      ) : (
        <span className="text-[#64748B]">Availability not listed yet</span>
      )}
      <span className="inline-flex items-center gap-1 text-xs text-[#64748B]">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        {summary.freshness.text}
      </span>
    </div>
  );
}

/** Mobile summary shown under the carousel. */
export function MobilePropertySummary({
  detail,
  summary,
  onShare,
  canSave = false,
}: {
  detail: PublicPropertyDetail;
  summary: PropertySummary;
  onShare: (() => void) | null;
  canSave?: boolean;
}) {
  const rent = rentText(summary);
  const locality = localityText(detail);
  return (
    <div className="rounded-3xl border border-[#EAE7F2] bg-white p-5 shadow-[0_1px_3px_rgba(35,30,92,0.04)]">
      <PropertyBadges detail={detail} />
      <div className="mt-3 flex items-start justify-between gap-3">
        <h1 className="font-heading text-[24px]! font-bold! leading-tight! text-[#231E5C]">
          {detail.name}
        </h1>
        <div className="flex shrink-0 items-center gap-2">
          {canSave && (
            <SaveHeartButton propertyId={detail.id} propertyName={detail.name} variant="icon" />
          )}
          {onShare && (
            <button
              type="button"
              onClick={onShare}
              aria-label={`Share ${detail.name}`}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#EAE7F2] bg-white text-[#231E5C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
            >
              <Share2 className="h-4 w-4 text-[#5B3FF6]" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      {locality && (
        <p className="mt-2 flex items-start gap-1.5 text-sm font-medium text-[#64748B]">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#5B3FF6]" aria-hidden="true" />
          {locality}
        </p>
      )}
      <p className="mt-3 text-lg font-bold tabular-nums text-[#231E5C]">
        {rent ? (
          <>
            {rent}{' '}
            <span className="text-sm font-normal whitespace-nowrap text-[#64748B]">/ month</span>
          </>
        ) : (
          'Rent not listed yet'
        )}
      </p>
      <AvailabilityLine summary={summary} className="mt-2" />
    </div>
  );
}

export function MobileActionBar({
  summary,
  onRequestVisit,
}: {
  summary: PropertySummary;
  onRequestVisit: (() => void) | null;
}) {
  const rent = summary.minRent === null ? null : formatRupees(summary.minRent);
  return (
    <div
      role="region"
      aria-label={onRequestVisit ? 'Rent and visit request' : 'Rent'}
      className="sticky bottom-0 z-30 -mx-4 mt-8 border-t border-[#EAE7F2] bg-white/95 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_-12px_rgba(35,30,92,0.16)] backdrop-blur sm:-mx-6 sm:px-6 lg:hidden"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-xs leading-tight text-[#64748B]">
          {rent ? (
            <>
              {summary.minRent !== summary.maxRent && <span className="block">From</span>}
              <span className="font-sans text-lg font-bold whitespace-nowrap tabular-nums text-[#231E5C]">
                {rent}
              </span>
              <span className="whitespace-nowrap"> / month</span>
            </>
          ) : (
            <span className="font-semibold text-[#231E5C]">Rent not listed yet</span>
          )}
        </p>
        {onRequestVisit && (
          <button
            type="button"
            onClick={onRequestVisit}
            className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-[#5B3FF6] px-5 text-sm font-semibold text-white shadow-[0_8px_20px_-8px_rgba(91,63,246,0.7)] hover:bg-[#4B31E0] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#5B3FF6]/35"
          >
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            Request a visit
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Content sections
// ---------------------------------------------------------------------------------------------

export function OverviewSection({
  detail,
  summary,
}: {
  detail: PublicPropertyDetail;
  summary: PropertySummary;
}) {
  const sharingNames = Array.from(new Set(detail.rooms.map((r) => sharingLabel(r.sharing_type))));
  const facts: Array<{
    label: string;
    value: string;
    meta?: string;
    metaTone?: string;
    icon: ReactNode;
    tile: string;
    cardTone: string;
  }> = [];
  if (summary.roomCount > 0) {
    facts.push({
      label: 'Room types',
      value: `${summary.roomCount} ${summary.roomCount === 1 ? 'option' : 'options'}`,
      ...(sharingNames.length > 0
        ? {
            meta: sharingNames.slice(0, 3).join(' · '),
            metaTone: 'bg-[#EFEBFD] text-[#5B3FF6]',
          }
        : {}),
      icon: <BedDouble className="h-[18px] w-[18px]" aria-hidden="true" />,
      tile: 'bg-[#EFEBFD] text-[#5B3FF6] ring-[#DDD6FE]',
      cardTone: 'border-[#E6E2F5] hover:border-[#C4B5FD]',
    });
    facts.push({
      label: 'Beds available',
      value: `${summary.availableBeds} of ${summary.totalBeds}`,
      meta: summary.availableBeds > 0 ? `${summary.availableBeds} free` : 'Full',
      metaTone:
        summary.availableBeds > 0 ? 'bg-[#DCFCE7] text-[#047857]' : 'bg-[#FEF3C7] text-[#B45309]',
      icon: <CheckCircle2 className="h-[18px] w-[18px]" aria-hidden="true" />,
      tile:
        summary.availableBeds > 0
          ? 'bg-[#DCFCE7] text-[#059669] ring-[#A7F3D0]'
          : 'bg-[#FEF3C7] text-[#D97706] ring-[#FDE68A]',
      cardTone:
        summary.availableBeds > 0
          ? 'border-[#D1FAE5] hover:border-[#6EE7B7]'
          : 'border-[#FDE68A] hover:border-[#FCD34D]',
    });
  }
  if (detail.category_name) {
    facts.push({
      label: 'Stay type',
      value: detail.category_name,
      ...(detail.location?.location_name
        ? {
            meta: detail.location.location_name,
            metaTone: 'bg-[#EEF2FF] text-[#3730A3]',
          }
        : {}),
      icon: <Building2 className="h-[18px] w-[18px]" aria-hidden="true" />,
      tile: 'bg-[#EEF2FF] text-[#3730A3] ring-[#C7D2FE]',
      cardTone: 'border-[#DFE4F6] hover:border-[#A5B4FC]',
    });
  }
  const gender = genderPolicyLabel(detail.gender_policy);
  if (gender) {
    facts.push({
      label: 'For',
      value: gender,
      ...(detail.verification_status === 'verified'
        ? {
            meta: 'Verified',
            metaTone: 'bg-[#DCFCE7] text-[#047857]',
          }
        : {}),
      icon:
        detail.gender_policy === 'coed' ? (
          <Users className="h-[18px] w-[18px]" aria-hidden="true" />
        ) : (
          <UserRound className="h-[18px] w-[18px]" aria-hidden="true" />
        ),
      tile:
        detail.gender_policy === 'girls'
          ? 'bg-[#FDF2F8] text-[#DB2777] ring-[#FBCFE8]'
          : detail.gender_policy === 'boys'
            ? 'bg-[#EFF6FF] text-[#2563EB] ring-[#BFDBFE]'
            : 'bg-[#F5F3FF] text-[#5B3FF6] ring-[#DDD6FE]',
      cardTone:
        detail.gender_policy === 'girls'
          ? 'border-[#F5D8E7] hover:border-[#F9A8D4]'
          : detail.gender_policy === 'boys'
            ? 'border-[#D5E6FB] hover:border-[#93C5FD]'
            : 'border-[#E6E2F5] hover:border-[#C4B5FD]',
    });
  }

  return (
    <DetailSection id="overview" title="About this stay">
      {detail.description?.trim() ? (
        <p className="max-w-[68ch] text-[15.5px] leading-relaxed whitespace-pre-line text-[#334155]">
          {detail.description}
        </p>
      ) : (
        <p className="text-sm text-[#64748B]">The owner hasn’t added a description yet.</p>
      )}
      {facts.length > 0 && (
        <dl className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {facts.map((fact) => (
            <div
              key={fact.label}
              className={cn(
                'flex items-center gap-3.5 rounded-2xl border bg-[#FCFBFD] px-4 py-3.5 shadow-[0_1px_2px_rgba(35,30,92,0.03)] transition duration-200 hover:bg-white hover:shadow-[0_6px_18px_-10px_rgba(35,30,92,0.14)]',
                fact.cardTone,
              )}
            >
              <span
                className={cn(
                  'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset',
                  fact.tile,
                )}
              >
                {fact.icon}
              </span>
              <div className="min-w-0 flex-1">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                  {fact.label}
                </dt>
                <dd className="mt-0.5 truncate text-[15.5px] font-bold leading-snug text-[#231E5C]">
                  {fact.value}
                </dd>
              </div>
              {fact.meta && (
                <span
                  className={cn(
                    'shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap',
                    fact.metaTone,
                  )}
                >
                  {fact.meta}
                </span>
              )}
            </div>
          ))}
        </dl>
      )}
      <div className="mt-5 border-t border-[#F1EEF8] pt-3.5">
        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B]">
          <Clock className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" aria-hidden="true" />
          {summary.freshness.text}
        </p>
      </div>
    </DetailSection>
  );
}

function roomStatus(room: RoomConfiguration) {
  return room.available_beds > 0
    ? {
        label: `${room.available_beds} ${room.available_beds === 1 ? 'bed' : 'beds'} free`,
        tone: 'success' as const,
      }
    : { label: 'Full', tone: 'warning' as const };
}

export function RoomsSection({
  rooms,
  canRequestVisit = true,
}: {
  rooms: readonly RoomConfiguration[];
  canRequestVisit?: boolean;
}) {
  return (
    <DetailSection
      id="rooms"
      title="Rooms and pricing"
      description="Monthly rent and refundable security deposit, as listed by the owner."
    >
      {rooms.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-[#D8D2EC] bg-[#FAF9FE] p-5 text-sm text-[#64748B]">
          The owner hasn’t listed room options yet.
          {canRequestVisit && ' Request a visit to ask about rooms and rent.'}
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          {rooms.map((room) => {
            const status = roomStatus(room);
            const pct =
              room.total_beds > 0
                ? Math.min(100, Math.round((room.available_beds / room.total_beds) * 100))
                : 0;
            return (
              <li
                key={room.id}
                className="flex h-full flex-col rounded-2xl border border-[#E6E2F5] bg-[#FCFBFD] p-4 shadow-[0_1px_2px_rgba(35,30,92,0.03)] transition duration-200 hover:border-[#C4B5FD] hover:bg-white hover:shadow-[0_10px_24px_-16px_rgba(35,30,92,0.16)]"
              >
                <div className="flex items-center justify-between gap-2.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EFEBFD] text-[#5B3FF6] ring-1 ring-inset ring-[#DDD6FE]">
                      <SharingIcon type={room.sharing_type} />
                    </span>
                    <h3 className="truncate text-[16px]! font-bold! leading-snug! text-[#231E5C]">
                      {sharingLabel(room.sharing_type)}
                    </h3>
                  </div>
                  <Badge tone={status.tone} className="shrink-0 whitespace-nowrap">
                    {status.label}
                  </Badge>
                </div>

                {room.description && (
                  <p className="mt-2.5 text-[13px] leading-relaxed text-[#475569]">
                    {room.description}
                  </p>
                )}

                <div className="mt-auto pt-3.5">
                  <div className="grid grid-cols-2 items-center rounded-xl border border-[#EAE7F2] bg-white px-3.5 py-2.5">
                    <div className="min-w-0 pr-3">
                      <p className="text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                        Rent / month
                      </p>
                      <p className="mt-0.5 text-[19px] font-bold leading-tight tabular-nums text-[#231E5C]">
                        {formatRupees(room.monthly_rent)}
                      </p>
                    </div>
                    <div className="min-w-0 border-l border-[#EAE7F2] pl-3">
                      <p className="text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                        Deposit
                      </p>
                      <p className="mt-0.5 text-[16px] font-semibold leading-tight tabular-nums text-[#334155]">
                        {formatRupees(room.security_deposit)}
                      </p>
                    </div>
                  </div>

                  {room.additional_charges && (
                    <p className="mt-2.5 rounded-xl border border-[#FDE68A]/90 bg-[#FFFBEB] px-3 py-1.5 text-[12px] font-medium leading-snug text-[#92400E]">
                      Extra charges: {room.additional_charges}
                    </p>
                  )}

                  <div className="mt-3.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[#64748B]">Bed availability</span>
                      <span className="font-semibold tabular-nums text-[#231E5C]">
                        {room.available_beds} of {room.total_beds} available
                      </span>
                    </div>
                    <div
                      aria-hidden="true"
                      className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E6E2F2]"
                    >
                      <div
                        style={{ width: `${pct}%` }}
                        className={cn(
                          'h-full rounded-full transition-all',
                          room.available_beds > 0 ? 'bg-[#10B981]' : 'bg-[#F59E0B]',
                        )}
                      />
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </DetailSection>
  );
}

export function AmenitiesSection({ detail }: { detail: PublicPropertyDetail }) {
  const amenities = detail.amenities ?? [];
  return (
    <DetailSection
      id="amenities"
      title="Amenities"
      {...(amenities.length > 0
        ? {
            description: `${amenities.length} ${amenities.length === 1 ? 'amenity' : 'amenities'} listed by the owner.`,
          }
        : {})}
    >
      {amenities.length === 0 ? (
        <p className="text-sm text-[#64748B]">
          {detail.amenity_ids.length > 0
            ? 'Amenity details are unavailable right now.'
            : 'The owner hasn’t listed amenities yet.'}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
          {amenities.map((amenity) => {
            const Icon = amenityIcon(amenity.name, amenity.icon);
            const tone = getAmenityTone(amenity.name);
            return (
              <li
                key={amenity.id}
                className={cn(
                  'flex min-h-[54px] items-center gap-2.5 rounded-2xl border border-[#E6E2F5] bg-[#FCFBFD] px-3 py-2.5 text-[13px] font-semibold text-[#231E5C] shadow-[0_1px_2px_rgba(35,30,92,0.03)] transition duration-200 hover:bg-white hover:shadow-[0_6px_16px_-10px_rgba(35,30,92,0.14)] sm:gap-3 sm:px-3.5 sm:text-sm',
                  tone.hover,
                )}
              >
                <span
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset',
                    tone.icon,
                  )}
                >
                  <Icon className="h-[17px] w-[17px]" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 leading-tight">{amenity.name}</span>
                <CheckCircle2
                  className="hidden h-4 w-4 shrink-0 text-[#10B981]/80 sm:block"
                  aria-hidden="true"
                />
              </li>
            );
          })}
        </ul>
      )}
    </DetailSection>
  );
}

export function HouseRulesSection({ detail }: { detail: PublicPropertyDetail }) {
  const smokingValue = smokingPolicyLabel(detail.smoking_policy);
  const rules: Array<{
    label: string;
    icon: typeof UserRound;
    value: string | null;
    tile: string;
    cardTone: string;
    fullRow?: boolean;
    pill?: string;
    pillTone?: string;
  }> = [
    {
      label: 'Who can stay',
      icon: UserRound,
      value: genderPolicyLabel(detail.gender_policy),
      tile:
        detail.gender_policy === 'girls'
          ? 'bg-[#FDF2F8] text-[#DB2777] ring-[#FBCFE8]'
          : detail.gender_policy === 'boys'
            ? 'bg-[#EFF6FF] text-[#2563EB] ring-[#BFDBFE]'
            : 'bg-[#F5F3FF] text-[#5B3FF6] ring-[#DDD6FE]',
      cardTone:
        detail.gender_policy === 'girls'
          ? 'border-[#F5D8E7] hover:border-[#F9A8D4]'
          : detail.gender_policy === 'boys'
            ? 'border-[#D5E6FB] hover:border-[#93C5FD]'
            : 'border-[#E6E2F5] hover:border-[#C4B5FD]',
    },
    {
      label: 'Food',
      icon: UtensilsCrossed,
      value: foodPolicyLabel(detail.food_policy),
      tile: 'bg-[#ECFDF5] text-[#059669] ring-[#A7F3D0]',
      cardTone: 'border-[#D1FAE5] hover:border-[#6EE7B7]',
    },
    {
      label: 'Visitors',
      icon: Users,
      value: visitorPolicyLabel(detail.visitor_policy),
      tile: 'bg-[#EEF2FF] text-[#3730A3] ring-[#C7D2FE]',
      cardTone: 'border-[#DFE4F6] hover:border-[#A5B4FC]',
    },
    {
      label: 'Curfew',
      icon: Clock,
      value:
        formatCurfew(detail.curfew_time) ??
        (detail.curfew_time === null ? 'No curfew listed' : null),
      tile: 'bg-[#FFFBEB] text-[#D97706] ring-[#FDE68A]',
      cardTone: 'border-[#F5E4B8] hover:border-[#FCD34D]',
    },
    {
      label: 'Smoking',
      icon: Cigarette,
      value: smokingValue,
      tile:
        detail.smoking_policy === 'allowed'
          ? 'bg-[#ECFDF5] text-[#059669] ring-[#A7F3D0]'
          : 'bg-[#FFF1F2] text-[#E11D48] ring-[#FECDD3]',
      cardTone:
        detail.smoking_policy === 'allowed'
          ? 'border-[#D1FAE5] hover:border-[#6EE7B7]'
          : 'border-[#F6D6DB] hover:border-[#FDA4AF]',
      fullRow: true,
      ...(smokingValue
        ? {
            pill: detail.smoking_policy === 'allowed' ? 'Allowed' : 'Strict',
            pillTone:
              detail.smoking_policy === 'allowed'
                ? 'bg-[#DCFCE7] text-[#047857]'
                : 'bg-[#FFE4E6] text-[#BE123C]',
          }
        : {}),
    },
  ];
  return (
    <DetailSection
      id="house-rules"
      title="House rules"
      description="Key stay guidelines shared by the owner."
    >
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {rules.map((rule) => (
          <div
            key={rule.label}
            className={cn(
              'flex items-center gap-3.5 rounded-2xl border bg-[#FCFBFD] px-4 py-3.5 shadow-[0_1px_2px_rgba(35,30,92,0.03)] transition duration-200 hover:bg-white hover:shadow-[0_6px_18px_-10px_rgba(35,30,92,0.14)]',
              rule.cardTone,
              rule.fullRow && 'sm:col-span-2',
            )}
          >
            <span
              className={cn(
                'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset',
                rule.tile,
              )}
            >
              <rule.icon className="h-[18px] w-[18px]" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <dt className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748B]">
                {rule.label}
              </dt>
              <dd
                className={cn(
                  'mt-0.5 text-[15px] font-bold leading-snug',
                  rule.value ? 'text-[#231E5C]' : 'text-[#64748B]',
                )}
              >
                {rule.value ?? 'Not specified by the owner'}
              </dd>
            </div>
            {rule.pill && (
              <span
                className={cn(
                  'shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap',
                  rule.pillTone,
                )}
              >
                {rule.pill}
              </span>
            )}
          </div>
        ))}
      </dl>
    </DetailSection>
  );
}

export interface InstitutionChoice {
  institutions: readonly PublicInstitution[];
  status: 'loading' | 'error' | 'ready';
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onRetry: () => void;
  notice: string | null;
  /** True while the distance for a newly chosen campus is loading. */
  pending: boolean;
}

export function LocationSection({
  detail,
  summary,
  institution,
}: {
  detail: PublicPropertyDetail;
  summary: PropertySummary;
  institution: InstitutionChoice;
}) {
  const selectId = useId();
  const location = detail.location;
  const area = localityText(detail) ?? '';
  const landmark = formatLandmark(location?.landmark, area);
  const distance = formatStraightLineDistance(detail);
  const hasCoordinates =
    location !== null &&
    Number.isFinite(location.public_latitude) &&
    Number.isFinite(location.public_longitude);
  const exact = location?.is_exact_location === true;
  const selectedName = institution.institutions.find((i) => i.id === institution.selectedId)?.name;

  return (
    <DetailSection id="location" title="Location">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_272px]">
        {hasCoordinates && location ? (
          <div className="overflow-hidden rounded-2xl border border-[#EAE7F2] shadow-xs">
            <PropertyLocationMap
              propertyId={detail.id}
              propertyName={detail.name}
              latitude={location.public_latitude}
              longitude={location.public_longitude}
              isExactLocation={exact}
              startingMonthlyRent={summary.minRent}
              className="h-[300px] sm:h-[360px]"
            />
          </div>
        ) : (
          <p className="flex items-center rounded-2xl border border-dashed border-[#D8D2EC] bg-[#FAF9FE] p-5 text-sm text-[#64748B]">
            The owner hasn’t shared a public location for this stay yet.
          </p>
        )}
        <div className="flex flex-col gap-4 text-sm">
          {location && (
            <div className="rounded-2xl border border-[#EAE7F2] bg-[#FAF9FE] p-4">
              <h3 className="font-bold text-[#231E5C]">Area</h3>
              <p className="mt-1.5 flex items-start gap-1.5 font-medium text-[#334155]">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#5B3FF6]" aria-hidden="true" />
                <span>{area}</span>
              </p>
              {landmark && (
                <p className="mt-1.5 flex items-start gap-1.5 text-xs text-[#64748B]">
                  <Navigation
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#94A3B8]"
                    aria-hidden="true"
                  />
                  <span>{landmark}</span>
                </p>
              )}
              <p className="mt-3">
                <Badge tone={exact ? 'info' : 'neutral'}>
                  {exact ? 'Exact location' : 'Approximate area'}
                </Badge>
              </p>
              <p className="mt-2 text-xs leading-relaxed text-[#64748B]">
                {exact
                  ? 'The owner has chosen to show this stay’s location on the map.'
                  : 'The map shows the general area only, not the exact building.'}
              </p>
            </div>
          )}

          <div className="rounded-2xl border border-[#EAE7F2] bg-[#FAF9FE] p-4">
            <label
              htmlFor={selectId}
              className="flex items-center gap-1.5 font-bold text-[#231E5C]"
            >
              <GraduationCap className="h-4 w-4 text-[#5B3FF6]" aria-hidden="true" />
              Distance to your campus
            </label>
            {institution.status === 'error' ? (
              <p className="mt-2 text-[#64748B]">
                The campus list couldn’t load.{' '}
                <button
                  type="button"
                  onClick={institution.onRetry}
                  className="min-h-11 font-semibold text-[#5B3FF6] underline underline-offset-2"
                >
                  Retry
                </button>
              </p>
            ) : (
              <div className="relative mt-2.5">
                <select
                  id={selectId}
                  className="h-11 w-full appearance-none rounded-xl border border-[#E6E2F2] bg-white pr-9 pl-3 text-sm font-medium text-[#231E5C] transition hover:border-[#C4B5FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
                  value={institution.selectedId ?? ''}
                  disabled={institution.status === 'loading'}
                  onChange={(event) => institution.onSelect(event.target.value || null)}
                >
                  <option value="">
                    {institution.status === 'loading' ? 'Loading campuses…' : 'Choose a campus'}
                  </option>
                  {institution.institutions.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
              </div>
            )}
            {institution.notice && (
              <p role="status" className="mt-2 text-xs text-warning-text">
                {institution.notice}
              </p>
            )}
            <p className="mt-2.5 text-sm font-medium text-[#334155]" aria-live="polite">
              {institution.pending
                ? 'Calculating distance…'
                : institution.selectedId
                  ? (distance ??
                    `Distance to ${selectedName ?? 'this campus'} isn’t available because a public location is missing.`)
                  : 'Choose a campus to see the straight-line distance.'}
            </p>
            {distance && !institution.pending && (
              <p className="mt-1 text-xs text-[#64748B]">
                Straight-line (as the crow flies), not travel or road distance.
              </p>
            )}
          </div>
        </div>
      </div>
    </DetailSection>
  );
}

export function SimilarPropertiesSection({
  locationName,
  status,
  items,
  institutionId,
  onRetry,
  searchHref,
}: {
  locationName: string | null;
  status: 'loading' | 'error' | 'ready';
  items: readonly PublicPropertySearchItem[];
  institutionId: string | null;
  onRetry: () => void;
  searchHref: string;
}) {
  return (
    <section aria-labelledby="similar-heading" className="mt-12 border-t border-[#EAE7F2] pt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="similar-heading" className="font-heading text-2xl! font-bold! text-[#231E5C]">
          {locationName ? `More stays in ${locationName}` : 'More stays nearby'}
        </h2>
        <Link
          to={searchHref}
          className="inline-flex min-h-10 items-center gap-1 rounded-full bg-[#EFEBFD] px-4 text-sm font-semibold text-[#5B3FF6] transition hover:bg-[#E5DDFD]"
        >
          See all stays
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
      <div className="mt-6">
        {status === 'loading' ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <UnifiedPropertyCardSkeleton key={i} className={i > 1 ? 'hidden lg:flex' : ''} />
            ))}
          </div>
        ) : status === 'error' ? (
          <p className="text-sm text-[#64748B]">
            Similar stays couldn’t load.{' '}
            <button
              type="button"
              onClick={onRetry}
              className="min-h-11 font-semibold text-[#5B3FF6] underline underline-offset-2"
            >
              Retry
            </button>
          </p>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D8D2EC] bg-white px-5 py-6 text-sm text-[#64748B]">
            No other stays are listed in this area yet.
          </div>
        ) : (
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => (
              <li key={item.id} className="flex min-w-0">
                <UnifiedPropertyCard
                  item={item}
                  headingLevel="h3"
                  institutionId={institutionId}
                  className="w-full"
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function ReportLink({ onReport }: { onReport: () => void }) {
  return (
    <button
      type="button"
      onClick={onReport}
      className="mt-2 inline-flex min-h-10 items-center gap-2 rounded-full border border-[#FECDD3] bg-[#FFF1F2] px-4 text-xs font-semibold text-[#BE123C] shadow-xs transition hover:border-[#FDA4AF] hover:bg-[#FFE4E6] hover:text-[#9F1239] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E11D48]"
    >
      <Flag className="h-3.5 w-3.5 shrink-0 text-[#E11D48]" aria-hidden="true" />
      Report this listing
    </button>
  );
}
