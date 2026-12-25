import { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import {
  BedDouble,
  BedSingle,
  BookOpen,
  Camera,
  Car,
  Flame,
  Heart,
  Home,
  Shirt,
  Tag,
  Utensils,
  Wifi,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import {
  formatDistance,
  formatGenderLabel,
  formatSharingLabel,
  type PublicPropertySearchItem,
} from '../../../discovery-search';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { tokens as t } from '../theme';
import {
  publicAreaLabel,
  publicImageUri,
  type PublicPropertyCardProps,
} from './public-property-card';
import { StayTags } from './stay-tags';

/** Icon keys of the amenity catalog. */
const AMENITY_ICONS: Record<string, LucideIcon> = {
  'book-open': BookOpen,
  camera: Camera,
  car: Car,
  flame: Flame,
  shirt: Shirt,
  utensils: Utensils,
  wifi: Wifi,
  zap: Zap,
};

export type HomeStayCardActions = Pick<
  PublicPropertyCardProps,
  'onPress' | 'onSaveAttempt' | 'saved' | 'savePending' | 'saveDisabled' | 'showSave'
>;

export interface HomeStayCardProps extends HomeStayCardActions {
  item: PublicPropertySearchItem;
  width: number;
  /**
   * `wide` is the featured carousel card, `grid` one of two columns, and `shelf` a card in a row
   * whose cards are all as tall as the tallest: its price and amenities sit at the bottom edge.
   */
  variant: 'wide' | 'grid' | 'shelf';
}

/** Compact Home card. It shows only what the search API returned for this listing. */
export function HomeStayCard({
  item,
  width,
  variant,
  onPress,
  onSaveAttempt,
  saved = false,
  savePending = false,
  saveDisabled = false,
  showSave = true,
}: HomeStayCardProps) {
  const reduced = useReducedMotion();
  const { fontScale } = useWindowDimensions();
  const [failed, setFailed] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [savePressed, setSavePressed] = useState(false);
  const wide = variant === 'wide';
  const shelf = variant === 'shelf';
  const uri = publicImageUri(item.cover_image?.url, width * 2);
  const area = publicAreaLabel(item);
  const distance = formatDistance(item);
  const gender = formatGenderLabel(item.gender_policy);
  const full = item.total_available_beds === 0;
  const rent = item.starting_monthly_rent;
  const [sharing] = item.sharing_types;
  const facts = [
    ...(sharing && item.sharing_types.length === 1
      ? [
          {
            key: 'sharing',
            label: formatSharingLabel(sharing),
            icon: sharing === 'single' ? BedSingle : BedDouble,
          },
        ]
      : []),
    ...item.amenities.map((amenity) => ({
      key: amenity.id,
      label: amenity.name,
      icon: AMENITY_ICONS[amenity.icon ?? ''] ?? Tag,
    })),
  ].slice(0, variant === 'grid' ? 2 : 3);
  const summary = [
    item.name,
    area,
    item.verification_status === 'verified' ? 'Verified' : null,
    gender ? `${gender} stay` : null,
    rent !== null ? `From ${rent} rupees per month` : 'Rent on request',
    full ? 'Currently full' : null,
    distance,
    ...facts.map(({ label }) => label),
  ]
    .filter(Boolean)
    .join('. ');

  const price = (
    <View style={styles.priceRow}>
      {rent !== null && item.sharing_types.length > 1 && <Text style={styles.from}>From</Text>}
      <Text style={styles.price}>
        {rent === null ? 'Rent on request' : `₹${rent.toLocaleString('en-IN')}/mo`}
      </Text>
    </View>
  );

  return (
    <View style={[styles.card, shelf ? styles.shelfCard : null, { width }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={summary}
        accessibilityHint="Opens the property details page"
        onPress={() => onPress?.(item)}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={[styles.body, shelf ? styles.shelfBody : null, pressed ? { opacity: 0.85 } : null]}
      >
        <View
          style={[
            styles.photo,
            { aspectRatio: PHOTO_RATIO[variant] },
            shelf ? { backgroundColor: PORCELAIN } : null,
          ]}
        >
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
            <View
              style={[
                styles.noPhoto,
                shelf && fontScale < 1.3 ? styles.shelfNoPhoto : null,
                shelf && fontScale >= 1.3 ? { paddingBottom: 8 } : null,
              ]}
            >
              <Home size={24} color={t.colors.violet} accessible={false} />
              <Text style={styles.noPhotoText} {...(shelf ? { maxFontSizeMultiplier: 1.6 } : {})}>
                No photo yet
              </Text>
            </View>
          )}
          <View style={[styles.tags, shelf ? styles.shelfTags : null]} pointerEvents="none">
            <StayTags item={item} />
          </View>
        </View>
        <View style={[styles.text, shelf ? styles.shelfText : null]}>
          <View style={wide ? styles.titleRow : null}>
            <Text
              style={[styles.name, wide ? { flex: 1 } : null, shelf ? styles.shelfName : null]}
              numberOfLines={variant === 'grid' ? 2 : 1}
            >
              {item.name}
            </Text>
            {wide && price}
          </View>
          <Text style={styles.area} numberOfLines={1}>
            {area}
          </Text>
          {distance && <Text style={styles.area}>{distance}</Text>}
          {shelf && (
            <View style={styles.shelfFoot}>
              {price}
              {(full || facts.length > 0) && (
                <Text style={styles.area}>
                  {full && <Text style={styles.full}>Currently full</Text>}
                  {full && facts.length > 0 && ' · '}
                  {facts.map(({ label }) => label).join(' · ')}
                </Text>
              )}
            </View>
          )}
          {variant === 'grid' && price}
          {!shelf && full && <Text style={styles.full}>Currently full</Text>}
          {!shelf && facts.length > 0 && (
            <View style={styles.facts}>
              {facts.map(({ key, label, icon: Icon }) => (
                <View key={key} style={styles.fact}>
                  <Icon size={13} color={t.colors.slate} accessible={false} />
                  <Text style={styles.factText}>{label}</Text>
                </View>
              ))}
            </View>
          )}
        </View>
      </Pressable>

      {/* Sibling of the card button, so the save action never nests inside another gesture. */}
      {showSave && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={saved ? `Remove ${item.name} from saved` : `Save ${item.name}`}
          accessibilityState={{ selected: saved, busy: savePending, disabled: saveDisabled }}
          disabled={saveDisabled}
          onPress={() => onSaveAttempt?.(item)}
          onPressIn={() => setSavePressed(true)}
          onPressOut={() => setSavePressed(false)}
          style={[styles.save, saveDisabled || savePressed ? { opacity: 0.6 } : null]}
        >
          <View style={styles.saveCircle}>
            <Heart
              size={17}
              color={saved ? t.colors.violet : t.colors.navy}
              fill={saved ? t.colors.violet : 'transparent'}
              accessible={false}
            />
          </View>
        </Pressable>
      )}
    </View>
  );
}

/** A `shelf` card without its listing: the same lines of text, so that it is equally tall. */
export function HomeStayCardSkeleton({ width }: { width: number }) {
  const line = (style: object, length: number) => (
    <View style={{ justifyContent: 'center' }}>
      <Text style={style}> </Text>
      <View style={[styles.bar, { width: `${length}%` }]} />
    </View>
  );
  return (
    <View style={[styles.card, styles.shelfCard, { width }]} testID="stay-skeleton">
      <View style={[styles.body, styles.shelfBody]}>
        <View
          style={[styles.photo, { aspectRatio: PHOTO_RATIO.shelf, backgroundColor: PORCELAIN }]}
        />
        <View style={[styles.text, styles.shelfText]}>
          {line([styles.name, styles.shelfName], 70)}
          {line(styles.area, 50)}
          <View style={styles.shelfFoot}>
            {line(styles.price, 45)}
            {line(styles.area, 60)}
          </View>
        </View>
      </View>
    </View>
  );
}

const PHOTO_RATIO = { wide: 2.1, grid: 1, shelf: 1.45 } as const;
const PORCELAIN = '#f3f1fa';

const styles = StyleSheet.create({
  shelfCard: { borderRadius: 20, borderColor: '#e8e5f3', shadowOpacity: 0.05, shadowRadius: 10 },
  shelfBody: { borderRadius: 19 },
  shelfNoPhoto: { justifyContent: 'center', paddingTop: 30, paddingBottom: 0 },
  // Clear of the save button, which takes the top-right 48 dp.
  shelfTags: { left: 10, right: 54 },
  shelfText: { flexGrow: 1, padding: 14 },
  shelfName: { fontSize: 16, lineHeight: 22 },
  shelfFoot: { marginTop: 'auto', paddingTop: 7, gap: 2 },
  bar: {
    position: 'absolute',
    height: 10,
    borderRadius: 5,
    backgroundColor: '#ebe8f5',
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 2,
  },
  body: { flexGrow: 1, overflow: 'hidden', borderRadius: 17 },
  photo: { width: '100%', backgroundColor: '#f1eff7' },
  noPhoto: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 6, paddingBottom: 18 },
  noPhotoText: { fontFamily: t.fonts.medium, fontSize: 12, color: t.colors.slate },
  tags: {
    position: 'absolute',
    top: 10,
    left: 8,
    right: 46,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  text: { padding: 12, gap: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { fontFamily: t.fonts.bold, fontSize: 15, lineHeight: 20, color: t.colors.navy },
  area: { fontFamily: t.fonts.body, fontSize: 12, lineHeight: 17, color: '#475569' },
  priceRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 4 },
  price: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    lineHeight: 23,
    color: t.colors.navy,
    fontVariant: ['tabular-nums'],
  },
  from: { fontFamily: t.fonts.body, fontSize: 12, color: t.colors.slate },
  full: { fontFamily: t.fonts.medium, fontSize: 12, lineHeight: 17, color: t.colors.warningText },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 3, marginTop: 2 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  factText: { fontFamily: t.fonts.body, fontSize: 12, lineHeight: 17, color: '#475569' },
  save: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: t.target,
    height: t.target,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveCircle: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.95)',
  },
});
