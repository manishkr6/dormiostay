import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useOptionalAuth } from './auth-store';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationItem,
} from './notifications-api';

const POLL_INTERVAL_MS = 60_000;

interface NotificationsContextValue {
  items: NotificationItem[];
  unreadCount: number;
  isLoading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
}

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const isInboxRole = user?.role === 'tenant' || user?.role === 'owner';

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  const hasLoadedRef = useRef(false);

  const refresh = useCallback(async () => {
    if (!isInboxRole || inFlightRef.current) return;
    inFlightRef.current = true;
    if (!hasLoadedRef.current) setIsLoading(true);
    try {
      const res = await listNotifications({ limit: 50, offset: 0 });
      const nextItems = Array.isArray(res?.items) ? res.items : [];
      const nextUnread = typeof res?.unread_count === 'number' ? res.unread_count : 0;
      setItems(nextItems);
      setUnreadCount(nextUnread);
      setError(null);
      hasLoadedRef.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notifications.');
    } finally {
      inFlightRef.current = false;
      setIsLoading(false);
    }
  }, [isInboxRole]);

  useEffect(() => {
    if (!isInboxRole) {
      return;
    }

    const initialTimer = window.setTimeout(() => {
      void refresh();
    }, 0);

    const onFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void refresh();
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    }, POLL_INTERVAL_MS);

    return () => {
      window.clearTimeout(initialTimer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(timer);
    };
  }, [isInboxRole, user?.id, refresh]);

  const markRead = useCallback(async (id: string) => {
    await markNotificationRead(id);
    const nowIso = new Date().toISOString();
    setItems((prev) =>
      prev.map((item) => (item.id === id && !item.read_at ? { ...item, read_at: nowIso } : item)),
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));
  }, []);

  const markAllRead = useCallback(async () => {
    await markAllNotificationsRead();
    const nowIso = new Date().toISOString();
    setItems((prev) => prev.map((item) => (item.read_at ? item : { ...item, read_at: nowIso })));
    setUnreadCount(0);
  }, []);

  const value = useMemo<NotificationsContextValue>(
    () => ({
      items: isInboxRole ? items : [],
      unreadCount: isInboxRole ? unreadCount : 0,
      isLoading: isInboxRole ? isLoading : false,
      error: isInboxRole ? error : null,
      refresh,
      markRead,
      markAllRead,
    }),
    [isInboxRole, items, unreadCount, isLoading, error, refresh, markRead, markAllRead],
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useOptionalNotifications(): NotificationsContextValue | null {
  return useContext(NotificationsContext);
}
