import { AlertTriangle, ArrowRight, Eye } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import type { OwnerAvailabilitySession } from '../../lib/owner-availability-session';
import type { OwnerDashboardPropertyItem } from '../../lib/owner-dashboard-api';
import type { PropertyStatus } from '../../lib/properties-api';
import { propertyPreviewPath } from '../../lib/property-detail-api';
import { describeFreshness } from '../../lib/property-detail-format';
import { Badge } from '../ui/badge';
import { Card } from '../ui/card';
import { ownerPropertyCardId } from './owner-property-card-id';
import { RoomAvailabilityEditor } from './RoomAvailabilityEditor';

const AVAILABILITY_EDITABLE_STATUSES = new Set<PropertyStatus>([
  'approved',
  'changes_requested',
  'draft',
]);

function statusTone(status: PropertyStatus): 'neutral' | 'info' | 'warning' | 'success' | 'error' {
  switch (status) {
    case 'approved':
      return 'success';
    case 'pending_review':
      return 'info';
    case 'changes_requested':
      return 'warning';
    case 'rejected':
    case 'suspended':
      return 'error';
    default:
      return 'neutral';
  }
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
  return (
    <Card
      id={ownerPropertyCardId(prop.id)}
      role="group"
      tabIndex={-1}
      aria-labelledby={`${ownerPropertyCardId(prop.id)}-name`}
      className="scroll-mt-24 space-y-4 border border-[#E5E2DA] bg-white p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              id={`${ownerPropertyCardId(prop.id)}-name`}
              className="font-heading text-lg font-semibold text-[#312E81]"
            >
              {prop.name}
            </h3>
            <Badge tone={statusTone(prop.status)}>{prop.status.replace(/_/g, ' ')}</Badge>
            {prop.verification_status === 'verified' ? (
              <Badge tone="success">Verified</Badge>
            ) : null}
            {prop.pending_visit_count > 0 ? (
              <Badge tone="info">
                {prop.pending_visit_count}{' '}
                {prop.pending_visit_count === 1 ? 'visit pending' : 'visits pending'}
              </Badge>
            ) : null}
          </div>
          <p className="text-xs text-[#64748B]">
            {prop.public_address_text ?? 'Location not set'} · {prop.available_beds} of{' '}
            {prop.total_beds} total beds available · {freshness.text}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={propertyPreviewPath(prop.slug)}
            aria-label={`Preview ${prop.name} as students will see it`}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-[#312E81] hover:bg-[#F3F0FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
            Preview
          </Link>
          <Link
            to={`/owner/properties/${prop.id}/edit`}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#CFCABD] bg-white px-3.5 py-2 text-xs font-semibold text-[#312E81] hover:border-[#6D4AFF] hover:bg-[#F3F0FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
          >
            {prop.status === 'draft' || prop.status === 'changes_requested'
              ? 'Edit listing'
              : 'View summary'}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {prop.is_availability_stale ? (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-amber-300 bg-[#FEF3C7] px-3.5 py-2.5 text-xs text-[#92400E]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {prop.last_availability_update_at === null
              ? 'Availability has never been confirmed for this live listing. Please verify bed counts below.'
              : `Friendly reminder: availability was last updated over ${staleThresholdDays} days ago. Confirm or adjust your bed counts below.`}
          </span>
        </div>
      ) : null}

      {prop.rooms.length === 0 ? (
        <p className="text-xs text-[#64748B]">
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
    </Card>
  );
}
