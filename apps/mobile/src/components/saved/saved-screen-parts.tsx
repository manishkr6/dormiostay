import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ArrowUpDown, BadgeCheck, Check, ChevronDown } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SavedPropertyEntry } from '../../../../saved-properties';
import { tokens as t } from '../../theme';
import { StyledPressable } from '../styled-pressable';
import { tenantCard } from '../tenant-ui';

export const SAVED_GUTTER = 12;

export type SavedFilter = 'all' | 'verified' | 'boys' | 'coed' | 'girls';
export type SavedSort = 'recent' | 'price_asc' | 'price_desc';

const FILTERS: readonly { key: SavedFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'verified', label: 'Verified' },
  { key: 'boys', label: 'Boys' },
  { key: 'coed', label: 'Co-ed' },
  { key: 'girls', label: 'Girls' },
];

const SORTS: readonly { key: SavedSort; label: string; short: string }[] = [
  { key: 'recent', label: 'Recent', short: 'Recent' },
  { key: 'price_asc', label: 'Price: low to high', short: 'Low to high' },
  { key: 'price_desc', label: 'Price: high to low', short: 'High to low' },
];

/**
 * The loaded entries, filtered and sorted on the device. `recent` is the order of the API, newest
 * save first. Entries without a price, or whose listing is gone, come last when sorting by price;
 * the latter have nothing to filter on, so only `all` shows them.
 */
export function arrangeSaved(
  items: readonly SavedPropertyEntry[],
  filter: SavedFilter,
  sort: SavedSort,
): SavedPropertyEntry[] {
  const kept = items.filter(({ property }) => {
    if (filter === 'all') return true;
    if (filter === 'verified') return property?.verification_status === 'verified';
    return property?.gender_policy === filter;
  });
  if (sort === 'recent') return kept;
  const direction = sort === 'price_asc' ? 1 : -1;
  return kept.sort((a, b) => {
    const first = a.property?.starting_monthly_rent ?? null;
    const second = b.property?.starting_monthly_rent ?? null;
    if (first === null || second === null) return Number(first === null) - Number(second === null);
    return (first - second) * direction;
  });
}

/** Stays in place while the list scrolls. */
export function SavedHeader({ quota }: { quota: { total: number; limit: number } | null }) {
  const insets = useSafeAreaInsets();
  return (
    <View testID="saved-header" style={[styles.header, { paddingTop: insets.top + 8 }]}>
      <Text accessibilityRole="header" style={styles.headerTitle}>
        Saved
      </Text>
      {quota ? (
        <View testID="saved-quota" style={styles.quota}>
          <Text style={styles.quotaText}>{`${quota.total} of ${quota.limit} saved`}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function SavedFilterRow({
  value,
  count,
  onChange,
}: {
  value: SavedFilter;
  count: number;
  onChange: (value: SavedFilter) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.filterScroller}
      contentContainerStyle={styles.filterRow}
    >
      {FILTERS.map(({ key, label }) => {
        const selected = key === value;
        const text = key === 'all' ? `All (${count})` : label;
        return (
          <StyledPressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={`Filter: ${text}`}
            accessibilityState={{ selected }}
            hitSlop={4}
            onPress={() => onChange(key)}
            style={[styles.filter, selected && styles.filterSelected]}
            pressedStyle={styles.pressed}
          >
            {key === 'verified' ? (
              <BadgeCheck
                size={15}
                color={selected ? t.colors.surface : t.colors.success}
                accessible={false}
              />
            ) : null}
            <Text style={[styles.filterText, selected && styles.filterTextSelected]}>{text}</Text>
          </StyledPressable>
        );
      })}
    </ScrollView>
  );
}

export function SavedMetaRow({
  shown,
  total,
  sort,
  onSort,
}: {
  shown: number;
  total: number;
  sort: SavedSort;
  onSort: (sort: SavedSort) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = SORTS.find(({ key }) => key === sort)!;
  return (
    <View style={styles.meta}>
      <Text style={styles.count} accessibilityLiveRegion="polite">
        {shown === total
          ? `${total} saved ${total === 1 ? 'stay' : 'stays'}`
          : `Showing ${shown} of ${total}`}
      </Text>
      <StyledPressable
        accessibilityRole="button"
        accessibilityLabel={`Sort: ${current.label}`}
        accessibilityHint="Opens the sort options"
        accessibilityState={{ expanded: open }}
        hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
        onPress={() => setOpen(true)}
        style={styles.sort}
        pressedStyle={styles.pressed}
      >
        <ArrowUpDown size={13} color={t.colors.slate} accessible={false} />
        <Text style={styles.sortText}>{current.short}</Text>
        <ChevronDown size={14} color={t.colors.slate} accessible={false} />
      </StyledPressable>
      <SortMenu
        visible={open}
        value={sort}
        onClose={() => setOpen(false)}
        onSelect={(next) => {
          setOpen(false);
          onSort(next);
        }}
      />
    </View>
  );
}

/** Closes without a change by the backdrop or Android Back. */
function SortMenu({
  visible,
  value,
  onSelect,
  onClose,
}: {
  visible: boolean;
  value: SavedSort;
  onSelect: (sort: SavedSort) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.menuFrame}>
        <Pressable
          testID="saved-sort-backdrop"
          accessibilityRole="button"
          accessibilityLabel="Close sort options"
          onPress={onClose}
          style={styles.menuBackdrop}
        />
        <View
          testID="saved-sort-menu"
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          style={[styles.menu, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}
        >
          <Text accessibilityRole="header" style={styles.menuTitle}>
            Sort saved stays
          </Text>
          <View accessibilityRole="radiogroup" style={styles.menuOptions}>
            {SORTS.map(({ key, label }) => {
              const selected = key === value;
              return (
                <StyledPressable
                  key={key}
                  accessibilityRole="radio"
                  accessibilityLabel={label}
                  accessibilityState={{ checked: selected, selected }}
                  onPress={() => onSelect(key)}
                  style={[styles.menuOption, selected && styles.menuOptionSelected]}
                  pressedStyle={styles.pressed}
                >
                  <Text style={[styles.menuText, selected && styles.menuTextSelected]}>
                    {label}
                  </Text>
                  {selected ? (
                    <View testID="saved-sort-check">
                      <Check size={18} color={t.colors.violet} accessible={false} />
                    </View>
                  ) : null}
                </StyledPressable>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function PillButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <StyledPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={5}
      onPress={onPress}
      style={styles.pillButton}
      pressedStyle={styles.pillButtonPressed}
    >
      <Text style={styles.pillButtonText}>{label}</Text>
    </StyledPressable>
  );
}

/** One white card for every state without a list. */
export function SavedStateCard({
  testID,
  icon,
  title,
  message,
  children,
}: {
  testID: string;
  icon: ReactNode;
  title: string;
  message?: string;
  children?: ReactNode;
}) {
  return (
    <View testID={testID} style={styles.state}>
      <View style={styles.stateIcon}>{icon}</View>
      <Text accessibilityRole="header" style={styles.stateTitle}>
        {title}
      </Text>
      {message ? <Text style={styles.stateMessage}>{message}</Text> : null}
      {children ? <View style={styles.stateActions}>{children}</View> : null}
    </View>
  );
}

const PALE_BORDER = '#d8d4e8';

const styles = StyleSheet.create({
  pressed: { opacity: 0.75 },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#ecebf2',
    backgroundColor: t.colors.surface,
  },
  headerTitle: { fontFamily: t.fonts.bold, fontSize: 24, lineHeight: 32, color: t.colors.navy },
  quota: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.lavender,
  },
  quotaText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    lineHeight: 17,
    color: t.colors.violetPressed,
  },
  // Runs to the screen edges while the list keeps its gutter.
  filterScroller: { flexGrow: 0, marginHorizontal: -SAVED_GUTTER },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: SAVED_GUTTER,
    paddingVertical: 4,
  },
  filter: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 15,
    paddingVertical: 7,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: PALE_BORDER,
    backgroundColor: t.colors.surface,
  },
  filterSelected: { borderColor: t.colors.navy, backgroundColor: t.colors.navy },
  filterText: { fontFamily: t.fonts.medium, fontSize: 13.5, lineHeight: 18, color: t.colors.navy },
  filterTextSelected: { fontFamily: t.fonts.bold, color: t.colors.surface },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 10,
    minHeight: 46,
    paddingHorizontal: 2,
  },
  count: {
    flexShrink: 1,
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.slate,
  },
  sort: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: PALE_BORDER,
    backgroundColor: t.colors.surface,
  },
  sortText: {
    flexShrink: 1,
    fontFamily: t.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.navy,
  },
  menuFrame: { flex: 1, justifyContent: 'flex-end' },
  menuBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(30, 27, 75, 0.45)',
  },
  menu: {
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 20,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: t.colors.surface,
    elevation: 16,
  },
  menuTitle: { fontFamily: t.fonts.bold, fontSize: 17, lineHeight: 23, color: t.colors.navy },
  menuOptions: { gap: 6 },
  menuOption: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  menuOptionSelected: { borderColor: t.colors.violet, backgroundColor: t.colors.lavender },
  menuText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 15,
    lineHeight: 21,
    color: t.colors.charcoal,
  },
  menuTextSelected: { fontFamily: t.fonts.bold, color: t.colors.navy },
  pillButton: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 17,
    paddingVertical: 8,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.violet,
  },
  pillButtonPressed: { backgroundColor: t.colors.violetPressed },
  pillButtonText: {
    fontFamily: t.fonts.bold,
    fontSize: 13.5,
    lineHeight: 18,
    color: t.colors.surface,
  },
  state: { ...tenantCard, borderRadius: 16, alignItems: 'center', gap: 8, padding: 20 },
  stateIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
    backgroundColor: t.colors.lavender,
  },
  stateTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 18,
    lineHeight: 24,
    color: t.colors.navy,
    textAlign: 'center',
  },
  stateMessage: {
    fontFamily: t.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.slate,
    textAlign: 'center',
  },
  stateActions: { alignSelf: 'stretch', gap: 10, marginTop: 8 },
});
