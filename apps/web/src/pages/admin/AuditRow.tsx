import { Bot } from 'lucide-react';
import type { MouseEvent } from 'react';
import { auditLabel, type AuditLogItem } from '../../lib/admin-overview-api';
import {
  auditClock,
  auditExactTime,
  auditRelativeTime,
  auditTitle,
  createdSummary,
  rowChanges,
  targetName,
  type AuditChange,
} from '../../lib/audit-format';
import { cn } from '../../lib/utils';
import {
  Avatar,
  CategoryIcon,
  CategoryLabel,
  ChangeValue,
  CopyId,
  PhoneNumber,
  QuietButton,
} from './audit-parts';

const MAX_CHANGES = 3;
const keepRowClosed = (event: MouseEvent) => event.stopPropagation();

function RowChange({ change }: { change: AuditChange }) {
  if (change.field === 'sessions_revoked')
    return (
      <span className="text-xs leading-4 text-muted">
        {change.to} {change.to === '1' ? 'session' : 'sessions'} revoked
      </span>
    );
  if (change.field === 'review_version')
    return (
      <span className="text-xs leading-4 text-muted">
        Review {change.from} → {change.to}
      </span>
    );
  const named = !['status', 'is_active', 'verification_status', 'doc_type'].includes(change.field);
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      {named && <span className="text-xs leading-4 text-muted">{change.label}</span>}
      <ChangeValue change={change} />
    </span>
  );
}

function Target({ entry }: { entry: AuditLogItem }) {
  const account = entry.target_user;
  const created = createdSummary(entry);
  const name = account
    ? account.id === entry.actor?.id
      ? 'Own account'
      : account.display_name
    : created
      ? null
      : targetName(entry);
  const text = `${auditLabel(entry.target_type)}${name ? ` · ${name}` : ''}`;
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">
      <span
        title={account?.email ? `${text} (${account.email})` : text}
        className={cn(
          'max-w-48 truncate rounded-md border border-border px-1.5 py-0.5 text-xs leading-4 text-ink',
          created ? 'shrink-0' : 'min-w-0',
        )}
      >
        {text}
      </span>
      {created && (
        <span title={created} className="min-w-0 truncate text-xs leading-4 text-ink">
          {created}
        </span>
      )}
    </span>
  );
}

export function AuditRow({
  entry,
  now,
  selected,
  onOpen,
  onOnlyActor,
}: {
  entry: AuditLogItem;
  now: number;
  selected: boolean;
  onOpen: () => void;
  /** Left out when the list already shows only this actor. */
  onOnlyActor?: (() => void) | undefined;
}) {
  const { actor } = entry;
  const relative = auditRelativeTime(entry.created_at, now);
  const exact = auditExactTime(entry.created_at);
  const changes = rowChanges(entry);
  const open = () => {
    // Selecting text in a row is not a request to open it.
    if (!window.getSelection()?.toString()) onOpen();
  };
  return (
    <li
      onClick={open}
      className={cn(
        'group relative grid cursor-pointer grid-cols-[32px_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-3 py-2.5 transition-colors sm:grid-cols-[32px_minmax(0,1fr)_auto] sm:px-4 lg:grid-cols-[32px_minmax(0,1fr)_232px_72px] lg:gap-x-4',
        'before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-primary-600 before:opacity-0 before:transition-opacity hover:bg-background hover:before:opacity-60 focus-within:before:opacity-60',
        selected && 'bg-background before:opacity-100',
      )}
    >
      <CategoryIcon entry={entry} />

      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2">
          <h3 className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm! leading-5!">
            {/* The keyboard way in. Its click reaches the row, which opens the drawer once. */}
            <button
              type="button"
              id={`audit-${entry.id}`}
              aria-haspopup="dialog"
              className="min-w-0 rounded-sm text-left font-semibold break-words text-primary-900"
            >
              {auditTitle(entry.action)}
            </button>
            <CategoryLabel entry={entry} />
          </h3>
          {entry.target_id && (
            <span onClick={keepRowClosed} className="inline-flex min-w-0 cursor-auto">
              <CopyId id={entry.target_id} />
            </span>
          )}
        </div>
        {entry.reason && (
          <p title={entry.reason} className="truncate text-xs leading-4 text-muted">
            {entry.reason}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Target entry={entry} />
          {changes.slice(0, MAX_CHANGES).map((change) => (
            <RowChange key={change.field} change={change} />
          ))}
          {changes.length > MAX_CHANGES && (
            <span className="text-xs leading-4 text-muted">
              +{changes.length - MAX_CHANGES} more
            </span>
          )}
        </div>
      </div>

      <div className="col-span-full min-w-0 sm:col-span-2 sm:col-start-2 lg:col-span-1 lg:col-start-3 lg:row-start-1">
        {actor ? (
          <div className="flex min-w-0 items-start gap-4 sm:gap-2">
            <Avatar account={actor} />
            <div className="min-w-0 flex-1">
              <p className="flex min-w-0 items-baseline gap-1.5 leading-4">
                <span
                  title={
                    actor.email && actor.email !== actor.display_name
                      ? `${actor.display_name} (${actor.email})`
                      : actor.display_name
                  }
                  className="min-w-0 truncate text-[13px] font-semibold text-ink"
                >
                  {actor.display_name}
                </span>
                <span className="shrink-0 text-xs text-muted">{auditLabel(actor.role)}</span>
              </p>
              <div className="-ml-1.5 flex flex-wrap items-center">
                {actor.phone && (
                  <span onClick={keepRowClosed} className="inline-flex cursor-auto pl-1.5">
                    <PhoneNumber phone={actor.phone} name={actor.display_name} />
                  </span>
                )}
                {onOnlyActor && (
                  <QuietButton
                    aria-label={`Only this actor: ${actor.display_name}`}
                    className="group-focus-within:text-primary-800 group-hover:text-primary-800"
                    onClick={(event) => {
                      keepRowClosed(event);
                      onOnlyActor();
                    }}
                  >
                    Only this actor
                  </QuietButton>
                )}
              </div>
            </div>
          </div>
        ) : (
          <p className="inline-flex items-center gap-4 text-[13px] sm:gap-2 leading-4 text-muted">
            <span
              aria-hidden="true"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-surface-muted text-ink"
            >
              <Bot className="h-4 w-4" />
            </span>
            <span>
              <span className="font-semibold text-ink">System</span>{' '}
              <span className="text-xs">Automated</span>
            </span>
          </p>
        )}
      </div>

      <time
        dateTime={entry.created_at}
        title={exact}
        className="col-start-2 flex gap-2 text-xs leading-4 text-muted tabular-nums sm:col-start-3 sm:row-start-1 sm:block sm:text-right lg:col-start-4"
      >
        {relative && <span className="font-medium text-ink sm:block">{relative}</span>}
        <span className="sm:block">{auditClock(entry.created_at)}</span>
      </time>
    </li>
  );
}
