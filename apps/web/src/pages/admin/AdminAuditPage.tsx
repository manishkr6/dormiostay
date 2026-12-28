import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { useLocation } from 'react-router';
import { PageHead } from '../../components/seo/PageHead';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';
import {
  AUDIT_MAX_OFFSET,
  AUDIT_PAGE_SIZE,
  getAuditSummary,
  listAuditLog,
  type AuditActor,
  type AuditFilters,
  type AuditLogItem,
  type AuditRange,
} from '../../lib/admin-overview-api';
import { ApiError } from '../../lib/api-client';
import { useNow } from '../../hooks/use-now';
import type { AuditJump } from '../../layouts/admin/QuickSearch';
import { useEmailSummary, useSessionCheck } from '../../lib/admin-console';
import { auditCsv, collectAuditEntries, CSV_MAX_ROWS, downloadCsv } from '../../lib/audit-csv';
import { auditDay } from '../../lib/audit-format';
import { istDay, lastYear, rangeLabel } from '../../lib/audit-range';
import { useOptionalAuth } from '../../lib/auth-store';
import { cn } from '../../lib/utils';
import { NO_FILTERS, type AuditFilterValues } from './audit-filters';
import { AuditActivityChart } from './AuditActivityChart';
import { AuditActorDonut } from './AuditActorDonut';
import { AuditDrawer } from './AuditDrawer';
import { AuditKpis } from './AuditKpis';
import { AuditRangeSwitcher } from './AuditRangeSwitcher';
import { AuditRow } from './AuditRow';
import { GradientDot, LoadingRows, Problem } from './console-parts';
import { AuditFilterChips, AuditToolbar } from './AuditToolbar';

const DEFAULT_RANGE: AuditRange = { window: '7d' };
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

/** Saves what the list shows for the current period and filters, with all of its pages. */
function ExportButton({ query, disabled }: { query: AuditFilters; disabled: boolean }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const save = async () => {
    setBusy(true);
    setMessage('');
    try {
      const { entries, truncated } = await collectAuditEntries(query);
      downloadCsv(`dormiostay-audit-${istDay(Date.now())}.csv`, auditCsv(entries));
      setMessage(
        truncated
          ? `Saved the newest ${CSV_MAX_ROWS.toLocaleString('en-IN')} events. Choose a shorter period for the rest.`
          : `Saved ${entries.length.toLocaleString('en-IN')} ${entries.length === 1 ? 'event' : 'events'}.`,
      );
    } catch {
      setMessage('Could not export. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const Icon = busy ? LoaderCircle : Download;
  return (
    <>
      <button
        type="button"
        disabled={disabled || busy}
        aria-busy={busy}
        title="IDs, roles and actions of the listed events. Names, contact details and notes are left out."
        onClick={() => void save()}
        className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-console-line bg-surface px-3.5 text-[13px] leading-5 font-medium text-console-ink shadow-sm transition-colors hover:border-violet-300 hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11"
      >
        <Icon aria-hidden="true" className={cn('h-4 w-4', busy && 'spin')} />
        Export CSV
      </button>
      <p
        role="status"
        className={cn(
          'm-0 text-xs leading-4 text-console-muted',
          message ? 'w-full sm:text-right' : 'sr-only',
        )}
      >
        {message}
      </p>
    </>
  );
}

export function AdminAuditPage() {
  const adminId = useOptionalAuth()?.user?.id;
  return <AuditLog key={adminId} adminId={adminId} />;
}

function AuditLog({ adminId }: { adminId: string | undefined }) {
  const [applied, setApplied] = useState<AuditFilterValues>(NO_FILTERS);
  // Chosen from an entry, so no name or email address is ever typed into a query.
  const [range, setRange] = useState<AuditRange>(DEFAULT_RANGE);
  const [actor, setActor] = useState<AuditActor | null>(null);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<AuditLogItem | null>(null);
  const [lastOpened, setLastOpened] = useState<string | null>(null);
  const now = useNow();

  // The search in the header opens this page with a filter. It looks at every date it can.
  const { key, state } = useLocation();
  const [seenKey, setSeenKey] = useState<string | null>(null);
  if (key !== seenKey) {
    setSeenKey(key);
    const jump = (state as AuditJump | null)?.audit;
    if (jump) {
      setApplied({ ...NO_FILTERS, ...jump });
      setRange(lastYear(now));
      setActor(null);
      setOffset(0);
    }
  }

  const summary = useQuery({
    queryKey: ['admin', adminId, 'audit-summary', range],
    queryFn: ({ signal }) => getAuditSummary(range, signal),
    enabled: Boolean(adminId),
    placeholderData: keepPreviousData,
    refetchOnMount: 'always',
  });
  const email = useEmailSummary();
  const query = { ...applied, ...(actor ? { actor_id: actor.id } : {}), ...range };
  const audit = useQuery({
    queryKey: ['admin', adminId, 'audit', query, offset],
    queryFn: ({ signal }) => listAuditLog(query, offset, signal),
    enabled: Boolean(adminId),
    refetchOnMount: 'always',
  });
  const { error } = audit;
  useSessionCheck(error);
  useSessionCheck(summary.error);

  const change = (changes: Partial<AuditFilterValues>) => {
    setApplied((previous) => ({ ...previous, ...changes }));
    // One account has one role, so another role together with it could never match.
    if (changes.actor_role && changes.actor_role !== actor?.role) setActor(null);
    setOffset(0);
  };
  const changeRange = (next: AuditRange) => {
    setRange(next);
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
  const counts = summary.isError ? undefined : summary.data;
  const period = rangeLabel(range);

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-3 py-5 sm:gap-4 lg:py-6">
      <PageHead title="Admin audit log" description="Read-only audit log." noIndex />
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className="font-heading text-[28px]! leading-9! font-bold tracking-tight text-console-ink sm:text-[32px]! sm:leading-10!">
            Audit log
            <GradientDot />
          </h1>
          <p className="m-0 mt-1 max-w-none! text-[13px] leading-5 text-console-muted">
            Append-only trail of admin, host, tenant, and system events · Times in IST
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
          <AuditRangeSwitcher range={range} now={now} onChange={changeRange} />
          <ExportButton query={query} disabled={!entries?.length} />
        </div>
      </header>

      <AuditKpis
        summary={counts}
        email={email.isError ? null : email.data}
        period={'window' in range ? range.window : 'custom'}
        stale={summary.isPlaceholderData || summary.isPending}
      />
      {summary.isError ? (
        <Problem
          title="Could not load the summary."
          message={summary.error.message}
          onRetry={() => void summary.refetch()}
        />
      ) : counts ? (
        <div
          className={cn(
            'grid gap-3 transition-opacity sm:gap-4 min-[1200px]:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]',
            summary.isPlaceholderData && 'opacity-60',
          )}
        >
          <AuditActivityChart summary={counts} period={period} />
          <AuditActorDonut
            summary={counts}
            period={period}
            selected={applied.actor_role}
            onSelect={(actor_role) => change({ actor_role })}
          />
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="host-shimmer h-[310px] rounded-2xl border border-console-line"
        />
      )}

      <section
        aria-label={`Audit events, ${period}`}
        className="@container rounded-2xl border border-console-line bg-surface shadow-card"
      >
        <AuditToolbar applied={applied} onChange={change} />
        <AuditFilterChips
          applied={applied}
          actorName={actor?.display_name}
          onChange={change}
          onRemoveActor={() => chooseActor(null)}
          onClear={clear}
        />
        <div className="overflow-hidden rounded-b-2xl border-t border-console-line">
          {audit.isError && (
            <div className="p-3">
              <Problem
                title="Could not load the audit log."
                message={audit.error.message}
                onRetry={() => void audit.refetch()}
              />
            </div>
          )}

          {!entries ? (
            !audit.isError && <LoadingRows />
          ) : entries.length === 0 ? (
            <EmptyState
              title={filtered ? 'No audit events match your filters' : 'No entries'}
              description={`${filtered ? 'Nothing matches' : 'Nothing was recorded'} in this period: ${period}.`}
              action={
                <span className="flex flex-wrap justify-center gap-2">
                  {filtered && (
                    <Button variant="secondary" size="small" onClick={clear}>
                      Reset filters
                    </Button>
                  )}
                  {!('date_from' in range) && (
                    <Button
                      variant="secondary"
                      size="small"
                      onClick={() => changeRange(lastYear(now))}
                    >
                      Look back 12 months
                    </Button>
                  )}
                </span>
              }
            />
          ) : (
            <ul aria-label="Audit entries" className="m-0 list-none p-0">
              {groupByDay(entries, now).map(({ day, entries: sameDay }) => (
                <li key={day} className="border-console-line not-first:border-t">
                  <div className="flex items-center justify-between gap-2 border-b border-console-line bg-[#fbfaff] px-4 py-2 text-xs leading-4 text-muted not-first:border-t @2xl:px-5">
                    <h2 className="font-sans text-xs! leading-4! font-medium tracking-[0.04em] text-muted uppercase">
                      {day}
                    </h2>
                    <span className="shrink-0 tabular-nums">
                      {sameDay.length} {sameDay.length === 1 ? 'event' : 'events'} on this page
                    </span>
                  </div>
                  <ul aria-label={day} className="m-0 list-none divide-y divide-border p-0">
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
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-console-line px-4 py-3 @2xl:px-5"
            >
              <span className="text-xs leading-4 text-muted tabular-nums">
                Page {offset / AUDIT_PAGE_SIZE + 1} of{' '}
                {Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE))}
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
        </div>
      </section>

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
