import { useRouter, type Href } from 'expo-router';
import { Bell, Calendar, Compass, Heart, Home, LayoutDashboard, User } from 'lucide-react-native';
import { useExploreRoute } from '../hooks/use-explore-route';
import { useOptionalAuth } from '../providers/auth-context';
import { useOptionalNotifications } from '../providers/notifications-context';
import { FloatingTabBar, type FloatingTab } from './floating-tab-bar';

export type BottomTabKey = 'home' | 'explore' | 'saved' | 'visits' | 'notifications';

const TAB_ICONS = {
  home: Home,
  explore: Compass,
  saved: Heart,
  visits: Calendar,
  notifications: Bell,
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
  /** Lets the page scroll underneath; the page must leave `useFloatingTabBarSpace()` free. */
  overlay?: boolean;
}

/** Tab bar of the public pages, which are outside the signed-in tab navigators. */
export function BottomTabBar({ activeTab = 'home', overlay = false }: BottomTabBarProps) {
  const router = useRouter();
  const user = useOptionalAuth()?.user;
  const exploreRoute = useExploreRoute();
  const unread = useOptionalNotifications()?.unreadCount ?? 0;

  const tabs: [TabKey, string, string][] =
    user?.role === 'owner'
      ? // Owners browse the same public pages; Saved and Visits are for students.
        [
          ['home', 'Home', '/'],
          ['explore', 'Explore', exploreRoute],
          ['workspace', 'Workspace', '/owner'],
          ['notifications', 'Alerts', '/owner/notifications'],
          ['account', 'Account', '/owner/account'],
        ]
      : [
          ['home', 'Home', '/'],
          ['explore', 'Explore', exploreRoute],
          ['saved', 'Saved', '/tenant/saved'],
          ['visits', 'Visits', '/tenant/visits'],
          ['notifications', 'Alerts', '/tenant/notifications'],
        ];

  const open = (key: TabKey, route: string) => {
    if (key === activeTab) return;
    // Leaving Explore goes back to a page that is already open instead of stacking a second copy.
    // A guest is asked to sign in on top of Explore, so Back returns to the same results.
    if (activeTab === 'explore' && (key === 'home' || user)) router.dismissTo(route as Href);
    else router.push(route as Href);
  };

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
          onPress: () => open(key, route),
        };
      })}
    />
  );
}
