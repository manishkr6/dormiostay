import { useState, type RefObject } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  BedSingle,
  Building2,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Utensils,
  type LucideIcon,
} from 'lucide-react-native';
import { useOptionalAuth } from '../providers/auth-context';
import { tokens as t } from '../theme';
import { HomeChip, chipRow } from './home-chip';
import { HomeTopBar } from './home-top-bar';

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
    icon: Building2,
    tint: '#047857',
    background: '#d1fae5',
  },
  {
    key: 'single',
    label: 'Single Room',
    icon: BedSingle,
    tint: '#1d4ed8',
    background: '#dbeafe',
  },
  { key: 'meals', label: 'Meals Incl.', icon: Utensils, tint: '#b45309', background: '#fef3c7' },
  {
    key: 'verified',
    label: 'Verified',
    icon: ShieldCheck,
    tint: '#6d28d9',
    background: '#ede9fe',
  },
];

function Shortcut({
  shortcut: { label, icon: Icon, tint, background },
  onPress,
}: {
  shortcut: (typeof SHORTCUTS)[number];
  onPress: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[styles.shortcut, pressed ? styles.pressed : null]}
    >
      <View style={[styles.shortcutIcon, { backgroundColor: background }]}>
        <Icon size={25} color={tint} strokeWidth={1.8} accessible={false} />
      </View>
      <Text maxFontSizeMultiplier={1.5} style={styles.shortcutLabel}>
        {label}
      </Text>
    </Pressable>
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
  /** Name of the active area pill, or null while another area (or none) is chosen. */
  activeArea?: string | null;
  onToggleArea?: (name: string) => void;
}

/** Everything above the banner: account, greeting, search, area pills and shortcuts. */
export function HomeHero({
  onOpenSearch,
  onOpenFilters,
  onOpenArea,
  onShortcut,
  filterButtonRef,
  areaLabel = 'All of Sikkim',
  activeArea = null,
  onToggleArea,
}: HomeHeroProps) {
  const [searchPressed, setSearchPressed] = useState(false);
  const [filterPressed, setFilterPressed] = useState(false);
  const firstName = useOptionalAuth()?.profile?.full_name.trim().split(/\s+/)[0];

  return (
    <View>
      <HomeTopBar areaLabel={areaLabel} onOpenArea={onOpenArea ?? onOpenSearch} />

      <View style={styles.greeting}>
        <Text accessibilityRole="header" style={styles.hello}>
          {firstName ? `Hello ${firstName}` : 'Hello there'}
        </Text>
        <Text style={styles.subline}>Find a student stay near your campus</Text>
      </View>

      <View style={styles.searchRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search campus or area"
          onPress={onOpenSearch}
          onPressIn={() => setSearchPressed(true)}
          onPressOut={() => setSearchPressed(false)}
          style={[styles.search, searchPressed ? styles.pressed : null]}
        >
          <Search size={20} color={t.colors.slate} accessible={false} />
          {/* The API searches areas and campuses, not property names. */}
          <Text style={styles.searchHint} numberOfLines={1}>
            Search campus or area
          </Text>
        </Pressable>
        <Pressable
          ref={filterButtonRef}
          accessibilityRole="button"
          accessibilityLabel="Filter stays"
          onPress={() => onOpenFilters?.()}
          onPressIn={() => setFilterPressed(true)}
          onPressOut={() => setFilterPressed(false)}
          style={[styles.filter, filterPressed ? styles.pressed : null]}
        >
          <SlidersHorizontal size={20} color={t.colors.surface} accessible={false} />
        </Pressable>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={chipRow}
        style={styles.areas}
      >
        {HOME_AREAS.map((name) => (
          <HomeChip
            key={name}
            label={name}
            accessibilityLabel={`Area: ${name}`}
            selected={name === activeArea}
            onPress={() => onToggleArea?.(name)}
          />
        ))}
      </ScrollView>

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
  greeting: { paddingHorizontal: 20, paddingTop: 18, gap: 2 },
  hello: { fontFamily: t.fonts.bold, fontSize: 25, lineHeight: 32, color: t.colors.navy },
  subline: { fontFamily: t.fonts.body, fontSize: 14, lineHeight: 20, color: '#475569' },
  searchRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 14 },
  search: {
    flex: 1,
    minWidth: 0,
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 25,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
  searchHint: { flex: 1, fontFamily: t.fonts.body, fontSize: 14, color: t.colors.slate },
  filter: {
    width: 50,
    height: 50,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    backgroundColor: t.colors.violet,
  },
  pressed: { opacity: 0.7 },
  areas: { marginTop: 9 },
  shortcuts: { flexDirection: 'row', gap: 6, paddingHorizontal: 14, paddingTop: 13 },
  shortcut: { flex: 1, minWidth: 0, alignItems: 'center', gap: 7 },
  shortcutIcon: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 28,
  },
  shortcutLabel: {
    fontFamily: t.fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
    color: t.colors.navy,
  },
});
