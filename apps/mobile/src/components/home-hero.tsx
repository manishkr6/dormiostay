import React, { type RefObject } from 'react';
import { View, Text, Image, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type Href, useRouter } from 'expo-router';
import { Bell, Search, SlidersHorizontal, User, MapPin, ChevronDown } from 'lucide-react-native';
import Svg, { Path } from 'react-native-svg';
import { tokens as t } from '../theme';
import { useOptionalAuth } from '../providers/auth-context';
import { BrandWordmark } from './brand-wordmark';
import heroMountainImage from '../../assets/hero-mountain-blended.png';
import dormioStayLogo from '../../assets/dormiostay-logo.png';

export const DEFAULT_HERO_TITLE = 'Find a place that feels like home.';

export interface HomeHeroProps {
  onOpenSearch: () => void;
  onOpenFilters?: () => void;
  /** Ref for the filter trigger so the filter sheet can return focus to it on close. */
  filterButtonRef?: RefObject<View | null>;
  /** Opens the area/campus selector. */
  onOpenLocation?: () => void;
  activeFilterCount?: number;
  /** Published homepage hero copy (GET /api/v1/homepage); the default keeps the styled headline. */
  heroTitle?: string;
  heroSubtitle?: string;
  locationLabel?: string;
}

export function HomeHero({
  onOpenSearch,
  onOpenFilters,
  filterButtonRef,
  onOpenLocation,
  activeFilterCount = 0,
  heroTitle = DEFAULT_HERO_TITLE,
  heroSubtitle = 'Discover verified PGs, hostels and student stays near your campus.',
  locationLabel = 'Sikkim · Choose area or campus',
}: HomeHeroProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const isOwner = useOptionalAuth()?.user?.role === 'owner';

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
            onPress={() =>
              router.push((isOwner ? '/owner/notifications' : '/tenant/notifications') as Href)
            }
          >
            <View style={styles.actionButton}>
              <Bell size={19} color="#0F172A" strokeWidth={2} />
            </View>
          </Pressable>

          {/* Profile Avatar Button */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isOwner ? 'Owner Account' : 'Tenant Profile'}
            hitSlop={8}
            onPress={() => router.push(isOwner ? '/owner/account' : '/tenant/profile')}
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
          accessibilityLabel={`Choose area or campus. Current: ${locationLabel}`}
          hitSlop={{ top: 9, bottom: 9 }} // 31 dp pill → 49 dp touch target without changing the V6 look
          style={styles.locationPressable}
          onPress={onOpenLocation ?? onOpenSearch}
        >
          <View style={styles.locationPill}>
            <MapPin size={13} color="#7C3AED" strokeWidth={2.4} style={styles.locationPinIcon} />
            <Text style={styles.locationText} numberOfLines={1}>
              {locationLabel}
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
          {heroTitle === DEFAULT_HERO_TITLE ? (
            <Text accessibilityRole="header" style={styles.heroHeadline}>
              Find a place that{'\n'}feels like <Text style={styles.purpleWord}>home.</Text>
            </Text>
          ) : (
            <Text accessibilityRole="header" style={styles.heroHeadline}>
              {heroTitle}
            </Text>
          )}
          {/* Curved Purple Smile Underline directly below "home." */}
          <View style={styles.smileCurveContainer} accessible={false}>
            <Svg width={64} height={8} viewBox="0 0 64 8" fill="none">
              <Path
                d="M2 6 C 22 1, 42 1, 62 6"
                stroke="#7C3AED"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
            </Svg>
          </View>

          <Text style={styles.heroSubtitle}>{heroSubtitle}</Text>
        </View>
      </View>

      {/* 4. Rounded White Floating Search Bar (Single horizontal row) */}
      {/* Search and Filter are sibling controls so each is reachable by screen readers. */}
      <View style={styles.searchBarWrapper}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search stays: Where do you want to stay?"
          accessibilityHint="Choose an area or campus"
          onPress={onOpenSearch}
        >
          <View style={styles.searchBar}>
            <Search size={18} color="#64748B" strokeWidth={2.2} style={styles.searchIcon} />
            <Text style={styles.searchPlaceholder} numberOfLines={1}>
              Where do you want to stay?
            </Text>
          </View>
        </Pressable>
        <Pressable
          ref={filterButtonRef}
          accessibilityRole="button"
          accessibilityLabel={`Filter stays${activeFilterCount > 0 ? ` (${activeFilterCount} active)` : ''}`}
          onPress={() => onOpenFilters?.()}
          style={styles.filterButtonPressable}
        >
          <View style={styles.filterButton}>
            <SlidersHorizontal size={18} color="#0F172A" strokeWidth={2.2} />
            {activeFilterCount > 0 && <View style={styles.activeFilterDot} />}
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
    flexShrink: 1, // large text wraps here instead of pushing the buttons off the screen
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
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  actionButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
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
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  locationPressable: { flexShrink: 1 }, // large text: truncate inside the screen, never overflow
  locationPill: {
    flexShrink: 1,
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
    flexShrink: 1,
    fontSize: 13,
    fontFamily: t.fonts.bold,
    color: '#1E293B',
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
    position: 'relative',
  },
  filterButtonPressable: {
    position: 'absolute',
    right: 4,
    top: 2,
    width: t.target,
    height: t.target,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 9999,
    paddingLeft: 16,
    paddingRight: 56,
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
