import { auditExactTime } from '../../lib/audit-format';
import { EMAIL_CATEGORIES, type EmailStatusItem } from '../../lib/email-status-api';
import { age, istTime } from '../../lib/email-status-format';
import { cn } from '../../lib/utils';
import { RecipientAvatar } from './email-status-parts';
import { CATEGORY_PILL, EMAIL, emailRowId } from './email-status-styles';
import { StatePill } from './host-parts';
import { PersonLines } from './person-parts';
import { onRowKey } from './use-review-panel';

const HEAD =
  'px-3 py-2.5 text-left text-[11px] leading-4 font-semibold tracking-wider text-console-muted uppercase';
const CELL = 'px-3 py-2.5 align-middle text-xs leading-5';
// The table hides columns by its own width, because the inspector can take a third of the page.
const WIDE = 'hidden @[560px]:table-cell';

function Event({ item }: { item: EmailStatusItem }) {
  return (
    <>
      <span className="block w-full text-[13px] leading-5 wrap-break-word text-console-ink">
        {item.event_label}
      </span>
      <span className={CATEGORY_PILL}>{EMAIL_CATEGORIES[item.category]}</span>
    </>
  );
}

export function EmailTable({
  items,
  now,
  selectedId,
  onOpen,
  onMove,
  onClose,
}: {
  items: EmailStatusItem[];
  now: number;
  selectedId: string | null;
  /** `fromKeyboard` moves the focus into the inspector. */
  onOpen: (id: string, fromKeyboard: boolean) => void;
  /** An arrow key reached another row. */
  onMove: (row: number) => void;
  onClose: () => void;
}) {
  return (
    <table className="w-full border-collapse">
      <caption className="sr-only">
        Emails, newest first. Use the arrow keys to move between rows.
      </caption>
      <thead className="border-y border-console-line bg-[#fbfaff]">
        <tr>
          <th scope="col" className={cn(HEAD, 'pl-5 @[560px]:w-[40%]')}>
            Recipient
          </th>
          <th scope="col" className={cn(HEAD, WIDE)}>
            Event
          </th>
          <th scope="col" className={cn(HEAD, WIDE)}>
            Status
          </th>
          <th scope="col" className={cn(HEAD, 'pr-5 text-right')}>
            Age
          </th>
        </tr>
      </thead>
      <tbody onKeyDown={(event) => onRowKey(event, items.map(emailRowId), { onMove, onClose })}>
        {items.map((item) => {
          const selected = item.id === selectedId;
          return (
            <tr
              key={item.id}
              aria-current={selected || undefined}
              onClick={(event) => {
                // Selecting text is not a request to open the row.
                if (window.getSelection()?.toString()) return;
                document.getElementById(emailRowId(item))?.focus();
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
                {/* The keyboard way in. Its click reaches the row, which opens the email once. */}
                <button
                  type="button"
                  id={emailRowId(item)}
                  aria-haspopup="dialog"
                  aria-expanded={selected}
                  className="flex w-full min-w-0 items-center gap-3 rounded-lg text-left"
                >
                  <RecipientAvatar recipient={item.recipient} />
                  <span className="min-w-0 flex-1 text-[13px]">
                    <PersonLines name={item.recipient.full_name} email={item.recipient.email} />
                  </span>
                </button>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-11 @[560px]:hidden">
                  <Event item={item} />
                  <StatePill state={EMAIL[item.status]} srPrefix="Status: " />
                </div>
              </td>
              <td className={cn(CELL, WIDE)}>
                <Event item={item} />
              </td>
              <td className={cn(CELL, WIDE)}>
                <StatePill state={EMAIL[item.status]} />
              </td>
              <td
                className={cn(
                  CELL,
                  'pr-5 text-right align-top whitespace-nowrap tabular-nums @[560px]:align-middle',
                )}
              >
                <time dateTime={item.created_at} title={auditExactTime(item.created_at)}>
                  <span className="block text-[13px] font-medium text-console-ink">
                    {age(item.created_at, now)}
                  </span>
                  <span className="block text-[11px] leading-4 text-console-muted">
                    {istTime(item.created_at)}
                  </span>
                </time>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
