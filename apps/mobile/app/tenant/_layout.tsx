import { useLayoutEffect } from 'react';
import { Keyboard, ActivityIndicator, StyleSheet, View } from 'react-native';
import { Redirect, Tabs, usePathname } from 'expo-router';
import { useAuth } from '../../src/providers/auth-context';
import { useOptionalNotifications } from '../../src/providers/notifications-context';
import { tabIcon, type BottomTabKey } from '../../src/components/bottom-tab-bar';
import { FloatingTabBar } from '../../src/components/floating-tab-bar';
import { TabTitle } from '../../src/components/tab-label';
import { tokens as t } from '../../src/theme';

/** Tabs in the bar. Other routes of this navigator, such as the profile, are opened from a page. */
const TABS: Record<string, { key: BottomTabKey; label: string } | undefined> = {
  index: { key: 'home', label: 'Home' },
  explore: { key: 'explore', label: 'Explore' },
  saved: { key: 'saved', label: 'Saved' },
  visits: { key: 'visits', label: 'Visits' },
  notifications: { key: 'notifications', label: 'Alerts' },
};

/** Screens that leave room at their end and scroll under the bar. */
const OVERLAID = new Set(['index', 'explore', 'saved', 'visits']);

export default function TenantLayout() {
  const pathname = usePathname();
  const { status, user } = useAuth();
  const notifications = useOptionalNotifications();
  const unreadCount = notifications?.unreadCount ?? null;
  const showBadge = unreadCount !== null && unreadCount > 0;

  const revalidating = status === 'loading';
  useLayoutEffect(() => {
    if (revalidating) Keyboard.dismiss();
  }, [revalidating]);

  if (revalidating && !user) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: t.colors.ivory,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <ActivityIndicator accessibilityLabel="Checking session" color={t.colors.violet} />
      </View>
    );
  }

  if ((!revalidating && status !== 'authenticated') || !user || user.role === 'admin') {
    return <Redirect href={{ pathname: '/auth/login', params: { returnTo: pathname } }} />;
  }
  if (user.role === 'owner') {
    return <Redirect href="/owner" />;
  }
  // Owner decision D1, T-30M D3, T-31M D2 and T-32M D3: any active tenant may access saved, visits,
  // notifications and own reports, verified or not.
  if (
    !user.email_verified &&
    pathname !== '/tenant/explore' && // public listings, as at /search
    pathname !== '/tenant/saved' &&
    pathname !== '/tenant/visits' &&
    pathname !== '/tenant/notifications' &&
    pathname !== '/tenant/reports'
  ) {
    return <Redirect href="/auth/verify-email" />;
  }

  return (
    <View style={{ flex: 1 }}>
      <View
        style={{ flex: 1, display: revalidating ? 'none' : 'flex' }}
        pointerEvents={revalidating ? 'none' : 'auto'}
        accessibilityElementsHidden={revalidating}
        importantForAccessibility={revalidating ? 'no-hide-descendants' : 'auto'}
      >
        <Tabs
          tabBar={({ state, descriptors, navigation }) => {
            const current = state.routes[state.index]?.name;
            // Opened from Home, with its own way back.
            if (current === 'profile') return null;
            return (
              <FloatingTabBar
                overlay={OVERLAID.has(current ?? '')}
                tabs={state.routes.flatMap((route, index) => {
                  const tab = TABS[route.name];
                  const options = descriptors[route.key]?.options;
                  if (!tab || !options) return [];
                  return {
                    key: tab.key,
                    label: tab.label,
                    accessibilityLabel: options.tabBarAccessibilityLabel ?? tab.label,
                    icon: tabIcon(tab.key),
                    active: index === state.index,
                    dot: options.tabBarBadge !== undefined,
                    onPress: () => {
                      const event = navigation.emit({
                        type: 'tabPress',
                        target: route.key,
                        canPreventDefault: true,
                      });
                      if (index !== state.index && !event.defaultPrevented)
                        navigation.navigate(route.name, route.params); // Explore keeps its filters
                    },
                  };
                })}
              />
            );
          }}
          screenOptions={{
            headerStyle: { backgroundColor: t.colors.ivory },
            headerTintColor: t.colors.indigo,
            headerTitle: TabTitle,
            headerTitleStyle: {
              fontFamily: t.fonts.heading,
              fontSize: 20,
              color: t.colors.indigo,
            },
            headerShadowVisible: false,
          }}
        >
          <Tabs.Screen
            name="index"
            options={{
              title: 'Home',
              headerShown: false,
              tabBarAccessibilityLabel: 'Tenant Home Tab',
            }}
          />
          <Tabs.Screen
            name="explore"
            options={{
              title: 'Explore',
              headerShown: false,
              tabBarAccessibilityLabel: 'Tenant Explore Tab',
            }}
          />
          <Tabs.Screen
            name="saved"
            options={{
              title: 'Saved',
              headerShown: false,
              tabBarAccessibilityLabel: 'Tenant Saved Tab',
            }}
          />
          <Tabs.Screen
            name="visits"
            options={{
              title: 'Visits',
              headerShown: false,
              tabBarAccessibilityLabel: 'Tenant Visits Tab',
            }}
          />
          <Tabs.Screen
            name="notifications"
            options={{
              title: 'Notifications',
              headerShown: false,
              ...(showBadge
                ? {
                    tabBarBadge: unreadCount > 99 ? '99+' : unreadCount,
                  }
                : {}),
              tabBarAccessibilityLabel: showBadge
                ? `Tenant Alerts Tab, ${unreadCount} unread`
                : 'Tenant Alerts Tab',
            }}
          />
          <Tabs.Screen name="reports" options={{ href: null, title: 'My reports' }} />
          <Tabs.Screen
            name="profile"
            options={{ href: null, title: 'Profile', headerShown: false }}
          />
        </Tabs>
      </View>
      {revalidating && (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: t.colors.ivory,
              alignItems: 'center',
              justifyContent: 'center',
            },
          ]}
        >
          <ActivityIndicator accessibilityLabel="Checking session" color={t.colors.violet} />
        </View>
      )}
    </View>
  );
}
