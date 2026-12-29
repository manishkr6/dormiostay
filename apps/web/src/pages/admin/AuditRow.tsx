import { ArrowRight, Bot, ListFilter } from 'lucide-react';
import type { MouseEvent } from 'react';
import { auditLabel, type AuditLogItem } from '../../lib/admin-overview-api';
import {
  auditClock,
  auditExactTime,
  auditRelativeTime,
  confirmedBeds,
  createdSummary,
  entryTitle,
  rowChanges,
  targetName,
  type AuditChange,
} from '../../lib/audit-format';
import { cn } from '../../lib/utils';
import { roleTint } from '../../lib/console-colors';
import { subjectStyle } from './audit-colors';
import {
  Avatar,
  CategoryIcon,
  CategoryLabel,
  ChangeValue,
  CopyId,
  QuietButton,
  RolePill,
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
          'max-w-56 truncate rounded-full border px-2.5 py-0.5 text-xs leading-4 font-medium',
          subjectStyle(entry).soft,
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
  const beds = confirmedBeds(entry);
  const open = () => {
    // Selecting text in a row is not a request to open it.
    if (!window.getSelection()?.toString()) onOpen();
  };
  return (
    <li
      onClick={open}
      className={cn(
        'group relative grid cursor-pointer grid-cols-[32px_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 px-4 py-3 transition-colors @2xl:grid-cols-[32px_minmax(0,1fr)_auto] @2xl:px-5 @4xl:grid-cols-[32px_minmax(0,1fr)_280px_84px_92px] @4xl:items-center @4xl:gap-x-4',
        'before:absolute before:inset-y-0 before:left-0 before:w-[3px]',
        subjectStyle(entry).rail,
        subjectStyle(entry).row,
        selected && 'outline-2 -outline-offset-2 outline-console-accent/50',
      )}
    >
      <CategoryIcon entry={entry} />

      <div className="col-span-2 min-w-0 space-y-1 @2xl:col-span-1">
        <div className="flex flex-wrap items-center gap-x-2">
          <h3 className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm! leading-5!">
            <span className="min-w-0 font-semibold break-words text-console-ink">
              {entryTitle(entry)}
            </span>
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
          {beds !== null && (
            <span className="text-xs leading-4 text-muted">
              No change: {beds} {beds === 1 ? 'bed' : 'beds'} available
            </span>
          )}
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

      <div className="col-span-2 col-start-2 min-w-0 @2xl:col-span-1 @4xl:col-start-3 @4xl:row-start-1">
        {actor ? (
          <div className="flex min-w-0 items-center gap-2.5">
            <Avatar account={actor} />
            <div className="min-w-0 flex-1">
              <p className="flex min-w-0 items-center gap-1.5 leading-4">
                <span
                  id={`audit-actor-${entry.id}`}
                  title={actor.display_name}
                  className="min-w-0 truncate text-[13px] font-semibold text-ink"
                >
                  {actor.display_name}
                </span>
                <RolePill role={actor.role}>{auditLabel(actor.role)}</RolePill>
              </p>
              {/* An account without a usable name already shows its email address as the name. */}
              {actor.email && actor.email !== actor.display_name && (
                <p
                  title={actor.email}
                  className="mt-0.5 min-w-0 truncate text-xs leading-4 text-muted"
                >
                  {actor.email}
                </p>
              )}
            </div>
            {onOnlyActor && (
              <QuietButton
                title="Only this actor"
                aria-label="Only this actor"
                aria-describedby={`audit-actor-${entry.id}`}
                className="min-w-7 justify-center"
                onClick={(event) => {
                  keepRowClosed(event);
                  onOnlyActor();
                }}
              >
                <ListFilter aria-hidden="true" className="h-3.5 w-3.5" />
              </QuietButton>
            )}
          </div>
        ) : (
          <p className="flex items-center gap-2.5 text-[13px] leading-4">
            <span
              aria-hidden="true"
              className={cn(
                'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border',
                roleTint('system'),
              )}
            >
              <Bot className="h-4 w-4" />
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="font-semibold text-ink">System</span>{' '}
              <RolePill role="system">Automated</RolePill>
            </span>
          </p>
        )}
      </div>

      <time
        dateTime={entry.created_at}
        title={exact}
        className="col-start-2 flex gap-2 self-center text-xs leading-4 text-muted tabular-nums @2xl:col-start-3 @2xl:row-start-1 @2xl:block @2xl:text-right @4xl:col-start-4"
      >
        {relative && <span className="font-medium text-ink @2xl:block">{relative}</span>}
        <span className="@2xl:block">{auditClock(entry.created_at)}</span>
      </time>

      {/* The keyboard way in. Its click reaches the row, which opens the drawer once. */}
      <button
        type="button"
        id={`audit-${entry.id}`}
        aria-haspopup="dialog"
        aria-label={`Inspect: ${entryTitle(entry)}`}
        className="col-start-3 inline-flex min-h-8 items-center justify-center gap-1.5 justify-self-end rounded-full border border-console-line bg-surface px-3 text-xs leading-4 font-medium text-console-accent-strong transition-colors group-hover:border-[#cdbcf9] hover:bg-console-tint @2xl:row-start-2 @4xl:col-start-5 @4xl:row-start-1 pointer-coarse:min-h-11"
      >
        Inspect
        <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
    </li>
  );
}
