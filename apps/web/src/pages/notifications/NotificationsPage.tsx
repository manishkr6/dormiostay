import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Check, CheckCheck, RefreshCw } from 'lucide-react';
import { PageHead } from '../../components/seo/PageHead';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { Skeleton } from '../../components/ui/skeleton';
import { sanitizeNotificationLink } from '../../lib/notifications-api';
import { useOptionalNotifications } from '../../lib/notifications-context';

function formatIstTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

export function NotificationsPage() {
  const ctx = useOptionalNotifications();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const items = useMemo(() => ctx?.items ?? [], [ctx?.items]);
  const unreadCount = ctx?.unreadCount ?? 0;
  const isLoading = ctx?.isLoading ?? false;
  const error = ctx?.error ?? null;

  const visibleItems = useMemo(
    () => (filter === 'unread' ? items.filter((item) => !item.read_at) : items),
    [filter, items],
  );

  const handleMarkRead = async (id: string) => {
    if (!ctx) return;
    setBusyId(id);
    setActionError(null);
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

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-6">
      <PageHead
        title="Notifications | DormioStay"
        description="Your DormioStay activity updates and alerts."
      />

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#312E81]">Notifications</h1>
          <p className="mt-1 text-sm text-[#4B5563]">
            {unreadCount > 0
              ? `${unreadCount} unread update${unreadCount === 1 ? '' : 's'}`
              : 'All caught up'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="small"
            onClick={() => void ctx?.refresh()}
            aria-label="Refresh notifications"
          >
            <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Refresh
          </Button>
          <Button
            type="button"
            size="small"
            disabled={unreadCount === 0 || markingAll}
            onClick={() => void handleMarkAll()}
          >
            <CheckCheck className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {markingAll ? 'Marking…' : 'Mark all as read'}
          </Button>
        </div>
      </div>

      <div className="flex gap-2" role="tablist" aria-label="Filter notifications">
        <Button
          type="button"
          role="tab"
          aria-selected={filter === 'all'}
          variant={filter === 'all' ? 'primary' : 'secondary'}
          size="small"
          onClick={() => setFilter('all')}
        >
          All ({items.length})
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={filter === 'unread'}
          variant={filter === 'unread' ? 'primary' : 'secondary'}
          size="small"
          onClick={() => setFilter('unread')}
        >
          Unread ({unreadCount})
        </Button>
      </div>

      {actionError && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {actionError}
        </p>
      )}

      {isLoading && items.length === 0 ? (
        <div className="space-y-3" aria-label="Loading notifications">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : error && items.length === 0 ? (
        <ErrorState
          title="Unable to load notifications"
          description={error}
          onRetry={() => void ctx?.refresh()}
        />
      ) : visibleItems.length === 0 ? (
        <EmptyState
          title={filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
          description={
            filter === 'unread'
              ? 'You have read all your notifications.'
              : 'Updates about your visits, host application, and listings will appear here.'
          }
          action={
            filter === 'unread' ? (
              <Button
                type="button"
                variant="secondary"
                size="small"
                onClick={() => setFilter('all')}
              >
                View all
              </Button>
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="small"
                onClick={() => void ctx?.refresh()}
              >
                Refresh
              </Button>
            )
          }
        />
      ) : (
        <ul className="space-y-3" aria-label="Notification list">
          {visibleItems.map((item) => {
            const safeLink = sanitizeNotificationLink(item.link);
            const isUnread = !item.read_at;
            return (
              <li key={item.id}>
                <Card
                  className={
                    isUnread
                      ? 'border-[#6D4AFF]/40 bg-[#FAF9F6] p-4 shadow-sm'
                      : 'border-[#E5E2DA] bg-white p-4'
                  }
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {isUnread && (
                          <span
                            className="inline-block h-2.5 w-2.5 rounded-full bg-[#6D4AFF]"
                            aria-label="Unread"
                          />
                        )}
                        <h2 className="text-sm font-semibold text-[#312E81]">{item.title}</h2>
                        {item.property_name && <Badge tone="neutral">{item.property_name}</Badge>}
                      </div>
                      <p className="text-sm text-[#374151]">{item.body}</p>
                      <p className="text-xs text-[#6B7280]">
                        {formatIstTimestamp(item.created_at)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {safeLink && (
                        <Link
                          to={safeLink}
                          className="inline-flex min-h-[44px] items-center rounded-lg px-3 text-sm font-medium text-[#6D4AFF] hover:bg-[#EDE9FE] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
                        >
                          View
                        </Link>
                      )}
                      {isUnread && (
                        <Button
                          type="button"
                          variant="secondary"
                          size="small"
                          disabled={busyId === item.id}
                          onClick={() => void handleMarkRead(item.id)}
                        >
                          <Check className="mr-1 h-4 w-4" aria-hidden="true" />
                          {busyId === item.id ? 'Saving…' : 'Mark read'}
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
