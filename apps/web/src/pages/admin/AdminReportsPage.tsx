import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownNarrowWide, FileClock, Flag } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PageHead } from '../../components/seo/PageHead';
import { Button } from '../../components/ui/button';
import { Modal } from '../../components/ui/modal';
import { useMediaQuery } from '../../hooks/use-media-query';
import { useNow } from '../../hooks/use-now';
import { useStatusFilter } from '../../hooks/use-status-filter';
import { useSessionCheck } from '../../lib/admin-console';
import { moderateAdminProperty } from '../../lib/admin-properties-api';
import { ApiError } from '../../lib/api-client';
import { useOptionalAuth } from '../../lib/auth-store';
import { containsFullAadhaarNumber } from '../../lib/host-application-api';
import {
  decideAdminReport,
  getAdminReport,
  getAdminReportCounts,
  listAdminReports,
  REPORT_REASON_LABELS,
  updateAdminUserStatus,
  type AdminReportDetail,
} from '../../lib/reports-api';
import { moderateAdminReviewStatus } from '../../lib/reviews-api';
import { cn } from '../../lib/utils';
import { GradientDot, LoadingRows, Problem } from './console-parts';
import { PageFilter, QueueEmptyState, QueuePager, QueueTabs } from './queue-parts';
import {
  ACTIONS,
  REPORT_FILTERS,
  reportRowId,
  type ReportAction,
  type ReportFilter,
  type TargetFilter,
} from './report-styles';
import { ReportKpis } from './ReportKpis';
import { ReportTable } from './ReportQueue';
import { ReportReview, type ReportDraft } from './ReportReview';
import { NoticeBar, ReviewFrame, type ReviewNotice } from './review-parts';
import { REVIEW_BANNER } from './review-styles';
import { useReviewPanel } from './use-review-panel';

const STATUS_KEYS = REPORT_FILTERS.map((filter) => filter.key);
const PAGE_SIZE = 20;
const NOTE_MIN = 5;
const NO_DRAFT: ReportDraft = { note: '', reason: '' };

/** Holds the report as it was on screen, because the decision applies to that version. */
interface Pending {
  action: ReportAction;
  report: AdminReportDetail;
  note: string;
  reason: string;
}

async function apply({ action, report, note, reason }: Pending): Promise<void> {
  if (action === 'restore_listing') {
    await moderateAdminProperty(report.listing!.property_id, {
      action: 'restore',
      notes: reason,
      internal_note: note,
      expected_review_version: report.listing!.review_version,
    });
  } else if (action === 'restore_review') {
    await moderateAdminReviewStatus(report.review!.review_id, {
      action: 'restore',
      internal_note: note,
      user_facing_reason: reason,
    });
  } else if (action === 'reactivate_user' || action === 'suspend_only') {
    await updateAdminUserStatus(report.user!.user_id, {
      action: action === 'suspend_only' ? 'suspend' : 'reactivate',
      internal_note: note,
      user_facing_reason: reason,
    });
  } else {
    await decideAdminReport(report.id, {
      action,
      expected_version: report.review_version,
      internal_note: note,
      ...(ACTIONS[action].sanction ? { user_facing_reason: reason } : {}),
      ...(action === 'hide_listing'
        ? { expected_listing_version: report.listing!.review_version }
        : {}),
    });
  }
}

export function AdminReportsPage() {
  const adminId = useOptionalAuth()?.user?.id;
  return <Reports key={adminId} adminId={adminId} />;
}

function Reports({ adminId }: { adminId: string | undefined }) {
  const client = useQueryClient();
  const refreshSession = useOptionalAuth()?.refreshSession;
  const split = useMediaQuery('(min-width: 1024px)');
  const now = useNow();
  const { status, page, setPage } = useStatusFilter(STATUS_KEYS, 'pending');
  const [params, setParams] = useSearchParams();
  const asked = params.get('target');
  const target: TargetFilter =
    asked === 'listing' || asked === 'user' || asked === 'review' ? asked : '';

  const view = `${status}:${target}:${page}`;
  const [search, setSearch] = useState({ view, text: '' });
  const filter = search.view === view ? search.text : '';
  // Kept for each report, so looking at another row does not lose what was typed.
  const [drafts, setDrafts] = useState<Record<string, ReportDraft>>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [notice, setNotice] = useState<ReviewNotice | null>(null);
  /** The report that changed under a decision. It has to be read again first. */
  const [staleId, setStaleId] = useState<string | null>(null);
  const saving = useRef(false);
  const decisionTrigger = useRef<HTMLElement | null>(null);

  const counts = useQuery({
    queryKey: ['admin', adminId, 'reports', 'counts', ''],
    queryFn: ({ signal }) => getAdminReportCounts('', signal),
    retry: false,
  });
  // The tabs count what the list can show, so they follow the target filter.
  const tabCounts = useQuery({
    queryKey: ['admin', adminId, 'reports', 'counts', target],
    queryFn: ({ signal }) => getAdminReportCounts(target, signal),
    retry: false,
  });
  const queue = useQuery({
    queryKey: ['admin', adminId, 'reports', status, target, page],
    queryFn: ({ signal }) =>
      listAdminReports(
        {
          status: status === 'all' ? '' : status,
          target_type: target,
          page,
          page_size: PAGE_SIZE,
        },
        signal,
      ),
    retry: false,
  });
  // A failed refresh hides what was shown before, so no decision is based on old data.
  const items = queue.isSuccess ? queue.data.items : undefined;
  const words = filter.trim().toLowerCase();
  const shown = items?.filter(
    (item) =>
      !words ||
      [
        REPORT_REASON_LABELS[item.reason],
        item.target_label,
        item.reporter_name,
        item.reporter_email,
      ].some((value) => value?.toLowerCase().includes(words)),
  );

  const clearNotice = () => setNotice((current) => (current?.tone === 'busy' ? current : null));
  const { selectedId, panel, heading, select, open, close, reset, restoreFocus } = useReviewPanel({
    view,
    split,
    first: items?.[0]?.id,
    rowId: reportRowId,
    onSelect: clearNotice,
  });
  const review = useQuery({
    queryKey: ['admin', adminId, 'report-detail', selectedId],
    queryFn: ({ signal }) => getAdminReport(selectedId!, signal),
    enabled: selectedId !== null,
    retry: false,
  });
  // Kept after a failed refresh, with every action off, so the notes stay in view.
  const report = review.data;
  const stale = staleId !== null && staleId === selectedId;
  const outdated = stale || review.isError;
  useSessionCheck(queue.error ?? review.error ?? counts.error ?? tabCounts.error);

  // A decision can remove the control that had the focus.
  useEffect(() => {
    if (notice && document.activeElement === document.body) panel.current?.focus();
  }, [notice, panel]);

  const show = (next: ReportFilter, nextTarget: TargetFilter) => {
    reset();
    clearNotice();
    setSearch({ view, text: '' });
    setPage(1);
    if (params.get('status') === next && target === nextTarget) return;
    setParams((previous) => {
      const updated = new URLSearchParams(previous);
      updated.set('status', next);
      if (nextTarget) updated.set('target', nextTarget);
      else updated.delete('target');
      return updated;
    });
  };

  async function reload(id: string) {
    const refreshed = client.invalidateQueries({
      queryKey: ['admin', adminId, 'report-detail', id],
    });
    // The queue and its counts, the badges in the sidebar and the bell, the outbox pill, and the
    // pages whose listing or account the decision may have changed.
    await Promise.all([
      refreshed,
      ...[
        'reports',
        'overview',
        'email-summary',
        'properties',
        'property-detail',
        'hosts',
        'host-detail',
      ].map((key) => client.invalidateQueries({ queryKey: ['admin', adminId, key] })),
    ]);
    // A failed refresh keeps the old data, so only a successful one ends the stale state.
    if (client.getQueryState(['admin', adminId, 'report-detail', id])?.status === 'success')
      setStaleId((current) => (current === id ? null : current));
  }

  const draft = (selectedId && drafts[selectedId]) || NO_DRAFT;
  /** Checks what the API would refuse, then asks for a confirmation. */
  function ask(action: ReportAction) {
    if (!report || saving.current) return;
    const [note, reason] = [draft.note.trim(), draft.reason.trim()];
    const problem =
      note.length < NOTE_MIN
        ? `Enter an internal note of at least ${NOTE_MIN} characters.`
        : ACTIONS[action].sanction && reason.length < NOTE_MIN
          ? `Enter a reason for the user of at least ${NOTE_MIN} characters.`
          : [note, ACTIONS[action].sanction ? reason : ''].some(containsFullAadhaarNumber)
            ? 'Remove the 12-digit number. Full Aadhaar numbers must not be stored.'
            : null;
    if (problem) return setNotice({ id: report.id, tone: 'error', text: problem });
    setNotice(null);
    decisionTrigger.current = document.activeElement as HTMLElement;
    setPending({ action, report, note, reason });
  }

  async function confirm() {
    if (!pending || saving.current) return;
    const { id } = pending.report;
    saving.current = true;
    setPending(null);
    setNotice({ id, tone: 'busy', text: 'Saving…' });
    let result: ReviewNotice | null;
    try {
      await apply(pending);
      const slug = pending.report.review?.property_slug;
      if (slug && (pending.action === 'hide_review' || pending.action === 'restore_review')) {
        await Promise.all(
          ['property-reviews', 'property-detail'].map((key) =>
            client.invalidateQueries({ queryKey: ['public', key, slug] }),
          ),
        );
      }
      result = { id, tone: 'success', text: ACTIONS[pending.action].done };
      setDrafts((all) => ({ ...all, [id]: NO_DRAFT }));
      await reload(id);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403))
        void refreshSession?.();
      // Every 409 here means the report, listing or account changed since it was loaded.
      const changed = error instanceof ApiError && error.status === 409;
      if (changed) setStaleId(id);
      result = changed
        ? null
        : {
            id,
            tone: 'error',
            text: error instanceof Error ? error.message : 'Something went wrong. Try again.',
          };
    }
    saving.current = false;
    setNotice(result);
  }

  const total = queue.data?.total ?? 0;
  const totalPages = Math.max(1, Math.min(500, Math.ceil(total / PAGE_SIZE)));
  const filtered = status !== 'all' || target !== '';
  const failed = counts.error ?? tabCounts.error;

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-3 py-5 sm:gap-4 lg:py-6">
      <PageHead title="Reports" description="Review reports and moderate." noIndex />
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1
            ref={heading}
            tabIndex={-1}
            className="font-heading text-[28px]! leading-9! font-bold tracking-tight text-console-ink sm:text-[32px]! sm:leading-10!"
          >
            Reports
            <GradientDot />
          </h1>
          <p className="m-0 mt-1 max-w-none! text-[13px] leading-5 text-console-muted">
            Oldest first. A report never hides a listing or suspends anyone by itself.
          </p>
        </div>
        <Link
          to="/admin/audit"
          className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-console-line bg-surface px-3.5 text-[13px] leading-5 font-medium text-console-ink no-underline shadow-sm transition-colors hover:border-violet-300 hover:bg-violet-50 pointer-coarse:min-h-11"
        >
          <FileClock aria-hidden="true" className="h-4 w-4" />
          View audit log
        </Link>
      </header>

      <ReportKpis
        counts={counts.isSuccess ? counts.data : undefined}
        busy={counts.isFetching}
        status={target ? undefined : status}
        onSelect={(next) => show(next, '')}
      />
      {failed && (
        <Problem
          title="Could not load every count."
          message={failed.message}
          onRetry={() => {
            for (const query of [counts, tabCounts]) if (query.isError) void query.refetch();
          }}
        />
      )}
      {notice && notice.id !== selectedId && <NoticeBar notice={notice} />}

      <div
        className={cn(
          'grid grid-cols-1 items-start gap-4',
          split && selectedId && 'grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)]',
        )}
      >
        <section
          aria-label="Reports"
          className="@container min-w-0 overflow-hidden rounded-2xl border border-console-line bg-surface shadow-card"
        >
          <div className="flex flex-col gap-3 p-4">
            <QueueTabs
              label="Report status filter"
              filters={REPORT_FILTERS}
              status={status}
              counts={tabCounts.isSuccess ? tabCounts.data : undefined}
              onChange={(next) => show(next, target)}
            />
            <div className="flex flex-wrap items-center gap-2">
              {items && items.length > 0 && (
                <div className="min-w-0 flex-[1_1_240px]">
                  <PageFilter
                    by="reason, target or reporter"
                    value={filter}
                    onChange={(text) => setSearch({ view, text })}
                  />
                </div>
              )}
              <select
                aria-label="Target"
                value={target}
                onChange={(event) => show(status, event.target.value as TargetFilter)}
                className="h-10 rounded-[10px] border border-console-line bg-surface px-3 text-[13px] text-console-ink hover:border-[#cdc8e3] pointer-coarse:h-11 pointer-coarse:text-base"
              >
                <option value="">All targets</option>
                <option value="listing">Listings</option>
                <option value="user">Users</option>
                <option value="review">Reviews</option>
              </select>
              {/* The API has one order, so there is nothing to choose. */}
              <span className="inline-flex h-10 items-center gap-1.5 px-1 text-xs leading-4 font-medium text-console-muted">
                <ArrowDownNarrowWide aria-hidden="true" className="h-4 w-4" />
                Oldest first
              </span>
            </div>
            {words && totalPages > 1 && (
              <p className="text-xs leading-4 text-console-muted">
                The text filter covers this page only, not the other pages.
              </p>
            )}
          </div>

          {queue.isPending && (
            <div className="border-t border-console-line">
              <LoadingRows label="Loading reports" />
            </div>
          )}
          {queue.isError && (
            <div className="border-t border-console-line p-3">
              <Problem
                title="Could not load the reports."
                message={queue.error.message}
                onRetry={() => void queue.refetch()}
              />
            </div>
          )}
          {items &&
            shown &&
            (shown.length > 0 ? (
              <ReportTable
                items={shown}
                now={now}
                selectedId={selectedId}
                onOpen={open}
                onMove={(row) => {
                  if (split && selectedId) select(shown[row]!.id);
                }}
                onClose={close}
              />
            ) : (
              <div className="border-t border-console-line">
                <QueueEmptyState
                  icon={Flag}
                  title="No reports here"
                  description={
                    items.length > 0
                      ? 'Nothing on this page matches your text. Other pages were not searched.'
                      : filtered
                        ? 'No reports match these filters.'
                        : 'No one has sent a report.'
                  }
                  action={
                    items.length > 0 ? (
                      <Button
                        variant="secondary"
                        size="small"
                        onClick={() => setSearch({ view, text: '' })}
                      >
                        Clear filter
                      </Button>
                    ) : (
                      filtered && (
                        <Button variant="secondary" size="small" onClick={() => show('all', '')}>
                          Show all
                        </Button>
                      )
                    )
                  }
                />
              </div>
            ))}
          {items && (items.length > 0 || page > 1) && (
            <QueuePager
              label="Report pages"
              page={page}
              totalPages={totalPages}
              total={total}
              onPage={setPage}
            />
          )}
        </section>

        {selectedId && (
          <ReviewFrame
            split={split}
            name={report && REPORT_REASON_LABELS[report.reason]}
            fallback="Report review"
            description="Check the target, the reporter and the details, then record a decision."
            notice={notice?.id === selectedId ? notice : null}
            panel={panel}
            onClose={close}
            onClosed={restoreFocus}
          >
            {review.isPending && <LoadingRows label="Loading report details" />}
            {review.isError && !report && (
              <div className="pt-4">
                <Problem
                  title="Could not load the report."
                  message={review.error.message}
                  onRetry={() => void review.refetch()}
                />
              </div>
            )}
            {report && outdated && (
              <div role="alert" className={cn(REVIEW_BANNER, 'mt-3 gap-y-2')}>
                {stale && (
                  <p>
                    Something changed since you opened this report, so nothing was applied. Refresh
                    and review the latest state. Your notes are kept.
                  </p>
                )}
                {review.isError && (
                  <p>
                    The latest state could not be loaded. Actions stay off until a refresh succeeds.
                  </p>
                )}
                <Button
                  variant="secondary"
                  size="small"
                  loading={review.isFetching}
                  onClick={() => void reload(report.id)}
                >
                  Refresh report
                </Button>
              </div>
            )}
            {report && (
              <ReportReview
                key={report.id}
                report={report}
                draft={draft}
                disabled={notice?.tone === 'busy' || outdated}
                onDraft={(next) => setDrafts((all) => ({ ...all, [report.id]: next }))}
                onChoose={ask}
              />
            )}
          </ReviewFrame>
        )}
      </div>

      {pending && (
        <Modal
          open
          trigger={<span hidden />}
          title={`${ACTIONS[pending.action].label}?`}
          description={pending.report.target_label}
          onOpenChange={(isOpen) => {
            if (!isOpen) setPending(null);
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const button = decisionTrigger.current;
            (button?.isConnected && !button.matches(':disabled') ? button : panel.current)?.focus();
          }}
        >
          <div className="space-y-3 text-sm leading-5 text-ink">
            <p>{ACTIONS[pending.action].effect}</p>
            {ACTIONS[pending.action].sanction && (
              <>
                {pending.action === 'hide_review' ? (
                  <p>
                    The reporter receives the outcome in the app. The author sees the reason
                    privately on their review. No email is sent to the author.
                  </p>
                ) : pending.action === 'restore_review' ? (
                  <p>
                    Restoring clears the reason shown to the author. No email is sent to the author.
                  </p>
                ) : (
                  <p>An email with the reason is attempted separately and may not be delivered.</p>
                )}
                <div className="rounded-xl border border-amber-300 bg-amber-100 p-3 text-amber-900">
                  <p className="font-semibold">
                    {pending.action === 'restore_review'
                      ? 'Restoration reason for the moderation record'
                      : 'The affected user can see this text. Check that it doesn’t reveal who reported them:'}
                  </p>
                  <p className="mt-1 max-h-40 overflow-y-auto wrap-anywhere whitespace-pre-wrap">
                    {pending.reason}
                  </p>
                </div>
              </>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button
              variant={ACTIONS[pending.action].look === 'danger' ? 'destructive' : 'primary'}
              onClick={() => void confirm()}
            >
              Confirm
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
