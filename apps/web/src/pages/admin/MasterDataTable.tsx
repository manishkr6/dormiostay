import { Pencil, Power } from 'lucide-react';
import type { ReactNode } from 'react';
import { auditExactTime } from '../../lib/audit-format';
import { cn } from '../../lib/utils';
import { StatePill } from './host-parts';
import {
  ACTIVE,
  INACTIVE,
  LEVEL,
  masterRowId,
  WORDS,
  type MasterItem,
  type MasterTab,
  type TreeRow,
} from './master-data';
import { onRowKey } from './use-review-panel';

const HEAD = 'px-3 py-2.5 text-left text-xs leading-4 font-medium text-muted';
const CELL = 'px-3 py-2.5 align-middle text-xs leading-5';
// The table hides columns by its own width, because the edit panel can take a third of the page.
const WIDE = 'hidden @[560px]:table-cell';
const ICON =
  'inline-flex h-9 w-9 items-center justify-center rounded-[10px] border transition-colors pointer-coarse:h-11 pointer-coarse:w-11';

interface Column {
  head: string;
  cell: (item: MasterItem) => ReactNode;
}

export function MasterDataTable({
  tab,
  rows,
  tree,
  showAdded,
  selectedId,
  locationName,
  onOpen,
  onPower,
  onMove,
  onClose,
}: {
  tab: MasterTab;
  rows: (TreeRow & { context?: boolean })[];
  /** Indents each location below its parent. */
  tree: boolean;
  /** The date that the rows are sorted by has to be visible. */
  showAdded: boolean;
  selectedId: string | null;
  locationName: (id: string) => string;
  /** `fromKeyboard` moves the focus into the form. */
  onOpen: (id: string, fromKeyboard: boolean) => void;
  onPower: (item: MasterItem) => void;
  /** An arrow key reached another row. */
  onMove: (row: number) => void;
  onClose: () => void;
}) {
  const type: Column = {
    head: 'Type',
    cell: (item) => item.type && <StatePill state={LEVEL[item.type]} />,
  };
  const columns: Column[] = [
    ...(tab === 'locations'
      ? [
          type,
          {
            head: 'Parent',
            cell: (item: MasterItem) => (item.parent_id ? locationName(item.parent_id) : '—'),
          },
          { head: 'Order', cell: (item: MasterItem) => item.display_order },
        ]
      : []),
    ...(tab === 'institutions'
      ? [{ head: 'Location', cell: (item: MasterItem) => locationName(item.location_id ?? '') }]
      : []),
    ...(tab === 'amenities'
      ? [{ head: 'Icon', cell: (item: MasterItem) => <code>{item.icon ?? '—'}</code> }]
      : []),
    ...(showAdded
      ? [
          {
            head: 'Added (IST)',
            cell: (item: MasterItem) => (
              <time dateTime={item.created_at} title={auditExactTime(item.created_at)}>
                {auditExactTime(item.created_at).split(',')[0]}
              </time>
            ),
          },
        ]
      : []),
  ];
  const buttons = rows.map(({ item }) => masterRowId(item));
  return (
    <table className="w-full border-collapse">
      <caption className="sr-only">
        {`All ${WORDS[tab].many}. Use the arrow keys to move between the edit buttons.`}
      </caption>
      <thead className="border-y border-console-line bg-[#fbfaff]">
        <tr>
          <th scope="col" className={cn(HEAD, 'pl-5 @[560px]:w-[30%]')}>
            Name
          </th>
          {columns.map(({ head }) => (
            <th key={head} scope="col" className={cn(HEAD, WIDE)}>
              {head}
            </th>
          ))}
          <th scope="col" className={cn(HEAD, WIDE)}>
            Status
          </th>
          <th scope="col" className={cn(HEAD, 'pr-4 text-right')}>
            Actions
          </th>
        </tr>
      </thead>
      <tbody onKeyDown={(event) => onRowKey(event, buttons, { onMove, onClose })}>
        {rows.map(({ item, depth, context }) => {
          const selected = item.id === selectedId;
          const state = item.is_active ? ACTIVE : INACTIVE;
          return (
            <tr
              key={item.id}
              aria-current={selected || undefined}
              onClick={(event) => {
                // Selecting text is not a request to open the row.
                if (window.getSelection()?.toString()) return;
                document.getElementById(masterRowId(item))?.focus();
                onOpen(item.id, event.detail === 0);
              }}
              className={cn(
                'cursor-pointer border-b border-console-line transition-colors last:border-b-0 focus-within:bg-violet-50/60',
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
                <div
                  className={cn(tree && depth > 0 && 'border-l border-violet-200 pl-2.5')}
                  style={tree ? { marginLeft: `${depth * 16}px` } : undefined}
                >
                  <p
                    className={cn(
                      'text-sm leading-5 font-semibold wrap-anywhere text-console-ink',
                      // Shown only because one of its children matches the filters.
                      context && 'font-normal text-console-muted',
                    )}
                  >
                    {item.name}
                  </p>
                  {item.aliases && item.aliases.length > 0 && (
                    <p
                      title={item.aliases.join(', ')}
                      className="line-clamp-2 leading-4 wrap-anywhere text-muted"
                    >
                      {item.aliases.join(', ')}
                    </p>
                  )}
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-muted @[560px]:hidden">
                    <StatePill state={state} srPrefix="Status: " />
                    {columns.map(({ head, cell }) => (
                      <span key={head}>
                        {head !== 'Type' && `${head.replace(' (IST)', '')}: `}
                        {cell(item)}
                      </span>
                    ))}
                  </div>
                </div>
              </td>
              {columns.map(({ head, cell }) => (
                <td key={head} className={cn(CELL, WIDE, 'wrap-break-word text-ink tabular-nums')}>
                  {cell(item)}
                </td>
              ))}
              <td className={cn(CELL, WIDE)}>
                <StatePill state={state} />
              </td>
              <td className={cn(CELL, 'pr-4 text-right')}>
                <span className="inline-flex gap-1">
                  {/* The keyboard way in. Its click reaches the row, which opens the form once. */}
                  <button
                    type="button"
                    id={masterRowId(item)}
                    aria-haspopup="dialog"
                    aria-expanded={selected}
                    aria-label={`Edit ${item.name}`}
                    title="Edit"
                    className={cn(
                      ICON,
                      selected
                        ? 'border-transparent bg-linear-to-br from-console-accent to-indigo-600 text-white shadow-md shadow-violet-500/25'
                        : 'border-transparent text-violet-700 hover:border-violet-200 hover:bg-violet-100',
                    )}
                  >
                    <Pencil aria-hidden="true" className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`${item.is_active ? 'Deactivate' : 'Reactivate'} ${item.name}`}
                    title={item.is_active ? 'Deactivate' : 'Reactivate'}
                    onClick={(event) => {
                      event.stopPropagation();
                      onPower(item);
                    }}
                    className={cn(
                      ICON,
                      'border-transparent',
                      item.is_active
                        ? 'text-console-muted hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700'
                        : 'text-emerald-700 hover:border-emerald-200 hover:bg-emerald-50',
                    )}
                  >
                    <Power aria-hidden="true" className="h-4 w-4" />
                  </button>
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
