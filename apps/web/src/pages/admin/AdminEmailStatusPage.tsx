import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, CircleAlert, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PageHead } from '../../components/seo/PageHead';
import { Button } from '../../components/ui/button';
import { EmptyState } from '../../components/ui/empty-state';
import { useMediaQuery } from '../../hooks/use-media-query';
import { useNow } from '../../hooks/use-now';
import { useStatusFilter } from '../../hooks/use-status-filter';
import { ApiError } from '../../lib/api-client';
import { useOptionalAuth } from '../../lib/auth-store';
import {
  EMAIL_CATEGORIES,
  EMAIL_MAX_OFFSET,
  EMAIL_PAGE_SIZE,
  listEmailStatus,
  type EmailCategory,
  type EmailStatusItem,
} from '../../lib/email-status-api';
import { age, istClock, istTime } from '../../lib/email-status-format';
import { cn } from '../../lib/utils';
import { Dot, RecipientAvatar, StatusChip } from './email-status-parts';
import { CARD, MICRO, STATUS_COLORS, STATUS_TABS } from './email-status-styles';
import { EmailHealthCard } from './EmailHealthCard';
import { EmailInspector, EmailInspectorDrawer } from './EmailInspector';
import { EmailStatusToolbar } from './EmailStatusToolbar';

const SPLIT = 'grid items-start gap-4 lg:grid-cols-[minmax(0,13fr)_minmax(0,7fr)]';
const COLUMNS =
  'grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 @min-[560px]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_96px_92px]';
const PAGER =
  'inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#1B1638] transition-colors hover:bg-[#F5F3FF] disabled:opacity-35 disabled:hover:bg-transparent pointer-coarse:h-11 pointer-coarse:w-11';

const isRefused = (error: unknown) =>
  error instanceof ApiError && (error.status === 401 || error.status === 403);

const BAR = 'host-shimmer block rounded-lg';

/** The two skeletons take the places of the health card and the list. */
function HealthSkeleton() {
  return (
    <div
      aria-hidden="true"
      className={cn(CARD, 'grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_240px]')}
    >
      <div className="space-y-4">
        <span className={cn(BAR, 'h-10 w-40')} />
        <span className={cn(BAR, 'h-2 w-full')} />
        <span className={cn(BAR, 'h-3 w-3/5')} />
      </div>
      <span className={cn(BAR, 'h-8 w-full lg:h-28')} />
    </div>
  );
}

function ListSkeleton() {
  return (
    <div role="status" aria-label="Loading email status">
      <div aria-hidden="true" className={SPLIT}>
        <div className={cn(CARD, 'divide-y divide-[#EAE6F2]')}>
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <div key={row} className="flex items-center gap-3 px-4 py-3">
              <span className={cn(BAR, 'h-8 w-8 shrink-0 rounded-full')} />
              <span className="flex-1 space-y-2">
                <span className={cn(BAR, 'h-3 w-2/5')} />
                <span className={cn(BAR, 'h-3 w-3/5')} />
              </span>
              <span className={cn(BAR, 'h-5 w-20 shrink-0')} />
            </div>
          ))}
        </div>
        <div className={cn(CARD, 'hidden space-y-4 p-5 lg:block')}>
          <span className={cn(BAR, 'h-3 w-1/2')} />
          <span className={cn(BAR, 'h-12 w-full')} />
          <span className={cn(BAR, 'h-40 w-full')} />
        </div>
      </div>
    </div>
  );
}

function Row({
  item,
  now,
  selected,
  onSelect,
}: {
  item: EmailStatusItem;
  now: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const { recipient } = item;
  return (
    <li>
      <button
        id={`email-${item.id}`}
        type="button"
        aria-current={selected || undefined}
        onClick={onSelect}
        className={cn(
          COLUMNS,
          'relative w-full items-center px-4 py-2.5 text-left transition-colors hover:bg-[#FBFAFE] focus-visible:-outline-offset-2',
          selected &&
            'bg-[#F5F3FF] before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-[#6D4AFF] hover:bg-[#F5F3FF]',
        )}
      >
        <span className="flex min-w-0 items-center gap-3">
          <RecipientAvatar recipient={recipient} />
          <span className="min-w-0">
            <span className="block truncate text-[13px] leading-5 font-semibold text-[#1B1638]">
              {recipient.full_name ?? recipient.email}
            </span>
            {recipient.full_name && (
              <span title={recipient.email} className="block truncate text-xs leading-4 text-muted">
                {recipient.email}
              </span>
            )}
          </span>
        </span>
        {/* In a narrow list the event moves below the recipient, and the age below the status. */}
        <span className="col-start-1 row-start-2 min-w-0 pt-1 pl-11 @min-[560px]:col-start-2 @min-[560px]:row-start-1 @min-[560px]:p-0">
          <span className="block truncate text-[13px] leading-5 text-[#1B1638]">
            {item.event_label}
          </span>
          <span className="hidden truncate text-[11px] leading-4 text-muted @min-[560px]:block">
            {EMAIL_CATEGORIES[item.category]}
          </span>
        </span>
        <span className="col-start-2 row-start-1 justify-self-end @min-[560px]:col-start-3 flex @min-[560px]:justify-self-start">
          <StatusChip status={item.status} />
        </span>
        <span className="col-start-2 row-start-2 pt-1 text-right tabular-nums @min-[560px]:col-start-4 @min-[560px]:row-start-1 @min-[560px]:p-0">
          <span className="text-[13px] leading-5 text-[#1B1638] @min-[560px]:block">
            {age(item.created_at, now)}
          </span>
          <span className="hidden text-[11px] leading-4 whitespace-nowrap text-muted @min-[560px]:block">
            {istTime(item.created_at)}
          </span>
        </span>
      </button>
    </li>
  );
}

export function AdminEmailStatusPage() {
  const adminId = useOptionalAuth()?.user?.id;
  // A new Admin starts afresh, so nothing the previous one saw is kept.
  return <EmailStatus key={adminId} adminId={adminId} />;
}

function EmailStatus({ adminId }: { adminId: string | undefined }) {
  const refreshSession = useOptionalAuth()?.refreshSession;
  const { status, page, setStatus, setPage } = useStatusFilter(STATUS_TABS, 'all');
  const [category, setCategory] = useState<EmailCategory | ''>('');
  // Kept out of the page address, because it can be a person's name or email.
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const now = useNow();

  const query = { status: status === 'all' ? ('' as const) : status, category, q: search };
  const emails = useQuery({
    queryKey: ['admin', adminId, 'email-status', query, page],
    queryFn: ({ signal }) => listEmailStatus(query, page, signal),
    enabled: Boolean(adminId),
    refetchOnMount: 'always',
    placeholderData: keepPreviousData,
  });
  const { error } = emails;
  const refused = isRefused(error);
  useEffect(() => {
    if (isRefused(error)) void refreshSession?.();
  }, [error, refreshSession]);

  // Rows stay on screen when a refresh fails, unless access was refused.
  const data = refused ? undefined : emails.data;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / EMAIL_PAGE_SIZE));
  const first = data?.offset ?? 0;
  const queued = data?.summary.counts.queued;
  const updated = data && `Updated ${istClock(data.generated_at)}`;
  const chosen = items.find((item) => item.id === selectedId);
  // The desktop panel always shows an email; the drawer only one that was opened.
  const inspected = chosen ?? items[0];
  const filtered = status !== 'all' || category !== '' || search !== '';

  const reset = () => {
    setStatus('all');
    setCategory('');
    setSearch('');
  };

  return (
    // The layout centres a short page vertically; the full height keeps every state at the top.
    <div className="mx-auto max-w-6xl space-y-3 pt-3 sm:space-y-4 sm:py-6 lg:min-h-[calc(100dvh-80px)]">
      <PageHead
        title="Email Delivery Status | DormioStay Admin"
        description="Outbox delivery summary."
        noIndex
      />
      <header className="flex items-start justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-sans text-xl! leading-7! font-semibold tracking-tight text-[#1B1638] sm:text-2xl! sm:leading-8!">
              Email delivery status
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#EAE6F2] bg-white px-2 py-0.5 text-xs leading-4 text-muted">
              {Boolean(queued) && <Dot className={STATUS_COLORS.queued} />}
              Outbox monitor · IST
            </span>
            {updated && (
              <span className="text-xs leading-4 text-muted tabular-nums sm:hidden">{updated}</span>
            )}
          </div>
          <p className="mt-1 max-w-none! text-xs leading-4 text-muted sm:text-[13px] sm:leading-5">
            Recipient summary and delivery timeline. Bodies, links, and raw provider errors stay
            excluded.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {updated && (
            <span className="hidden text-xs leading-4 text-muted tabular-nums sm:inline">
              {updated}
            </span>
          )}
          <button
            type="button"
            aria-label="Refresh"
            aria-busy={emails.isFetching}
            disabled={emails.isFetching}
            onClick={() => void emails.refetch()}
            className="inline-flex h-9 items-center gap-2 rounded-xl border border-[#EAE6F2] bg-white px-2.5 text-[13px] leading-4 font-medium text-[#1B1638] transition-colors hover:border-[#CFC8DE] sm:px-3 pointer-coarse:h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center"
          >
            <RefreshCw
              aria-hidden="true"
              className={cn('h-3.5 w-3.5', emails.isFetching && 'spin')}
            />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </header>

      {data ? (
        <EmailHealthCard summary={data.summary} now={now} />
      ) : (
        !emails.isError && <HealthSkeleton />
      )}

      <EmailStatusToolbar
        status={status}
        category={category}
        search={search}
        queued={queued}
        onStatus={setStatus}
        onCategory={(next) => {
          setCategory(next);
          setPage(1);
        }}
        onSearch={(next) => {
          setSearch(next);
          setPage(1);
        }}
      />

      {emails.isError && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 rounded-2xl border border-[#BE123C]/25 bg-white py-1 pr-2 pl-4">
          <p
            role="alert"
            className="flex max-w-none! min-w-0 items-center gap-2 text-[13px] leading-5 text-[#1B1638]"
          >
            <CircleAlert aria-hidden="true" className="h-4 w-4 text-[#BE123C]" />
            <span>
              <strong>Could not load email status.</strong> {emails.error.message}
            </span>
          </p>
          <Button variant="ghost" size="small" onClick={() => void emails.refetch()}>
            Retry
          </Button>
        </div>
      )}

      {!data ? (
        !emails.isError && <ListSkeleton />
      ) : items.length === 0 || !inspected ? (
        <div className={CARD}>
          <EmptyState
            title={filtered || first > 0 ? 'No emails match your filters' : 'No emails yet'}
            description={
              filtered || first > 0
                ? 'Choose another status or category, or change the search.'
                : 'Emails appear here as soon as they are added to the outbox.'
            }
            action={
              (filtered || first > 0) && (
                <Button
                  variant="secondary"
                  size="small"
                  onClick={() => {
                    reset();
                    setPage(1);
                  }}
                >
                  Reset filters
                </Button>
              )
            }
          />
        </div>
      ) : (
        <div
          aria-busy={emails.isPlaceholderData}
          className={cn(SPLIT, 'transition-opacity', emails.isPlaceholderData && 'opacity-60')}
        >
          <section aria-label="Outbox" className={cn(CARD, '@container overflow-hidden')}>
            <div
              aria-hidden="true"
              className={cn(
                COLUMNS,
                MICRO,
                'hidden border-b border-[#EAE6F2] px-4 py-2 @min-[560px]:grid',
              )}
            >
              <span>Recipient</span>
              <span>Event</span>
              <span>Status</span>
              <span className="text-right">Age</span>
            </div>
            <ul aria-label="Emails" className="divide-y divide-[#EAE6F2]">
              {items.map((item) => (
                <Row
                  key={item.id}
                  item={item}
                  now={now}
                  selected={isDesktop && item.id === inspected.id}
                  onSelect={() => {
                    setSelectedId(item.id);
                    setDrawerOpen(!isDesktop);
                  }}
                />
              ))}
            </ul>
            <footer className="flex items-center justify-between gap-3 border-t border-[#EAE6F2] px-4 py-1.5 text-xs leading-4 text-muted tabular-nums">
              <span>
                Showing {first + 1}–{first + items.length} of {total}
              </span>
              <nav aria-label="Email pages" className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Previous page"
                  disabled={page === 1}
                  onClick={() => setPage(page - 1)}
                  className={PAGER}
                >
                  <ChevronLeft aria-hidden="true" className="h-4 w-4" />
                </button>
                <span>
                  Page {page} of {pages}
                </span>
                <button
                  type="button"
                  aria-label="Next page"
                  disabled={page >= pages || page * EMAIL_PAGE_SIZE > EMAIL_MAX_OFFSET}
                  onClick={() => setPage(page + 1)}
                  className={PAGER}
                >
                  <ChevronRight aria-hidden="true" className="h-4 w-4" />
                </button>
              </nav>
            </footer>
          </section>
          {isDesktop && (
            <section
              aria-label="Delivery inspector"
              className={cn(CARD, 'sticky top-24 overflow-hidden')}
            >
              <EmailInspector
                item={inspected}
                now={now}
                heading={<h2 className={MICRO}>Delivery inspector</h2>}
              />
            </section>
          )}
        </div>
      )}

      <EmailInspectorDrawer
        item={!isDesktop && drawerOpen ? (chosen ?? null) : null}
        now={now}
        onClose={() => setDrawerOpen(false)}
        onClosed={() =>
          (
            document.getElementById(`email-${selectedId}`) ??
            document.getElementById('main-content')
          )?.focus()
        }
      />
    </div>
  );
}
