import { useLayoutEffect } from 'react';
import { Keyboard, ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Redirect, Tabs, usePathname, useRouter } from 'expo-router';
import { Building, Calendar, Clock, Compass, Home, User } from 'lucide-react-native';
import { FloatingTabBar, type FloatingTab } from '../../src/components/floating-tab-bar';
import { TabTitle } from '../../src/components/tab-label';
import { useOwnerLock } from '../../src/hooks/use-owner-lock';
import { useAuth } from '../../src/providers/auth-context';
import { tokens as t } from '../../src/theme';

const OWNER_TABS = [
  {
    name: 'index',
    label: 'Overview',
    accessibilityLabel: 'Owner Overview Tab',
    renderIcon: (color: string) => <Compass size={20} color={color} accessible={false} />,
  },
  {
    name: 'properties',
    label: 'Properties',
    accessibilityLabel: 'Owner Properties Tab',
    renderIcon: (color: string) => <Building size={20} color={color} accessible={false} />,
  },
  {
    name: 'visits',
    label: 'Visits',
    accessibilityLabel: 'Owner Visits Tab',
    renderIcon: (color: string) => <Calendar size={20} color={color} accessible={false} />,
  },
  {
    name: 'availability',
    label: 'Availability',
    accessibilityLabel: 'Owner Availability Tab',
    renderIcon: (color: string) => <Clock size={20} color={color} accessible={false} />,
  },
  {
    name: 'account',
    label: 'Account',
    accessibilityLabel: 'Owner Account Tab',
    renderIcon: (color: string) => <User size={20} color={color} accessible={false} />,
  },
] as const;

export default function OwnerLayout() {
  const pathname = usePathname();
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
          backgroundColor: '#f6f6fb',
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
    <View style={{ flex: 1, backgroundColor: '#f6f6fb' }}>
      <View
        style={{ flex: 1, display: revalidating ? 'none' : 'flex' }}
        pointerEvents={revalidating ? 'none' : 'auto'}
        accessibilityElementsHidden={revalidating}
        importantForAccessibility={revalidating ? 'no-hide-descendants' : 'auto'}
      >
        <OwnerTabs />
      </View>
      {revalidating && (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: '#f6f6fb',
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

/** Opens the public pages, so an Owner never has to sign out to browse stays. */
function ExploreButton() {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Explore stays"
      onPress={() => router.push('/')}
      style={styles.explore}
    >
      <Home size={22} color={t.colors.navy} accessible={false} />
    </Pressable>
  );
}

function OwnerTabs() {
  // Until approval the app is locked to the host application, so there is nothing to switch to.
  const locked = useOwnerLock().state !== 'open';
  return (
    <Tabs
      tabBar={({ state, navigation }) => {
        if (locked) return null;
        const currentRoute = state.routes[state.index]?.name;
        const tabs: FloatingTab[] = OWNER_TABS.map((def) => {
          const route = state.routes.find((r) => r.name === def.name);
          const active = currentRoute === def.name;
          return {
            key: def.name,
            label: def.label,
            accessibilityLabel: def.accessibilityLabel,
            active,
            icon: (color) => def.renderIcon(color),
            onPress: () => {
              if (!route) return;
              const event = navigation.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!active && !event.defaultPrevented) {
                navigation.navigate(route.name);
              }
            },
          };
        });
        return <FloatingTabBar tabs={tabs} overlay={false} />;
      }}
      screenOptions={{
        headerStyle: { backgroundColor: t.colors.surface },
        headerTintColor: t.colors.navy,
        headerTitle: TabTitle,
        headerTitleStyle: {
          fontFamily: t.fonts.heading,
          fontSize: 20,
          color: t.colors.navy,
        },
        headerShadowVisible: false,
        headerShown: !locked,
        headerRight: () => <ExploreButton />,
        sceneStyle: { backgroundColor: '#f6f6fb' },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Overview',
          headerShown: false,
        }}
      />
      <Tabs.Screen
        name="properties"
        options={{
          title: 'Properties',
          headerShown: false,
        }}
      />
      <Tabs.Screen
        name="visits"
        options={{
          title: 'Visits',
          headerShown: false,
        }}
      />
      <Tabs.Screen
        name="availability"
        options={{
          title: 'Availability',
          headerShown: false,
        }}
      />
      <Tabs.Screen name="application" options={{ href: null, headerShown: false }} />
      <Tabs.Screen
        name="notifications"
        options={{ href: null, title: 'Notifications', headerShown: false }}
      />
      <Tabs.Screen
        name="reports"
        options={{ href: null, title: 'My reports', headerShown: false }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: 'Account',
          headerShown: false,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  explore: {
    width: t.target,
    height: t.target,
    marginRight: t.spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
