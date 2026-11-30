import React from 'react';
import { View, Text, Image, Pressable, StyleSheet } from 'react-native';
import { Heart, MapPin, ArrowRight, Check, Wifi, Bed, UtensilsCrossed } from 'lucide-react-native';
import { tokens as t } from '../theme';
import { HANDPICKED_PROPERTIES, type PropertyListing } from '../fixtures/mock-listings';
import handpickedAlpineImage from '../../assets/handpicked-alpine.jpg';

export interface HandpickedSectionProps {
  onSelectProperty?: (property: PropertyListing) => void;
  onToggleSave?: (propertyId: string) => void;
  savedIds?: Set<string>;
  onSeeAll?: () => void;
}

export function HandpickedSection({
  onSelectProperty,
  onToggleSave,
  savedIds = new Set(),
  onSeeAll,
}: HandpickedSectionProps) {
  // Take the flagship Alpine Nest PG for fidelity matching target
  const property = HANDPICKED_PROPERTIES[0]!;
  const isSaved = savedIds.has(property.id);

  return (
    <View style={styles.sectionContainer}>
      {/* Section Header */}
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>Handpicked for you</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="See all handpicked properties"
          hitSlop={8}
          onPress={onSeeAll}
        >
          {({ pressed }) => (
            <View style={[styles.seeAllButton, pressed && styles.pressed]}>
              <Text style={styles.seeAllText}>See all</Text>
              <ArrowRight size={14} color="#7C3AED" strokeWidth={2.4} />
            </View>
          )}
        </Pressable>
      </View>

      {/* Handpicked Horizontal Property Card */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${property.name}, ${property.area}. Rent ${property.monthlyRent} rupees per month.`}
        onPress={() => onSelectProperty?.(property)}
      >
        <View style={styles.card}>
          {/* Left Column: Property Thumbnail Image + Floating Heart Button */}
          <View style={styles.imageContainer}>
            <Image
              source={handpickedAlpineImage}
              style={styles.thumbnail}
              resizeMode="cover"
              accessibilityLabel={property.coverImageAlt}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                isSaved ? `Remove ${property.name} from saved` : `Save ${property.name}`
              }
              hitSlop={8}
              onPress={(e) => {
                e?.stopPropagation?.();
                onToggleSave?.(property.id);
              }}
            >
              <View style={styles.heartButton}>
                <Heart
                  size={14}
                  color={isSaved ? '#EF4444' : '#0F172A'}
                  fill={isSaved ? '#EF4444' : 'transparent'}
                  strokeWidth={2.2}
                />
              </View>
            </Pressable>
          </View>

          {/* Right Column: Information, Pricing, Amenities */}
          <View style={styles.infoContainer}>
            {/* Top Row: Property Title & Verified Badge */}
            <View style={styles.titleRow}>
              <Text style={styles.propertyName} numberOfLines={1}>
                {property.name}
              </Text>
              {property.isVerified && (
                <View style={styles.verifiedBadge}>
                  <Check size={10} color="#059669" strokeWidth={3} />
                  <Text style={styles.verifiedText}>Verified</Text>
                </View>
              )}
            </View>

            {/* Location */}
            <View style={styles.locationRow}>
              <MapPin size={11} color="#64748B" strokeWidth={2} />
              <Text style={styles.locationText} numberOfLines={1}>
                {property.area}, Gangtok
              </Text>
            </View>

            {/* Monthly Rent */}
            <View style={styles.priceRow}>
              <Text style={styles.priceAmount}>
                ₹{property.monthlyRent.toLocaleString('en-IN')}
              </Text>
              <Text style={styles.pricePeriod}> / month</Text>
            </View>

            {/* Amenities Row */}
            <View style={styles.amenitiesRow}>
              <View style={styles.amenityItem}>
                <Wifi size={11} color="#64748B" strokeWidth={2} />
                <Text style={styles.amenityText}>Wi-Fi</Text>
              </View>
              <View style={styles.amenityItem}>
                <Bed size={11} color="#64748B" strokeWidth={2} />
                <Text style={styles.amenityText}>Furnished</Text>
              </View>
              <View style={styles.amenityItem}>
                <UtensilsCrossed size={11} color="#64748B" strokeWidth={2} />
                <Text style={styles.amenityText}>Meals</Text>
              </View>
            </View>
          </View>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionContainer: {
    marginVertical: 14,
    paddingHorizontal: 20,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 21,
    fontFamily: t.fonts.bold,
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  seeAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'nowrap',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  seeAllText: {
    fontSize: 13.5,
    fontFamily: t.fonts.bold,
    color: '#7C3AED',
    lineHeight: 18,
  },
  pressed: {
    opacity: 0.7,
  },
  card: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 10,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
    alignItems: 'center',
  },
  cardPressed: {
    opacity: 0.95,
    transform: [{ scale: 0.99 }],
  },
  imageContainer: {
    width: 114,
    height: 88,
    borderRadius: 14,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#F1F5F9',
  },
  thumbnail: {
    width: '100%',
    height: '100%',
  },
  heartButton: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
    elevation: 2,
  },
  infoContainer: {
    flex: 1,
    marginLeft: 12,
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  propertyName: {
    fontSize: 15.5,
    fontFamily: t.fonts.bold,
    color: '#0F172A',
    flex: 1,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  verifiedText: {
    fontSize: 10,
    fontFamily: t.fonts.bold,
    color: '#059669',
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
    marginBottom: 4,
  },
  locationText: {
    fontSize: 12,
    fontFamily: t.fonts.body,
    color: '#64748B',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 6,
  },
  priceAmount: {
    fontSize: 15.5,
    fontFamily: t.fonts.bold,
    color: '#7C3AED',
  },
  pricePeriod: {
    fontSize: 11,
    fontFamily: t.fonts.body,
    color: '#64748B',
  },
  amenitiesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  amenityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  amenityText: {
    fontSize: 11,
    fontFamily: t.fonts.body,
    color: '#64748B',
  },
});
