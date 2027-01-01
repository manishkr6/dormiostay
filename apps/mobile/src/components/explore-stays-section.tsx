import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  BadgeCheck,
  IndianRupee,
  LayoutGrid,
  Mars,
  Users,
  Venus,
  type LucideIcon,
} from 'lucide-react-native';
import type {
  PublicPropertySearchItem,
  PublicPropertySearchParams,
} from '../../../discovery-search';
import {
  discoveryErrorKind,
  discoveryErrorMessage,
  usePublicPropertySearch,
} from '../lib/public-discovery-api';
import { tokens as t } from '../theme';
import { HomeChip, chipRow } from './home-chip';
import { HomeSectionHeader } from './home-section-header';
import type { HomeStayCardActions } from './home-stay-card';
import { StayShelf, StayShelfSkeleton } from './stay-shelf';
import { StaysEmptyState } from './stays-empty-state';
import { Button } from './ui';

const SHOWN = 6;

const FILTERS: readonly {
  key: string;
  label: string;
  params: PublicPropertySearchParams;
  icon: LucideIcon;
  accent: string;
}[] = [
  { key: 'all', label: 'All', params: {}, icon: LayoutGrid, accent: t.colors.violet },
  {
    key: 'girls',
    label: 'Girls',
    params: { gender_policy: 'girls' },
    icon: Venus,
    accent: '#e11d48',
  },
  {
    key: 'boys',
    label: 'Boys',
    params: { gender_policy: 'boys' },
    icon: Mars,
    accent: '#2563eb',
  },
  {
    key: 'coed',
    label: 'Co-ed',
    params: { gender_policy: 'coed' },
    icon: Users,
    accent: t.colors.purple,
  },
  // The API limit is inclusive.
  {
    key: 'budget',
    label: 'Under ₹6,000',
    params: { max_rent: 5999 },
    icon: IndianRupee,
    accent: t.colors.verifiedGreen,
  },
  {
    key: 'verified',
    label: 'Verified',
    params: { verified_only: true },
    icon: BadgeCheck,
    accent: t.colors.verifiedGreen,
  },
];

export interface ExploreStaysSectionProps {
  /** The chosen area, or null for all of Sikkim. */
  area: { name: string; params: PublicPropertySearchParams } | null;
  /** False until the area is known to the catalog, so it is not requested twice. */
  ready: boolean;
  onClearArea: () => void;
  onViewAll: (params: PublicPropertySearchParams) => void;
  cardActions: (item: PublicPropertySearchItem) => HomeStayCardActions;
}

/** A short row of live listings, from GET /api/v1/properties; the full list is on Explore. */
export function ExploreStaysSection({
  area,
  ready,
  onClearArea,
  onViewAll,
  cardActions,
}: ExploreStaysSectionProps) {
  const [filterKey, setFilterKey] = useState('all');
  const filter = FILTERS.find(({ key }) => key === filterKey) ?? FILTERS[0]!;
  const params = { ...area?.params, ...filter.params };
  const stays = usePublicPropertySearch(params, { enabled: ready });
  const items = stays.data?.items.slice(0, SHOWN) ?? [];
  const errorKind = stays.error ? discoveryErrorKind(stays.error) : null;
  const error = errorKind ? discoveryErrorMessage(errorKind) : null;
  const filtered = filter.key !== 'all';

  return (
    <View style={styles.section}>
      <HomeSectionHeader
        title="Explore Stays"
        link={{
          label: 'View all',
          accessibilityLabel: 'View all stays',
          onPress: () => onViewAll(params),
        }}
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={chipRow}
        style={styles.filters}
      >
        {FILTERS.map(({ key, label, icon, accent }) => (
          <HomeChip
            key={key}
            label={label}
            accessibilityLabel={`Filter: ${label}`}
            icon={icon}
            accentColor={accent}
            selected={key === filter.key}
            onPress={() => setFilterKey(key)}
          />
        ))}
      </ScrollView>

      {/* Distinct keys: Android keeps a reused view's old content description otherwise. */}
      {stays.isPending ? (
        <StayShelfSkeleton key="loading" />
      ) : error ? (
        <View key="error" style={styles.notice} accessibilityLiveRegion="polite">
          <Text style={styles.noticeTitle}>{error.title}</Text>
          <Text style={styles.noticeText}>{error.message}</Text>
          {errorKind !== 'disabled' && (
            <Button label="Retry" variant="secondary" onPress={() => void stays.refetch()} />
          )}
        </View>
      ) : items.length > 0 ? (
        <StayShelf
          key="stays"
          items={items}
          searchKey={JSON.stringify(params)}
          cardActions={cardActions}
          onExploreAll={() => onViewAll(params)}
        />
      ) : (
        <StaysEmptyState
          key="empty"
          style={styles.empty}
          title={
            area
              ? `No ${filtered ? 'matching ' : ''}stays in ${area.name} yet`
              : filtered
                ? 'No stays match this filter yet'
                : 'No stays live yet'
          }
          area={area?.name ?? 'Sikkim'}
          actions={[
            ...(area ? [{ label: 'Browse all Sikkim', onPress: onClearArea }] : []),
            ...(filtered ? [{ label: 'Clear filter', onPress: () => setFilterKey('all') }] : []),
            ...(!area && !filtered
              ? [{ label: 'Open Explore', onPress: () => onViewAll(params) }]
              : []),
          ]}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingTop: 6 },
  filters: { marginBottom: 4 },
  empty: { marginHorizontal: 20 },
  notice: {
    marginHorizontal: 20,
    alignItems: 'center',
    gap: 8,
    padding: 20,
    borderRadius: t.radius.card,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  noticeTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    lineHeight: 22,
    textAlign: 'center',
    color: t.colors.navy,
  },
  noticeText: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    color: '#475569',
  },
});
