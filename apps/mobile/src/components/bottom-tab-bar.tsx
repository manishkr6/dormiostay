import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Home, Heart, Calendar, Bell, User } from 'lucide-react-native';
import { tokens as t } from '../theme';

export type BottomTabKey = 'explore' | 'saved' | 'visits' | 'notifications' | 'profile';

export interface BottomTabBarProps {
  activeTab?: BottomTabKey;
}

export function BottomTabBar({ activeTab = 'explore' }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  // Safe-area bottom padding ensuring Android gesture bar and iOS home indicator clearance
  const bottomInset = Math.max(insets.bottom, 12);

  const tabs: {
    key: BottomTabKey;
    label: string;
    icon: (color: string) => React.ReactNode;
    route: string;
    hasBadge?: boolean;
  }[] = [
    {
      key: 'explore',
      label: 'Explore',
      icon: (color) => (
        <Home size={22} color={color} strokeWidth={activeTab === 'explore' ? 2.4 : 2} />
      ),
      route: '/',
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
        <View style={styles.badgeWrapper}>
          <Bell size={22} color={color} strokeWidth={activeTab === 'notifications' ? 2.4 : 2} />
          <View style={styles.notificationDot} />
        </View>
      ),
      route: '/tenant/notifications',
      hasBadge: true,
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

  const handleTabPress = (key: BottomTabKey, route: string) => {
    if (key === activeTab) return;
    router.push(route as unknown as never);
  };

  return (
    <View
      style={[styles.container, { paddingBottom: bottomInset }]}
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
            hitSlop={6}
            onPress={() => handleTabPress(tab.key, tab.route)}
            style={({ pressed }) => [styles.tabButton, pressed && styles.tabButtonPressed]}
          >
            <View style={styles.iconWrapper}>{tab.icon(color)}</View>
            <Text style={[styles.tabLabel, { color }, isActive && styles.tabLabelActive]}>
              {tab.label}
            </Text>
            {isActive && <View style={styles.activeIndicator} />}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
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
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
    minHeight: 48, // 48dp minimum accessible touch target
  },
  tabButtonPressed: {
    opacity: 0.7,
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
  notificationDot: {
    position: 'absolute',
    top: -1,
    right: -1,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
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
