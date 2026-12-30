import { Building2, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { OwnerDashboardPropertyItem } from '../../../lib/owner-dashboard-api';
import { isPropertyEditable, type PropertyStatus } from '../../../lib/properties-api';
import { cloudinaryDisplayUrl } from '../../../lib/property-detail-api';
import { cn } from '../../../lib/utils';
import { EmptyState } from '../../ui/empty-state';
import { minRent } from './overview-data';
import { ArrowLink, CardHeading } from './overview-parts';
import { CARD, PILL, TILE, TONES, type Tone } from './overview-styles';

const SHOWN = 4;
const STATUS: Record<PropertyStatus, [string, Tone]> = {
  approved: ['Live', 'emerald'],
  pending_review: ['In review', 'amber'],
  changes_requested: ['Changes requested', 'amber'],
  rejected: ['Rejected', 'red'],
  suspended: ['Suspended', 'red'],
  archived: ['Archived', 'slate'],
  draft: ['Draft', 'slate'],
};
const SOFT =
  'border border-[#DDD6FE] bg-[#F3F1FE] text-[#4338CA] hover:border-[#5B3FF6] hover:bg-[#5B3FF6] hover:text-white';
const OUTLINE =
  'border border-[#E2E0EC] bg-white text-[#334155] hover:border-[#C7D2FE] hover:bg-[#F8F7FD]';
const ACTION =
  'inline-flex min-h-11 flex-1 items-center justify-center whitespace-nowrap rounded-xl px-3.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] focus-visible:ring-offset-1 sm:min-h-9 sm:flex-initial lg:max-xl:flex-1';

function Thumbnail({ url }: { url: string | null | undefined }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!url || failed === url)
    return (
      <span
        data-testid="property-thumbnail-fallback"
        className="flex h-14 w-16 shrink-0 items-center justify-center rounded-xl bg-[#EFEAFE] text-[#5B3FF6]"
      >
        <Building2 aria-hidden="true" className="h-5 w-5" />
      </span>
    );
  return (
    <span className="h-14 w-16 shrink-0 overflow-hidden rounded-xl bg-[#EFEAFE]">
      <img
        src={cloudinaryDisplayUrl(url, 192)}
        // The listing's name is right beside it.
        alt=""
        loading="lazy"
        onError={() => setFailed(url)}
        className="h-full w-full object-cover transition-transform duration-300 motion-safe:group-hover:scale-105"
      />
    </span>
  );
}

/** How full a listing is: the filled part is the occupied beds. */
function OccupancyMeter({ open, total }: { open: number; total: number }) {
  if (total <= 0) return null;
  const occupied = Math.max(0, Math.min(total, total - open));
  const label = `${occupied} of ${total} beds occupied`;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-[#E2E8F0]"
    >
      <span
        className="block h-full rounded-full bg-[#2E3268] transition-[width] duration-500"
        style={{ width: `${(occupied / total) * 100}%` }}
      />
    </span>
  );
}

export function OverviewPropertiesCard({
  properties,
}: {
  properties: OwnerDashboardPropertyItem[];
}) {
  // Listings that wait for the Owner come first; the rest keep the order of the server.
  const waiting = (prop: OwnerDashboardPropertyItem) => prop.status === 'changes_requested';
  const shown = [...properties]
    .sort((a, b) => Number(waiting(b)) - Number(waiting(a)))
    .slice(0, SHOWN);
  return (
    <section aria-labelledby="overview-properties-heading" className={CARD}>
      <CardHeading
        id="overview-properties-heading"
        icon={Building2}
        title="Your properties"
        action={<ArrowLink to="/owner/properties">Manage all</ArrowLink>}
      />
      {shown.length === 0 ? (
        <EmptyState
          title="No listings yet"
          description="Create your first property listing to track views, receive visit requests, and update room bed availability."
          action={
            <Link
              to="/owner/properties/new"
              className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#5B3FF6] px-4 text-sm font-semibold text-white hover:bg-[#4C32E0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create your first property
            </Link>
          }
        />
      ) : (
        <ul className="mt-3 space-y-2.5">
          {shown.map((prop) => {
            const [label, tone] = STATUS[prop.status];
            const rent = minRent(prop);
            const editable = isPropertyEditable(prop.status);
            // The API accepts bed counts for these listings only.
            const hasAvailability = prop.status === 'approved' || editable;
            return (
              <li
                key={prop.id}
                className={cn(
                  TILE,
                  'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between lg:max-xl:flex-col lg:max-xl:items-stretch',
                )}
              >
                <div className="flex min-w-0 items-start gap-3 sm:items-center">
                  <Thumbnail url={prop.cover_image_url} />
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="line-clamp-2 min-w-0 text-[13px] font-semibold leading-5 text-[#1E1B4B]">
                        {prop.name}
                      </p>
                      <span className={cn(PILL, TONES[tone], 'shrink-0 whitespace-nowrap')}>
                        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
                        {label}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-xs leading-4 text-[#475569]">
                      {prop.public_address_text ?? 'Location not set'}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <p className="text-[11.5px] leading-4 text-[#64748B]">
                        {prop.available_beds} {prop.available_beds === 1 ? 'bed' : 'beds'} open
                        {rent === null ? '' : ` · ₹${rent.toLocaleString('en-IN')}/mo`}
                      </p>
                      <OccupancyMeter open={prop.available_beds} total={prop.total_beds} />
                    </div>
                  </div>
                </div>
                <div className="mt-0.5 grid w-full grid-cols-2 gap-2 sm:mt-0 sm:flex sm:w-auto sm:shrink-0">
                  {hasAvailability && (
                    <Link
                      to={`/owner/availability?property=${encodeURIComponent(prop.id)}`}
                      aria-label={`Availability of ${prop.name}`}
                      className={cn(ACTION, SOFT)}
                    >
                      Availability
                    </Link>
                  )}
                  <Link
                    to={`/owner/properties/${prop.id}/edit`}
                    aria-label={`${editable ? 'Edit' : 'View status of'} ${prop.name}`}
                    className={cn(ACTION, OUTLINE, !hasAvailability && 'col-span-2')}
                  >
                    {editable ? 'Edit' : 'View status'}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
