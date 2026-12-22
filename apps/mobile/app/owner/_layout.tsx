import { useLayoutEffect } from 'react';
import { Keyboard, ActivityIndicator, StyleSheet, View } from 'react-native';
import { Redirect, Tabs, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Building, Calendar, Clock, Compass, User } from 'lucide-react-native';
import { useAuth } from '../../src/providers/auth-context';
import { tokens as t } from '../../src/theme';

export default function OwnerLayout() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(insets.bottom, 8);
  const { status, user } = useAuth();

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
  // T-32M D3: own reports are open to any active owner, as in the API. Nothing else here is.
  const isOwnReportsRoute = user.role === 'owner' && pathname === '/owner/reports';
  if (!user.email_verified && !isOwnReportsRoute) {
    return <Redirect href="/auth/verify-email" />;
  }
  if (user.role === 'tenant') {
    return <Redirect href="/tenant" />;
  }

  // /auth/me has no owner approval field, so each listing screen checks approval itself.
  const isPropertiesRoute =
    pathname === '/owner/properties' || pathname.startsWith('/owner/properties/');
  if (
    !isPropertiesRoute &&
    !isOwnReportsRoute &&
    ![
      '/owner',
      '/owner/visits',
      '/owner/availability',
      '/owner/account',
      '/owner/application',
      '/owner/notifications',
    ].includes(pathname)
  ) {
    return <Redirect href="/owner/account" />;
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
              title: 'Overview',
              tabBarLabel: 'Overview',
              tabBarAccessibilityLabel: 'Owner Overview Tab',
              tabBarIcon: ({ color, size }) => (
                <Compass size={size} color={color} accessible={false} />
              ),
            }}
          />
          <Tabs.Screen
            name="properties"
            options={{
              title: 'Properties',
              tabBarLabel: 'Properties',
              tabBarAccessibilityLabel: 'Owner Properties Tab',
              tabBarIcon: ({ color, size }) => (
                <Building size={size} color={color} accessible={false} />
              ),
            }}
          />
          <Tabs.Screen
            name="visits"
            options={{
              title: 'Visits',
              tabBarLabel: 'Visits',
              tabBarAccessibilityLabel: 'Owner Visits Tab',
              tabBarIcon: ({ color, size }) => (
                <Calendar size={size} color={color} accessible={false} />
              ),
            }}
          />
          <Tabs.Screen
            name="availability"
            options={{
              title: 'Availability',
              tabBarLabel: 'Availability',
              tabBarAccessibilityLabel: 'Owner Availability Tab',
              tabBarIcon: ({ color, size }) => (
                <Clock size={size} color={color} accessible={false} />
              ),
            }}
          />
          <Tabs.Screen name="application" options={{ href: null, headerShown: false }} />
          <Tabs.Screen name="notifications" options={{ href: null, title: 'Notifications' }} />
          <Tabs.Screen name="reports" options={{ href: null, title: 'My reports' }} />
          <Tabs.Screen
            name="account"
            options={{
              title: 'Account',
              headerShown: false,
              tabBarLabel: 'Account',
              tabBarAccessibilityLabel: 'Owner Account Tab',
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
