import { Link } from 'react-router';
import { Bell } from 'lucide-react';
import { useOptionalAuth } from '../../lib/auth-store';
import { useOptionalNotifications } from '../../lib/notifications-context';
import { cn } from '../../lib/utils';

export function NotificationBell({
  variant = 'light',
  onNavigate,
}: {
  variant?: 'light' | 'dark';
  onNavigate?: () => void;
}) {
  const auth = useOptionalAuth();
  const notifications = useOptionalNotifications();
  const role = auth?.user?.role;

  if (role !== 'tenant' && role !== 'owner') {
    return null;
  }

  const unreadCount = notifications?.unreadCount ?? 0;
  const target = role === 'owner' ? '/owner/notifications' : '/tenant/notifications';
  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <Link
      to={target}
      onClick={onNavigate}
      aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : 'Notifications'}
      className={cn(
        'relative inline-flex h-11 w-11 items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2',
        variant === 'dark'
          ? 'text-white/90 hover:bg-white/10 hover:text-white focus-visible:ring-[#C4B5FD]'
          : 'text-[#312E81] hover:bg-[#EDE9FE] hover:text-[#6D4AFF] focus-visible:ring-[#6D4AFF]',
      )}
    >
      <Bell className="h-5 w-5" aria-hidden="true" />
      {unreadCount > 0 && (
        <span
          aria-hidden="true"
          className="absolute right-1.5 top-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-[#6D4AFF] px-1 text-[10px] font-bold leading-[18px] text-white"
        >
          {badgeText}
        </span>
      )}
    </Link>
  );
}
