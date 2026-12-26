import { useState } from 'react';
import { Text, View, Image, StyleSheet, Platform } from 'react-native';
import { Heart, MapPin, Wifi, Utensils, Flame, Bath, Home } from 'lucide-react-native';
import { tokens as t } from '../theme';
import { TrustBadge } from './trust-badge';
import { PriceDisplay } from './price-display';
import { StyledPressable } from './styled-pressable';
import { Badge } from './ui';
import type { PropertyListing } from '../fixtures/mock-listings';

export interface PropertyCardProps {
  listing: PropertyListing;
  isSaved?: boolean;
  isFavorite?: boolean;
  onToggleSave?: (id: string) => void;
  onToggleFavorite?: (id: string) => void;
  onPress?: (listing: PropertyListing) => void;
}

export function PropertyCard({
  listing,
  isSaved = false,
  isFavorite = false,
  onToggleSave,
  onToggleFavorite,
  onPress,
}: PropertyCardProps) {
  const [imageError, setImageError] = useState(false);
  const activeSaved = isSaved || isFavorite;

  const handleToggle = () => {
    onToggleSave?.(listing.id);
    onToggleFavorite?.(listing.id);
  };

  const getAmenityIcon = (amenity: string) => {
    const lower = amenity.toLowerCase();
    if (lower.includes('wifi')) return <Wifi size={12} color={t.colors.slate} key={amenity} />;
    if (lower.includes('meal') || lower.includes('food'))
      return <Utensils size={12} color={t.colors.slate} key={amenity} />;
    if (lower.includes('washroom') || lower.includes('bath'))
      return <Bath size={12} color={t.colors.slate} key={amenity} />;
    if (lower.includes('geyser') || lower.includes('hot'))
      return <Flame size={12} color={t.colors.slate} key={amenity} />;
    return null;
  };

  const displayedIcons = listing.amenities.map(getAmenityIcon).filter(Boolean).slice(0, 3);

  return (
    <View style={styles.cardShadow}>
      <StyledPressable
        accessibilityRole="button"
        accessibilityLabel={`${listing.name}, ${listing.area}. ${listing.distanceToCampus}. Rent from ${listing.monthlyRent} rupees.`}
        onPress={() => onPress?.(listing)}
        style={styles.card}
        pressedStyle={styles.cardPressed}
      >
        {/* 4:3 Aspect Ratio Photo Frame (Top corners clipped to match card radius) */}
        <View style={styles.imageContainer}>
          {!imageError ? (
            <Image
              source={{ uri: listing.coverImage }}
              style={styles.image}
              resizeMode="cover"
              onError={() => setImageError(true)}
              accessibilityLabel={listing.coverImageAlt}
            />
          ) : (
            <View style={styles.imageFallback} accessibilityLabel="Image not available">
              <Home size={32} color={t.colors.violet} />
              <Text style={styles.fallbackText}>{listing.name}</Text>
            </View>
          )}

          {/* Clean Badges Overlay */}
          <View style={styles.topBadgesRow}>
            {listing.isVerified && <TrustBadge kind="verified" />}
            {listing.gender && (
              <View style={styles.genderTag}>
                <Text style={styles.genderText}>{listing.gender}</Text>
              </View>
            )}
          </View>

          {/* Favorite Save Button (48x48dp Touch Target) */}
          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel={
              activeSaved
                ? `Remove ${listing.name} from saved`
                : `Save ${listing.name} to favorites`
            }
            accessibilityState={{ checked: activeSaved }}
            hitSlop={8}
            onPress={(e) => {
              e?.stopPropagation?.();
              handleToggle();
            }}
            style={styles.heartButton}
            pressedStyle={{ transform: [{ scale: 0.92 }] }}
          >
            <Heart
              size={20}
              color={activeSaved ? t.colors.coral : t.colors.charcoal}
              fill={activeSaved ? t.colors.coral : 'transparent'}
            />
          </StyledPressable>

          {/* Bottom Image Sharing Pill & Available Beds */}
          <View style={styles.bottomOverlay}>
            <View style={styles.sharingRow}>
              {listing.sharingTypes.map((type) => (
                <View key={type} style={styles.sharingPill}>
                  <Text style={styles.sharingText}>{type}</Text>
                </View>
              ))}
            </View>
            <Text style={styles.bedsLeftText}>
              {listing.availableBeds > 0 ? `${listing.availableBeds} beds left` : 'Waitlist only'}
            </Text>
          </View>
        </View>

        {/* Card Details Body with 16dp Internal Padding */}
        <View style={styles.body}>
          {/* Title */}
          <Text style={styles.title} numberOfLines={1}>
            {listing.name}
          </Text>

          {/* Location & Proximity */}
          <View style={styles.locationRow}>
            <MapPin size={14} color={t.colors.coral} />
            <Text style={styles.locationText} numberOfLines={1}>
              <Text style={styles.areaBold}>{listing.area}</Text> • {listing.distanceToCampus}
            </Text>
          </View>

          {/* Amenity Icons Row (Up to 3 amenities) */}
          <View style={styles.amenityRow}>
            <View style={{ flexDirection: 'row', gap: 6 }}>{displayedIcons}</View>
            <Text style={styles.amenitySummary} numberOfLines={1}>
              {listing.amenities.slice(0, 3).join(' • ')}
            </Text>
          </View>

          {/* Divider */}
          <View style={styles.divider} />

          {/* Pricing, Availability & Accessible View Details Interaction */}
          <View style={styles.footerRow}>
            <View style={{ gap: 2 }}>
              <Text style={styles.rentLabel}>MONTHLY RENT</Text>
              <PriceDisplay amount={listing.monthlyRent} period="month" size="default" />
            </View>

            <View style={styles.actionCol}>
              <View style={styles.viewDetailsButton}>
                <Text style={styles.viewDetailsText}>View details</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Badge
                  label={listing.availability}
                  tone={
                    listing.availability.includes('Only') || listing.availability.includes('1')
                      ? 'warning'
                      : 'success'
                  }
                />
              </View>
            </View>
          </View>
        </View>
        {/* Crisp Border Overlay: Guaranteed to render on top of image and body */}
        <View pointerEvents="none" style={styles.borderOverlay} />
      </StyledPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  cardShadow: {
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.12,
        shadowRadius: 10,
      },
      android: {
        elevation: 4,
      },
    }),
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    overflow: 'hidden', // Clips children inside the 1.5dp border so border is 100% visible
  },
  cardPressed: {
    opacity: 0.97,
    transform: [{ scale: 0.995 }],
  },
  imageContainer: {
    width: '100%',
    aspectRatio: 16 / 10,
    backgroundColor: '#F1F5F9',
    position: 'relative',
    borderTopLeftRadius: 16.5,
    borderTopRightRadius: 16.5,
    overflow: 'hidden', // Clips ONLY image top corners
  },
  image: {
    width: '100%',
    height: '100%',
    borderTopLeftRadius: 16.5,
    borderTopRightRadius: 16.5,
  },
  imageFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F1F5F9',
    padding: 16,
    gap: 8,
  },
  fallbackText: {
    fontSize: 12,
    fontFamily: t.fonts.medium,
    color: t.colors.slate,
    textAlign: 'center',
  },
  topBadgesRow: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    zIndex: 2,
  },
  genderTag: {
    backgroundColor: 'rgba(23, 25, 35, 0.75)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  genderText: {
    color: t.colors.surface,
    fontSize: 10,
    fontFamily: t.fonts.bold,
  },
  heartButton: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
    borderWidth: 1,
    borderColor: 'rgba(226, 232, 240, 0.8)',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.12,
        shadowRadius: 3,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  bottomOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
  },
  sharingRow: {
    flexDirection: 'row',
    gap: 4,
  },
  sharingPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  sharingText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: t.fonts.medium,
  },
  bedsLeftText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontFamily: t.fonts.medium,
  },
  body: {
    padding: 16, // Exactly 16dp internal padding
    backgroundColor: '#FFFFFF',
    borderBottomLeftRadius: 16.5,
    borderBottomRightRadius: 16.5,
    gap: 8,
  },
  borderOverlay: {
    ...StyleSheet.absoluteFill,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    zIndex: 10,
  },
  title: {
    fontSize: 17,
    fontFamily: t.fonts.bold,
    color: t.colors.charcoal,
    lineHeight: 22,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  locationText: {
    fontSize: 13,
    fontFamily: t.fonts.body,
    color: t.colors.slate,
    flex: 1,
  },
  areaBold: {
    fontFamily: t.fonts.bold,
    color: t.colors.charcoal,
  },
  amenityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  amenitySummary: {
    fontSize: 12,
    fontFamily: t.fonts.body,
    color: t.colors.slate,
    flex: 1,
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginVertical: 4,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  rentLabel: {
    fontSize: 9,
    fontFamily: t.fonts.bold,
    color: t.colors.slate,
    letterSpacing: 0.5,
  },
  actionCol: {
    alignItems: 'flex-end',
    gap: 6,
  },
  viewDetailsButton: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  viewDetailsText: {
    fontSize: 11,
    fontFamily: t.fonts.bold,
    color: t.colors.violet,
  },
});
