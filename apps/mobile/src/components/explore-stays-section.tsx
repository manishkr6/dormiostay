import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Building2, Share2 } from 'lucide-react-native';
import type {
  PublicPropertySearchItem,
  PublicPropertySearchParams,
} from '../../../discovery-search';
import {
  discoveryErrorKind,
  discoveryErrorMessage,
  usePublicPropertySearch,
} from '../lib/public-discovery-api';
import { shareApp } from '../lib/property-share';
import { tokens as t } from '../theme';
import { HomeChip, chipRow } from './home-chip';
import { HomeSectionHeader } from './home-section-header';
import { HomeStayCard, type HomeStayCardActions } from './home-stay-card';
import { Button } from './ui';

const SHOWN = 6;
const GAP = 12;

const FILTERS: readonly { key: string; label: string; params: PublicPropertySearchParams }[] = [
  { key: 'all', label: 'All', params: {} },
  { key: 'girls', label: 'Girls', params: { gender_policy: 'girls' } },
  { key: 'boys', label: 'Boys', params: { gender_policy: 'boys' } },
  { key: 'coed', label: 'Co-ed', params: { gender_policy: 'coed' } },
  // The API limit is inclusive.
  { key: 'budget', label: 'Under ₹6,000', params: { max_rent: 5999 } },
  { key: 'verified', label: 'Verified', params: { verified_only: true } },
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

function PillButton({
  label,
  primary = false,
  onPress,
}: {
  label: string;
  primary?: boolean;
  onPress: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: 3, bottom: 3 }}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[styles.pill, primary ? styles.pillPrimary : null, pressed ? { opacity: 0.75 } : null]}
    >
      <Text style={[styles.pillText, primary ? { color: t.colors.surface } : null]}>{label}</Text>
    </Pressable>
  );
}

/** Invites someone who knows a local PG. Says so when the share sheet cannot open. */
function ShareInvite({ area }: { area: string }) {
  const [pressed, setPressed] = useState(false);
  const [failed, setFailed] = useState(false);
  const onShare = async () => {
    setFailed(false);
    const result = await shareApp(area);
    setFailed(result === 'failed' || result === 'unavailable');
  };
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Know a PG in ${area}? Share DormioStay`}
        onPress={() => void onShare()}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={[styles.share, pressed ? { opacity: 0.6 } : null]}
      >
        <Share2 size={15} color={t.colors.slate} accessible={false} />
        <Text style={styles.shareText}>
          Know a PG in {area}? <Text style={styles.shareLink}>Share DormioStay</Text>
        </Text>
      </Pressable>
      {failed && (
        <Text accessibilityRole="alert" style={styles.noticeText}>
          Sharing did not open. Please try again.
        </Text>
      )}
    </>
  );
}

/** Two-column grid of live listings, from GET /api/v1/properties. */
export function ExploreStaysSection({
  area,
  ready,
  onClearArea,
  onViewAll,
  cardActions,
}: ExploreStaysSectionProps) {
  const { width, fontScale } = useWindowDimensions();
  const [filterKey, setFilterKey] = useState('all');
  const filter = FILTERS.find(({ key }) => key === filterKey) ?? FILTERS[0]!;
  const params = { ...area?.params, ...filter.params };
  const stays = usePublicPropertySearch(params, { enabled: ready });
  const items = stays.data?.items.slice(0, SHOWN) ?? [];
  const errorKind = stays.error ? discoveryErrorKind(stays.error) : null;
  const error = errorKind ? discoveryErrorMessage(errorKind) : null;
  const content = Math.min(width, 720) - 40;
  // Large text needs the full width.
  const cardWidth = fontScale >= 1.3 ? content : Math.floor((content - GAP) / 2);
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
        {FILTERS.map(({ key, label }) => (
          <HomeChip
            key={key}
            label={label}
            accessibilityLabel={`Filter: ${label}`}
            selected={key === filter.key}
            onPress={() => setFilterKey(key)}
          />
        ))}
      </ScrollView>

      {/* Distinct keys: Android keeps a reused view's old content description otherwise. */}
      {stays.isPending ? (
        <View
          key="loading"
          style={styles.grid}
          accessible
          accessibilityLabel="Loading stays"
          accessibilityLiveRegion="polite"
        >
          <View style={[styles.skeleton, { width: cardWidth }]} />
          <View style={[styles.skeleton, { width: cardWidth }]} />
        </View>
      ) : error ? (
        <View key="error" style={styles.notice} accessibilityLiveRegion="polite">
          <Text style={styles.noticeTitle}>{error.title}</Text>
          <Text style={styles.noticeText}>{error.message}</Text>
          {errorKind !== 'disabled' && (
            <Button label="Retry" variant="secondary" onPress={() => void stays.refetch()} />
          )}
        </View>
      ) : items.length > 0 ? (
        <View key="stays" style={styles.grid}>
          {items.map((item) => (
            <HomeStayCard
              key={item.id}
              item={item}
              variant="grid"
              width={cardWidth}
              {...cardActions(item)}
            />
          ))}
        </View>
      ) : (
        <View key="empty" style={styles.notice} accessibilityLiveRegion="polite">
          <View style={styles.noticeIcon}>
            <Building2 size={22} color={t.colors.violet} accessible={false} />
          </View>
          <Text style={styles.noticeTitle}>
            {area
              ? `No ${filtered ? 'matching ' : ''}stays in ${area.name} yet`
              : filtered
                ? 'No stays match this filter yet'
                : 'No stays live yet'}
          </Text>
          <Text style={styles.noticeText}>
            Hosts and listings are reviewed before going live. New stays appear here once they are
            approved.
          </Text>
          {(area || filtered) && (
            <View style={styles.actions}>
              {area && <PillButton label="Browse all Sikkim" primary onPress={onClearArea} />}
              {filtered && <PillButton label="Clear filter" onPress={() => setFilterKey('all')} />}
            </View>
          )}
          <ShareInvite area={area?.name ?? 'Sikkim'} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingTop: 12 },
  filters: { marginBottom: 9 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, paddingHorizontal: 20 },
  skeleton: { height: 240, borderRadius: 18, backgroundColor: '#f1eff7' },
  notice: {
    marginHorizontal: 20,
    alignItems: 'center',
    gap: 8,
    padding: 20,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  noticeIcon: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 23,
    backgroundColor: t.colors.pastelPurple,
  },
  noticeTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    lineHeight: 22,
    textAlign: 'center',
    color: t.colors.navy,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  pill: {
    minHeight: 42,
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.colors.navy,
    backgroundColor: t.colors.surface,
  },
  pillPrimary: { backgroundColor: t.colors.navy },
  pillText: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.navy },
  share: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  shareText: {
    flexShrink: 1,
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: '#475569',
  },
  shareLink: { fontFamily: t.fonts.bold, color: '#5538d6' },
  noticeText: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    color: '#475569',
  },
});
