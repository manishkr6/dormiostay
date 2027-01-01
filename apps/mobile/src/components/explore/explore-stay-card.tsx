import { memo, useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { Image } from 'expo-image';
import {
  BedDouble,
  BedSingle,
  BookOpen,
  Car,
  Cctv,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Droplets,
  Flame,
  Heart,
  Home,
  LampDesk,
  MapPin,
  ShieldCheck,
  Tag,
  Utensils,
  WashingMachine,
  Wifi,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import {
  describeAvailability,
  formatDistance,
  formatGenderLabel,
  formatSharingLabel,
  type PublicPropertySearchItem,
} from '../../../../discovery-search';
import { useReducedMotion } from '../../hooks/use-reduced-motion';
import { tokens as t } from '../../theme';
import { type HomeStayCardActions } from '../home-stay-card';
import { publicAreaLabel, publicImageUri } from '../public-property-card';
import { StayTags } from '../stay-tags';
import { StyledPressable } from '../styled-pressable';
import { tenantCard } from '../tenant-ui';

const PHOTO_RATIO = 16 / 9.5;
const BODY_PADDING_X = 14;
const CHIP_GAP = 6;
const MORE_PILL_RESERVE = 40;
const MAX_DOTS = 7;

interface AmenityVisual {
  icon: LucideIcon;
  bg: string;
  iconColor: string;
  textColor: string;
}

/** Semantic icon + matching tint so students can scan safety, comfort, and food at a glance. */
export function exploreAmenityVisual(name: string, icon: string | null): AmenityVisual {
  const key = `${name} ${icon ?? ''}`.toLowerCase();
  if (/cctv|camera/.test(key)) {
    return { icon: Cctv, bg: '#dbeafe', iconColor: '#1d4ed8', textColor: '#1e3a8a' };
  }
  if (/geyser|hot\s*water|heater|flame/.test(key)) {
    return { icon: Flame, bg: '#ffedd5', iconColor: '#ea580c', textColor: '#9a3412' };
  }
  if (/wi-?fi|internet|broadband/.test(key)) {
    return { icon: Wifi, bg: '#e0f2fe', iconColor: '#0284c7', textColor: '#075985' };
  }
  if (/meal|food|tiffin|mess|dining|utensil|kitchen/.test(key)) {
    return { icon: Utensils, bg: '#dcfce7', iconColor: '#15803d', textColor: '#166534' };
  }
  if (/laundry|washing|shirt/.test(key)) {
    return { icon: WashingMachine, bg: '#ccfbf1', iconColor: '#0f766e', textColor: '#115e59' };
  }
  if (/parking|bike|car|garage/.test(key)) {
    return { icon: Car, bg: '#e2e8f0', iconColor: '#334155', textColor: '#1e293b' };
  }
  if (/study|desk|lamp/.test(key)) {
    return { icon: LampDesk, bg: '#ede9fe', iconColor: '#6d28d9', textColor: '#4c1d95' };
  }
  if (/book|reading|library/.test(key)) {
    return { icon: BookOpen, bg: '#ede9fe', iconColor: '#6d28d9', textColor: '#4c1d95' };
  }
  if (/power|backup|inverter|electric|zap/.test(key)) {
    return { icon: Zap, bg: '#fef3c7', iconColor: '#d97706', textColor: '#92400e' };
  }
  if (/\bro\b|water|purifier|filter|drink/.test(key)) {
    return { icon: Droplets, bg: '#cffafe', iconColor: '#0891b2', textColor: '#155e75' };
  }
  if (/guard|security|biometric|warden|gate/.test(key)) {
    return { icon: ShieldCheck, bg: '#e0e7ff', iconColor: '#4338ca', textColor: '#312e81' };
  }
  return { icon: Tag, bg: t.colors.pastelPurple, iconColor: t.colors.violet, textColor: '#312e81' };
}

/** Deterministic single-line chip fitting so `+N` always sits on the same row without wrapping. */
function fitChipsOneLine<T>(
  items: readonly T[],
  getLabel: (item: T) => string,
  availableWidth: number,
  fontScale: number,
  baseChipWidth: number,
  charWidth: number,
): { shown: T[]; hiddenCount: number } {
  if (items.length === 0) return { shown: [], hiddenCount: 0 };
  const scale = Math.max(1, fontScale);
  const estimateWidth = (label: string) =>
    Math.ceil((baseChipWidth + label.length * charWidth) * scale);

  const shown: T[] = [];
  let used = 0;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    const chipWidth = estimateWidth(getLabel(item));
    const hasMoreAfter = i < items.length - 1;
    const needed =
      (shown.length > 0 ? CHIP_GAP : 0) +
      chipWidth +
      (hasMoreAfter ? CHIP_GAP + MORE_PILL_RESERVE * scale : 0);

    if (shown.length > 0 && used + needed > availableWidth) {
      break;
    }
    shown.push(item);
    used += (shown.length > 1 ? CHIP_GAP : 0) + chipWidth;
  }

  return { shown, hiddenCount: items.length - shown.length };
}

export interface ExploreStayCardProps extends HomeStayCardActions {
  item: PublicPropertySearchItem;
  width: number;
}

/** Full-width single-column card for Explore: sliding photos, single-line title, bed types & colored amenities. */
function ExploreStayCardComponent({
  item,
  width,
  onPress,
  onSaveAttempt,
  saved = false,
  savePending = false,
  saveDisabled = false,
  showSave = true,
}: ExploreStayCardProps) {
  const reducedMotion = useReducedMotion();
  const { fontScale } = useWindowDimensions();
  const [failedUris, setFailedUris] = useState<ReadonlySet<string>>(() => new Set());
  const [activeSlide, setActiveSlide] = useState(0);

  const photos = useMemo(() => {
    const raw =
      item.images && item.images.length > 0
        ? item.images
        : item.cover_image
          ? [item.cover_image]
          : [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const img of raw) {
      const uri = publicImageUri(img.url, width * 2);
      if (uri && !seen.has(uri)) {
        seen.add(uri);
        list.push(uri);
      }
    }
    return list;
  }, [item.cover_image, item.images, width]);

  const innerPhotoWidth = Math.max(1, width - 2);
  const photoHeight = Math.round(innerPhotoWidth / PHOTO_RATIO);

  const area = publicAreaLabel(item);
  const distance = formatDistance(item);
  const gender = formatGenderLabel(item.gender_policy);
  const verified = item.verification_status === 'verified';
  const rent = item.starting_monthly_rent;
  const startingPrice = rent !== null && item.sharing_types.length > 1;
  const availability = describeAvailability(item, false);

  const availableRowWidth = Math.max(120, width - BODY_PADDING_X * 2 - 2);
  const { shown: shownAmenities, hiddenCount } = fitChipsOneLine(
    item.amenities,
    (a) => a.name,
    availableRowWidth,
    fontScale,
    34,
    6.8,
  );

  const priceBySharing = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of item.sharing_prices ?? []) {
      map.set(entry.sharing_type, entry.monthly_rent);
    }
    return map;
  }, [item.sharing_prices]);

  const bedEntries = useMemo(
    () =>
      item.sharing_types.map((type) => {
        const typeRent = priceBySharing.get(type);
        const name = formatSharingLabel(type);
        return {
          type,
          name,
          priceText: typeRent !== undefined ? `₹${typeRent.toLocaleString('en-IN')}` : null,
          label: typeRent !== undefined ? `${name} · ₹${typeRent.toLocaleString('en-IN')}` : name,
        };
      }),
    [item.sharing_types, priceBySharing],
  );

  const { shown: shownBeds, hiddenCount: hiddenBedsCount } = fitChipsOneLine(
    bedEntries,
    (b) => (b.priceText && b.priceText.length > b.name.length ? b.priceText : b.name),
    availableRowWidth,
    fontScale,
    38,
    7.0,
  );

  const bedsColor =
    availability?.tone === 'success'
      ? t.colors.successText
      : availability
        ? t.colors.warningText
        : t.colors.slate;

  const summary = [
    item.name,
    area,
    verified ? 'Verified' : null,
    gender ? `${gender} stay` : null,
    rent !== null ? `From ${rent} rupees per month` : 'Rent on request',
    availability?.label ?? null,
    distance,
    ...item.amenities.map((a) => a.name),
    ...bedEntries.map((b) => b.label),
  ]
    .filter(Boolean)
    .join('. ');

  const handlePhotoScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = event.nativeEvent.contentOffset.x;
    const index = Math.max(0, Math.min(photos.length - 1, Math.round(x / innerPhotoWidth)));
    if (index !== activeSlide) setActiveSlide(index);
  };

  const dotCount = Math.min(photos.length, MAX_DOTS);
  const activeDotIndex =
    photos.length > MAX_DOTS
      ? Math.round((activeSlide / Math.max(1, photos.length - 1)) * (dotCount - 1))
      : activeSlide;

  return (
    <View testID="explore-stay-card" style={[styles.card, { width }]}>
      {/* Photo carousel sits beside the text pressable so horizontal swipes work smoothly. */}
      <View style={[styles.photoFrame, { height: photoHeight }]}>
        {photos.length > 1 ? (
          <ScrollView
            testID="explore-photo-carousel"
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            decelerationRate="fast"
            scrollEventThrottle={16}
            onScroll={handlePhotoScroll}
            onMomentumScrollEnd={handlePhotoScroll}
            style={StyleSheet.absoluteFill}
          >
            {photos.map((uri) => (
              <StyledPressable
                key={uri}
                accessibilityRole="button"
                accessibilityLabel={`Open photo for ${item.name}`}
                onPress={() => onPress?.(item)}
                style={{ width: innerPhotoWidth, height: photoHeight }}
                pressedStyle={styles.photoPressed}
              >
                {!failedUris.has(uri) ? (
                  <Image
                    source={{ uri }}
                    recyclingKey={`${item.id}:${uri}`}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    transition={reducedMotion ? 0 : 150}
                    accessible={false}
                    onError={() =>
                      setFailedUris((prev) => {
                        const next = new Set(prev);
                        next.add(uri);
                        return next;
                      })
                    }
                  />
                ) : (
                  <View style={styles.noPhoto}>
                    <Home size={28} color={t.colors.violet} accessible={false} />
                    <Text style={styles.noPhotoText}>No photo yet</Text>
                  </View>
                )}
              </StyledPressable>
            ))}
          </ScrollView>
        ) : photos.length === 1 && !failedUris.has(photos[0]!) ? (
          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel={`Open photo for ${item.name}`}
            onPress={() => onPress?.(item)}
            style={StyleSheet.absoluteFill}
            pressedStyle={styles.photoPressed}
          >
            <Image
              source={{ uri: photos[0]! }}
              recyclingKey={item.id}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={reducedMotion ? 0 : 150}
              accessible={false}
              onError={() =>
                setFailedUris((prev) => {
                  const next = new Set(prev);
                  next.add(photos[0]!);
                  return next;
                })
              }
            />
          </StyledPressable>
        ) : (
          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel={`Open ${item.name}`}
            onPress={() => onPress?.(item)}
            style={styles.noPhoto}
            pressedStyle={styles.photoPressed}
          >
            <Home size={28} color={t.colors.violet} accessible={false} />
            <Text style={styles.noPhotoText}>No photo yet</Text>
          </StyledPressable>
        )}

        <View style={styles.badges} pointerEvents="none">
          <StayTags item={item} />
        </View>

        {distance ? (
          <View style={styles.distancePill} pointerEvents="none">
            <MapPin size={12} color={t.colors.surface} accessible={false} />
            <Text style={styles.distanceText}>{distance}</Text>
          </View>
        ) : null}

        {photos.length > 1 ? (
          <View testID="explore-photo-dots" style={styles.dotsWrap} pointerEvents="none">
            <View style={styles.dotsPill}>
              {Array.from({ length: dotCount }, (_, idx) => (
                <View key={idx} style={[styles.dot, idx === activeDotIndex && styles.dotActive]} />
              ))}
            </View>
          </View>
        ) : null}
      </View>

      {/* Main card details button — preserves exact accessibility role & summary label. */}
      <StyledPressable
        accessibilityRole="button"
        accessibilityLabel={summary}
        accessibilityHint="Opens the property details page"
        onPress={() => onPress?.(item)}
        style={styles.body}
        pressedStyle={styles.mainPressed}
      >
        {/* Single-line PG title with ellipsis when space runs out */}
        <Text
          testID="explore-stay-title"
          style={styles.title}
          numberOfLines={1}
          ellipsizeMode="tail"
        >
          {item.name}
        </Text>

        <View style={styles.location}>
          <MapPin size={13} color={t.colors.violet} accessible={false} />
          <Text
            style={styles.locationText}
            numberOfLines={fontScale >= 1.5 ? 2 : 1}
            ellipsizeMode="tail"
          >
            {area}
          </Text>
        </View>

        {/* Guaranteed single-line colored amenities row with +N on the same line */}
        {shownAmenities.length > 0 ? (
          <View testID="explore-amenities-row" style={styles.amenities}>
            {shownAmenities.map((amenity, idx) => {
              const visual = exploreAmenityVisual(amenity.name, amenity.icon);
              const Icon = visual.icon;
              return (
                <View
                  key={amenity.id}
                  testID="explore-amenity-chip"
                  style={[
                    styles.amenityChip,
                    { backgroundColor: visual.bg },
                    idx === 0 && hiddenCount > 0 ? styles.amenityShrink : null,
                  ]}
                >
                  <Icon size={12.5} color={visual.iconColor} accessible={false} />
                  <Text
                    style={[styles.amenityText, { color: visual.textColor }]}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    {amenity.name}
                  </Text>
                </View>
              );
            })}
            {hiddenCount > 0 ? (
              <View testID="explore-amenity-more" style={[styles.amenityChip, styles.amenityMore]}>
                <Text style={styles.amenityMoreText}>{`+${hiddenCount}`}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Dedicated single-line room / bed type row: name on top, price below, +N overflow */}
        {shownBeds.length > 0 ? (
          <View testID="explore-bed-types" style={styles.bedRow}>
            {shownBeds.map((entry, idx) => {
              const BedIcon = entry.type === 'single' ? BedSingle : BedDouble;
              return (
                <View
                  key={entry.type}
                  testID="explore-bed-chip"
                  style={[
                    styles.bedChip,
                    idx === 0 && hiddenBedsCount > 0 ? styles.amenityShrink : null,
                  ]}
                >
                  <View style={styles.bedTopLine}>
                    <BedIcon size={12.5} color={t.colors.violetPressed} accessible={false} />
                    <Text style={styles.bedText} numberOfLines={1} ellipsizeMode="tail">
                      {entry.name}
                    </Text>
                  </View>
                  {entry.priceText ? (
                    <Text style={styles.bedPrice} numberOfLines={1}>
                      {entry.priceText}
                      <Text style={styles.bedPriceUnit}>/mo</Text>
                    </Text>
                  ) : null}
                </View>
              );
            })}
            {hiddenBedsCount > 0 ? (
              <View testID="explore-bed-more" style={[styles.bedMorePill, styles.amenityMore]}>
                <Text style={styles.amenityMoreText}>{`+${hiddenBedsCount}`}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={styles.divider} />

        <View style={styles.footer}>
          <View style={styles.priceWrap}>
            {rent !== null ? (
              <Text style={styles.price}>
                {startingPrice ? <Text style={styles.priceNote}>From </Text> : null}
                {`₹${rent.toLocaleString('en-IN')}`}
                <Text style={styles.priceNote}>/mo</Text>
              </Text>
            ) : (
              <Text style={styles.priceOnRequest}>Rent on request</Text>
            )}
          </View>

          {availability ? (
            <View
              style={[
                styles.statusPill,
                availability.tone === 'success' ? styles.statusSuccess : styles.statusWarning,
              ]}
            >
              {availability.tone === 'success' ? (
                <CheckCircle2 size={12.5} color={bedsColor} accessible={false} />
              ) : (
                <CircleAlert size={12.5} color={bedsColor} accessible={false} />
              )}
              <Text style={[styles.statusText, { color: bedsColor }]}>{availability.label}</Text>
            </View>
          ) : (
            <View style={styles.viewCue}>
              <Text style={styles.viewCueText}>View stay</Text>
              <ChevronRight size={14} color={t.colors.violetPressed} accessible={false} />
            </View>
          )}
        </View>
      </StyledPressable>

      {/* Sibling of photo carousel and details button so save taps never collide. */}
      {showSave ? (
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel={saved ? `Remove ${item.name} from saved` : `Save ${item.name}`}
          accessibilityState={{ selected: saved, busy: savePending, disabled: saveDisabled }}
          disabled={saveDisabled}
          onPress={() => onSaveAttempt?.(item)}
          style={[styles.saveTarget, saveDisabled && styles.disabled]}
          pressedStyle={styles.savePressed}
        >
          <View style={[styles.saveCircle, saved && styles.saveCircleActive]}>
            <Heart
              size={18}
              color={saved ? t.colors.surface : t.colors.navy}
              fill={saved ? t.colors.surface : 'transparent'}
              accessible={false}
            />
          </View>
        </StyledPressable>
      ) : null}
    </View>
  );
}

export const ExploreStayCard = memo(ExploreStayCardComponent);

const styles = StyleSheet.create({
  card: {
    ...tenantCard,
    borderRadius: 20,
    borderColor: '#e5e4ee',
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 3,
  },
  photoFrame: {
    width: '100%',
    overflow: 'hidden',
    borderTopLeftRadius: 19,
    borderTopRightRadius: 19,
    backgroundColor: t.colors.pastelPurple,
  },
  photoPressed: {
    opacity: 0.92,
  },
  mainPressed: {
    opacity: 0.86,
  },
  disabled: {
    opacity: 0.55,
  },
  noPhoto: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  noPhotoText: {
    fontFamily: t.fonts.medium,
    fontSize: 13,
    color: t.colors.navy,
  },
  badges: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 56,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  distancePill: {
    position: 'absolute',
    left: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: t.radius.full,
    backgroundColor: 'rgba(30, 27, 75, 0.8)',
  },
  distanceText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    lineHeight: 15,
    color: t.colors.surface,
  },
  dotsWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 10,
    alignItems: 'center',
  },
  dotsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: t.radius.full,
    backgroundColor: 'rgba(15, 23, 42, 0.42)',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.55)',
  },
  dotActive: {
    width: 15,
    backgroundColor: t.colors.surface,
  },
  body: {
    borderBottomLeftRadius: 19,
    borderBottomRightRadius: 19,
    backgroundColor: t.colors.surface,
    paddingHorizontal: BODY_PADDING_X,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 7,
  },
  title: {
    fontFamily: t.fonts.bold,
    fontSize: 17,
    lineHeight: 22,
    color: t.colors.navy,
    letterSpacing: -0.2,
  },
  location: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  locationText: {
    flexShrink: 1,
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.slate,
  },
  bedRow: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'stretch',
    gap: 7,
    overflow: 'hidden',
  },
  bedChip: {
    minWidth: 78,
    alignItems: 'flex-start',
    justifyContent: 'center',
    gap: 1.5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#e2dbfb',
    backgroundColor: '#f5f3ff',
    flexShrink: 0,
  },
  bedTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  bedText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    lineHeight: 14,
    color: '#4c1d95',
    flexShrink: 1,
  },
  bedPrice: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    lineHeight: 16,
    color: t.colors.navy,
    fontVariant: ['tabular-nums'],
  },
  bedPriceUnit: {
    fontFamily: t.fonts.body,
    fontSize: 10.5,
    color: t.colors.slate,
  },
  bedMorePill: {
    alignSelf: 'center',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: t.radius.full,
    flexShrink: 0,
  },
  amenities: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    gap: CHIP_GAP,
    overflow: 'hidden',
  },
  amenityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: t.radius.full,
    flexShrink: 0,
  },
  amenityShrink: {
    flexShrink: 1,
  },
  amenityText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    lineHeight: 15,
  },
  amenityMore: {
    backgroundColor: '#f1f5f9',
  },
  amenityMoreText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    lineHeight: 15,
    color: t.colors.navy,
  },
  divider: {
    height: 1,
    marginTop: 2,
    backgroundColor: '#ecebf2',
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 2,
  },
  priceWrap: {
    flexShrink: 1,
  },
  price: {
    fontFamily: t.fonts.bold,
    fontSize: 18,
    lineHeight: 23,
    color: t.colors.navy,
    fontVariant: ['tabular-nums'],
  },
  priceOnRequest: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.navy,
  },
  priceNote: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    color: t.colors.slate,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: t.radius.full,
    borderWidth: 1,
  },
  statusSuccess: {
    borderColor: '#bbf7d0',
    backgroundColor: t.colors.verifiedBg,
  },
  statusWarning: {
    borderColor: '#fde68a',
    backgroundColor: t.colors.warningBg,
  },
  statusText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 16,
  },
  viewCue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.lavender,
  },
  viewCueText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    lineHeight: 16,
    color: t.colors.violetPressed,
  },
  saveTarget: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: t.target,
    height: t.target,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savePressed: {
    opacity: 0.72,
  },
  saveCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.96)',
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 5,
    elevation: 3,
  },
  saveCircleActive: {
    backgroundColor: t.colors.violet,
  },
});
