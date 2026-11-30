import { useState, useEffect, useCallback } from 'react';
import { View, Text, Image, Pressable, StyleSheet, Platform } from 'react-native';
import {
  Heart,
  MapPin,
  Wifi,
  Utensils,
  Flame,
  Bath,
  Home,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from 'lucide-react-native';
import { tokens as t } from '../theme';
import { PriceDisplay } from './price-display';
import { Badge, Button } from './ui';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { MOCK_LISTINGS, type PropertyListing } from '../fixtures/mock-listings';

export interface FeaturedResidencesCarouselProps {
  onSelectResidence?: (listing: PropertyListing) => void;
  onToggleSave?: (id: string) => void;
  savedIds?: Set<string>;
}

export function FeaturedResidencesCarousel({
  onSelectResidence,
  onToggleSave,
  savedIds = new Set(),
}: FeaturedResidencesCarouselProps) {
  const featuredListings = MOCK_LISTINGS.filter((l) => l.isFeatured);
  const total = featuredListings.length;

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isInteracting, setIsInteracting] = useState(false);
  const [imageErrors, setImageErrors] = useState<Record<string, boolean>>({});

  const isReducedMotion = useReducedMotion();

  const handleNext = useCallback(() => {
    setCurrentIndex((prev) => (prev + 1) % total);
  }, [total]);

  const handlePrev = useCallback(() => {
    setCurrentIndex((prev) => (prev - 1 + total) % total);
  }, [total]);

  const handleGoTo = useCallback((index: number) => {
    setCurrentIndex(index);
  }, []);

  // Autoplay 3s timer with interaction pause and reduced-motion guard
  useEffect(() => {
    if (isReducedMotion || isInteracting || total <= 1) {
      return;
    }

    const timer = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % total);
    }, 3000);

    return () => clearInterval(timer);
  }, [isReducedMotion, isInteracting, total, currentIndex]);

  if (total === 0) return null;

  const currentListing = featuredListings[currentIndex]!;
  const isSaved = savedIds.has(currentListing.id);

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

  const displayedIcons = currentListing.amenities.map(getAmenityIcon).filter(Boolean).slice(0, 3);

  return (
    <View
      style={styles.container}
      onTouchStart={() => setIsInteracting(true)}
      onTouchEnd={() => setIsInteracting(false)}
      accessibilityLabel="Featured Residences Carousel"
    >
      {/* Section Header */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <View style={styles.pillRow}>
            <Sparkles size={12} color={t.colors.violet} />
            <Text style={styles.pillText}>Featured Residences</Text>
          </View>
          <Text style={styles.subtitle}>
            Highlighted student stays selected for greater visibility.
          </Text>
        </View>

        {/* Previous and Next Controls */}
        <View style={styles.controlsRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous featured residence"
            hitSlop={8}
            onPress={handlePrev}
            style={({ pressed }) => [styles.arrowBtn, pressed && styles.arrowBtnPressed]}
          >
            <ChevronLeft size={18} color={t.colors.charcoal} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next featured residence"
            hitSlop={8}
            onPress={handleNext}
            style={({ pressed }) => [styles.arrowBtn, pressed && styles.arrowBtnPressed]}
          >
            <ChevronRight size={18} color={t.colors.charcoal} />
          </Pressable>
        </View>
      </View>

      {/* Complete White Rounded Card */}
      <View style={styles.cardShadow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Featured: ${currentListing.name}, ${currentListing.area}. Rent from ${currentListing.monthlyRent} rupees.`}
          onPress={() => onSelectResidence?.(currentListing)}
          style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
        >
          {/* Photo Frame (16:9 aspect ratio) */}
          <View style={styles.imageContainer}>
            {!imageErrors[currentListing.id] ? (
              <Image
                source={{ uri: currentListing.coverImage }}
                style={styles.image}
                resizeMode="cover"
                onError={() => setImageErrors((prev) => ({ ...prev, [currentListing.id]: true }))}
                accessibilityLabel={currentListing.coverImageAlt}
              />
            ) : (
              <View style={styles.imageFallback} accessibilityLabel="Image not available">
                <Home size={32} color={t.colors.violet} />
                <Text style={styles.fallbackText}>{currentListing.name}</Text>
              </View>
            )}

            {/* Clear SPONSORED Badge (Promoted Listing Indicator) */}
            <View style={styles.sponsoredBadge}>
              <View style={styles.sponsoredDot} />
              <Text style={styles.sponsoredText}>Sponsored</Text>
            </View>

            {/* Save Heart Button (Isolated from card tap) */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                isSaved
                  ? `Remove ${currentListing.name} from saved`
                  : `Save ${currentListing.name} to favorites`
              }
              accessibilityState={{ checked: isSaved }}
              hitSlop={8}
              onPress={(e) => {
                e?.stopPropagation?.();
                onToggleSave?.(currentListing.id);
              }}
              style={({ pressed }) => [
                styles.heartButton,
                pressed && { transform: [{ scale: 0.92 }] },
              ]}
            >
              <Heart
                size={20}
                color={isSaved ? t.colors.coral : t.colors.charcoal}
                fill={isSaved ? t.colors.coral : 'transparent'}
              />
            </Pressable>

            {/* Bottom Image Overlay: Sharing & Available Beds */}
            <View style={styles.bottomOverlay}>
              <View style={styles.sharingRow}>
                {currentListing.sharingTypes.map((type) => (
                  <View key={type} style={styles.sharingPill}>
                    <Text style={styles.sharingText}>{type}</Text>
                  </View>
                ))}
              </View>
              <Text style={styles.bedsLeftText}>
                {currentListing.availableBeds > 0
                  ? `${currentListing.availableBeds} beds left`
                  : 'Waitlist only'}
              </Text>
            </View>
          </View>

          {/* Card Body Details */}
          <View style={styles.body}>
            {/* Title */}
            <Text style={styles.title} numberOfLines={1}>
              {currentListing.name}
            </Text>

            {/* Locality & Campus Distance */}
            <View style={styles.locationRow}>
              <MapPin size={14} color={t.colors.coral} />
              <Text style={styles.locationText} numberOfLines={1}>
                <Text style={styles.areaBold}>{currentListing.area}</Text> •{' '}
                {currentListing.distanceToCampus}
              </Text>
            </View>

            {/* Short Tagline Description */}
            <Text style={styles.tagline} numberOfLines={2}>
              {currentListing.tagline}
            </Text>

            {/* Key Amenities */}
            <View style={styles.amenityRow}>
              <View style={{ flexDirection: 'row', gap: 6 }}>{displayedIcons}</View>
              <Text style={styles.amenitySummary} numberOfLines={1}>
                {currentListing.amenities.slice(0, 3).join(' • ')}
              </Text>
            </View>

            {/* Divider */}
            <View style={styles.divider} />

            {/* Rent & Availability */}
            <View style={styles.footerRow}>
              <View style={{ gap: 2 }}>
                <Text style={styles.rentLabel}>MONTHLY RENT</Text>
                <PriceDisplay amount={currentListing.monthlyRent} period="month" size="default" />
              </View>

              <Badge
                label={currentListing.availability}
                tone={
                  currentListing.availability.includes('Only') ||
                  currentListing.availability.includes('1')
                    ? 'warning'
                    : 'success'
                }
              />
            </View>

            {/* Prominent Action Button */}
            <View style={{ marginTop: 10 }}>
              <Button
                label="View residence"
                variant="primary"
                onPress={() => onSelectResidence?.(currentListing)}
              />
            </View>
          </View>

          {/* Crisp Border Overlay */}
          <View pointerEvents="none" style={styles.borderOverlay} />
        </Pressable>
      </View>

      {/* Pagination Indicator Dots */}
      <View style={styles.paginationRow} accessibilityRole="tablist">
        {featuredListings.map((item, idx) => {
          const isActive = currentIndex === idx;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="tab"
              accessibilityLabel={`Go to slide ${idx + 1}: ${item.name}`}
              accessibilityState={{ selected: isActive }}
              hitSlop={6}
              onPress={() => handleGoTo(idx)}
              style={[styles.dot, isActive ? styles.dotActive : styles.dotInactive]}
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginVertical: 12,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pillText: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    color: t.colors.charcoal,
  },
  subtitle: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    color: t.colors.slate,
    marginTop: 2,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  arrowBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowBtnPressed: {
    backgroundColor: '#F1F5F9',
  },
  cardShadow: {
    borderRadius: 20,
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
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
  },
  cardPressed: {
    opacity: 0.98,
  },
  imageContainer: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: '#F1F5F9',
    position: 'relative',
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: '100%',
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
  sponsoredBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(251, 191, 36, 0.4)',
    zIndex: 2,
  },
  sponsoredDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#FBBF24',
  },
  sponsoredText: {
    color: '#FCD34D',
    fontSize: 10,
    fontFamily: t.fonts.bold,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  heartButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 3,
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
    padding: 16,
    gap: 8,
  },
  title: {
    fontSize: 18,
    fontFamily: t.fonts.bold,
    color: t.colors.charcoal,
    lineHeight: 23,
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
  tagline: {
    fontSize: 13,
    fontFamily: t.fonts.body,
    color: t.colors.slate,
    lineHeight: 18,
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
  borderOverlay: {
    ...StyleSheet.absoluteFill,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    zIndex: 10,
  },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 4,
  },
  dot: {
    height: 6,
    borderRadius: 3,
  },
  dotActive: {
    width: 22,
    backgroundColor: t.colors.violet,
  },
  dotInactive: {
    width: 6,
    backgroundColor: '#CBD5E1',
  },
});
