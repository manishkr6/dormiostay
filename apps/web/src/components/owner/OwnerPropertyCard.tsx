import { AlertTriangle, ArrowRight, BadgeCheck, Building2, Clock, Eye, MapPin } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import type { OwnerAvailabilitySession } from '../../lib/owner-availability-session';
import type { OwnerDashboardPropertyItem } from '../../lib/owner-dashboard-api';
import type { PropertyStatus } from '../../lib/properties-api';
import { cloudinaryDisplayUrl, propertyPreviewPath } from '../../lib/property-detail-api';
import { describeFreshness } from '../../lib/property-detail-format';
import { cn } from '../../lib/utils';
import { Badge } from '../ui/badge';
import { ownerPropertyCardId } from './owner-property-card-id';
import { RoomAvailabilityEditor } from './RoomAvailabilityEditor';

const AVAILABILITY_EDITABLE_STATUSES = new Set<PropertyStatus>([
  'approved',
  'changes_requested',
  'draft',
]);

function statusTone(
  status: PropertyStatus,
): 'neutral' | 'info' | 'warning' | 'success' | 'error' | 'brand' {
  switch (status) {
    case 'approved':
      return 'info';
    case 'pending_review':
      return 'brand';
    case 'changes_requested':
      return 'warning';
    case 'rejected':
    case 'suspended':
      return 'error';
    default:
      return 'neutral';
  }
}

function PropertyThumb({ url }: { url: string | null | undefined }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!url || failed === url) {
    return (
      <span className="flex h-11 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#EFEAFE] to-[#E0E7FF] text-[#5B3FF6] shadow-xs sm:h-12 sm:w-14">
        <Building2 className="h-5 w-5" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="h-11 w-12 shrink-0 overflow-hidden rounded-xl bg-[#EFEAFE] shadow-xs sm:h-12 sm:w-14">
      <img
        src={cloudinaryDisplayUrl(url, 180)}
        alt=""
        loading="lazy"
        onError={() => setFailed(url)}
        className="h-full w-full object-cover"
      />
    </span>
  );
}

export interface OwnerPropertyCardProps {
  property: OwnerDashboardPropertyItem;
  staleThresholdDays: number;
  session: OwnerAvailabilitySession;
}

export function OwnerPropertyCard({
  property: prop,
  staleThresholdDays,
  session,
}: OwnerPropertyCardProps) {
  const { writes, saved } = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const canEditAvailability = AVAILABILITY_EDITABLE_STATUSES.has(prop.status);
  const freshness = describeFreshness({
    last_availability_update_at: prop.last_availability_update_at,
    updated_at: prop.updated_at,
  });

  const isAllFull = prop.total_beds > 0 && prop.available_beds === 0;
  const occupiedBeds = Math.max(0, prop.total_beds - prop.available_beds);
  const openPct =
    prop.total_beds > 0
      ? Math.max(0, Math.min(100, Math.round((prop.available_beds / prop.total_beds) * 100)))
      : 0;
  const occupiedPct = prop.total_beds > 0 ? 100 - openPct : 0;
  const hasFullRoom = prop.rooms.some((r) => r.is_active && r.available_beds === 0);
  const topBarClass =
    prop.is_availability_stale || prop.status === 'changes_requested'
      ? 'from-[#F59E0B] via-[#FB923C] to-[#D97706]'
      : isAllFull
        ? 'from-[#E11D48] via-[#F43F5E] to-[#BE123C]'
        : 'from-[#4F46E5] via-[#6D4AFF] to-[#7C3AED]';

  return (
    <div
      id={ownerPropertyCardId(prop.id)}
      role="group"
      tabIndex={-1}
      aria-labelledby={`${ownerPropertyCardId(prop.id)}-name`}
      className="relative scroll-mt-24 space-y-4 overflow-hidden rounded-2xl border border-[#E3DFEF] bg-white p-4 pt-5 shadow-[0_1px_3px_rgba(35,30,92,0.05),0_14px_34px_-18px_rgba(35,30,92,0.14)] transition-shadow hover:shadow-[0_10px_28px_-16px_rgba(35,30,92,0.2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] sm:p-5 sm:pt-6"
    >
      <span
        aria-hidden="true"
        className={cn('absolute inset-x-0 top-0 h-1 bg-gradient-to-r', topBarClass)}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <PropertyThumb url={prop.cover_image_url} />
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3
                id={`${ownerPropertyCardId(prop.id)}-name`}
                className="font-heading text-[16px]! font-semibold! leading-snug! text-[#1E1B4B] sm:text-lg! sm:leading-6!"
              >
                {prop.name}
              </h3>
              <Badge tone={statusTone(prop.status)}>
                {prop.status === 'approved' ? 'Live' : prop.status.replace(/_/g, ' ')}
              </Badge>
              {prop.verification_status === 'verified' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#F0FDFA] px-2 py-0.5 text-[11px] font-semibold text-[#0F766E] ring-1 ring-inset ring-[#99F6E4]">
                  <BadgeCheck className="h-3 w-3" aria-hidden="true" />
                  Verified
                </span>
              ) : null}
              {prop.is_availability_stale ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-semibold text-[#92400E]">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  Needs check
                </span>
              ) : hasFullRoom ? (
                <span className="inline-flex items-center rounded-full bg-[#FFF1F2] px-2 py-0.5 text-[11px] font-semibold text-[#BE123C]">
                  {isAllFull ? 'Fully occupied' : 'Has full room'}
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B]">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#5B3FF6]" aria-hidden="true" />
                {prop.public_address_text ?? 'Location not set'}
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-[#F8F9FC] px-2 py-0.5 font-medium text-[#475569]">
                <Clock className="h-3 w-3 shrink-0 text-[#64748B]" aria-hidden="true" />
                {freshness.text}
              </span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
          <Link
            to={propertyPreviewPath(prop.slug)}
            aria-label={`Preview ${prop.name} as students will see it`}
            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#E2E0EC] bg-white px-3 text-xs font-semibold text-[#334155] transition-colors hover:border-[#C7D2FE] hover:bg-[#F8F7FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] sm:min-h-[36px] sm:flex-initial"
          >
            <Eye className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
            Preview
          </Link>
          <Link
            to={`/owner/properties/${prop.id}/edit`}
            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#DDD6FE] bg-[#F3F1FE] px-3.5 text-xs font-semibold text-[#4338CA] transition-colors hover:border-[#5B3FF6] hover:bg-[#5B3FF6] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] sm:min-h-[36px] sm:flex-initial"
          >
            {prop.status === 'draft' || prop.status === 'changes_requested'
              ? 'Edit listing'
              : 'View summary'}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Dual-segment property occupancy summary (Open teal vs Occupied indigo) */}
      {prop.total_beds > 0 ? (
        <div className="flex flex-col gap-2 rounded-xl border border-[#ECE9F6] bg-[#FAF9FE] px-3.5 py-2.5 sm:flex-row sm:items-center sm:gap-4">
          <div className="flex shrink-0 items-center gap-3 text-xs tabular-nums">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F766E]">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#0D9488]" />
              {prop.available_beds} open
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-[#4338CA]">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#6366F1]" />
              {occupiedBeds} occupied
            </span>
          </div>
          <div
            role="img"
            aria-label={`${prop.available_beds} of ${prop.total_beds} beds open (${openPct}%)`}
            className="flex h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0] sm:min-w-0 sm:flex-1"
          >
            <span
              className="h-full bg-[#0D9488] transition-[width] duration-500"
              style={{ width: `${openPct}%` }}
            />
            <span
              className="h-full bg-[#6366F1] transition-[width] duration-500"
              style={{ width: `${occupiedPct}%` }}
            />
          </div>
          <span
            className={cn(
              'shrink-0 whitespace-nowrap text-xs font-bold tabular-nums',
              isAllFull ? 'text-[#BE123C]' : 'text-[#1E1B4B]',
            )}
          >
            {isAllFull ? 'Full' : `${openPct}% available`}
          </span>
        </div>
      ) : null}

      {prop.is_availability_stale ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-[#FDE68A] border-l-4 border-l-[#F59E0B] bg-gradient-to-r from-[#FFFBEB] to-[#FFFDF5] px-3.5 py-2.5 text-xs text-[#92400E]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
          <span>
            {prop.last_availability_update_at === null
              ? 'Availability has never been confirmed for this live listing. Please verify bed counts below.'
              : `Friendly reminder: availability was last updated over ${staleThresholdDays} days ago. Confirm or adjust your bed counts below.`}
          </span>
        </div>
      ) : null}

      {prop.rooms.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[#DDD8EB] bg-[#FAF9FE] px-4 py-3 text-xs text-[#64748B]">
          No active room configurations yet. Add rooms in the property wizard.
        </p>
      ) : (
        <div className="space-y-2.5">
          {prop.rooms.map((room) => (
            <RoomAvailabilityEditor
              key={room.id}
              propertyName={prop.name}
              room={room}
              editable={canEditAvailability}
              savedNotice={saved[room.id]?.text ?? null}
              write={writes[room.id]}
              session={session}
            />
          ))}
        </div>
      )}
    </div>
  );
}
