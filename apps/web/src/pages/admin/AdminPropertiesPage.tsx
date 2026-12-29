import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileClock, SearchX } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PageHead } from '../../components/seo/PageHead';
import { Button } from '../../components/ui/button';
import { Modal } from '../../components/ui/modal';
import { useMediaQuery } from '../../hooks/use-media-query';
import { useNow } from '../../hooks/use-now';
import { useStatusFilter } from '../../hooks/use-status-filter';
import { useAdminOverview, useSessionCheck } from '../../lib/admin-console';
import { getDailySubmissions } from '../../lib/admin-overview-api';
import {
  countLiveVerifiedListings,
  getAdminPropertyCounts,
  listAdminProperties,
  moderateAdminProperty,
  updateAdminPropertyVerification,
  type AdminPropertyDetail,
  type AdminPropertyModerationAction,
  type AdminPropertyVerificationAction,
} from '../../lib/admin-properties-api';
import { ApiError } from '../../lib/api-client';
import { useOptionalAuth } from '../../lib/auth-store';
import { containsFullAadhaarNumber } from '../../lib/host-application-api';
import { listPublicLocations, listPublicPropertyCategories } from '../../lib/master-data-api';
import { cn } from '../../lib/utils';
import { GradientDot, LoadingRows, Problem } from './console-parts';
import {
  LISTING_FILTERS,
  listingRowId,
  type BadgeFilter,
  type ListingFilter,
} from './listing-styles';
import { ListingKpis } from './ListingKpis';
import { ListingTable } from './ListingQueue';
import { ListingReview, type ListingDraft } from './ListingReview';
import { PageFilter, QueueEmptyState, QueuePager, QueueTabs } from './queue-parts';
import { NoticeBar, ReviewFrame, type ReviewNotice } from './review-parts';
import { useListingDetail } from './use-listing-detail';
import { useReviewPanel } from './use-review-panel';

const STATUS_KEYS = LISTING_FILTERS.map((filter) => filter.key);
const PAGE_SIZE = 20;
const NO_DRAFT: ListingDraft = { notes: '', internal: '', reason: '' };

type Pending = { id: string; name: string; text: string; version: number } & (
  | { kind: 'moderation'; action: AdminPropertyModerationAction; internal: string }
  | { kind: 'badge'; action: AdminPropertyVerificationAction }
);
const CONFIRM: Record<
  AdminPropertyModerationAction | AdminPropertyVerificationAction,
  { title: string; effect: string; destructive?: boolean }
> = {
  approve: { title: 'approve listing', effect: 'Students can find it at once.' },
  request_changes: {
    title: 'request changes',
    effect: 'The owner gets it back for corrections. Students cannot see it until a new approval.',
  },
  reject: {
    title: 'reject listing',
    effect: 'Rejection closes this listing to further Owner edits and submission.',
    destructive: true,
  },
  suspend: {
    title: 'suspend listing',
    effect: 'Students can no longer see it.',
    destructive: true,
  },
  restore: {
    title: 'restore listing',
    effect: 'The owner gets it back for changes. It needs a new submission and approval.',
  },
  award: { title: 'award Verified badge', effect: 'Students see the DormioStay Verified badge.' },
  remove: {
    title: 'remove Verified badge',
    effect: 'The listing loses the DormioStay Verified badge. Its status does not change.',
    destructive: true,
  },
};

const message = (error: unknown) =>
  error instanceof Error ? error.message : 'Unable to complete listing moderation action.';

export function AdminPropertiesPage() {
  const adminId = useOptionalAuth()?.user?.id;
  return <Listings key={adminId} adminId={adminId} />;
}

function Listings({ adminId }: { adminId: string | undefined }) {
  const client = useQueryClient();
  const refreshSession = useOptionalAuth()?.refreshSession;
  const split = useMediaQuery('(min-width: 1024px)');
  const now = useNow();
  const { status, page, setPage } = useStatusFilter(STATUS_KEYS, 'pending_review');
  const [params, setParams] = useSearchParams();
  const asked = params.get('badge');
  const badge: BadgeFilter = asked === 'verified' || asked === 'unverified' ? asked : null;

  const view = `${status}:${badge}:${page}`;
  const [search, setSearch] = useState({ view, text: '' });
  const filter = search.view === view ? search.text : '';
  // Kept for each listing, so looking at another row does not lose what was typed.
  const [drafts, setDrafts] = useState<Record<string, ListingDraft>>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [notice, setNotice] = useState<ReviewNotice | null>(null);
  const busy = notice?.tone === 'busy';

  const mutation = useRef<AbortController | null>(null);
  const decisionTrigger = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => () => mutation.current?.abort(), []);

  const overview = useAdminOverview();
  const counts = useQuery({
    queryKey: ['admin', adminId, 'properties', 'counts'],
    queryFn: ({ signal }) => getAdminPropertyCounts(signal),
    retry: false,
  });
  const submissions = useQuery({
    queryKey: ['admin', adminId, 'properties', 'submissions'],
    queryFn: ({ signal }) => getDailySubmissions('property.submitted', signal),
    retry: false,
  });
  const verified = useQuery({
    queryKey: ['admin', adminId, 'properties', 'verified'],
    queryFn: ({ signal }) => countLiveVerifiedListings(signal),
    retry: false,
  });
  const locations = useQuery({
    queryKey: ['admin', adminId, 'listing-locations'],
    queryFn: ({ signal }) => listPublicLocations(signal),
    retry: false,
    staleTime: 300_000,
  });
  const categories = useQuery({
    queryKey: ['admin', adminId, 'listing-categories'],
    queryFn: ({ signal }) => listPublicPropertyCategories(signal),
    retry: false,
    staleTime: 300_000,
  });
  const queue = useQuery({
    queryKey: ['admin', adminId, 'properties', status, page, PAGE_SIZE],
    queryFn: ({ signal }) => listAdminProperties({ status, page, page_size: PAGE_SIZE }, signal),
    retry: false,
  });
  // A failed refresh hides what was shown before, so no decision is based on old data.
  const items = queue.isSuccess ? queue.data.items : undefined;
  const words = filter.trim().toLowerCase();
  const withBadge = items?.filter((item) => !badge || item.verification_status === badge);
  const shown = withBadge?.filter(
    (item) =>
      !words ||
      [item.name, item.owner_name, item.owner_email].some((value) =>
        value?.toLowerCase().includes(words),
      ),
  );

  const clearNotice = () => setNotice((current) => (current?.tone === 'busy' ? current : null));
  const { selectedId, panel, heading, select, open, close, reset, restoreFocus } = useReviewPanel({
    view,
    split,
    first: withBadge?.[0]?.id,
    rowId: listingRowId,
    onSelect: clearNotice,
  });
  const review = useListingDetail(adminId, selectedId);
  const detail = review.isSuccess ? review.data : undefined;
  useSessionCheck(queue.error ?? review.error ?? counts.error ?? submissions.error);

  const categoryName = (id: string) => categories.data?.find((item) => item.id === id)?.name;
  const localityOf = ({ location }: AdminPropertyDetail) => {
    const place = locations.data?.find((item) => item.id === location?.location_id);
    const parent = locations.data?.find((item) => item.id === place?.parent_id);
    return place && parent?.type === 'city' ? `${place.name}, ${parent.name}` : place?.name;
  };
  const live = overview.data?.counts?.live_listings;
  const badges =
    verified.isSuccess && live !== undefined
      ? // Two requests: a decision between them must not give more badges than listings.
        { verified: verified.data, live: Math.max(live, verified.data) }
      : undefined;

  // A decision can remove the control that had the focus.
  useEffect(() => {
    if (notice && document.activeElement === document.body) panel.current?.focus();
  }, [notice, panel]);

  const show = (next: ListingFilter, nextBadge: BadgeFilter = null) => {
    reset();
    clearNotice();
    setSearch({ view, text: '' });
    setPage(1);
    if (params.get('status') === next && badge === nextBadge) return;
    setParams((previous) => {
      const updated = new URLSearchParams(previous);
      updated.set('status', next);
      if (nextBadge) updated.set('badge', nextBadge);
      else updated.delete('badge');
      return updated;
    });
  };

  const draft = (selectedId && drafts[selectedId]) || NO_DRAFT;
  /** Checks what the API would refuse, then asks for a confirmation. */
  function ask(
    choice:
      | { kind: 'moderation'; action: AdminPropertyModerationAction }
      | { kind: 'badge'; action: AdminPropertyVerificationAction },
  ) {
    if (!detail || mutation.current) return;
    const text = (choice.kind === 'moderation' ? draft.notes : draft.reason).trim();
    // The API accepts an internal note for these two only.
    const internal =
      choice.action === 'suspend' || choice.action === 'restore' ? draft.internal.trim() : '';
    const problem =
      choice.action !== 'award' && text.length < 5
        ? `Please enter at least 5 characters ${
            choice.kind === 'moderation' ? 'of review notes' : 'explaining the removal'
          }.`
        : containsFullAadhaarNumber(text) || containsFullAadhaarNumber(internal)
          ? 'Remove the 12-digit number. Full Aadhaar numbers must not be stored.'
          : null;
    if (problem) return setNotice({ id: detail.id, tone: 'error', text: problem });
    setNotice(null);
    decisionTrigger.current = document.activeElement as HTMLElement;
    const target = { id: detail.id, name: detail.name, text, version: detail.review_version };
    setPending(
      choice.kind === 'moderation' ? { ...target, ...choice, internal } : { ...target, ...choice },
    );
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
      const updated =
        pending.kind === 'moderation'
          ? await moderateAdminProperty(
              id,
              {
                action: pending.action,
                notes: pending.text,
                ...(pending.internal ? { internal_note: pending.internal } : {}),
                expected_review_version: pending.version,
              },
              controller.signal,
            )
          : await updateAdminPropertyVerification(
              id,
              {
                action: pending.action,
                reason: pending.text || null,
                expected_review_version: pending.version,
              },
              controller.signal,
            );
      if (controller.signal.aborted) return;
      client.setQueryData(['admin', adminId, 'property-detail', id], updated);
      result = {
        id,
        tone: 'success',
        text:
          pending.kind === 'moderation'
            ? `Listing status updated to "${updated.status.replace(/_/g, ' ')}".`
            : `Verified badge ${updated.verification_status === 'verified' ? 'awarded' : 'removed'}.`,
      };
      setDrafts(({ [id]: old = NO_DRAFT, ...others }) => ({
        ...others,
        [id]:
          pending.kind === 'moderation'
            ? { ...old, notes: '', internal: '' }
            : { ...old, reason: '' },
      }));
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403))
        void refreshSession?.();
      const stale = error instanceof ApiError && error.code === 'STALE_PROPERTY_STATE';
      result = {
        id,
        tone: 'error',
        text: stale
          ? 'Another administrator updated this listing first. Review the latest details before acting again.'
          : message(error),
      };
    }
    // The list, its counts, the badges in the sidebar and the bell, and the outbox pill. After a
    // failure too: the usual one is that somebody else changed the listing.
    await Promise.all(
      [['properties'], ['property-detail', id], ['overview'], ['email-summary']].map((key) =>
        client.invalidateQueries({ queryKey: ['admin', adminId, ...key] }),
      ),
    );
    if (controller.signal.aborted) return;
    mutation.current = null;
    setNotice(result);
  }

  const total = queue.data?.total ?? 0;
  const totalPages = Math.max(1, Math.min(500, Math.ceil(total / PAGE_SIZE)));
  const prompt = pending && CONFIRM[pending.action];
  const failed = counts.error ?? verified.error ?? (live === undefined ? overview.error : null);

  return (
    <div className="mx-auto flex max-w-[1200px] flex-col gap-3 py-5 sm:gap-4 lg:py-6">
      <PageHead title="Listing moderation" description="Property listing moderation." noIndex />
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1
            ref={heading}
            tabIndex={-1}
            className="font-heading text-[28px]! leading-9! font-bold tracking-tight text-console-ink sm:text-[32px]! sm:leading-10!"
          >
            Property listing moderation
            <GradientDot />
          </h1>
          <p className="m-0 mt-1 max-w-none! text-[13px] leading-5 text-console-muted">
            Review submitted student accommodations, moderate their status, and manage DormioStay
            Verified badges separately.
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

      <ListingKpis
        counts={counts.isSuccess ? counts.data : undefined}
        submissions={submissions.isSuccess ? submissions.data : undefined}
        badges={badges}
        busy={counts.isFetching || verified.isFetching}
        status={status}
        badge={badge}
        onSelect={show}
      />
      {failed && (
        <Problem
          title="Could not load every count."
          message={failed.message}
          onRetry={() => {
            for (const query of [counts, verified, overview])
              if (query.isError) void query.refetch();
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
          aria-label="Listings"
          className="@container min-w-0 overflow-hidden rounded-2xl border border-console-line bg-surface shadow-card"
        >
          <div className="flex flex-col gap-3 p-4">
            <QueueTabs
              label="Listing status filter"
              filters={LISTING_FILTERS}
              status={status}
              counts={counts.isSuccess ? counts.data : undefined}
              onChange={show}
            />
            {items && items.length > 0 && (
              <div className="flex flex-col gap-2 @[480px]:flex-row">
                <div className="min-w-0 flex-1">
                  <PageFilter
                    by="title, owner name or email"
                    value={filter}
                    onChange={(text) => setSearch({ view, text })}
                  />
                </div>
                <select
                  aria-label="Filter this page by badge"
                  value={badge ?? 'all'}
                  onChange={(event) =>
                    show(
                      status,
                      event.target.value === 'all' ? null : (event.target.value as BadgeFilter),
                    )
                  }
                  className="h-10 rounded-[10px] border border-console-line bg-surface px-3 text-[13px] text-console-ink hover:border-[#cdc8e3] pointer-coarse:h-11 pointer-coarse:text-base"
                >
                  <option value="all">Badge: any</option>
                  <option value="verified">Badge: verified</option>
                  <option value="unverified">Badge: not verified</option>
                </select>
              </div>
            )}
            {(words || badge) && totalPages > 1 && (
              <p className="text-xs leading-4 text-console-muted">
                These filters cover this page only, not the other pages.
              </p>
            )}
          </div>

          {queue.isPending && (
            <div className="border-t border-console-line">
              <LoadingRows label="Loading listings" />
            </div>
          )}
          {queue.isError && (
            <div className="border-t border-console-line p-3">
              <Problem
                title="Could not load the listings."
                message={queue.error.message}
                onRetry={() => void queue.refetch()}
              />
            </div>
          )}
          {items &&
            shown &&
            (shown.length > 0 ? (
              <ListingTable
                items={shown}
                adminId={adminId}
                now={now}
                selectedId={selectedId}
                categoryName={categoryName}
                localityOf={localityOf}
                onOpen={open}
                onMove={(row) => {
                  if (split && selectedId) select(shown[row]!.id);
                }}
                onClose={close}
              />
            ) : (
              <div className="border-t border-console-line">
                <QueueEmptyState
                  icon={SearchX}
                  title="No listings found"
                  description={
                    items.length > 0
                      ? 'Nothing on this page matches your filter. Other pages were not searched.'
                      : 'No listings match the selected status filter.'
                  }
                  hint={
                    items.length === 0 && status === 'all'
                      ? 'New owner listings will appear here.'
                      : undefined
                  }
                  action={
                    items.length > 0 ? (
                      <Button variant="secondary" size="small" onClick={() => show(status)}>
                        Clear filter
                      </Button>
                    ) : (
                      status !== 'all' && (
                        <Button variant="secondary" size="small" onClick={() => show('all')}>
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
              label="Listing pages"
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
            name={detail?.name}
            fallback="Listing review"
            description="Check the owner, address, rooms and photos, then record a decision."
            notice={notice?.id === selectedId ? notice : null}
            panel={panel}
            onClose={close}
            onClosed={restoreFocus}
          >
            {review.isPending && <LoadingRows label="Loading listing details" />}
            {review.isError && (
              <div className="pt-4">
                <Problem
                  title="Could not load the listing."
                  message={review.error.message}
                  onRetry={() => void review.refetch()}
                />
              </div>
            )}
            {detail && (
              <ListingReview
                key={detail.id}
                detail={detail}
                category={categoryName(detail.category_id)}
                locality={localityOf(detail)}
                draft={draft}
                busy={busy}
                onDraft={(next) => setDrafts((all) => ({ ...all, [detail.id]: next }))}
                onModerate={(action) => ask({ kind: 'moderation', action })}
                onBadge={(action) => ask({ kind: 'badge', action })}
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
          {pending.text && (
            <blockquote className="m-0 max-h-40 overflow-y-auto rounded-xl border border-console-line bg-[#fbfaff] px-4 py-3 text-sm leading-5 wrap-anywhere whitespace-pre-wrap text-ink">
              {pending.text}
            </blockquote>
          )}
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
