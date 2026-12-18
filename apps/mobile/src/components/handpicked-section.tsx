import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { ArrowRight, Check, Heart, Home, MapPin } from 'lucide-react-native';
import {
  describeAvailability,
  formatGenderLabel,
  type PublicPropertySearchItem,
} from '../../../discovery-search';
import { discoveryErrorKind, discoveryErrorMessage } from '../lib/public-discovery-api';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { tokens as t } from '../theme';
import { publicAreaLabel, publicImageUri } from './public-property-card';
import { Badge, Button } from './ui';

const CARD_WIDTH = 296;
const THUMB = 104;

function RailCard({
  item,
  roomFiltersActive,
  onSelect,
  onSaveAttempt,
  saved = false,
  savePending = false,
  saveDisabled = false,
  showSave = true,
}: {
  item: PublicPropertySearchItem;
  roomFiltersActive: boolean;
  onSelect: (item: PublicPropertySearchItem) => void;
  onSaveAttempt: (item: PublicPropertySearchItem) => void;
  saved?: boolean;
  savePending?: boolean;
  saveDisabled?: boolean;
  showSave?: boolean;
}) {
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState(false);
  const [savePressed, setSavePressed] = useState(false);
  const uri = publicImageUri(item.cover_image?.url, THUMB * 3);
  const area = publicAreaLabel(item);
  const gender = formatGenderLabel(item.gender_policy);
  const verified = item.verification_status === 'verified';
  const availability = describeAvailability(item, roomFiltersActive);
  const rent = item.starting_monthly_rent;
  const label = [
    item.name,
    area,
    verified ? 'Verified' : null,
    gender ? `${gender} stay` : null,
    rent !== null ? `From ${rent} rupees per month` : 'Rent on request',
    availability?.label ?? null,
  ]
    .filter(Boolean)
    .join('. ');

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint="Opens the property details page"
        onPress={() => onSelect(item)}
        android_ripple={{ color: t.colors.lavender }}
        style={[styles.cardPressable]}
      >
        <View style={styles.thumb}>
          {uri && !failed ? (
            <Image
              source={{ uri }}
              recyclingKey={item.id}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={reduced ? 0 : 150}
              accessible={false}
              onError={() => setFailed(true)}
            />
          ) : (
            <View style={styles.thumbFallback} accessible={false}>
              <Home size={22} color={t.colors.violet} />
            </View>
          )}
        </View>
        <View style={styles.info}>
          <Text style={styles.name} numberOfLines={2}>
            {item.name}
          </Text>
          <View style={styles.metaRow}>
            <MapPin size={11} color={t.colors.slate} accessible={false} />
            <Text style={styles.meta} numberOfLines={1}>
              {area}
            </Text>
          </View>
          <Text style={styles.price}>
            {rent !== null ? `₹${rent.toLocaleString('en-IN')}` : 'Rent on request'}
            {rent !== null && <Text style={styles.period}> / month</Text>}
          </Text>
          <View style={styles.tags}>
            {verified && (
              <View style={styles.verified}>
                <Check size={10} color={t.colors.successText} strokeWidth={3} accessible={false} />
                <Text style={styles.verifiedText}>Verified</Text>
              </View>
            )}
            {gender && <Text style={styles.gender}>{gender}</Text>}
          </View>
          {availability && <Badge label={availability.label} tone={availability.tone} />}
        </View>
      </Pressable>
      {showSave && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={saved ? `Remove ${item.name} from saved` : `Save ${item.name}`}
          accessibilityState={{ selected: saved, busy: savePending, disabled: saveDisabled }}
          disabled={saveDisabled}
          hitSlop={6}
          onPress={() => onSaveAttempt(item)}
          onPressIn={() => setSavePressed(true)}
          onPressOut={() => setSavePressed(false)}
          style={[
            styles.save,
            saveDisabled && styles.saveDisabled,
            savePressed && !saveDisabled && styles.savePressed,
          ]}
        >
          <Heart
            size={16}
            color={saved ? t.colors.violet : t.colors.charcoal}
            fill={saved ? t.colors.violet : 'transparent'}
            accessible={false}
          />
        </Pressable>
      )}
    </View>
  );
}

export interface PropertyRailSectionProps {
  title: string;
  /** Short description of the actual query, shown under the title. */
  subtitle: string;
  seeAllLabel: string;
  items: PublicPropertySearchItem[] | undefined;
  isLoading: boolean;
  error: unknown;
  roomFiltersActive?: boolean;
  onRetry: () => void;
  onSeeAll: () => void;
  onSelectProperty: (item: PublicPropertySearchItem) => void;
  onSaveAttempt: (item: PublicPropertySearchItem) => void;
  isSaved?: (id: string) => boolean;
  isPending?: (id: string) => boolean;
  saveDisabled?: boolean;
  showSave?: boolean;
}

/**
 * Horizontal homepage rail backed by one real GET /api/v1/properties query. Organic results
 * only: no sponsorship, editorial or personalised claims (T-48 owns featured placement).
 */
export function PropertyRailSection({
  title,
  subtitle,
  seeAllLabel,
  items,
  isLoading,
  error,
  roomFiltersActive = false,
  onRetry,
  onSeeAll,
  onSelectProperty,
  onSaveAttempt,
  isSaved,
  isPending,
  saveDisabled = false,
  showSave = true,
}: PropertyRailSectionProps) {
  const errorKind = error ? discoveryErrorKind(error) : null;
  const message = errorKind ? discoveryErrorMessage(errorKind) : null;

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
        {errorKind !== 'disabled' && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={seeAllLabel}
            onPress={onSeeAll}
            style={[styles.seeAll]}
          >
            <Text style={styles.seeAllText}>See all</Text>
            <ArrowRight size={14} color={t.colors.purple} strokeWidth={2.4} accessible={false} />
          </Pressable>
        )}
      </View>

      {isLoading ? (
        // Distinct keys: Android keeps a reused view's old content description otherwise.
        <View
          key="loading"
          style={styles.skeletonRow}
          accessible
          accessibilityLabel={`Loading ${title}`}
          accessibilityLiveRegion="polite"
        >
          <View style={styles.skeletonCard} />
          <View style={styles.skeletonCard} />
        </View>
      ) : message ? (
        <View key="notice" style={styles.notice} accessibilityLiveRegion="polite">
          <Text style={styles.noticeTitle}>{message.title}</Text>
          <Text style={styles.noticeText}>{message.message}</Text>
          {errorKind !== 'disabled' && (
            <Button label={`Retry ${title}`} variant="secondary" onPress={onRetry} />
          )}
        </View>
      ) : items && items.length > 0 ? (
        <FlatList
          horizontal
          data={items}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <RailCard
              item={item}
              roomFiltersActive={roomFiltersActive}
              onSelect={onSelectProperty}
              onSaveAttempt={onSaveAttempt}
              saved={isSaved?.(item.id) ?? false}
              savePending={isPending?.(item.id) ?? false}
              saveDisabled={saveDisabled}
              showSave={showSave}
            />
          )}
          ItemSeparatorComponent={() => <View style={{ width: 12 }} />}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
          initialNumToRender={3}
          windowSize={3}
        />
      ) : (
        <View style={styles.notice}>
          <Text style={styles.noticeTitle}>No stays here yet</Text>
          <Text style={styles.noticeText}>New listings appear as owners publish them.</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginVertical: 14, gap: 12 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 20,
  },
  headerText: { flex: 1, gap: 2 },
  title: { fontFamily: t.fonts.bold, fontSize: 20, color: t.colors.textHeading },
  subtitle: { fontFamily: t.fonts.body, fontSize: 13, color: t.colors.textMuted },
  seeAll: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  seeAllText: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.purple },
  pressed: { opacity: 0.7 },
  listContent: { paddingHorizontal: 20, paddingBottom: 4 },
  card: {
    width: CARD_WIDTH,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: t.colors.cardBorder,
    backgroundColor: t.colors.surface,
    overflow: 'hidden',
  },
  cardPressable: { flexDirection: 'row', gap: 12, padding: 10 },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: t.colors.surfaceMuted,
  },
  thumbFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.lavender,
  },
  info: { flex: 1, gap: 4, paddingRight: 36 },
  name: { fontFamily: t.fonts.bold, fontSize: 15, lineHeight: 19, color: t.colors.textHeading },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  meta: { flex: 1, fontFamily: t.fonts.body, fontSize: 12, color: t.colors.slate },
  price: { fontFamily: t.fonts.bold, fontSize: 15, color: t.colors.indigo },
  period: { fontFamily: t.fonts.body, fontSize: 12, color: t.colors.slate },
  tags: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  verified: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: t.colors.verifiedBg,
  },
  verifiedText: { fontFamily: t.fonts.bold, fontSize: 11, color: t.colors.successText },
  gender: { fontFamily: t.fonts.medium, fontSize: 12, color: t.colors.indigo },
  save: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: t.target,
    height: t.target,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveDisabled: { opacity: 0.55 },
  savePressed: { opacity: 0.7 },
  skeletonRow: { flexDirection: 'row', gap: 12, paddingHorizontal: 20 },
  skeletonCard: {
    width: CARD_WIDTH,
    height: THUMB + 20,
    borderRadius: 18,
    backgroundColor: t.colors.surfaceMuted,
  },
  notice: {
    marginHorizontal: 20,
    gap: 6,
    padding: 16,
    borderRadius: 16,
    backgroundColor: t.colors.surfaceMuted,
  },
  noticeTitle: { fontFamily: t.fonts.bold, fontSize: 15, color: t.colors.textHeading },
  noticeText: { fontFamily: t.fonts.body, fontSize: 13, color: t.colors.slate },
});
