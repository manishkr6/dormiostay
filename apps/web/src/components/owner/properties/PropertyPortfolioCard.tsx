import { useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  CalendarCheck,
  Camera,
  Eye,
  MapPin,
} from 'lucide-react';
import { Link } from 'react-router';
import {
  formatRupees,
  isPropertyEditable,
  type OwnerPropertyDetail,
} from '../../../lib/properties-api';
import { cloudinaryDisplayUrl, propertyPreviewPath } from '../../../lib/property-detail-api';
import { cn } from '../../../lib/utils';
import { getPropertyMetrics, STATUS_BADGE } from './property-stats';

function CoverMedia({
  url,
  alt,
  className,
}: {
  url: string | null;
  alt: string;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!url || failedUrl === url) {
    return (
      <div
        className={cn(
          'flex items-center justify-center bg-gradient-to-br from-[#F3F0FC] via-[#EFEAFE] to-[#E6E2F8] text-[#5B3FF6]',
          className,
        )}
      >
        <Building2 className="h-9 w-9 opacity-70" aria-hidden="true" />
      </div>
    );
  }
  return (
    <img
      src={cloudinaryDisplayUrl(url, 800)}
      alt={alt}
      loading="eager"
      decoding="sync"
      onError={() => setFailedUrl(url)}
      className={cn(
        'h-full w-full object-cover transition-transform duration-300 motion-safe:group-hover:scale-[1.03] motion-reduce:transition-none',
        className,
      )}
    />
  );
}

function OccupancyBar({ openBeds, totalBeds }: { openBeds: number; totalBeds: number }) {
  if (totalBeds <= 0) {
    return (
      <div className="flex items-center justify-between gap-2 text-xs text-[#64748B]">
        <span className="h-1.5 flex-1 rounded-full bg-[#ECEAF5]" aria-hidden="true" />
        <span className="shrink-0 whitespace-nowrap">No beds added yet</span>
      </div>
    );
  }

  const occupiedBeds = Math.max(0, totalBeds - openBeds);
  const occupiedPct = (occupiedBeds / totalBeds) * 100;
  const openPct = (openBeds / totalBeds) * 100;
  const ariaLabel = `${openBeds} of ${totalBeds} beds open (${occupiedBeds} occupied)`;

  return (
    <div className="flex items-center gap-3">
      <div
        role="img"
        aria-label={ariaLabel}
        title={ariaLabel}
        className="flex h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[#E2E8F0]"
      >
        {occupiedBeds > 0 ? (
          <span
            className="h-full bg-[#2E3268] transition-[width] duration-500"
            style={{ width: `${occupiedPct}%` }}
          />
        ) : null}
        {openBeds > 0 ? (
          <span
            className="h-full bg-[#1E9E89] transition-[width] duration-500"
            style={{ width: `${openPct}%` }}
          />
        ) : null}
      </div>
      <span className="shrink-0 whitespace-nowrap text-[11.5px] font-medium text-[#475569]">
        <span className="font-semibold text-[#231E5C]">{openBeds}</span>{' '}
        {openBeds === 1 ? 'bed' : 'beds'} open · {totalBeds} total
      </span>
    </div>
  );
}

function ModerationNotice({ prop }: { prop: OwnerPropertyDetail }) {
  if (prop.status === 'changes_requested' && prop.review_notes) {
    return (
      <p className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs leading-relaxed text-[#92400E]">
        <strong className="font-semibold">Requested changes:</strong> {prop.review_notes}
      </p>
    );
  }
  if (prop.status === 'rejected' && prop.rejection_reason) {
    return (
      <p className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs leading-relaxed text-[#991B1B]">
        <strong className="font-semibold">Rejection reason:</strong> {prop.rejection_reason}
      </p>
    );
  }
  if (prop.status === 'suspended' && prop.suspension_reason) {
    return (
      <p className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs leading-relaxed text-[#991B1B]">
        <strong className="font-semibold">Suspension reason:</strong> {prop.suspension_reason}
      </p>
    );
  }
  return null;
}

export function PropertyPortfolioCard({
  prop,
  layout,
}: {
  prop: OwnerPropertyDetail;
  layout: 'grid' | 'list';
}) {
  const metrics = getPropertyMetrics(prop);
  const badge = STATUS_BADGE[prop.status];
  const editable = isPropertyEditable(prop.status);
  const hasAvailability = prop.status === 'approved' || editable;
  const managementLabel = editable ? 'Resume draft' : 'View summary';

  const photoLabel = `${metrics.activeImages} ${metrics.activeImages === 1 ? 'photo' : 'photos'}`;
  const roomTypeLabel = `${metrics.activeRooms} ${metrics.activeRooms === 1 ? 'room type' : 'room types'}`;

  if (layout === 'list') {
    return (
      <article className="group flex flex-col gap-4 rounded-2xl border border-[#E3DFEF] bg-white p-4 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_28px_-18px_rgba(35,30,92,0.14)] transition-all hover:border-[#C7D2FE] hover:shadow-[0_10px_28px_-14px_rgba(35,30,92,0.22)] sm:flex-row sm:items-center sm:p-4">
        <div className="relative h-40 w-full shrink-0 overflow-hidden rounded-xl bg-[#F1EEF8] sm:h-28 sm:w-44">
          <CoverMedia
            url={metrics.coverImage?.url ?? null}
            alt={metrics.coverImage?.alt_text || prop.name}
            className="h-full w-full"
          />
          <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold shadow-sm backdrop-blur-md',
                badge.overlayClass,
              )}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', badge.dotClass)} aria-hidden="true" />
              {badge.label}
            </span>
            {prop.verification_status === 'verified' ? (
              <span
                title="Verified listing"
                aria-label="Verified"
                className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#059669] text-white shadow-sm"
              >
                <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            ) : null}
          </div>
          <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-[#111827]/70 px-2 py-0.5 text-[10.5px] font-semibold text-white backdrop-blur-sm">
            <Camera className="h-3 w-3" aria-hidden="true" />
            {photoLabel}
          </span>
        </div>

        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="space-y-1">
            <h2 className="font-heading text-[19px]! font-semibold leading-snug! text-[#231E5C]">
              {prop.name}
            </h2>
            <p className="flex items-center gap-1.5 text-xs text-[#64748B]">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#5B3FF6]" aria-hidden="true" />
              <span className="truncate">{metrics.localityLine}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center rounded-full bg-[#F3F1FE] px-2.5 py-0.5 text-[11px] font-semibold text-[#4338CA]">
              {roomTypeLabel}
            </span>
            {metrics.primarySharing ? (
              <span className="inline-flex items-center rounded-full bg-[#ECEDF6] px-2.5 py-0.5 text-[11px] font-semibold text-[#2E3268]">
                {metrics.primarySharing}
              </span>
            ) : null}
            {metrics.minRent !== null ? (
              <span className="inline-flex items-center rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-semibold text-[#047857]">
                {formatRupees(metrics.minRent)}/mo
              </span>
            ) : null}
          </div>

          <div className="max-w-md">
            <OccupancyBar openBeds={metrics.openBeds} totalBeds={metrics.totalBeds} />
          </div>

          <ModerationNotice prop={prop} />
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#F1EEF8] pt-3 sm:shrink-0 sm:flex-col sm:items-stretch sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0 lg:flex-row lg:items-center lg:border-l-0 lg:pl-0">
          {hasAvailability ? (
            <Link
              to={`/owner/availability?property=${encodeURIComponent(prop.id)}`}
              className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#DDD6FE] bg-[#F3F1FE] px-3 text-xs font-semibold text-[#4338CA] transition-colors hover:border-[#5B3FF6] hover:bg-[#5B3FF6] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:min-h-[38px] sm:flex-initial"
            >
              <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Availability
            </Link>
          ) : null}
          <Link
            to={propertyPreviewPath(prop.slug)}
            aria-label={`Preview ${prop.name} as students will see it`}
            className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#E2E0EC] bg-white px-3 text-xs font-semibold text-[#334155] transition-colors hover:border-[#C7D2FE] hover:bg-[#F8F7FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:min-h-[38px] sm:flex-initial"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            Preview
          </Link>
          <Link
            to={`/owner/properties/${prop.id}/edit`}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#2E3268]/20 bg-[#2E3268] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#231E5C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:min-h-[38px] sm:w-auto"
          >
            {managementLabel}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </article>
    );
  }

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-[#E3DFEF] bg-white shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_28px_-18px_rgba(35,30,92,0.14)] transition-all hover:border-[#C7D2FE] hover:shadow-[0_10px_28px_-14px_rgba(35,30,92,0.22)]">
      <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#F1EEF8]">
        <CoverMedia
          url={metrics.coverImage?.url ?? null}
          alt={metrics.coverImage?.alt_text || prop.name}
          className="h-full w-full"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-[#111827]/35 to-transparent"
        />

        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold shadow-sm backdrop-blur-md',
              badge.overlayClass,
            )}
          >
            <span className={cn('h-1.5 w-1.5 rounded-full', badge.dotClass)} aria-hidden="true" />
            {badge.label}
          </span>
          {prop.verification_status === 'verified' ? (
            <span
              title="Verified listing"
              aria-label="Verified"
              className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#059669] text-white shadow-sm ring-2 ring-white/80"
            >
              <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          ) : null}
        </div>

        <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-semibold text-[#231E5C] shadow-sm backdrop-blur-md">
          <Camera className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
          {photoLabel}
        </span>
      </div>

      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <div className="space-y-1.5">
          <h2 className="font-heading text-[20px]! font-semibold leading-snug! text-[#231E5C]">
            {prop.name}
          </h2>
          <p className="flex items-center gap-1.5 text-xs text-[#64748B]">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-[#5B3FF6]" aria-hidden="true" />
            <span className="truncate">{metrics.localityLine}</span>
          </p>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center rounded-full bg-[#F3F1FE] px-2.5 py-1 text-[11px] font-semibold text-[#4338CA]">
            {roomTypeLabel}
          </span>
          {metrics.primarySharing ? (
            <span className="inline-flex items-center rounded-full bg-[#ECEDF6] px-2.5 py-1 text-[11px] font-semibold text-[#2E3268]">
              {metrics.primarySharing}
            </span>
          ) : null}
          {metrics.minRent !== null ? (
            <span className="inline-flex items-center rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[11px] font-semibold text-[#047857]">
              {formatRupees(metrics.minRent)}/mo
            </span>
          ) : null}
        </div>

        <div className="mt-3.5">
          <OccupancyBar openBeds={metrics.openBeds} totalBeds={metrics.totalBeds} />
        </div>

        {prop.status === 'changes_requested' ||
        prop.status === 'rejected' ||
        prop.status === 'suspended' ? (
          <div className="mt-3">
            <ModerationNotice prop={prop} />
          </div>
        ) : null}

        <div className="mt-auto pt-4">
          <div className="flex flex-col gap-2 border-t border-[#F1EEF8] pt-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div
              className={cn(
                'gap-2 sm:flex sm:flex-wrap sm:items-center',
                hasAvailability ? 'grid grid-cols-2' : 'grid grid-cols-1',
              )}
            >
              {hasAvailability ? (
                <Link
                  to={`/owner/availability?property=${encodeURIComponent(prop.id)}`}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#DDD6FE] bg-[#F3F1FE] px-2.5 text-xs font-semibold text-[#4338CA] transition-colors hover:border-[#5B3FF6] hover:bg-[#5B3FF6] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:min-h-[36px] sm:px-3"
                >
                  <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Availability
                </Link>
              ) : null}
              <Link
                to={propertyPreviewPath(prop.slug)}
                aria-label={`Preview ${prop.name} as students will see it`}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#E2E0EC] bg-white px-2.5 text-xs font-semibold text-[#334155] transition-colors hover:border-[#C7D2FE] hover:bg-[#F8F7FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:min-h-[36px] sm:px-3"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                Preview
              </Link>
            </div>

            <Link
              to={`/owner/properties/${prop.id}/edit`}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-[#E3DFEF] bg-[#FAF9FE] px-3 text-xs font-semibold text-[#2E3268] transition-colors hover:border-[#C4B5FD] hover:bg-[#EFEAFE] hover:text-[#5B3FF6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:ml-auto sm:min-h-[36px] sm:w-auto sm:border-transparent sm:bg-transparent sm:px-2 sm:hover:bg-transparent"
            >
              {managementLabel}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </article>
  );
}
