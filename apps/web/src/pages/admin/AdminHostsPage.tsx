import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileClock, UserSearch } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { PageHead } from '../../components/seo/PageHead';
import { Button } from '../../components/ui/button';
import { Modal } from '../../components/ui/modal';
import { useMediaQuery } from '../../hooks/use-media-query';
import { useNow } from '../../hooks/use-now';
import { useStatusFilter } from '../../hooks/use-status-filter';
import { useSessionCheck } from '../../lib/admin-console';
import {
  getAdminHostApplicationDetail,
  getAdminHostCounts,
  listAdminHostApplications,
  reviewAdminHostApplication,
  updateAdminOwnerAccountStatus,
  type AdminReviewAction,
  type OwnerAccountStatusAction,
} from '../../lib/admin-hosts-api';
import { getDailySubmissions } from '../../lib/admin-overview-api';
import { ApiError } from '../../lib/api-client';
import { useOptionalAuth } from '../../lib/auth-store';
import { containsFullAadhaarNumber } from '../../lib/host-application-api';
import { listPublicLocations } from '../../lib/master-data-api';
import { cn } from '../../lib/utils';
import { GradientDot, LoadingRows, Problem } from './console-parts';
import { APPLICATION, HOST_FILTERS, rowButtonId } from './host-styles';
import { HostKpis } from './HostKpis';
import { HostTable } from './HostQueue';
import { HostReview, type ReviewDraft } from './HostReview';
import { PageFilter, QueueEmptyState, QueuePager, QueueTabs } from './queue-parts';
import { NoticeBar, ReviewFrame, type ReviewNotice } from './review-parts';
import { useReviewPanel } from './use-review-panel';

const STATUS_KEYS = HOST_FILTERS.map((filter) => filter.key);
const PAGE_SIZE = 20;
const NO_DRAFT: ReviewDraft = { notes: '', reason: '' };

type Pending = { id: string; ownerId: string; name: string; text: string } & (
  | { kind: 'decision'; action: AdminReviewAction; version: string }
  | { kind: 'account'; action: OwnerAccountStatusAction }
);
const CONFIRM: Record<
  AdminReviewAction | OwnerAccountStatusAction,
  { title: string; effect: string; destructive?: boolean }
> = {
  approve: {
    title: 'approve application',
    effect: 'Approve this host application and notify the Owner.',
  },
  needs_info: {
    title: 'request info',
    effect: 'Return this application to the Owner for corrections.',
  },
  reject: {
    title: 'reject application',
    effect: 'Reject this application and send your reason to the Owner.',
    destructive: true,
  },
  suspend: {
    title: 'suspend owner',
    effect: 'Suspend this Owner and revoke all active sessions.',
    destructive: true,
  },
  reactivate: {
    title: 'reactivate owner',
    effect: 'Restore account access. The Owner must sign in again.',
  },
};

const isRefused = (error: unknown) =>
  error instanceof ApiError && (error.status === 401 || error.status === 403);
const message = (error: unknown) =>
  error instanceof Error ? error.message : 'Unable to complete admin host review action.';

export function AdminHostsPage() {
  const adminId = useOptionalAuth()?.user?.id;
  return <HostApplications key={adminId} adminId={adminId} />;
}

function HostApplications({ adminId }: { adminId: string | undefined }) {
  const client = useQueryClient();
  const refreshSession = useOptionalAuth()?.refreshSession;
  const split = useMediaQuery('(min-width: 1024px)');
  const now = useNow();
  const { status, setStatus, page, setPage } = useStatusFilter(STATUS_KEYS, 'submitted');

  const view = `${status}:${page}`;
  const [search, setSearch] = useState({ view, text: '' });
  const filter = search.view === view ? search.text : '';
  // Kept for each application, so looking at another row does not lose what was typed.
  const [drafts, setDrafts] = useState<Record<string, ReviewDraft>>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [notice, setNotice] = useState<ReviewNotice | null>(null);
  const busy = notice?.tone === 'busy';

  const mutation = useRef<AbortController | null>(null);
  const decisionTrigger = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => () => mutation.current?.abort(), []);

  const counts = useQuery({
    queryKey: ['admin', adminId, 'hosts', 'counts'],
    queryFn: ({ signal }) => getAdminHostCounts(signal),
    retry: false,
  });
  const submissions = useQuery({
    queryKey: ['admin', adminId, 'hosts', 'submissions'],
    queryFn: ({ signal }) => getDailySubmissions('host_application.submitted', signal),
    retry: false,
  });
  const queue = useQuery({
    queryKey: ['admin', adminId, 'hosts', status, page, PAGE_SIZE],
    queryFn: ({ signal }) =>
      listAdminHostApplications({ status, page, page_size: PAGE_SIZE }, signal),
    retry: false,
  });
  // A failed refresh hides what was shown before, so no decision is based on old data.
  const items = queue.isSuccess ? queue.data.items : undefined;
  const clearNotice = () => setNotice((current) => (current?.tone === 'busy' ? current : null));
  const { selectedId, panel, heading, select, open, close, reset, restoreFocus } = useReviewPanel({
    view,
    split,
    first: items?.[0]?.id,
    rowId: rowButtonId,
    onSelect: clearNotice,
  });
  const review = useQuery({
    queryKey: ['admin', adminId, 'host-detail', selectedId],
    queryFn: ({ signal }) => getAdminHostApplicationDetail(selectedId!, signal),
    enabled: selectedId !== null,
    retry: false,
  });
  const detail = review.isSuccess ? review.data : undefined;
  const locations = useQuery({
    queryKey: ['admin', adminId, 'host-locations'],
    queryFn: ({ signal }) => listPublicLocations(signal),
    enabled: Boolean(detail?.city_location_id || items?.some((item) => item.city_location_id)),
    retry: false,
    staleTime: 300_000,
  });
  const cityName = (id: string | null) =>
    id ? locations.data?.find((location) => location.id === id)?.name : undefined;

  useSessionCheck(queue.error ?? review.error ?? counts.error ?? submissions.error);

  // A decision can remove the control that had the focus.
  useEffect(() => {
    if (notice && document.activeElement === document.body) panel.current?.focus();
  }, [notice, panel]);

  const report = (error: unknown) => {
    if (isRefused(error)) void refreshSession?.();
    return message(error);
  };
  const changeStatus = (next: typeof status) => {
    reset();
    clearNotice();
    setSearch({ view, text: '' });
    setStatus(next);
  };

  const draft = (selectedId && drafts[selectedId]) || NO_DRAFT;
  /** Checks what the API would refuse, then asks for a confirmation. */
  function ask(kind: Pending['kind'], action: AdminReviewAction | OwnerAccountStatusAction) {
    if (!detail || mutation.current) return;
    const text = (kind === 'decision' ? draft.notes : draft.reason).trim();
    const what = kind === 'decision' ? 'a review reason' : 'an account moderation reason';
    const problem =
      text.length < 5
        ? `Enter ${what} of at least 5 characters.`
        : containsFullAadhaarNumber(text)
          ? 'Remove the 12-digit number. Full Aadhaar numbers must not be stored.'
          : null;
    if (problem) return setNotice({ id: detail.id, tone: 'error', text: problem });
    setNotice(null);
    decisionTrigger.current = document.activeElement as HTMLElement;
    setPending({
      id: detail.id,
      ownerId: detail.owner_id,
      name: detail.legal_name,
      text,
      kind,
      action,
      version: detail.updated_at,
    } as Pending);
  }

  async function confirm() {
    if (!pending || mutation.current) return;
    const { id } = pending;
    const controller = new AbortController();
    mutation.current = controller;
    setPending(null);
    setNotice({ id, tone: 'busy', text: 'Saving…' });
    let result: ReviewNotice;
    try {
      if (pending.kind === 'decision') {
        const updated = await reviewAdminHostApplication(
          id,
          {
            action: pending.action,
            review_notes: pending.text,
            expected_updated_at: pending.version,
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        client.setQueryData(['admin', adminId, 'host-detail', id], updated);
        const label = APPLICATION[updated.status].label.toLowerCase();
        result = { id, tone: 'success', text: `Application updated to ${label}.` };
      } else {
        const account = await updateAdminOwnerAccountStatus(
          pending.ownerId,
          { action: pending.action, reason: pending.text },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        result = {
          id,
          tone: 'success',
          text:
            account.owner_account_status === 'suspended'
              ? `Owner suspended (${account.sessions_revoked} session(s) revoked).`
              : 'Owner account reactivated.',
        };
      }
      setDrafts(({ [id]: old = NO_DRAFT, ...others }) => ({
        ...others,
        [id]: { ...old, [pending.kind === 'decision' ? 'notes' : 'reason']: '' },
      }));
    } catch (error) {
      if (controller.signal.aborted) return;
      result = { id, tone: 'error', text: report(error) };
    }
    // The list, its counts, the badges in the sidebar and the bell, and the outbox pill. After a
    // failure too: the usual one is that somebody else changed the application.
    await Promise.all(
      [['hosts'], ['host-detail', id], ['overview'], ['email-summary']].map((key) =>
        client.invalidateQueries({ queryKey: ['admin', adminId, ...key] }),
      ),
    );
    if (controller.signal.aborted) return;
    mutation.current = null;
    setNotice(result);
  }

  const total = queue.data?.total ?? 0;
  const totalPages = Math.max(1, Math.min(500, Math.ceil(total / PAGE_SIZE)));
  const words = filter.trim().toLowerCase();
  const shown = items?.filter(
    (item) =>
      !words ||
      [item.legal_name, item.business_name, item.owner_email].some((value) =>
        value?.toLowerCase().includes(words),
      ),
  );
  const prompt = pending && CONFIRM[pending.action];

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-3 py-5 sm:gap-4 lg:py-6">
      <PageHead title="Host applications" description="Host application review." noIndex />
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1
            ref={heading}
            tabIndex={-1}
            className="font-heading text-[28px]! leading-9! font-bold tracking-tight text-console-ink sm:text-[32px]! sm:leading-10!"
          >
            Host Applications
            <GradientDot />
          </h1>
          <p className="m-0 mt-1 max-w-none! text-[13px] leading-5 text-console-muted">
            Review owner verification submissions, inspect private documents, and manage owner
            account status.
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

      <HostKpis
        counts={counts.isSuccess ? counts.data : undefined}
        submissions={submissions.isSuccess ? submissions.data : undefined}
        busy={counts.isFetching}
        status={status}
        onSelect={changeStatus}
      />
      {counts.isError && (
        <Problem
          title="Could not load the counts."
          message={counts.error.message}
          onRetry={() => void counts.refetch()}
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
          aria-label="Applications"
          className="@container min-w-0 overflow-hidden rounded-2xl border border-console-line bg-surface shadow-card"
        >
          <div className="flex flex-col gap-3 p-4">
            <QueueTabs
              label="Application status filter"
              filters={HOST_FILTERS}
              status={status}
              counts={counts.isSuccess ? counts.data : undefined}
              onChange={changeStatus}
            />
            {items && items.length > 0 && (
              <PageFilter
                by="name, business or email"
                value={filter}
                onChange={(text) => setSearch({ view, text })}
              />
            )}
          </div>

          {queue.isPending && (
            <div className="border-t border-console-line">
              <LoadingRows label="Loading host applications" />
            </div>
          )}
          {queue.isError && (
            <div className="border-t border-console-line p-3">
              <Problem
                title="Unable to load host applications."
                message={queue.error.message}
                onRetry={() => void queue.refetch()}
              />
            </div>
          )}
          {shown &&
            (shown.length > 0 ? (
              <HostTable
                items={shown}
                now={now}
                selectedId={selectedId}
                cityName={cityName}
                onOpen={open}
                onMove={(row) => {
                  if (split && selectedId) select(shown[row]!.id);
                }}
                onClose={close}
              />
            ) : (
              <div className="border-t border-console-line">
                {words ? (
                  <QueueEmptyState
                    icon={UserSearch}
                    title="No host applications found"
                    description="Nothing on this page matches your filter. Other pages were not searched."
                    action={
                      <Button
                        variant="secondary"
                        size="small"
                        onClick={() => setSearch({ view, text: '' })}
                      >
                        Clear filter
                      </Button>
                    }
                  />
                ) : (
                  <QueueEmptyState
                    icon={UserSearch}
                    title="No host applications found"
                    description="No owner applications match the selected status filter."
                    hint={status === 'all' ? 'New owner submissions will appear here.' : undefined}
                    action={
                      status !== 'all' && (
                        <Button
                          variant="secondary"
                          size="small"
                          onClick={() => changeStatus('all')}
                        >
                          Show all
                        </Button>
                      )
                    }
                  />
                )}
              </div>
            ))}
          {items && (items.length > 0 || page > 1) && (
            <QueuePager
              label="Host application pages"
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
            name={detail?.legal_name}
            fallback="Host application review"
            description="Check the applicant and the private documents, then record a decision."
            notice={notice?.id === selectedId ? notice : null}
            panel={panel}
            onClose={close}
            onClosed={restoreFocus}
          >
            {review.isPending && <LoadingRows label="Loading application details" />}
            {review.isError && (
              <div className="pt-4">
                <Problem
                  title="Unable to load application detail."
                  message={review.error.message}
                  onRetry={() => void review.refetch()}
                />
              </div>
            )}
            {detail && (
              <HostReview
                key={detail.id}
                detail={detail}
                city={cityName(detail.city_location_id)}
                draft={draft}
                busy={busy}
                onDraft={(next) => setDrafts((all) => ({ ...all, [detail.id]: next }))}
                onDecision={(action) => ask('decision', action)}
                onAccount={(action) => ask('account', action)}
                onDocumentError={report}
              />
            )}
          </ReviewFrame>
        )}
      </div>

      {pending && prompt && (
        <Modal
          open
          trigger={<span hidden />}
          title={`Confirm action: ${prompt.title}`}
          description={`${pending.name} — ${prompt.effect}`}
          onOpenChange={(isOpen) => {
            if (!isOpen) setPending(null);
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const button = decisionTrigger.current;
            (button?.isConnected && !button.matches(':disabled') ? button : panel.current)?.focus();
          }}
        >
          <blockquote className="m-0 max-h-40 overflow-y-auto rounded-xl border border-console-line bg-[#fbfaff] px-4 py-3 text-sm leading-5 wrap-anywhere whitespace-pre-wrap text-ink">
            {pending.text}
          </blockquote>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button
              variant={prompt.destructive ? 'destructive' : 'primary'}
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
