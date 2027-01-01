import { type RefObject } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  BedSingle,
  MapPin,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Utensils,
  type LucideIcon,
} from 'lucide-react-native';
import type { PublicHomeHeroTheme } from '../lib/home-hero-api';
import { useOptionalAuth } from '../providers/auth-context';
import { tokens as t } from '../theme';
import { DynamicHomeHeroMedia } from './dynamic-home-hero-media';
import { HomeTopBar } from './home-top-bar';
import { StyledPressable } from './styled-pressable';

/** Towns offered as one-tap areas, in this order. */
export const HOME_AREAS = ['Tadong', 'Majitar', 'Sichey', 'Deorali', 'Ranipool'] as const;

export type HomeShortcut = 'campus' | 'single' | 'meals' | 'verified';

const SHORTCUTS: readonly {
  key: HomeShortcut;
  label: string;
  icon: LucideIcon;
  tint: string;
  background: string;
}[] = [
  {
    key: 'campus',
    label: 'Near Campus',
    icon: MapPin,
    tint: t.colors.violet,
    background: t.colors.lavender,
  },
  {
    key: 'single',
    label: 'Single Room',
    icon: BedSingle,
    tint: '#d97706',
    background: t.colors.warningBg,
  },
  {
    key: 'meals',
    label: 'Meals Incl.',
    icon: Utensils,
    tint: '#e11d48',
    background: t.colors.pastelPink,
  },
  {
    key: 'verified',
    label: 'Verified',
    icon: ShieldCheck,
    tint: t.colors.verifiedGreen,
    background: t.colors.verifiedBg,
  },
];

function Shortcut({
  shortcut: { label, icon: Icon, tint, background },
  onPress,
}: {
  shortcut: (typeof SHORTCUTS)[number];
  onPress: () => void;
}) {
  return (
    <StyledPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.shortcutCard}
      pressedStyle={styles.pressed}
    >
      <View style={[styles.shortcutIcon, { backgroundColor: background }]}>
        <Icon size={19} color={tint} strokeWidth={2} accessible={false} />
      </View>
      <Text maxFontSizeMultiplier={1.4} style={styles.shortcutLabel} numberOfLines={2}>
        {label}
      </Text>
    </StyledPressable>
  );
}

export interface HomeHeroProps {
  onOpenSearch: () => void;
  onOpenFilters?: () => void;
  onOpenArea?: () => void;
  onShortcut?: (shortcut: HomeShortcut) => void;
  /** Ref for the filter trigger so the filter sheet can return focus to it on close. */
  filterButtonRef?: RefObject<View | null>;
  areaLabel?: string;
  /** Status bar inset so the hero image bleeds cleanly behind the notch / Dynamic Island. */
  topInset?: number;
  /** Optional seasonal hero theme from `/api/v1/public/home-hero?platform=mobile`. */
  theme?: PublicHomeHeroTheme | null;
  /** True while Home is focused (controls video playback lifecycle). */
  isFocused?: boolean;
}

/**
 * Option B Home hero: sunrise Sikkim photo (or seasonal dynamic photo/video theme) fading
 * into a curved deep-navy seam, floating white search pill straddling the edge, and 4 aligned
 * shortcut tiles.
 */
export function HomeHero({
  onOpenSearch,
  onOpenFilters,
  onOpenArea,
  onShortcut,
  filterButtonRef,
  areaLabel = 'All of Sikkim',
  topInset = 0,
  theme = null,
  isFocused = true,
}: HomeHeroProps) {
  const firstName = useOptionalAuth()?.profile?.full_name.trim().split(/\s+/)[0];
  const greetingPrefix = theme?.greeting_prefix?.trim() || null;
  const badgeText = theme?.badge_text?.trim() || null;
  const headingText = greetingPrefix ?? (firstName ? `Hello ${firstName}` : 'Hello there');

  return (
    <View>
      {/* Edge-to-edge auto-sizing hero backdrop straddling the top half of the search pill */}
      <View style={[styles.hero, { paddingTop: topInset + 6 }]}>
        <DynamicHomeHeroMedia theme={theme} isFocused={isFocused} />

        <HomeTopBar variant="dark" areaLabel={areaLabel} onOpenArea={onOpenArea ?? onOpenSearch} />

        <View style={styles.greeting}>
          {badgeText ? (
            <View testID="home-hero-badge" style={styles.badgePill}>
              <Text style={styles.badgeText} numberOfLines={1}>
                {badgeText}
              </Text>
            </View>
          ) : null}
          <Text accessibilityRole="header" style={styles.hello}>
            {headingText}
          </Text>
          <Text style={styles.subline}>Find a student stay near your campus</Text>
        </View>
      </View>

      {/* Floating search pill + violet filter button straddling the hero seam */}
      <View style={styles.searchOverlap}>
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel="Search campus or area"
          onPress={onOpenSearch}
          style={styles.search}
          pressedStyle={styles.pressed}
        >
          <Search size={19} color={t.colors.violet} accessible={false} />
          <Text style={styles.searchHint} numberOfLines={1}>
            Search campus or area...
          </Text>
        </StyledPressable>
        <View ref={filterButtonRef} collapsable={false}>
          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel="Filter stays"
            onPress={() => onOpenFilters?.()}
            style={styles.filter}
            pressedStyle={styles.filterPressed}
          >
            <SlidersHorizontal size={19} color={t.colors.surface} accessible={false} />
          </StyledPressable>
        </View>
      </View>

      <View style={styles.shortcuts}>
        {SHORTCUTS.map((shortcut) => (
          <Shortcut
            key={shortcut.key}
            shortcut={shortcut}
            onPress={() => onShortcut?.(shortcut.key)}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    width: '100%',
    minHeight: 224,
    overflow: 'hidden',
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    backgroundColor: t.colors.navy,
    paddingBottom: 44,
  },
  greeting: { paddingHorizontal: 18, paddingTop: 42, gap: 4 },
  badgePill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 3,
    marginBottom: 2,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: 'rgba(196,181,253,0.48)',
    backgroundColor: 'rgba(30,27,75,0.68)',
  },
  badgeText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    lineHeight: 15,
    letterSpacing: 0.4,
    color: t.colors.surface,
  },
  hello: {
    fontFamily: t.fonts.bold,
    fontSize: 27,
    lineHeight: 33,
    color: t.colors.surface,
    letterSpacing: -0.4,
  },
  subline: {
    fontFamily: t.fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    color: 'rgba(237,233,254,0.92)',
  },
  searchOverlap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: -26,
    marginHorizontal: 16,
    padding: 5,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: '#e7e5f0',
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 14,
    elevation: 6,
  },
  search: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 13,
    paddingRight: 8,
    borderRadius: t.radius.full,
  },
  searchHint: { flex: 1, fontFamily: t.fonts.medium, fontSize: 14.5, color: t.colors.slate },
  filter: {
    width: 44,
    height: 44,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: t.colors.violet,
  },
  filterPressed: { backgroundColor: t.colors.violetPressed },
  pressed: { opacity: 0.78 },
  shortcuts: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  shortcutCard: {
    flex: 1,
    minWidth: 0,
    minHeight: 88,
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 7,
    paddingTop: 12,
    paddingBottom: 10,
    paddingHorizontal: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e9e7f2',
    backgroundColor: t.colors.surface,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  shortcutIcon: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
  },
  shortcutLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    lineHeight: 15,
    textAlign: 'center',
    color: t.colors.navy,
  },
});
