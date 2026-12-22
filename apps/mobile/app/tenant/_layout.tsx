import { useLayoutEffect } from 'react';
import { Keyboard, ActivityIndicator, StyleSheet, View } from 'react-native';
import { Redirect, Tabs, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bell, Bookmark, Calendar, Compass, User } from 'lucide-react-native';
import { useAuth } from '../../src/providers/auth-context';
import { useOptionalNotifications } from '../../src/providers/notifications-context';
import { tokens as t } from '../../src/theme';

export default function TenantLayout() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, 8);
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
          screenOptions={{
            headerStyle: { backgroundColor: t.colors.ivory },
            headerTintColor: t.colors.indigo,
            headerTitleStyle: {
              fontFamily: t.fonts.heading,
              fontSize: 20,
              color: t.colors.indigo,
            },
            headerShadowVisible: false,
            tabBarStyle: {
              backgroundColor: t.colors.surface,
              borderTopColor: t.colors.border,
              borderTopWidth: 1,
              height: 56 + bottomInset,
              paddingBottom: bottomInset,
              paddingTop: 6,
            },
            tabBarActiveTintColor: t.colors.violet,
            tabBarInactiveTintColor: t.colors.slate,
            tabBarLabelStyle: {
              fontFamily: t.fonts.medium,
              fontSize: 12,
              lineHeight: 14,
            },
          }}
        >
          <Tabs.Screen
            name="index"
            options={{
              title: 'Explore',
              headerShown: false,
              tabBarLabel: 'Explore',
              tabBarAccessibilityLabel: 'Tenant Explore Tab',
              tabBarIcon: ({ color, size }) => (
                <Compass size={size} color={color} accessible={false} />
              ),
            }}
          />
          <Tabs.Screen
            name="saved"
            options={{
              title: 'Saved',
              tabBarLabel: 'Saved',
              tabBarAccessibilityLabel: 'Tenant Saved Tab',
              tabBarIcon: ({ color, size }) => (
                <Bookmark size={size} color={color} accessible={false} />
              ),
            }}
          />
          <Tabs.Screen
            name="visits"
            options={{
              title: 'Visits',
              tabBarLabel: 'Visits',
              tabBarAccessibilityLabel: 'Tenant Visits Tab',
              tabBarIcon: ({ color, size }) => (
                <Calendar size={size} color={color} accessible={false} />
              ),
            }}
          />
          <Tabs.Screen
            name="notifications"
            options={{
              title: 'Notifications',
              tabBarLabel: 'Notifications',
              ...(showBadge
                ? {
                    tabBarBadge: unreadCount > 99 ? '99+' : unreadCount,
                    tabBarBadgeStyle: {
                      backgroundColor: t.colors.violet,
                      color: t.colors.surface,
                    },
                  }
                : {}),
              tabBarAccessibilityLabel: showBadge
                ? `Tenant Notifications Tab, ${unreadCount} unread`
                : 'Tenant Notifications Tab',
              tabBarIcon: ({ color, size }) => (
                <Bell size={size} color={color} accessible={false} />
              ),
            }}
          />
          <Tabs.Screen name="reports" options={{ href: null, title: 'My reports' }} />
          <Tabs.Screen
            name="profile"
            options={{
              title: 'Profile',
              headerShown: false,
              tabBarStyle: { display: 'none' },
              tabBarLabel: 'Profile',
              tabBarAccessibilityLabel: 'Tenant Profile Tab',
              tabBarIcon: ({ color, size }) => (
                <User size={size} color={color} accessible={false} />
              ),
            }}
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
