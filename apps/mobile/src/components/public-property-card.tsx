import { memo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Heart, Home, MapPin, Navigation } from 'lucide-react-native';
import {
  describeAvailability,
  formatDistance,
  formatGenderLabel,
  formatUpdatedAgo,
  type PublicPropertySearchItem,
} from '../../../discovery-search';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { tokens as t } from '../theme';
import { PriceDisplay } from './price-display';
import { TrustBadge } from './trust-badge';
import { Badge } from './ui';

const IMAGE_ASPECT = 4 / 3;

/**
 * Public HTTPS photos only. Cloudinary delivery URLs get a width-bounded, auto-format variant;
 * anything else (relative, http, data:) is treated as missing rather than loaded.
 */
export function publicImageUri(url: string | null | undefined, width: number): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const marker = '/image/upload/';
  if (parsed.hostname === 'res.cloudinary.com' && parsed.pathname.includes(marker)) {
    const bounded = Math.min(1600, Math.max(200, Math.round(width / 100) * 100));
    return url.replace(marker, `${marker}c_fill,w_${bounded},q_auto,f_auto/`);
  }
  return url;
}

export function publicAreaLabel(item: Pick<PublicPropertySearchItem, 'location'>): string {
  return item.location?.public_address_text || item.location?.location_name || 'Sikkim';
}

export interface PublicPropertyCardProps {
  item: PublicPropertySearchItem;
  hasActiveRoomFilters?: boolean;
  /** Rendered image width in dp, used to request an appropriately sized photo. */
  imageWidth?: number;
  saved?: boolean;
  savePending?: boolean;
  saveDisabled?: boolean;
  showSave?: boolean;
  onPress?: (item: PublicPropertySearchItem) => void;
  onSaveAttempt?: (item: PublicPropertySearchItem) => void;
}

function PublicPropertyCardComponent({
  item,
  hasActiveRoomFilters = false,
  imageWidth = 400,
  saved = false,
  savePending = false,
  saveDisabled = false,
  showSave = true,
  onPress,
  onSaveAttempt,
}: PublicPropertyCardProps) {
  const reducedMotion = useReducedMotion();
  const [imageFailed, setImageFailed] = useState(false);
  const [savePressed, setSavePressed] = useState(false);
  const uri = publicImageUri(item.cover_image?.url, imageWidth * 2);
  const area = publicAreaLabel(item);
  const gender = formatGenderLabel(item.gender_policy);
  const verified = item.verification_status === 'verified';
  const availability = describeAvailability(item, hasActiveRoomFilters);
  const distance = formatDistance(item);
  const freshness = formatUpdatedAgo(item.last_availability_update_at ?? item.updated_at);
  const amenities = item.amenities.slice(0, 3);
  const extraAmenities = item.amenities.length - amenities.length;
  const rent = item.starting_monthly_rent;

  const summary = [
    item.name,
    area,
    verified ? 'Verified' : null,
    gender ? `${gender} stay` : null,
    rent !== null ? `From ${rent} rupees per month` : 'Rent on request',
    availability?.label ?? null,
    distance,
  ]
    .filter(Boolean)
    .join('. ');

  return (
    <View style={styles.shadow}>
      <View style={styles.card}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={summary}
          accessibilityHint="Opens the property details page"
          onPress={() => onPress?.(item)}
          android_ripple={{ color: t.colors.lavender }}
        >
          <View style={styles.imageFrame}>
            {uri && !imageFailed ? (
              <Image
                source={{ uri }}
                recyclingKey={item.id}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={reducedMotion ? 0 : 150}
                accessible={false}
                onError={() => setImageFailed(true)}
              />
            ) : (
              <View style={styles.imageFallback} accessible={false}>
                <Home size={28} color={t.colors.violet} />
                <Text style={styles.fallbackText}>Photo not available</Text>
              </View>
            )}
            <View style={styles.badgeRow} pointerEvents="none">
              {verified && <TrustBadge kind="verified" />}
              {gender && (
                <View style={styles.genderTag}>
                  <Text style={styles.genderText}>{gender}</Text>
                </View>
              )}
            </View>
          </View>

          <View style={styles.body}>
            <Text style={styles.title} numberOfLines={2}>
              {item.name}
            </Text>
            <View style={styles.metaRow}>
              <MapPin size={14} color={t.colors.coral} accessible={false} />
              <Text style={styles.metaText}>{area}</Text>
            </View>
            {distance && (
              <View style={styles.metaRow}>
                <Navigation size={13} color={t.colors.slate} accessible={false} />
                <Text style={styles.metaText}>{distance}</Text>
              </View>
            )}
            {amenities.length > 0 && (
              <Text style={styles.amenities}>
                {amenities.map((a) => a.name).join(' • ')}
                {extraAmenities > 0 ? ` • +${extraAmenities} more` : ''}
              </Text>
            )}
            <View style={styles.divider} />
            <View style={styles.footer}>
              <View style={styles.priceColumn}>
                {rent !== null ? (
                  <PriceDisplay amount={rent} period="month" />
                ) : (
                  <Text style={styles.onRequest}>Rent on request</Text>
                )}
                <Text style={styles.freshness}>{freshness}</Text>
              </View>
              {availability && <Badge label={availability.label} tone={availability.tone} />}
            </View>
          </View>
        </Pressable>

        {/* Sibling of the card button, so the save action never nests inside another gesture. */}
        {showSave && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={saved ? `Remove ${item.name} from saved` : `Save ${item.name}`}
            accessibilityState={{ selected: saved, busy: savePending, disabled: saveDisabled }}
            disabled={saveDisabled}
            hitSlop={6}
            onPress={() => onSaveAttempt?.(item)}
            onPressIn={() => setSavePressed(true)}
            onPressOut={() => setSavePressed(false)}
            style={[
              styles.saveButton,
              saveDisabled && styles.saveDisabled,
              savePressed && !saveDisabled && styles.savePressed,
            ]}
          >
            <Heart
              size={20}
              color={saved ? t.colors.violet : t.colors.charcoal}
              fill={saved ? t.colors.violet : 'transparent'}
              accessible={false}
            />
          </Pressable>
        )}
      </View>
    </View>
  );
}

export const PublicPropertyCard = memo(PublicPropertyCardComponent);

const styles = StyleSheet.create({
  shadow: {
    borderRadius: 18,
    backgroundColor: t.colors.surface,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.08,
        shadowRadius: 8,
      },
      android: { elevation: 2 },
    }),
  },
  card: {
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: t.colors.cardBorder,
    backgroundColor: t.colors.surface,
  },
  pressed: { opacity: 0.85 },
  imageFrame: {
    width: '100%',
    aspectRatio: IMAGE_ASPECT,
    backgroundColor: t.colors.surfaceMuted,
  },
  imageFallback: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: t.colors.lavender,
  },
  fallbackText: { fontFamily: t.fonts.medium, fontSize: 13, color: t.colors.indigo },
  badgeRow: {
    position: 'absolute',
    left: 12,
    top: 12,
    right: 72,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  genderTag: {
    backgroundColor: 'rgba(255,255,255,0.94)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  genderText: { fontFamily: t.fonts.bold, fontSize: 12, color: t.colors.indigo },
  body: { padding: 16, gap: 6 },
  title: { fontFamily: t.fonts.bold, fontSize: 17, lineHeight: 22, color: t.colors.textHeading },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaText: { flex: 1, fontFamily: t.fonts.body, fontSize: 13, color: t.colors.slate },
  amenities: { fontFamily: t.fonts.medium, fontSize: 12, color: t.colors.slate },
  divider: { height: 1, backgroundColor: t.colors.cardBorder, marginVertical: 6 },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  priceColumn: { gap: 2, flexShrink: 1 },
  onRequest: { fontFamily: t.fonts.bold, fontSize: 15, color: t.colors.indigo },
  freshness: { fontFamily: t.fonts.body, fontSize: 12, color: t.colors.slate },
  saveButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: t.target,
    height: t.target,
    borderRadius: t.target / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.94)',
  },
  saveDisabled: { opacity: 0.55 },
  savePressed: { opacity: 0.7 },
});
