import { memo, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import {
  Cctv,
  CheckCircle2,
  CircleAlert,
  Heart,
  Home,
  LampDesk,
  MapPin,
  WashingMachine,
  Wifi,
  type LucideIcon,
} from 'lucide-react-native';
import {
  describeAvailability,
  formatDistance,
  formatGenderLabel,
  formatUpdatedAgo,
  type PublicPropertySearchItem,
} from '../../../../discovery-search';
import { useReducedMotion } from '../../hooks/use-reduced-motion';
import { tokens as t } from '../../theme';
import { amenityIcon } from '../property-detail/property-detail-sections';
import { publicAreaLabel, publicImageUri } from '../public-property-card';
import { StayTags } from '../stay-tags';
import { StyledPressable } from '../styled-pressable';
import { tenantCard } from '../tenant-ui';

const MAX_AMENITIES = 3;
/** From this text size on, no line is cut short. */
const LARGE_FONT_SCALE = 1.6;

/** The property page's icons, with closer matches for what a shortlist is compared on. */
export function savedAmenityIcon(name: string, icon: string | null): LucideIcon {
  const key = name.toLowerCase();
  if (/cctv|camera/.test(key)) return Cctv;
  if (/laundry|washing/.test(key)) return WashingMachine;
  if (/wi-?fi/.test(key)) return Wifi;
  if (/study|desk/.test(key)) return LampDesk;
  return amenityIcon(name, icon);
}

export interface SavedStayCardProps {
  item: PublicPropertySearchItem;
  saved: boolean;
  savePending: boolean;
  saveDisabled: boolean;
  onPress: (item: PublicPropertySearchItem) => void;
  onToggleSave: (item: PublicPropertySearchItem) => void;
}

/** One shortlisted stay on the Tenant Saved screen: a wide photo, then what to compare. */
function SavedStayCardComponent({
  item,
  saved,
  savePending,
  saveDisabled,
  onPress,
  onToggleSave,
}: SavedStayCardProps) {
  const reducedMotion = useReducedMotion();
  const { width, fontScale } = useWindowDimensions();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const large = fontScale >= LARGE_FONT_SCALE;
  const uri = publicImageUri(item.cover_image?.url, width * 2);
  const area = publicAreaLabel(item);
  const gender = formatGenderLabel(item.gender_policy);
  const verified = item.verification_status === 'verified';
  const availability = describeAvailability(item, false);
  const rent = item.starting_monthly_rent;
  // The rent is the lowest of all rooms, so it is only a starting price when there are several kinds.
  const startingPrice = rent !== null && item.sharing_types.length > 1;
  const names = item.amenities.map((amenity) => amenity.name);
  const shown = item.amenities.slice(0, MAX_AMENITIES);
  const hidden = names.length - shown.length;

  const updated = formatUpdatedAgo(item.last_availability_update_at ?? item.updated_at);
  const bedsColor =
    availability?.tone === 'success'
      ? t.colors.successText
      : availability
        ? t.colors.warningText
        : t.colors.charcoal;

  const summary = [
    item.name,
    area,
    verified ? 'Verified' : null,
    gender ? `${gender} stay` : null,
    rent !== null ? `From ${rent} rupees per month` : 'Rent on request',
    availability?.label ?? 'Beds not listed',
    formatDistance(item),
    names.length > 0 ? `Amenities: ${names.join(', ')}` : null,
    updated,
  ]
    .filter(Boolean)
    .join('. ');

  return (
    <View testID="saved-stay-card" style={styles.card}>
      <StyledPressable
        accessibilityRole="button"
        accessibilityLabel={summary}
        accessibilityHint="Opens the property details page"
        onPress={() => onPress(item)}
        style={styles.main}
        pressedStyle={styles.pressed}
      >
        <View testID="saved-stay-frame" style={styles.photo}>
          {uri && failedUri !== uri ? (
            <Image
              testID="saved-stay-photo"
              source={{ uri }}
              recyclingKey={item.id}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={reducedMotion ? 0 : 150}
              accessible={false}
              onError={() => setFailedUri(uri)}
            />
          ) : (
            <>
              <Home size={28} color={t.colors.violet} accessible={false} />
              <Text style={styles.photoText}>Photo not available</Text>
            </>
          )}
          <View testID="saved-stay-badges" style={styles.badges}>
            <StayTags item={item} />
          </View>
        </View>

        <View testID="saved-stay-body" style={styles.body}>
          <Text style={styles.title} numberOfLines={large ? undefined : 2}>
            {item.name}
          </Text>
          <View style={styles.location}>
            <MapPin size={13} color={t.colors.violet} accessible={false} />
            <Text style={styles.locationText} numberOfLines={large ? undefined : 1}>
              {area}
            </Text>
          </View>

          {shown.length > 0 ? (
            <View style={styles.amenities}>
              {shown.map((amenity) => {
                const Icon = savedAmenityIcon(amenity.name, amenity.icon);
                return (
                  <View key={amenity.id} testID="saved-amenity" style={styles.amenity}>
                    <Icon size={12} color={t.colors.violet} accessible={false} />
                    <Text style={styles.amenityText}>{amenity.name}</Text>
                  </View>
                );
              })}
              {hidden > 0 ? (
                <View testID="saved-amenity-more" style={[styles.amenity, styles.amenityMore]}>
                  <Text style={styles.amenityMoreText}>{`+${hidden} more`}</Text>
                </View>
              ) : null}
            </View>
          ) : null}

          <View style={styles.divider} />

          <View style={styles.footer}>
            <View style={styles.priceColumn}>
              {rent !== null ? (
                <Text style={styles.price}>
                  {startingPrice ? <Text style={styles.priceNote}>From </Text> : null}
                  {`₹${rent.toLocaleString('en-IN')}`}
                  <Text style={styles.priceNote}>/month</Text>
                </Text>
              ) : (
                <Text style={styles.price}>Rent on request</Text>
              )}
              <Text style={styles.updated}>{updated}</Text>
            </View>
            <View
              testID="saved-beds"
              style={[
                styles.beds,
                availability?.tone === 'success' && styles.bedsAvailable,
                availability?.tone === 'warning' && styles.bedsFull,
              ]}
            >
              {availability?.tone === 'success' ? (
                <CheckCircle2 size={13} color={bedsColor} accessible={false} />
              ) : (
                <CircleAlert size={13} color={bedsColor} accessible={false} />
              )}
              <Text style={[styles.bedsText, { color: bedsColor }]}>
                {availability?.label ?? 'Beds not listed'}
              </Text>
            </View>
          </View>
        </View>
      </StyledPressable>

      {/* Beside the card button, not inside it, so that neither takes the other's taps. */}
      <StyledPressable
        accessibilityRole="button"
        accessibilityLabel={saved ? `Remove ${item.name} from saved` : `Save ${item.name}`}
        accessibilityState={{ selected: saved, busy: savePending, disabled: saveDisabled }}
        disabled={saveDisabled}
        onPress={() => onToggleSave(item)}
        style={[styles.heartTarget, saveDisabled && styles.dimmed]}
        pressedStyle={styles.pressed}
      >
        <View testID="saved-heart" style={styles.heartCircle}>
          <Heart
            size={18}
            color={t.colors.violet}
            fill={saved ? t.colors.violet : 'transparent'}
            accessible={false}
          />
        </View>
      </StyledPressable>
    </View>
  );
}

export const SavedStayCard = memo(SavedStayCardComponent);

const styles = StyleSheet.create({
  card: { ...tenantCard, borderRadius: 20, borderColor: '#e5e4ee', elevation: 3 },
  main: { borderRadius: 19, backgroundColor: t.colors.surface },
  pressed: { opacity: 0.75 },
  dimmed: { opacity: 0.55 },
  // Clipped here and not on the card, which would cut off its shadow on iOS.
  photo: {
    width: '100%',
    aspectRatio: 16 / 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderTopLeftRadius: 19,
    borderTopRightRadius: 19,
    backgroundColor: t.colors.pastelPurple,
  },
  photoText: { fontFamily: t.fonts.medium, fontSize: 13, color: t.colors.navy },
  // Ends before the heart button.
  badges: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 60,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  body: { gap: 7, padding: 14 },
  title: { fontFamily: t.fonts.bold, fontSize: 17, lineHeight: 23, color: t.colors.navy },
  location: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  locationText: {
    flexShrink: 1,
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.slate,
  },
  amenities: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  amenity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.pastelPurple,
  },
  amenityText: {
    flexShrink: 1,
    fontFamily: t.fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.navy,
  },
  amenityMore: { backgroundColor: t.colors.cardBorder },
  amenityMoreText: {
    fontFamily: t.fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.charcoal,
  },
  divider: { height: 1, marginVertical: 3, backgroundColor: '#ecebf2' },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  priceColumn: { flexShrink: 1, gap: 1 },
  price: { fontFamily: t.fonts.bold, fontSize: 19, lineHeight: 25, color: t.colors.navy },
  priceNote: { fontFamily: t.fonts.body, fontSize: 13, color: t.colors.slate },
  updated: { fontFamily: t.fonts.body, fontSize: 12, lineHeight: 16, color: t.colors.slate },
  beds: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.cardBorder,
  },
  bedsAvailable: { borderColor: '#bbf7d0', backgroundColor: t.colors.verifiedBg },
  bedsFull: { borderColor: '#fde68a', backgroundColor: t.colors.warningBg },
  bedsText: { flexShrink: 1, fontFamily: t.fonts.bold, fontSize: 12, lineHeight: 16 },
  // The whole target is inside the card: Android ignores touches outside the parent.
  heartTarget: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: t.target,
    height: t.target,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heartCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: t.colors.surface,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.16,
    shadowRadius: 5,
    elevation: 3,
  },
});
