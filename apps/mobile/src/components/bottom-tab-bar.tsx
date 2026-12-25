import { useRouter, type Href } from 'expo-router';
import { Bell, Calendar, Heart, Home, LayoutDashboard, Search, User } from 'lucide-react-native';
import { useOptionalAuth } from '../providers/auth-context';
import { useOptionalNotifications } from '../providers/notifications-context';
import { FloatingTabBar, type FloatingTab } from './floating-tab-bar';

export type BottomTabKey = 'explore' | 'saved' | 'visits' | 'notifications' | 'profile';

export const TAB_ICONS = {
  explore: Home,
  saved: Heart,
  visits: Calendar,
  notifications: Bell,
  profile: User,
  search: Search,
  workspace: LayoutDashboard,
  account: User,
} as const;
type TabKey = keyof typeof TAB_ICONS;

export const tabIcon = (key: TabKey): FloatingTab['icon'] => {
  const Icon = TAB_ICONS[key];
  return function TabIcon(color, active) {
    return <Icon size={21} color={color} strokeWidth={active ? 2.4 : 1.9} accessible={false} />;
  };
};

export interface BottomTabBarProps {
  activeTab?: BottomTabKey;
  exploreRoute?: '/' | '/tenant';
  /** Lets the page scroll underneath; the page must leave `useFloatingTabBarSpace()` free. */
  overlay?: boolean;
}

/** Tab bar of the public pages, which are outside the signed-in tab navigators. */
export function BottomTabBar({
  activeTab = 'explore',
  exploreRoute = '/',
  overlay = false,
}: BottomTabBarProps) {
  const router = useRouter();
  const isOwner = useOptionalAuth()?.user?.role === 'owner';
  const unread = useOptionalNotifications()?.unreadCount ?? 0;

  const tabs: [TabKey, string, string][] = isOwner
    ? // Owners browse the same public pages; Saved and Visits are for students.
      [
        ['explore', 'Explore', exploreRoute],
        ['search', 'Search', '/search'],
        ['workspace', 'Workspace', '/owner'],
        ['notifications', 'Alerts', '/owner/notifications'],
        ['account', 'Account', '/owner/account'],
      ]
    : [
        ['explore', 'Explore', exploreRoute],
        ['saved', 'Saved', '/tenant/saved'],
        ['visits', 'Visits', '/tenant/visits'],
        ['notifications', 'Alerts', '/tenant/notifications'],
        ['profile', 'Profile', '/tenant/profile'],
      ];

  return (
    <FloatingTabBar
      overlay={overlay}
      tabs={tabs.map(([key, label, route]) => {
        const dot = key === 'notifications' && unread > 0;
        return {
          key,
          label,
          accessibilityLabel: dot ? `${label} tab, ${unread} unread` : `${label} tab`,
          icon: tabIcon(key),
          active: key === activeTab,
          dot,
          onPress: () => {
            if (key !== activeTab) router.push(route as Href);
          },
        };
      })}
    />
  );
}
