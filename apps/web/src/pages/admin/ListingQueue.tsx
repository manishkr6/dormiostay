import { ArrowRight, Eye } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type {
  AdminPropertyDetail,
  AdminPropertyQueueSummary,
} from '../../lib/admin-properties-api';
import { formatRupees } from '../../lib/properties-api';
import { propertyPreviewPath } from '../../lib/property-detail-api';
import { cn } from '../../lib/utils';
import { StatePill } from './host-parts';
import { ListingPhoto } from './listing-parts';
import { BADGE, LISTING, listingRowId } from './listing-styles';
import { PersonLines } from './person-parts';
import { Submitted } from './queue-parts';
import { useListingDetail } from './use-listing-detail';
import { onRowKey } from './use-review-panel';

const HEAD = 'px-3 py-2.5 text-left text-xs leading-4 font-medium text-muted';
const CELL = 'px-3 py-3 align-middle text-xs leading-5';
// The table hides columns by its own width, because the review panel can take a third of the page.
const WIDE = 'hidden @[600px]:table-cell';
const WIDER = 'hidden @[800px]:table-cell';
const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** The lowest rent of the rooms on offer. */
function Rent({ detail }: { detail: AdminPropertyDetail | undefined }) {
  const rents = detail?.rooms.filter((room) => room.is_active).map((room) => room.monthly_rent);
  if (!rents?.length) return null;
  const lowest = Math.min(...rents);
  return (
    <span className="block text-[13px] font-semibold whitespace-nowrap text-console-ink tabular-nums">
      {lowest < Math.max(...rents) && <span className="text-xs font-normal text-muted">From </span>}
      {formatRupees(lowest)}/mo
    </span>
  );
}

function Row({
  item,
  adminId,
  now,
  selected,
  category,
  localityOf,
  onOpen,
}: {
  item: AdminPropertyQueueSummary;
  adminId: string | undefined;
  now: number;
  selected: boolean;
  category: string | undefined;
  localityOf: (detail: AdminPropertyDetail) => string | undefined;
  onOpen: (id: string, fromKeyboard: boolean) => void;
}) {
  const row = useRef<HTMLTableRowElement>(null);
  const [seen, setSeen] = useState(false);
  // The photo, rent and locality need a request of their own, so only rows on the screen ask.
  useEffect(() => {
    if (seen || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
    });
    observer.observe(row.current!);
    return () => observer.disconnect();
  }, [seen]);
  const { data: detail } = useListingDetail(adminId, seen ? item.id : null, { staleTime: 60_000 });
  const place = [detail && localityOf(detail), category].filter(Boolean).join(' · ');
  const rooms = (
    <span className="block text-muted tabular-nums">
      <span className="whitespace-nowrap">{plural(item.room_count, 'room type')}</span> ·{' '}
      <span className="whitespace-nowrap">{plural(item.image_count, 'photo')}</span>
    </span>
  );
  return (
    <tr
      ref={row}
      aria-current={selected || undefined}
      onClick={(event) => {
        // Following the preview link, or selecting text, is not a request to open the row.
        if ((event.target as Element).closest('a') || window.getSelection()?.toString()) return;
        document.getElementById(listingRowId(item))?.focus();
        onOpen(item.id, event.detail === 0);
      }}
      className={cn(
        'group cursor-pointer border-b border-console-line transition-colors last:border-b-0 focus-within:bg-violet-50/60',
        selected ? 'bg-violet-50' : 'hover:bg-[#fbfaff]',
      )}
    >
      <td
        className={cn(
          CELL,
          'relative pl-5',
          selected &&
            'before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-console-accent',
        )}
      >
        <div className="flex items-start gap-3">
          <ListingPhoto
            image={detail?.images.find((image) => image.is_cover) ?? detail?.images[0]}
            width={120}
            alt=""
            className="h-10 w-10 shrink-0 rounded-[10px] @[600px]:h-12 @[600px]:w-12"
          />
          <div className="min-w-0 flex-1">
            <p
              id={`listing-name-${item.id}`}
              className="text-sm leading-5 font-semibold wrap-anywhere text-console-ink"
            >
              {item.name}
            </p>
            {place && <p className="leading-4 wrap-anywhere text-console-ink">{place}</p>}
            <PersonLines name={item.owner_name} email={item.owner_email} />
            <div className="mt-2 space-y-1.5 @[600px]:hidden">
              <span className="flex flex-wrap gap-1.5">
                <StatePill state={LISTING[item.status]} />
                <StatePill state={BADGE[item.verification_status]} srPrefix="Badge: " />
              </span>
              <span className="block">
                <Rent detail={detail} />
                {rooms}
              </span>
            </div>
          </div>
        </div>
      </td>
      <td className={cn(CELL, WIDE)}>
        <Rent detail={detail} />
        {rooms}
      </td>
      <td className={cn(CELL, WIDER)}>
        <Submitted iso={item.submitted_at} now={now} />
      </td>
      <td className={cn(CELL, WIDE)}>
        <span className="flex flex-col items-start gap-1">
          <StatePill state={LISTING[item.status]} />
          <StatePill state={BADGE[item.verification_status]} srPrefix="Badge: " />
        </span>
      </td>
      <td className={cn(CELL, 'pr-4 text-right align-top @[600px]:align-middle')}>
        <span className="inline-flex items-center gap-1">
          {/* In a narrow table the review has the same link. */}
          <Link
            to={propertyPreviewPath(item.slug)}
            aria-label={`Preview ${item.name} as students will see it`}
            title="Preview as students will see it"
            className="hidden h-9 w-9 items-center justify-center rounded-full text-console-muted transition-colors hover:bg-violet-100 hover:text-violet-800 pointer-coarse:h-11 pointer-coarse:w-11 @[800px]:inline-flex"
          >
            <Eye aria-hidden="true" className="h-4 w-4" />
          </Link>
          {/* The keyboard way in. Its click reaches the row, which opens the review once. */}
          <button
            type="button"
            id={listingRowId(item)}
            aria-haspopup="dialog"
            aria-expanded={selected}
            aria-describedby={`listing-name-${item.id}`}
            className={cn(
              'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border px-3 text-[13px] leading-4 font-medium transition-colors pointer-coarse:min-h-11',
              selected
                ? 'border-violet-300 bg-violet-100 text-violet-800 shadow-sm shadow-violet-500/20'
                : 'border-console-line bg-surface text-console-ink group-hover:border-violet-300 hover:bg-violet-50',
            )}
          >
            {selected ? 'Reviewing' : 'Review'}
            <ArrowRight aria-hidden="true" className="hidden h-3.5 w-3.5 @[600px]:block" />
          </button>
        </span>
      </td>
    </tr>
  );
}

export function ListingTable({
  items,
  adminId,
  now,
  selectedId,
  categoryName,
  localityOf,
  onOpen,
  onMove,
  onClose,
}: {
  items: AdminPropertyQueueSummary[];
  adminId: string | undefined;
  now: number;
  selectedId: string | null;
  categoryName: (id: string) => string | undefined;
  localityOf: (detail: AdminPropertyDetail) => string | undefined;
  /** `fromKeyboard` moves the focus into the review. */
  onOpen: (id: string, fromKeyboard: boolean) => void;
  /** An arrow key reached another row. */
  onMove: (row: number) => void;
  onClose: () => void;
}) {
  return (
    <table className="w-full border-collapse">
      <caption className="sr-only">
        Listings, most recently submitted first. Use the arrow keys to move between rows.
      </caption>
      <thead className="border-y border-console-line bg-[#fbfaff]">
        <tr>
          <th scope="col" className={cn(HEAD, 'pl-5 @[600px]:w-[48%] @[800px]:w-[40%]')}>
            Listing
          </th>
          <th scope="col" className={cn(HEAD, WIDE)}>
            Rent and rooms
          </th>
          <th scope="col" className={cn(HEAD, WIDER)}>
            Submitted (IST)
          </th>
          <th scope="col" className={cn(HEAD, WIDE)}>
            Status and badge
          </th>
          <th scope="col" className={cn(HEAD, 'pr-4 text-right')}>
            Action
          </th>
        </tr>
      </thead>
      <tbody onKeyDown={(event) => onRowKey(event, items.map(listingRowId), { onMove, onClose })}>
        {items.map((item) => (
          <Row
            key={item.id}
            item={item}
            adminId={adminId}
            now={now}
            selected={item.id === selectedId}
            category={categoryName(item.category_id)}
            localityOf={localityOf}
            onOpen={onOpen}
          />
        ))}
      </tbody>
    </table>
  );
}
