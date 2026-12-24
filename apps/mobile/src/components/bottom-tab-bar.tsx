import React from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Home, Heart, Calendar, Bell, LayoutDashboard, Search, User } from 'lucide-react-native';
import { useOptionalAuth } from '../providers/auth-context';
import { tokens as t } from '../theme';
import { TAB_LABEL_MAX_SCALE } from './tab-label';

export type BottomTabKey = 'explore' | 'saved' | 'visits' | 'notifications' | 'profile';

interface Tab {
  key: BottomTabKey | 'search' | 'workspace' | 'account';
  label: string;
  icon: (color: string) => React.ReactNode;
  route: string;
}

export interface BottomTabBarProps {
  activeTab?: BottomTabKey;
  exploreRoute?: '/' | '/tenant';
}

export function BottomTabBar({ activeTab = 'explore', exploreRoute = '/' }: BottomTabBarProps) {
  const { fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const isOwner = useOptionalAuth()?.user?.role === 'owner';
  // Safe-area bottom padding ensuring Android gesture bar and iOS home indicator clearance
  const bottomInset = Math.max(insets.bottom, 12);

  const scroll = React.useRef<ScrollView>(null);
  const studentTabs: Tab[] = [
    {
      key: 'explore',
      label: 'Explore',
      icon: (color) => (
        <Home size={22} color={color} strokeWidth={activeTab === 'explore' ? 2.4 : 2} />
      ),
      route: exploreRoute,
    },
    {
      key: 'saved',
      label: 'Saved',
      icon: (color) => (
        <Heart size={22} color={color} strokeWidth={activeTab === 'saved' ? 2.4 : 2} />
      ),
      route: '/tenant/saved',
    },
    {
      key: 'visits',
      label: 'Visits',
      icon: (color) => (
        <Calendar size={22} color={color} strokeWidth={activeTab === 'visits' ? 2.4 : 2} />
      ),
      route: '/tenant/visits',
    },
    {
      key: 'notifications',
      label: 'Notifications',
      icon: (color) => (
        // No unread dot until real notification counts exist (T-31M); none is invented.
        <View style={styles.badgeWrapper}>
          <Bell size={22} color={color} strokeWidth={activeTab === 'notifications' ? 2.4 : 2} />
        </View>
      ),
      route: '/tenant/notifications',
    },
    {
      key: 'profile',
      label: 'Profile',
      icon: (color) => (
        <User size={22} color={color} strokeWidth={activeTab === 'profile' ? 2.4 : 2} />
      ),
      route: '/tenant/profile',
    },
  ];

  // Owners browse the same public pages; Saved and Visits are for students.
  const ownerTabs: Tab[] = [
    ...studentTabs.filter((tab) => tab.key === 'explore'),
    {
      key: 'search',
      label: 'Search',
      icon: (color) => <Search size={22} color={color} strokeWidth={2} />,
      route: '/search',
    },
    {
      key: 'workspace',
      label: 'Workspace',
      icon: (color) => <LayoutDashboard size={22} color={color} strokeWidth={2} />,
      route: '/owner',
    },
    {
      key: 'notifications',
      label: 'Notifications',
      icon: (color) => <Bell size={22} color={color} strokeWidth={2} />,
      route: '/owner/notifications',
    },
    {
      key: 'account',
      label: 'Account',
      icon: (color) => <User size={22} color={color} strokeWidth={2} />,
      route: '/owner/account',
    },
  ];
  const tabs = isOwner ? ownerTabs : studentTabs;

  const handleTabPress = (key: Tab['key'], route: string) => {
    if (key === activeTab) return;
    router.push(route as unknown as never);
  };

  return (
    <ScrollView
      key={fontScale}
      ref={scroll}
      horizontal
      style={styles.viewport}
      contentContainerStyle={[styles.container, { paddingBottom: bottomInset }]}
      onContentSizeChange={() => {
        if (activeTab === 'profile') scroll.current?.scrollToEnd({ animated: false });
      }}
      accessibilityRole="tablist"
      accessibilityLabel="Main Navigation Tabs"
    >
      {tabs.map((tab) => {
        const isActive = activeTab === tab.key;
        const color = isActive ? '#7C3AED' : '#64748B';

        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityLabel={`${tab.label} tab`}
            accessibilityState={{ selected: isActive }}
            accessibilityShowsLargeContentViewer
            accessibilityLargeContentTitle={tab.label}
            onPress={() => handleTabPress(tab.key, tab.route)}
            android_ripple={{ color: t.colors.lavender }}
            style={styles.tabButton}
          >
            <View style={styles.iconWrapper}>{tab.icon(color)}</View>
            {/* Labels scale with system text up to a limit at which all five tabs fit on a phone. On a
                narrower screen the horizontal scroller keeps them reachable. */}
            <Text
              maxFontSizeMultiplier={TAB_LABEL_MAX_SCALE}
              style={[styles.tabLabel, { color }, isActive && styles.tabLabelActive]}
            >
              {tab.label}
            </Text>
            {isActive && <View style={styles.activeIndicator} />}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  viewport: { flexGrow: 0, flexShrink: 0 },
  container: {
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    paddingTop: 10,
    paddingHorizontal: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 8,
    zIndex: 100,
  },
  tabButton: {
    flexGrow: 1,
    minWidth: t.target,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    minHeight: t.target,
  },
  iconWrapper: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  badgeWrapper: {
    position: 'relative',
  },
  tabLabel: {
    fontSize: 11,
    fontFamily: t.fonts.medium,
    textAlign: 'center',
  },
  tabLabelActive: {
    fontFamily: t.fonts.bold,
    color: '#7C3AED',
  },
  activeIndicator: {
    width: 16,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: '#7C3AED',
    marginTop: 3,
  },
});
