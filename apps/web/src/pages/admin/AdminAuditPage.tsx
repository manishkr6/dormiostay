import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, CircleAlert, Lock, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PageHead } from '../../components/seo/PageHead';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';
import {
  AUDIT_MAX_OFFSET,
  AUDIT_PAGE_SIZE,
  listAuditLog,
  type AuditActor,
  type AuditLogItem,
} from '../../lib/admin-overview-api';
import { ApiError } from '../../lib/api-client';
import { auditDay } from '../../lib/audit-format';
import { useOptionalAuth } from '../../lib/auth-store';
import { cn } from '../../lib/utils';
import { NO_FILTERS, type AuditFilterValues } from './audit-filters';
import { AuditDrawer } from './AuditDrawer';
import { AuditRow } from './AuditRow';
import { AuditFilterChips, AuditToolbar } from './AuditToolbar';

const LEDGER = 'overflow-hidden rounded-2xl border border-border bg-surface shadow-card';
const PAGER =
  'inline-flex h-9 w-9 items-center justify-center text-primary-900 transition-colors hover:bg-primary-100 disabled:text-muted disabled:opacity-50 disabled:hover:bg-transparent pointer-coarse:h-11 pointer-coarse:w-11';

/** The API sorts newest first, so entries of one IST day are always next to each other. */
function groupByDay(entries: AuditLogItem[], now: number) {
  const groups: { day: string; entries: AuditLogItem[] }[] = [];
  for (const entry of entries) {
    const day = auditDay(entry.created_at, now);
    const current = groups.at(-1);
    if (current?.day === day) current.entries.push(entry);
    else groups.push({ day, entries: [entry] });
  }
  return groups;
}

function LoadingRows() {
  const bar = 'host-shimmer block rounded-md';
  return (
    <div
      role="status"
      aria-label="Loading audit log"
      className={cn(LEDGER, 'divide-y divide-border')}
    >
      {[0, 1, 2, 3, 4].map((row) => (
        <div key={row} aria-hidden="true" className="flex items-start gap-4 px-4 py-4">
          <span className={cn(bar, 'h-8 w-8 shrink-0 rounded-xl')} />
          <span className="flex-1 space-y-2.5">
            <span className={cn(bar, 'h-3.5 w-2/5')} />
            <span className={cn(bar, 'h-3 w-3/5')} />
          </span>
          <span className={cn(bar, 'hidden h-7 w-44 shrink-0 lg:block')} />
          <span className={cn(bar, 'h-3 w-12 shrink-0')} />
        </div>
      ))}
    </div>
  );
}

/** The current time, renewed every minute, for `22m ago` and `Today`. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function AdminAuditPage() {
  const adminId = useOptionalAuth()?.user?.id;
  return <AuditLog key={adminId} adminId={adminId} />;
}

function AuditLog({ adminId }: { adminId: string | undefined }) {
  const refreshSession = useOptionalAuth()?.refreshSession;
  const [applied, setApplied] = useState<AuditFilterValues>(NO_FILTERS);
  // Chosen from an entry, so no name or email address is ever typed into a query.
  const [actor, setActor] = useState<AuditActor | null>(null);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<AuditLogItem | null>(null);
  const [lastOpened, setLastOpened] = useState<string | null>(null);
  const now = useNow();

  const query = { ...applied, ...(actor ? { actor_id: actor.id } : {}) };
  const audit = useQuery({
    queryKey: ['admin', adminId, 'audit', query, offset],
    queryFn: ({ signal }) => listAuditLog(query, offset, signal),
    enabled: Boolean(adminId),
    refetchOnMount: 'always',
  });
  const { error } = audit;
  useEffect(() => {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403))
      void refreshSession?.();
  }, [error, refreshSession]);

  const change = (changes: Partial<AuditFilterValues>) => {
    setApplied((previous) => ({ ...previous, ...changes }));
    // One account has one role, so another role together with it could never match.
    if (changes.actor_role && changes.actor_role !== actor?.role) setActor(null);
    setOffset(0);
  };
  const chooseActor = (next: AuditActor | null) => {
    setActor(next);
    setSelected(null);
    setOffset(0);
  };
  const clear = () => {
    setApplied(NO_FILTERS);
    chooseActor(null);
  };
  const onlyActor = (entry: AuditLogItem | null) =>
    entry?.actor && entry.actor.id !== actor?.id ? () => chooseActor(entry.actor) : undefined;

  const filtered = actor !== null || Object.values(applied).some(Boolean);
  const total = audit.data?.total ?? 0;
  const nextOffset = offset + AUDIT_PAGE_SIZE;
  const hasNext = nextOffset < total;
  // Entries from before a refused request are not kept on screen.
  const refused = error instanceof ApiError && (error.status === 401 || error.status === 403);
  const entries = refused ? undefined : audit.data?.items;
  const inspected = refused ? null : selected;

  return (
    <div className="mx-auto max-w-6xl space-y-4 py-6 sm:px-6">
      <PageHead title="Admin audit log" description="Read-only audit log." noIndex />
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="font-heading text-[28px]! leading-9! font-bold tracking-tight text-primary-900">
              Audit log
            </h1>
            <p className="inline-flex items-center gap-1.5 text-xs leading-4 text-muted">
              <Lock aria-hidden="true" className="h-3 w-3" />
              Append-only · Times in IST
            </p>
          </div>
          <p className="mt-1 max-w-none! text-[13px] leading-5 text-muted">
            Verified admins see approved actor details. Secrets, recovery codes and verification
            documents stay excluded.
          </p>
        </div>
        <button
          type="button"
          aria-label="Refresh audit log"
          title="Refresh"
          aria-busy={audit.isFetching}
          disabled={audit.isFetching}
          onClick={() => void audit.refetch()}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-primary-100 hover:text-primary-800 pointer-coarse:h-11 pointer-coarse:w-11"
        >
          <RefreshCw aria-hidden="true" className={cn('h-4 w-4', audit.isFetching && 'spin')} />
        </button>
      </header>

      <AuditToolbar applied={applied} onChange={change} />
      <AuditFilterChips
        applied={applied}
        actorName={actor?.display_name}
        onChange={change}
        onRemoveActor={() => chooseActor(null)}
        onClear={clear}
      />

      {audit.isError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-error/30 bg-error-bg px-4 py-2">
          <div role="alert" className="flex min-w-0 items-center gap-2 text-sm leading-5 text-ink">
            <CircleAlert aria-hidden="true" className="h-4 w-4 text-error" />
            <p>
              <strong>Could not load the audit log.</strong> {audit.error.message}
            </p>
          </div>
          <Button variant="ghost" size="small" onClick={() => void audit.refetch()}>
            Retry
          </Button>
        </div>
      )}

      {!entries ? (
        !audit.isError && <LoadingRows />
      ) : entries.length === 0 ? (
        <div className={LEDGER}>
          <EmptyState
            title={filtered ? 'No audit events match your filters' : 'No entries'}
            description={
              filtered
                ? 'Remove a filter or choose a wider date range.'
                : 'No activity has been recorded yet.'
            }
            action={
              filtered && (
                <Button variant="secondary" size="small" onClick={clear}>
                  Reset filters
                </Button>
              )
            }
          />
        </div>
      ) : (
        <ul aria-label="Audit entries" className="space-y-5">
          {groupByDay(entries, now).map(({ day, entries: sameDay }) => (
            <li key={day}>
              <div className="mb-2 flex items-center gap-2 text-[11px] leading-4 text-muted">
                <h2 className="shrink-0 font-sans text-[11px]! leading-4! font-semibold tracking-wider text-muted uppercase">
                  {day}
                </h2>
                <span aria-hidden="true" className="h-px min-w-0 flex-1 bg-border" />
                <span className="shrink-0 tabular-nums">
                  {sameDay.length} {sameDay.length === 1 ? 'event' : 'events'} on this page
                </span>
              </div>
              <ul aria-label={day} className={cn(LEDGER, 'divide-y divide-border')}>
                {sameDay.map((entry) => (
                  <AuditRow
                    key={entry.id}
                    entry={entry}
                    now={now}
                    selected={inspected?.id === entry.id}
                    onOpen={() => {
                      setSelected(entry);
                      setLastOpened(entry.id);
                    }}
                    onOnlyActor={onlyActor(entry)}
                  />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}

      {entries && (offset > 0 || hasNext) && (
        <nav
          aria-label="Audit log pages"
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"
        >
          <span className="text-xs leading-4 text-muted tabular-nums">
            Page {offset / AUDIT_PAGE_SIZE + 1} of {Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE))}
            {audit.data?.total_capped && '+'}
          </span>
          <span className="inline-flex divide-x divide-border overflow-hidden rounded-xl border border-border bg-surface focus-within:overflow-visible">
            <button
              type="button"
              aria-label="Previous page"
              title="Previous"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - AUDIT_PAGE_SIZE))}
              className={cn(PAGER, 'rounded-l-xl')}
            >
              <ChevronLeft aria-hidden="true" className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Next page"
              title="Next"
              disabled={!hasNext || nextOffset > AUDIT_MAX_OFFSET}
              onClick={() => setOffset(nextOffset)}
              className={cn(PAGER, 'rounded-r-xl')}
            >
              <ChevronRight aria-hidden="true" className="h-4 w-4" />
            </button>
          </span>
          {hasNext && nextOffset > AUDIT_MAX_OFFSET && (
            <p className="w-full text-xs leading-4 text-muted">
              Choose a date range to see older entries.
            </p>
          )}
        </nav>
      )}

      <AuditDrawer
        entry={inspected}
        onClose={() => setSelected(null)}
        onClosed={() =>
          // A new filter can remove the row together with its button.
          (
            document.getElementById(`audit-${lastOpened}`) ??
            document.getElementById('main-content')
          )?.focus()
        }
        onOnlyActor={onlyActor(inspected)}
      />
    </div>
  );
}
