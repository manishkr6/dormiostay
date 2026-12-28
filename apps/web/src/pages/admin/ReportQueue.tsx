import { ArrowRight } from 'lucide-react';
import { HUES } from '../../lib/console-colors';
import { REPORT_REASON_LABELS, type AdminReportSummary } from '../../lib/reports-api';
import { cn } from '../../lib/utils';
import { StatePill } from './host-parts';
import { PersonLines } from './person-parts';
import { Submitted } from './queue-parts';
import { REASON, REPORT, reportRowId, TARGET } from './report-styles';
import { onRowKey } from './use-review-panel';

const HEAD = 'px-3 py-2.5 text-left text-xs leading-4 font-medium text-muted';
const CELL = 'px-3 py-3 align-middle text-xs leading-5';
// The table hides columns by its own width, because the review panel can take a third of the page.
const WIDE = 'hidden @[600px]:table-cell';
const WIDER = 'hidden @[800px]:table-cell';

function Row({
  item,
  now,
  selected,
  onOpen,
}: {
  item: AdminReportSummary;
  now: number;
  selected: boolean;
  onOpen: (id: string, fromKeyboard: boolean) => void;
}) {
  const { icon: Icon, hue } = REASON[item.reason] ?? REASON.other;
  return (
    <tr
      aria-current={selected || undefined}
      onClick={(event) => {
        // Selecting text is not a request to open the row.
        if (window.getSelection()?.toString()) return;
        document.getElementById(reportRowId(item))?.focus();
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
          <span
            aria-hidden="true"
            className={cn(
              'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border',
              HUES[hue].soft,
            )}
          >
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm leading-5 font-semibold wrap-anywhere text-console-ink">
              {REPORT_REASON_LABELS[item.reason]}
            </p>
            <p
              title={item.target_label}
              className={cn(
                'mb-1 leading-4 text-console-ink',
                // The label of a person can be an email address.
                item.target_type === 'user'
                  ? 'truncate contain-inline-size'
                  : 'line-clamp-2 wrap-anywhere',
              )}
            >
              {item.target_label}
            </p>
            <StatePill state={TARGET[item.target_type]} srPrefix="Target: " />
            <div className="mt-2 space-y-1.5 @[600px]:hidden">
              <StatePill state={REPORT[item.status]} srPrefix="Status: " />
              <PersonLines name={item.reporter_name} email={item.reporter_email} />
            </div>
            <span className="mt-1.5 block @[600px]:hidden">
              <Submitted iso={item.created_at} now={now} />
            </span>
          </div>
        </div>
      </td>
      <td className={cn(CELL, WIDE)}>
        <PersonLines name={item.reporter_name} email={item.reporter_email} />
        <span className="block leading-4 text-muted capitalize">{item.reporter_role}</span>
        <span className="mt-1 block @[800px]:hidden">
          <Submitted iso={item.created_at} now={now} />
        </span>
      </td>
      <td className={cn(CELL, WIDER)}>
        <Submitted iso={item.created_at} now={now} />
      </td>
      <td className={cn(CELL, WIDE)}>
        <StatePill state={REPORT[item.status]} />
      </td>
      <td className={cn(CELL, 'pr-4 text-right align-top @[600px]:align-middle')}>
        {/* The keyboard way in. Its click reaches the row, which opens the review once. */}
        <button
          type="button"
          id={reportRowId(item)}
          aria-haspopup="dialog"
          aria-expanded={selected}
          aria-label={`${selected ? 'Reviewing' : 'Review'} report about ${item.target_label}`}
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
      </td>
    </tr>
  );
}

export function ReportTable({
  items,
  now,
  selectedId,
  onOpen,
  onMove,
  onClose,
}: {
  items: AdminReportSummary[];
  now: number;
  selectedId: string | null;
  /** `fromKeyboard` moves the focus into the review. */
  onOpen: (id: string, fromKeyboard: boolean) => void;
  /** An arrow key reached another row. */
  onMove: (row: number) => void;
  onClose: () => void;
}) {
  return (
    <table className="w-full border-collapse">
      <caption className="sr-only">
        Reports, oldest first. Use the arrow keys to move between rows.
      </caption>
      <thead className="border-y border-console-line bg-[#fbfaff]">
        <tr>
          <th scope="col" className={cn(HEAD, 'pl-5 @[600px]:w-[38%]')}>
            Report and target
          </th>
          <th scope="col" className={cn(HEAD, WIDE, 'w-[28%]')}>
            Reporter<span className="@[800px]:hidden"> · submitted (IST)</span>
          </th>
          <th scope="col" className={cn(HEAD, WIDER)}>
            Submitted (IST)
          </th>
          <th scope="col" className={cn(HEAD, WIDE)}>
            Status
          </th>
          <th scope="col" className={cn(HEAD, 'pr-4 text-right')}>
            Action
          </th>
        </tr>
      </thead>
      <tbody onKeyDown={(event) => onRowKey(event, items.map(reportRowId), { onMove, onClose })}>
        {items.map((item) => (
          <Row
            key={item.id}
            item={item}
            now={now}
            selected={item.id === selectedId}
            onOpen={onOpen}
          />
        ))}
      </tbody>
    </table>
  );
}
