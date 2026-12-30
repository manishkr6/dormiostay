import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  AlertTriangle,
  ArrowRight,
  BedDouble,
  Bell,
  CalendarClock,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  MoreHorizontal,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { PageHead } from '../../components/seo/PageHead';
import {
  formatIstTimestamp,
  formatRelativeIst,
  getDayBucket,
  getNotificationCategory,
  getNotificationMeta,
  type DayBucket,
  type NotificationVisualMeta,
} from '../../components/notifications/notification-meta';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { Skeleton } from '../../components/ui/skeleton';
import { useOptionalAuth } from '../../lib/auth-store';
import { sanitizeNotificationLink, type NotificationItem } from '../../lib/notifications-api';
import { useOptionalNotifications } from '../../lib/notifications-context';
import { cn } from '../../lib/utils';

type FilterId = 'all' | 'unread' | 'visits' | 'listings' | 'availability' | 'system';
type SortOrder = 'newest' | 'oldest';

const PAGE_SIZE = 10;
const BUCKET_ORDER: DayBucket[] = ['TODAY', 'YESTERDAY', 'EARLIER THIS WEEK', 'OLDER'];

function CategoryIcon({
  kind,
  className,
}: {
  kind: NotificationVisualMeta['iconKind'];
  className?: string;
}) {
  switch (kind) {
    case 'visit':
      return <CalendarClock className={className} aria-hidden="true" />;
    case 'listing':
      return <ShieldCheck className={className} aria-hidden="true" />;
    case 'availability':
      return <BedDouble className={className} aria-hidden="true" />;
    case 'warning':
      return <AlertTriangle className={className} aria-hidden="true" />;
    default:
      return <Bell className={className} aria-hidden="true" />;
  }
}

export function NotificationsPage() {
  const auth = useOptionalAuth();
  const ctx = useOptionalNotifications();
  const role = auth?.user?.role;
  const isOwner = role === 'owner';

  const [filter, setFilter] = useState<FilterId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest');
  const [page, setPage] = useState(1);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const items = useMemo(() => ctx?.items ?? [], [ctx?.items]);
  const unreadCount = ctx?.unreadCount ?? 0;
  const isLoading = ctx?.isLoading ?? false;
  const error = ctx?.error ?? null;

  // Anchor relative labels and day buckets to render time snapshot
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!openMenuId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenuId(null);
    };
    const onClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest('[data-notif-menu]')) setOpenMenuId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onClickOutside);
    };
  }, [openMenuId]);

  const counts = useMemo(() => {
    const result = {
      all: items.length,
      unread: 0,
      visits: 0,
      listings: 0,
      availability: 0,
      system: 0,
    };
    for (const item of items) {
      if (!item.read_at) result.unread += 1;
      result[getNotificationCategory(item.type)] += 1;
    }
    return result;
  }, [items]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = items.filter((item) => {
      if (filter === 'unread' && item.read_at) return false;
      if (
        filter !== 'all' &&
        filter !== 'unread' &&
        getNotificationCategory(item.type) !== filter
      ) {
        return false;
      }
      if (!q) return true;
      return [item.title, item.body, item.property_name ?? ''].some((field) =>
        field.toLowerCase().includes(q),
      );
    });

    return [...list].sort((a, b) => {
      const ta = Date.parse(a.created_at) || 0;
      const tb = Date.parse(b.created_at) || 0;
      return sortOrder === 'newest' ? tb - ta : ta - tb;
    });
  }, [items, filter, searchQuery, sortOrder]);

  const totalFiltered = filteredAndSorted.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const paginatedItems = filteredAndSorted.slice(startIdx, startIdx + PAGE_SIZE);

  const groupedBuckets = useMemo(() => {
    const map = new Map<DayBucket, NotificationItem[]>();
    for (const item of paginatedItems) {
      const bucket = getDayBucket(item.created_at, nowMs);
      const list = map.get(bucket);
      if (list) list.push(item);
      else map.set(bucket, [item]);
    }
    const order = sortOrder === 'newest' ? BUCKET_ORDER : [...BUCKET_ORDER].reverse();
    return order
      .filter((bucket) => map.has(bucket))
      .map((bucket) => ({ bucket, items: map.get(bucket) ?? [] }));
  }, [paginatedItems, nowMs, sortOrder]);

  const handleFilterChange = (next: FilterId) => {
    setFilter(next);
    setPage(1);
    setOpenMenuId(null);
  };

  const handleMarkRead = async (id: string) => {
    if (!ctx) return;
    setBusyId(id);
    setActionError(null);
    setOpenMenuId(null);
    try {
      await ctx.markRead(id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to mark notification as read.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAll = async () => {
    if (!ctx || unreadCount === 0) return;
    setMarkingAll(true);
    setActionError(null);
    try {
      await ctx.markAllRead();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to mark all notifications as read.',
      );
    } finally {
      setMarkingAll(false);
    }
  };

  const filterTabs: { id: FilterId; label: string; count: number; idleClass: string }[] = [
    {
      id: 'all',
      label: 'All',
      count: counts.all,
      idleClass: 'border-[#E3DFEF] bg-white text-[#334155] hover:border-[#C7D2FE]',
    },
    {
      id: 'unread',
      label: 'Unread',
      count: counts.unread,
      idleClass: 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] hover:border-[#FCA5A5]',
    },
    {
      id: 'visits',
      label: 'Visits',
      count: counts.visits,
      idleClass: 'border-[#DDD6FE] bg-[#F5F3FF] text-[#5B21B6] hover:border-[#C4B5FD]',
    },
    ...(isOwner || counts.listings > 0
      ? [
          {
            id: 'listings' as const,
            label: 'Listings',
            count: counts.listings,
            idleClass: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857] hover:border-[#6EE7B7]',
          },
        ]
      : []),
    ...(isOwner || counts.availability > 0
      ? [
          {
            id: 'availability' as const,
            label: 'Availability',
            count: counts.availability,
            idleClass: 'border-[#C7D2FE] bg-[#EEF2FF] text-[#3730A3] hover:border-[#A5B4FC]',
          },
        ]
      : []),
    {
      id: 'system',
      label: 'System',
      count: counts.system,
      idleClass: 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#CBD5E1]',
    },
  ];

  const hasActiveFilters = filter !== 'all' || searchQuery.trim().length > 0;
  const showingFrom = totalFiltered === 0 ? 0 : startIdx + 1;
  const showingTo = Math.min(totalFiltered, startIdx + paginatedItems.length);

  return (
    <div className="w-full space-y-5">
      <PageHead
        title="Notifications | DormioStay"
        description="Your DormioStay activity updates and alerts."
      />

      {/* Header & Controls */}
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 space-y-1.5">
          <nav aria-label="Breadcrumb" className="text-xs font-medium text-[#64748B]">
            {isOwner ? (
              <span>Owner workspace</span>
            ) : (
              <Link to="/tenant/profile" className="hover:text-[#231E5C] hover:underline">
                Student account
              </Link>
            )}
            <span className="mx-1.5 text-[#94A3B8]" aria-hidden="true">
              /
            </span>
            <span className="text-[#231E5C]">Notifications</span>
          </nav>

          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-heading text-[28px]! font-semibold leading-9! text-[#231E5C] lg:text-[34px]! lg:leading-[40px]!">
              Notifications
            </h1>
            <span
              className={cn(
                'inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold',
                unreadCount > 0 ? 'bg-[#FCE7F3] text-[#9D174D]' : 'bg-[#DCFCE7] text-[#047857]',
              )}
            >
              {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
            </span>
          </div>
          <p className="max-w-none text-sm text-[#475569]">
            {isOwner
              ? 'Manage visit requests, listing approvals, and bed availability updates.'
              : 'Stay up to date with your visit requests and account activity.'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
          <button
            type="button"
            onClick={() => void ctx?.refresh()}
            aria-label="Refresh notifications"
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#DCD8EB] bg-white px-3.5 text-xs font-semibold text-[#231E5C] shadow-sm transition-colors hover:border-[#C4B5FD] hover:bg-[#F8F7FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:min-h-[38px] sm:w-auto"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Refresh
          </button>
          <button
            type="button"
            disabled={unreadCount === 0 || markingAll}
            onClick={() => void handleMarkAll()}
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#5B3FF6] to-[#7C3AED] px-4 text-xs font-semibold text-white shadow-[0_6px_16px_-6px_rgba(91,63,246,0.55)] transition hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] disabled:cursor-not-allowed disabled:opacity-55 sm:min-h-[38px] sm:w-auto"
          >
            <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {markingAll ? 'Marking…' : 'Mark all as read'}
          </button>
        </div>
      </header>

      {/* Filter, Search & Sort Toolbar */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="relative min-w-0">
          <div
            role="tablist"
            aria-label="Filter notifications"
            className="flex flex-nowrap gap-1.5 overflow-x-auto pb-0.5 pr-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-2 sm:pr-0 xl:pb-0"
          >
            {filterTabs.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleFilterChange(tab.id)}
                  className={cn(
                    'inline-flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 text-[11.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:min-h-[38px] sm:px-3.5 sm:text-xs',
                    active ? 'border-[#2E3268] bg-[#2E3268] text-white shadow-sm' : tab.idleClass,
                  )}
                >
                  <span>{tab.label}</span>{' '}
                  <span className={active ? 'text-[#C7D2FE]' : 'opacity-80'}>({tab.count})</span>
                </button>
              );
            })}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-[#F5F6FC] to-transparent sm:hidden"
          />
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-initial">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search notifications..."
              aria-label="Search notifications"
              className={cn(
                'h-10 w-full rounded-xl border border-[#DCD8EB] bg-white pl-9 text-base text-[#231E5C] placeholder:text-[#76728A] transition-colors focus:border-[#5B3FF6] focus:outline-none focus:ring-2 focus:ring-[#5B3FF6]/20 [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden sm:text-sm',
                searchQuery ? 'pr-9' : 'pr-3',
              )}
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setPage(1);
                }}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F3F1FE] hover:text-[#231E5C]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <label className="inline-flex h-10 shrink-0 items-center justify-between gap-2 rounded-xl border border-[#DCD8EB] bg-white px-3 text-xs font-medium text-[#475569] shadow-sm focus-within:border-[#5B3FF6] focus-within:ring-2 focus-within:ring-[#5B3FF6]/20 sm:justify-start">
            <span className="whitespace-nowrap">Sort by:</span>
            <select
              aria-label="Sort notifications"
              value={sortOrder}
              onChange={(e) => {
                setSortOrder(e.target.value as SortOrder);
                setPage(1);
              }}
              className="bg-transparent font-semibold text-[#231E5C] focus:outline-none"
            >
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
            </select>
          </label>
        </div>
      </div>

      {actionError ? (
        <p
          role="alert"
          className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]"
        >
          {actionError}
        </p>
      ) : null}

      {isLoading && items.length === 0 ? (
        <div
          className="overflow-hidden rounded-2xl border border-[#E3DFEF] bg-white p-5 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_28px_-18px_rgba(35,30,92,0.12)]"
          aria-label="Loading notifications"
        >
          <div className="space-y-4">
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
          </div>
        </div>
      ) : error && items.length === 0 ? (
        <ErrorState
          title="Unable to load notifications"
          description={error}
          onRetry={() => void ctx?.refresh()}
        />
      ) : paginatedItems.length === 0 ? (
        <div className="rounded-2xl border border-[#E3DFEF] bg-white p-8 shadow-sm">
          <EmptyState
            title={
              hasActiveFilters
                ? filter === 'unread' && !searchQuery.trim()
                  ? 'No unread notifications'
                  : 'No matching notifications'
                : 'No notifications yet'
            }
            description={
              hasActiveFilters
                ? filter === 'unread' && !searchQuery.trim()
                  ? 'You have read all your notifications.'
                  : 'Try another filter or clear your search term to see all notifications.'
                : 'Updates about your visits, host application, and listings will appear here.'
            }
            action={
              hasActiveFilters ? (
                <button
                  type="button"
                  onClick={() => {
                    setFilter('all');
                    setSearchQuery('');
                    setPage(1);
                  }}
                  className="mt-2 inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[#DCD8EB] bg-[#F8F7FD] px-4 text-xs font-semibold text-[#231E5C] transition-colors hover:border-[#C4B5FD] hover:bg-[#EFEAFE]"
                >
                  View all
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void ctx?.refresh()}
                  className="mt-2 inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[#DCD8EB] bg-[#F8F7FD] px-4 text-xs font-semibold text-[#231E5C] transition-colors hover:border-[#C4B5FD] hover:bg-[#EFEAFE]"
                >
                  Refresh
                </button>
              )
            }
          />
        </div>
      ) : (
        /* Grouped Feed Container */
        <section
          aria-label="Notification list"
          className="overflow-hidden rounded-2xl border border-[#E3DFEF] bg-white shadow-[0_1px_3px_rgba(35,30,92,0.04),0_14px_34px_-18px_rgba(35,30,92,0.14)]"
        >
          {groupedBuckets.map(({ bucket, items: bucketItems }, groupIdx) => (
            <div key={bucket}>
              <div
                className={cn(
                  'bg-[#FAF9FE] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#64748B] sm:px-5',
                  groupIdx > 0 ? 'border-y border-[#F1EEF8]' : 'border-b border-[#F1EEF8]',
                )}
              >
                {bucket}
              </div>

              <ul className="divide-y divide-[#F1EEF8]">
                {bucketItems.map((item) => {
                  const safeLink = sanitizeNotificationLink(item.link);
                  const isUnread = !item.read_at;
                  const meta = getNotificationMeta(item.type, role, isUnread);
                  const menuOpen = openMenuId === item.id;
                  const leftAccent =
                    meta.category === 'visits'
                      ? 'border-l-[#F59E0B]'
                      : meta.category === 'listings'
                        ? 'border-l-[#10B981]'
                        : meta.category === 'availability'
                          ? 'border-l-[#6366F1]'
                          : 'border-l-[#94A3B8]';

                  return (
                    <li
                      key={item.id}
                      className={cn(
                        'relative flex flex-col gap-3 border-l-[3px] px-4 py-4 transition-colors sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5',
                        leftAccent,
                        isUnread
                          ? 'bg-[#FFFDF5] hover:bg-[#FFF9E6]/80'
                          : 'bg-white hover:bg-[#FAF9FE]',
                      )}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <div className="relative mt-0.5 shrink-0">
                          {isUnread ? (
                            <span
                              aria-label="Unread"
                              className="absolute -left-2.5 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-[#F59E0B] sm:-left-3"
                            />
                          ) : null}
                          <span
                            className={cn(
                              'flex h-10 w-10 items-center justify-center rounded-full',
                              meta.iconBgClass,
                              meta.iconColorClass,
                            )}
                          >
                            <CategoryIcon kind={meta.iconKind} className="h-5 w-5" />
                          </span>
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <h2 className="font-sans! text-[14.5px]! font-semibold! leading-snug! text-[#231E5C]">
                            {item.title}
                          </h2>
                          <p className="max-w-none text-xs leading-relaxed text-[#475569] sm:text-[13px]">
                            {item.body}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-[11.5px] text-[#64748B]">
                            <time
                              dateTime={item.created_at}
                              title={formatIstTimestamp(item.created_at)}
                            >
                              {formatRelativeIst(item.created_at, nowMs)}
                            </time>
                            <span aria-hidden="true">·</span>
                            <span
                              className={cn(
                                'inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold',
                                meta.badgeClass,
                              )}
                            >
                              {meta.badgeLabel}
                            </span>
                            {item.property_name ? (
                              <span className="inline-flex max-w-full items-center truncate rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium text-[#334155]">
                                {item.property_name}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
                        {safeLink ? (
                          <Link
                            to={safeLink}
                            className={cn(
                              'inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:min-h-[36px] sm:flex-initial',
                              meta.primaryCta
                                ? 'bg-[#5B3FF6] text-white shadow-sm hover:bg-[#4C32E0]'
                                : 'border border-[#DCD8EB] bg-white text-[#231E5C] hover:border-[#C4B5FD] hover:bg-[#F8F7FD]',
                            )}
                          >
                            {meta.ctaLabel}
                            {meta.primaryCta ? (
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : null}
                          </Link>
                        ) : null}

                        {isUnread ? (
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void handleMarkRead(item.id)}
                            title="Mark read"
                            aria-label="Mark read"
                            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#E2E0EC] bg-white text-[#475569] transition-colors hover:border-[#C7D2FE] hover:bg-[#F8F7FD] hover:text-[#231E5C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] disabled:opacity-50 sm:h-9 sm:w-9"
                          >
                            <Check className="h-4 w-4" aria-hidden="true" />
                          </button>
                        ) : null}

                        {safeLink || isUnread ? (
                          <div className="relative" data-notif-menu>
                            <button
                              type="button"
                              aria-label={`More actions for ${item.title}`}
                              aria-expanded={menuOpen}
                              onClick={() =>
                                setOpenMenuId((cur) => (cur === item.id ? null : item.id))
                              }
                              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#64748B] transition-colors hover:bg-[#F3F1FE] hover:text-[#231E5C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:h-9 sm:w-9"
                            >
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </button>

                            {menuOpen ? (
                              <div
                                role="menu"
                                className="absolute right-0 top-full z-20 mt-1 min-w-[168px] overflow-hidden rounded-xl border border-[#E3DFEF] bg-white p-1 shadow-[0_12px_28px_-10px_rgba(35,30,92,0.22)]"
                              >
                                {isUnread ? (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={busyId === item.id}
                                    onClick={() => void handleMarkRead(item.id)}
                                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#231E5C] hover:bg-[#F3F1FE] disabled:opacity-50"
                                  >
                                    <Check
                                      className="h-3.5 w-3.5 text-[#059669]"
                                      aria-hidden="true"
                                    />
                                    Mark as read
                                  </button>
                                ) : null}
                                {safeLink ? (
                                  <Link
                                    to={safeLink}
                                    role="menuitem"
                                    onClick={() => setOpenMenuId(null)}
                                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#231E5C] hover:bg-[#F3F1FE]"
                                  >
                                    <ExternalLink
                                      className="h-3.5 w-3.5 text-[#5B3FF6]"
                                      aria-hidden="true"
                                    />
                                    Open destination
                                  </Link>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          {/* Pagination Footer */}
          <footer className="flex flex-col gap-2.5 border-t border-[#F1EEF8] bg-[#FAF9FE] px-4 py-3 text-xs text-[#64748B] sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <span>
              Showing{' '}
              <strong className="font-semibold text-[#231E5C]">
                {showingFrom}–{showingTo}
              </strong>{' '}
              of <strong className="font-semibold text-[#231E5C]">{totalFiltered}</strong>{' '}
              {totalFiltered === 1 ? 'notification' : 'notifications'}
            </span>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-[#E3DFEF] bg-white px-2.5 font-semibold text-[#231E5C] transition-colors hover:border-[#C4B5FD] hover:bg-[#F8F7FD] disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-[36px]"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Previous
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-[#E3DFEF] bg-white px-2.5 font-semibold text-[#231E5C] transition-colors hover:border-[#C4B5FD] hover:bg-[#F8F7FD] disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-[36px]"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </footer>
        </section>
      )}
    </div>
  );
}
