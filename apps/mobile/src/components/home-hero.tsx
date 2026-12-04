import React from 'react';
import { View, Text, Image, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Bell, Search, SlidersHorizontal, User, MapPin, ChevronDown } from 'lucide-react-native';
import Svg, { Path } from 'react-native-svg';
import { tokens as t } from '../theme';
import { BrandWordmark } from './brand-wordmark';
import heroMountainImage from '../../assets/hero-mountain-blended.png';
import dormioStayLogo from '../../assets/dormiostay-logo.png';

export interface HomeHeroProps {
  onOpenSearch: () => void;
  onOpenFilters?: () => void;
  onClearLocality?: () => void;
  activeFilterCount?: number;
  onSelectLocality?: (locality: string) => void;
  selectedLocality?: string;
}

export function HomeHero({
  onOpenSearch,
  onOpenFilters,
  activeFilterCount = 0,
  selectedLocality = 'Gangtok, Sikkim',
}: HomeHeroProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  return (
    <View style={[styles.heroContainer, { paddingTop: Math.max(insets.top, 8) }]}>
      {/* 1. Header Bar: Brand Logo & Wordmark Left | Notification & Profile Right */}
      <View style={styles.headerRow}>
        {/* Brand Logo & Subtitle */}
        <View style={styles.brandContainer}>
          <View style={styles.brandTitleRow}>
            {/* DormioStay Brand Emblem Logo */}
            <Image
              source={dormioStayLogo}
              style={styles.brandLogoImage}
              resizeMode="contain"
              accessibilityLabel="DormioStay logo"
            />
            <BrandWordmark variant="light" size="md" />
          </View>
          <Text style={styles.brandSubtitle}>PGs • Hostels • Co-living</Text>
        </View>

        {/* Top-Right Action Icons */}
        <View style={styles.headerActions}>
          {/* Notification Bell with Badge Dot */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Notifications"
            hitSlop={8}
            onPress={() => router.push('/tenant/notifications')}
          >
            <View style={styles.actionButton}>
              <Bell size={19} color="#0F172A" strokeWidth={2} />
              <View style={styles.notificationDot} />
            </View>
          </Pressable>

          {/* Profile Avatar Button */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tenant Profile"
            hitSlop={8}
            onPress={() => router.push('/tenant/profile')}
          >
            <View style={styles.actionButton}>
              <User size={19} color="#0F172A" strokeWidth={2} />
            </View>
          </Pressable>
        </View>
      </View>

      {/* 2. Location Selector Pill (Strictly single-line, no wrapping) */}
      <View style={styles.locationRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Select location"
          onPress={onOpenFilters}
        >
          <View style={styles.locationPill}>
            <MapPin size={13} color="#7C3AED" strokeWidth={2.4} style={styles.locationPinIcon} />
            <Text style={styles.locationText} numberOfLines={1}>
              {selectedLocality === 'All Areas' ? 'Gangtok, Sikkim' : selectedLocality}
            </Text>
            <ChevronDown
              size={13}
              color="#64748B"
              strokeWidth={2.2}
              style={styles.locationChevron}
            />
          </View>
        </Pressable>
      </View>

      {/* 3. Hero Visual Section: Text on Left, Mountain Photo Fading on Right */}
      <View style={styles.heroContentSection}>
        {/* Mountain Image on the Right (Fading seamlessly into white on left, top and bottom) */}
        <View style={styles.mountainWrapper} pointerEvents="none">
          <Image
            source={heroMountainImage}
            style={styles.mountainImage}
            resizeMode="cover"
            accessibilityLabel="Scenic Sikkim Himalayan snow peaks from Gangtok"
          />
        </View>

        {/* Left-Aligned Headline & Subtitle */}
        <View style={styles.heroTextWrapper}>
          <Text style={styles.heroHeadline}>
            Find a place that{'\n'}feels like <Text style={styles.purpleWord}>home.</Text>
          </Text>
          {/* Curved Purple Smile Underline directly below "home." */}
          <View style={styles.smileCurveContainer}>
            <Svg width={64} height={8} viewBox="0 0 64 8" fill="none">
              <Path
                d="M2 6 C 22 1, 42 1, 62 6"
                stroke="#7C3AED"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
            </Svg>
          </View>

          <Text style={styles.heroSubtitle}>
            Discover verified PGs, hostels and student stays near your campus.
          </Text>
        </View>
      </View>

      {/* 4. Rounded White Floating Search Bar (Single horizontal row) */}
      <View style={styles.searchBarWrapper}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search stays: Where do you want to stay?"
          onPress={onOpenSearch}
        >
          <View style={styles.searchBar}>
            {/* Left: Search Magnifying Glass Icon */}
            <Search size={18} color="#64748B" strokeWidth={2.2} style={styles.searchIcon} />

            {/* Center: Flexible Placeholder Text */}
            <Text style={styles.searchPlaceholder} numberOfLines={1}>
              Where do you want to stay?
            </Text>

            {/* Right: Filter Sliders Button */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Filter stays${activeFilterCount > 0 ? ` (${activeFilterCount} active)` : ''}`}
              hitSlop={10}
              onPress={(e) => {
                e.stopPropagation();
                onOpenFilters?.();
              }}
            >
              <View style={styles.filterButton}>
                <SlidersHorizontal size={18} color="#0F172A" strokeWidth={2.2} />
                {activeFilterCount > 0 && <View style={styles.activeFilterDot} />}
              </View>
            </Pressable>
          </View>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  heroContainer: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 20,
    paddingBottom: 14,
    position: 'relative',
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  brandContainer: {
    flexDirection: 'column',
  },
  brandTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandLogoImage: {
    width: 28,
    height: 28,
  },
  brandTitle: {
    fontSize: 22,
    fontFamily: t.fonts.bold,
    color: '#0F172A',
    letterSpacing: -0.4,
  },
  brandSubtitle: {
    fontSize: 11,
    fontFamily: t.fonts.medium,
    color: '#64748B',
    marginTop: 1,
    marginLeft: 36,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  actionButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    position: 'relative',
  },
  actionButtonPressed: {
    opacity: 0.7,
  },
  notificationDot: {
    position: 'absolute',
    top: 7,
    right: 8,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  locationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexWrap: 'nowrap',
    gap: 6,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  locationPillPressed: {
    backgroundColor: '#F1F5F9',
  },
  locationPinIcon: {
    flexShrink: 0,
  },
  locationChevron: {
    flexShrink: 0,
  },
  locationText: {
    fontSize: 13,
    fontFamily: t.fonts.bold,
    color: '#1E293B',
    flexShrink: 0,
  },
  heroContentSection: {
    position: 'relative',
    minHeight: 124,
    justifyContent: 'center',
    marginBottom: 12,
    overflow: 'hidden',
  },
  mountainWrapper: {
    position: 'absolute',
    top: -12,
    right: -10,
    width: '68%',
    height: 142,
    zIndex: 0,
  },
  mountainImage: {
    width: '100%',
    height: '100%',
  },
  heroTextWrapper: {
    zIndex: 1,
    maxWidth: '74%',
    paddingRight: 4,
  },
  heroHeadline: {
    fontSize: 27,
    fontFamily: t.fonts.bold,
    color: '#0F172A',
    lineHeight: 33,
    letterSpacing: -0.5,
  },
  purpleWord: {
    color: '#7C3AED',
  },
  smileCurveContainer: {
    marginLeft: 98,
    marginTop: -2,
    marginBottom: 4,
  },
  heroSubtitle: {
    fontSize: 13.5,
    fontFamily: t.fonts.body,
    color: '#475569',
    lineHeight: 18.5,
    marginTop: 4,
    maxWidth: 260,
  },
  searchBarWrapper: {
    width: '100%',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 9999,
    paddingHorizontal: 16,
    height: 52,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  searchBarPressed: {
    backgroundColor: '#FAFAFA',
  },
  searchIcon: {
    marginRight: 10,
    flexShrink: 0,
  },
  searchPlaceholder: {
    flex: 1,
    fontSize: 14,
    fontFamily: t.fonts.body,
    color: '#94A3B8',
  },
  filterButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },
  activeFilterDot: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#7C3AED',
  },
});
