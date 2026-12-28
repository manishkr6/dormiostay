import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { FileClock, Mail, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { PageHead } from '../../components/seo/PageHead';
import { Button } from '../../components/ui/button';
import { useMediaQuery } from '../../hooks/use-media-query';
import { useNow } from '../../hooks/use-now';
import { useStatusFilter } from '../../hooks/use-status-filter';
import { useSessionCheck } from '../../lib/admin-console';
import { ApiError } from '../../lib/api-client';
import { useOptionalAuth } from '../../lib/auth-store';
import {
  EMAIL_MAX_OFFSET,
  EMAIL_PAGE_SIZE,
  EMAIL_STATUSES,
  listEmailStatus,
  type EmailCategory,
} from '../../lib/email-status-api';
import { age, istClock } from '../../lib/email-status-format';
import { cn } from '../../lib/utils';
import { GradientDot, LoadingRows, Problem } from './console-parts';
import { emailRowId, STATUS_FILTERS, STATUS_TABS, type StatusTab } from './email-status-styles';
import { EmailInspector } from './EmailInspector';
import { EmailKpis } from './EmailKpis';
import { EmailStatusToolbar } from './EmailStatusToolbar';
import { EmailTable } from './EmailTable';
import { QueueEmptyState, QueuePager, QueueTabs } from './queue-parts';
import { ReviewFrame } from './review-parts';
import { useReviewPanel } from './use-review-panel';

const HEADER_BUTTON =
  'inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-console-line bg-surface px-3.5 text-[13px] leading-5 font-medium text-console-ink no-underline shadow-sm transition-colors hover:border-violet-300 hover:bg-violet-50 pointer-coarse:min-h-11';

const isRefused = (error: unknown) =>
  error instanceof ApiError && (error.status === 401 || error.status === 403);

export function AdminEmailStatusPage() {
  const adminId = useOptionalAuth()?.user?.id;
  // A new Admin starts afresh, so nothing the previous one saw is kept.
  return <EmailStatus key={adminId} adminId={adminId} />;
}

function EmailStatus({ adminId }: { adminId: string | undefined }) {
  const { status, page, setStatus, setPage } = useStatusFilter(STATUS_TABS, 'all');
  const [category, setCategory] = useState<EmailCategory | ''>('');
  // Kept out of the page address, because it can be a person's name or email.
  const [search, setSearch] = useState('');
  const split = useMediaQuery('(min-width: 1024px)');
  const now = useNow();

  const query = { status: status === 'all' ? ('' as const) : status, category, q: search };
  const emails = useQuery({
    queryKey: ['admin', adminId, 'email-status', query, page],
    queryFn: ({ signal }) => listEmailStatus(query, page, signal),
    enabled: Boolean(adminId),
    refetchOnMount: 'always',
    placeholderData: keepPreviousData,
  });
  useSessionCheck(emails.error);

  // Rows stay on screen when a refresh fails, unless access was refused.
  const data = isRefused(emails.error) ? undefined : emails.data;
  const items = data?.items;
  const total = data?.total ?? 0;
  const first = data?.offset ?? 0;
  const loading = emails.isPlaceholderData;

  // The previous rows, and the email open beside them, stay until the new ones are here.
  const view = JSON.stringify([query, page]);
  const [shownView, setShownView] = useState(view);
  if (!loading && shownView !== view) setShownView(view);
  const { selectedId, panel, heading, select, open, close, reset, restoreFocus } = useReviewPanel({
    view: loading ? shownView : view,
    split,
    first: items?.[0]?.id,
    rowId: emailRowId,
    onSelect: () => {},
  });
  const item = items?.find((one) => one.id === selectedId);
  // New emails can push the open one to the next page.
  if (items && selectedId && !item) reset();

  const counts = data?.summary.counts;
  const narrowed = category !== '' || search !== '';
  const filtered = status !== 'all' || narrowed || page > 1;
  const show = (next: StatusTab) => {
    setCategory('');
    setSearch('');
    setStatus(next);
  };
  const { stale_queued: stale = 0, oldest_queued_at: oldest } = data?.summary ?? {};

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-3 py-5 sm:gap-4 lg:py-6">
      <PageHead
        title="Email Delivery Status | DormioStay Admin"
        description="Outbox delivery summary."
        noIndex
      />
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1
              ref={heading}
              tabIndex={-1}
              className="font-heading text-[28px]! leading-9! font-bold tracking-tight text-console-ink sm:text-[32px]! sm:leading-10!"
            >
              Email delivery status
              <GradientDot />
            </h1>
            <span className="rounded-full border border-console-line bg-surface px-2.5 text-xs leading-6 font-medium text-console-muted">
              Outbox monitor · IST
            </span>
          </div>
          <p className="m-0 mt-1 max-w-none! text-[13px] leading-5 text-console-muted">
            Recipient summary and delivery timeline. Bodies, links, and raw provider errors stay
            excluded.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data && (
            <span className="mr-1 text-xs leading-4 text-console-muted tabular-nums">
              Updated {istClock(data.generated_at)}
            </span>
          )}
          <Link to="/admin/audit" className={HEADER_BUTTON}>
            <FileClock aria-hidden="true" className="h-4 w-4" />
            View audit log
          </Link>
          <button
            type="button"
            aria-busy={emails.isFetching}
            disabled={emails.isFetching}
            onClick={() => void emails.refetch()}
            className={cn(HEADER_BUTTON, 'disabled:text-console-muted')}
          >
            <RefreshCw aria-hidden="true" className={cn('h-4 w-4', emails.isFetching && 'spin')} />
            Refresh
          </button>
        </div>
      </header>

      <EmailKpis
        summary={data?.summary}
        generatedAt={data?.generated_at ?? ''}
        busy={emails.isFetching}
        status={narrowed ? undefined : status}
        onSelect={show}
      />
      {stale > 0 && (
        <p
          role="status"
          className="max-w-none! rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] leading-5 text-amber-900"
        >
          {stale} {stale === 1 ? 'email has' : 'emails have'} waited more than 30 minutes
          {oldest && `, the oldest for ${age(oldest, now)}`}. Check the email worker.
        </p>
      )}
      {emails.isError && (
        <Problem
          title="Could not load email status."
          message={emails.error.message}
          onRetry={() => void emails.refetch()}
        />
      )}

      <div
        aria-busy={loading}
        className={cn(
          'grid grid-cols-1 items-start gap-4',
          split && item && 'grid-cols-[minmax(0,1.7fr)_minmax(320px,1fr)]',
        )}
      >
        <section
          aria-label="Emails"
          className="@container min-w-0 overflow-hidden rounded-2xl border border-console-line bg-surface shadow-card"
        >
          <div className="flex flex-col gap-3 p-4">
            <QueueTabs
              label="Delivery status"
              filters={STATUS_FILTERS}
              status={status}
              // The API counts by status only, so with another filter these would not fit the list.
              counts={
                counts && !narrowed
                  ? { ...counts, all: EMAIL_STATUSES.reduce((sum, key) => sum + counts[key], 0) }
                  : undefined
              }
              onChange={setStatus}
            />
            <EmailStatusToolbar
              category={category}
              search={search}
              onCategory={(next) => {
                setCategory(next);
                setPage(1);
              }}
              onSearch={(next) => {
                setSearch(next);
                setPage(1);
              }}
            />
          </div>

          {emails.isPending && (
            <div className="border-t border-console-line">
              <LoadingRows label="Loading email status" />
            </div>
          )}
          {items && (
            <div className={cn('transition-opacity', loading && 'opacity-60')}>
              {items.length > 0 ? (
                <>
                  <EmailTable
                    items={items}
                    now={now}
                    selectedId={selectedId}
                    onOpen={open}
                    onMove={(row) => {
                      if (split && selectedId) select(items[row]!.id);
                    }}
                    onClose={close}
                  />
                  <QueuePager
                    label="Email pages"
                    page={page}
                    totalPages={Math.min(
                      EMAIL_MAX_OFFSET / EMAIL_PAGE_SIZE + 1,
                      Math.max(1, Math.ceil(total / EMAIL_PAGE_SIZE)),
                    )}
                    total={total}
                    summary={`Showing ${first + 1}–${first + items.length} of ${total} emails`}
                    onPage={setPage}
                  />
                </>
              ) : (
                <div className="border-t border-console-line">
                  <QueueEmptyState
                    icon={Mail}
                    title={filtered ? 'No emails match your filters' : 'No emails yet'}
                    description={
                      filtered
                        ? 'Choose another status or category, or change the search.'
                        : 'Emails appear here as soon as they are added to the outbox.'
                    }
                    action={
                      filtered && (
                        <Button
                          variant="secondary"
                          size="small"
                          onClick={() => {
                            show('all');
                            setPage(1);
                          }}
                        >
                          Show all
                        </Button>
                      )
                    }
                  />
                </div>
              )}
            </div>
          )}
        </section>

        {item && (
          <ReviewFrame
            split={split}
            eyebrow={<span className="tracking-wider uppercase">Delivery inspector</span>}
            verb="Inspector"
            name={item.event_label}
            fallback="Email"
            description="The recipient, the delivery steps and the attempts of this email."
            notice={null}
            panel={panel}
            onClose={close}
            onClosed={restoreFocus}
          >
            <EmailInspector item={item} now={now} />
          </ReviewFrame>
        )}
      </div>
    </div>
  );
}
