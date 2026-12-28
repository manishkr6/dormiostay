import { ArrowRight, Building2, FileText, FileX } from 'lucide-react';
import type { AdminHostApplicationSummary } from '../../lib/admin-hosts-api';
import { HUES } from '../../lib/console-colors';
import { cn } from '../../lib/utils';
import { HostInitials, StatePill } from './host-parts';
import { ACCOUNT, APPLICATION, rowButtonId } from './host-styles';
import { Email, Submitted } from './queue-parts';
import { onRowKey } from './use-review-panel';

/** The list returns only how many documents there are. Their types and states are in the review. */
function DocumentCount({ count }: { count: number }) {
  const Icon = count === 0 ? FileX : FileText;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs leading-4 font-medium whitespace-nowrap tabular-nums',
        HUES[count === 0 ? 'slate' : 'violet'].soft,
      )}
    >
      <Icon aria-hidden="true" className="h-3.5 w-3.5" />
      {count === 0 ? 'No files' : `${count} ${count === 1 ? 'doc' : 'docs'}`}
    </span>
  );
}

const HEAD = 'px-3 py-2.5 text-left text-xs leading-4 font-medium text-muted';
const CELL = 'px-3 py-3 align-middle text-xs leading-5';
// The table hides columns by its own width, because the review panel can take a third of the page.
const WIDE = 'hidden @[600px]:table-cell';
const WIDER = 'hidden @[760px]:table-cell';
const WIDEST = 'hidden @[900px]:table-cell';

export function HostTable({
  items,
  now,
  selectedId,
  cityName,
  onOpen,
  onMove,
  onClose,
}: {
  items: AdminHostApplicationSummary[];
  now: number;
  selectedId: string | null;
  cityName: (id: string | null) => string | undefined;
  /** `fromKeyboard` moves the focus into the review. */
  onOpen: (id: string, fromKeyboard: boolean) => void;
  /** An arrow key reached another row. */
  onMove: (row: number) => void;
  onClose: () => void;
}) {
  return (
    <table className="w-full border-collapse">
      <caption className="sr-only">
        Host applications, most recently updated first. Use the arrow keys to move between rows.
      </caption>
      <thead className="border-y border-console-line bg-[#fbfaff]">
        <tr>
          <th scope="col" className={cn(HEAD, 'pl-5 @[600px]:w-[38%] @[900px]:w-[27%]')}>
            Applicant
          </th>
          <th scope="col" className={cn(HEAD, WIDEST)}>
            Business
          </th>
          <th scope="col" className={cn(HEAD, WIDER)}>
            Submitted (IST)
          </th>
          <th scope="col" className={cn(HEAD, WIDE)}>
            Documents
            <span className="@[760px]:hidden"> · submitted (IST)</span>
          </th>
          <th scope="col" className={cn(HEAD, WIDE)}>
            Status
          </th>
          <th scope="col" className={cn(HEAD, 'pr-4 text-right')}>
            Action
          </th>
        </tr>
      </thead>
      <tbody onKeyDown={(event) => onRowKey(event, items.map(rowButtonId), { onMove, onClose })}>
        {items.map((item) => {
          const selected = item.id === selectedId;
          const restricted =
            item.owner_account_status === 'active' ? undefined : ACCOUNT[item.owner_account_status];
          const city = cityName(item.city_location_id);
          return (
            <tr
              key={item.id}
              aria-current={selected || undefined}
              onClick={(event) => {
                // Selecting text in a row is not a request to open it.
                if (window.getSelection()?.toString()) return;
                document.getElementById(rowButtonId(item))?.focus();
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
                  <HostInitials name={item.legal_name} />
                  <div className="min-w-0">
                    <p
                      id={`host-name-${item.id}`}
                      className="text-sm leading-5 font-semibold wrap-anywhere text-console-ink"
                    >
                      {item.legal_name}
                    </p>
                    <p className="leading-4 wrap-anywhere text-muted">
                      <Email address={item.owner_email} />
                    </p>
                    {(item.business_name || city) && (
                      <p className="mt-1 flex items-start gap-1 leading-4 text-console-ink @[900px]:hidden">
                        <Building2
                          aria-hidden="true"
                          className="h-3.5 w-3.5 shrink-0 text-violet-600"
                        />
                        <span className="min-w-0 wrap-anywhere">
                          {[item.business_name, city].filter(Boolean).join(' · ')}
                        </span>
                      </p>
                    )}
                    <div className="mt-2 space-y-1.5 @[600px]:hidden">
                      <span className="flex flex-wrap gap-1.5">
                        <StatePill state={APPLICATION[item.status]} />
                        <StatePill state={restricted} srPrefix="Account: " />
                      </span>
                      <span className="flex flex-wrap items-start gap-x-4 gap-y-1">
                        <DocumentCount count={item.document_count} />
                        <Submitted iso={item.submitted_at} now={now} />
                      </span>
                    </div>
                  </div>
                </div>
              </td>
              <td className={cn(CELL, WIDEST)}>
                <span className="block wrap-anywhere text-ink">{item.business_name ?? '—'}</span>
                {city && <span className="block text-muted">{city}</span>}
              </td>
              <td className={cn(CELL, WIDER)}>
                <Submitted iso={item.submitted_at} now={now} />
              </td>
              <td className={cn(CELL, WIDE)}>
                <DocumentCount count={item.document_count} />
                {/* Beside the review there is no room for a column of its own. */}
                <span className="mt-1 block @[760px]:hidden">
                  <Submitted iso={item.submitted_at} now={now} />
                </span>
              </td>
              <td className={cn(CELL, WIDE)}>
                <span className="flex flex-col items-start gap-1">
                  <StatePill state={APPLICATION[item.status]} />
                  <StatePill state={restricted} srPrefix="Account: " />
                </span>
              </td>
              <td className={cn(CELL, 'pr-4 text-right align-top @[600px]:align-middle')}>
                {/* The keyboard way in. Its click reaches the row, which opens the review once. */}
                <button
                  type="button"
                  id={rowButtonId(item)}
                  aria-haspopup="dialog"
                  aria-expanded={selected}
                  aria-describedby={`host-name-${item.id}`}
                  className={cn(
                    'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border px-3 text-[13px] leading-4 font-medium transition-colors pointer-coarse:min-h-11',
                    selected
                      ? 'border-violet-300 bg-violet-100 text-violet-800 shadow-sm shadow-violet-500/20'
                      : 'border-console-line bg-surface text-console-ink group-hover:border-violet-300 hover:bg-violet-50',
                  )}
                >
                  {selected ? 'Reviewing' : 'Review'}
                  <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
