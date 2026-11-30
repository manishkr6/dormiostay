import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  Image,
  Pressable,
  StyleSheet,
  ScrollView,
  useWindowDimensions,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from 'react-native';
import { Heart, MapPin, ArrowRight, Check, Star } from 'lucide-react-native';
import Svg, { Defs, LinearGradient, Stop, Rect } from 'react-native-svg';
import { tokens as t } from '../theme';
import { FEATURED_STAYS, type PropertyListing } from '../fixtures/mock-listings';
import featuredStay1 from '../../assets/featured-stay-1.jpg';
import featuredStay2 from '../../assets/featured-stay-2.jpg';
import featuredStay3 from '../../assets/featured-stay-3.jpg';

export interface FeaturedStayCardProps {
  onSelectProperty?: (property: PropertyListing) => void;
  onToggleSave?: (propertyId: string) => void;
  savedIds?: Set<string>;
  onSeeAll?: () => void;
  initialIndex?: number;
}

const LOCAL_IMAGES: Record<string, typeof featuredStay1> = {
  'prop-featured-001': featuredStay1,
  'prop-featured-002': featuredStay2,
  'prop-featured-003': featuredStay3,
};

const BADGE_CONFIG: Record<string, { label: string; bgColor: string }> = {
  'prop-featured-001': { label: "Editor's Pick", bgColor: '#7C3AED' },
  'prop-featured-002': { label: 'Student Favorite', bgColor: '#7C3AED' },
  'prop-featured-003': { label: 'Top Rated', bgColor: '#7C3AED' },
};

export function FeaturedStayCard({
  onSelectProperty,
  onToggleSave,
  savedIds = new Set(),
  onSeeAll,
  initialIndex = 0,
}: FeaturedStayCardProps) {
  const { width: windowWidth } = useWindowDimensions();
  // sectionContainer has paddingHorizontal: 20
  const cardWidth = Math.max(windowWidth - 40, 280);
  const scrollRef = useRef<ScrollView>(null);
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const currentIndexRef = useRef(currentIndex);

  React.useEffect(() => {
    currentIndexRef.current = currentIndex;
  }, [currentIndex]);

  React.useEffect(() => {
    if (initialIndex >= 0 && initialIndex < FEATURED_STAYS.length) {
      scrollRef.current?.scrollTo({ x: initialIndex * cardWidth, animated: false });
    }
  }, [initialIndex, cardWidth]);

  // Autoplay every 3 seconds with smooth animated transition
  React.useEffect(() => {
    const timer = setInterval(() => {
      const nextIndex = (currentIndexRef.current + 1) % FEATURED_STAYS.length;
      scrollRef.current?.scrollTo({ x: nextIndex * cardWidth, animated: true });
      setCurrentIndex(nextIndex);
    }, 3000);

    return () => clearInterval(timer);
  }, [cardWidth]);

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offsetX = event.nativeEvent.contentOffset.x;
    const index = Math.round(offsetX / cardWidth);
    if (index >= 0 && index < FEATURED_STAYS.length && index !== currentIndex) {
      setCurrentIndex(index);
      currentIndexRef.current = index;
    }
  };

  const handleNext = () => {
    const nextIndex = (currentIndex + 1) % FEATURED_STAYS.length;
    scrollRef.current?.scrollTo({ x: nextIndex * cardWidth, animated: true });
    setCurrentIndex(nextIndex);
    currentIndexRef.current = nextIndex;
  };

  const handleGoTo = (index: number) => {
    scrollRef.current?.scrollTo({ x: index * cardWidth, animated: true });
    setCurrentIndex(index);
    currentIndexRef.current = index;
  };

  return (
    <View style={styles.sectionContainer}>
      {/* Section Header Row */}
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>Featured Stay</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="See all featured stays"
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

      {/* Main Image-Led Featured Carousel (Horizontal Paging) */}
      <View style={[styles.carouselContainer, { width: cardWidth }]}>
        <ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          decelerationRate="fast"
          snapToInterval={cardWidth}
          snapToAlignment="center"
          contentOffset={{ x: initialIndex * cardWidth, y: 0 }}
          onMomentumScrollEnd={handleScroll}
          contentContainerStyle={{ width: cardWidth * FEATURED_STAYS.length }}
        >
          {FEATURED_STAYS.map((property, index) => {
            const isSaved = savedIds.has(property.id);
            const imageSource = LOCAL_IMAGES[property.id] || featuredStay1;
            const badge = BADGE_CONFIG[property.id] || {
              label: "Editor's Pick",
              bgColor: '#7C3AED',
            };

            return (
              <View key={property.id} style={[styles.slideWrapper, { width: cardWidth }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Featured Stay: ${property.name}, ${property.area}. Rent from ${property.monthlyRent} rupees per month.`}
                  onPress={() => onSelectProperty?.(property)}
                  style={styles.cardPressable}
                >
                  <View style={styles.cardContainer}>
                    {/* Background Property Photograph (Local High-Res Asset) */}
                    <Image
                      source={imageSource}
                      style={styles.cardImage}
                      resizeMode="cover"
                      accessibilityLabel={property.coverImageAlt}
                    />

                    {/* Subtle Bottom Gradient Scrim for Legibility */}
                    <Svg height="100%" width="100%" style={StyleSheet.absoluteFill}>
                      <Defs>
                        <LinearGradient id={`cardGrad-${index}`} x1="0" y1="0" x2="0" y2="1">
                          <Stop offset="0%" stopColor="#000000" stopOpacity="0.05" />
                          <Stop offset="45%" stopColor="#000000" stopOpacity="0.0" />
                          <Stop offset="70%" stopColor="#000000" stopOpacity="0.45" />
                          <Stop offset="100%" stopColor="#0B1120" stopOpacity="0.88" />
                        </LinearGradient>
                      </Defs>
                      <Rect
                        x="0"
                        y="0"
                        width="100%"
                        height="100%"
                        fill={`url(#cardGrad-${index})`}
                      />
                    </Svg>

                    {/* Top-Left Editor's Pick / Featured Badge */}
                    <View style={[styles.editorsPickBadge, { backgroundColor: badge.bgColor }]}>
                      <Star size={11} color="#FFFFFF" fill="#FFFFFF" />
                      <Text style={styles.editorsPickText}>{badge.label}</Text>
                    </View>

                    {/* Top-Right Circular White Favorite Button */}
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
                          size={16}
                          color={isSaved ? '#EF4444' : '#0F172A'}
                          fill={isSaved ? '#EF4444' : 'transparent'}
                          strokeWidth={2.2}
                        />
                      </View>
                    </Pressable>

                    {/* Bottom Details Overlay */}
                    <View style={styles.bottomOverlay}>
                      <View style={styles.bottomLeftDetails}>
                        {/* Property Title */}
                        <Text style={styles.propertyTitle} numberOfLines={1}>
                          {property.name}
                        </Text>

                        {/* Location */}
                        <View style={styles.locationRow}>
                          <MapPin size={11} color="rgba(255, 255, 255, 0.9)" strokeWidth={2.2} />
                          <Text style={styles.locationText} numberOfLines={1}>
                            {property.area}, Gangtok
                          </Text>
                        </View>

                        {/* Monthly Price & Verified Badge */}
                        <View style={styles.priceRow}>
                          <Text style={styles.priceText}>
                            ₹{property.monthlyRent.toLocaleString('en-IN')}{' '}
                            <Text style={styles.perMonthText}>/ month</Text>
                          </Text>

                          {/* Verified Mint Badge */}
                          {property.isVerified && (
                            <View style={styles.verifiedBadge}>
                              <Check size={10} color="#059669" strokeWidth={3} />
                              <Text style={styles.verifiedText}>Verified</Text>
                            </View>
                          )}
                        </View>
                      </View>

                      {/* Bottom-Right Circular White Arrow Button */}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Next featured stay`}
                        hitSlop={8}
                        onPress={(e) => {
                          e?.stopPropagation?.();
                          handleNext();
                        }}
                      >
                        <View style={styles.arrowCircleButton}>
                          <ArrowRight size={16} color="#0F172A" strokeWidth={2.4} />
                        </View>
                      </Pressable>
                    </View>
                  </View>
                </Pressable>
              </View>
            );
          })}
        </ScrollView>
      </View>

      {/* Carousel Pagination Dots (Below the Card) */}
      <View style={styles.paginationRow}>
        {FEATURED_STAYS.map((stay, index) => {
          const isActive = index === currentIndex;
          return (
            <Pressable
              key={stay.id}
              accessibilityRole="button"
              accessibilityLabel={`Go to slide ${index + 1}`}
              onPress={() => handleGoTo(index)}
              hitSlop={8}
            >
              <View style={[styles.dot, isActive ? styles.dotActive : styles.dotInactive]} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionContainer: {
    marginVertical: 12,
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
  carouselContainer: {
    height: 180,
    borderRadius: 20,
    overflow: 'hidden',
  },
  slideWrapper: {
    height: 180,
  },
  cardPressable: {
    width: '100%',
    height: 180,
  },
  cardContainer: {
    width: '100%',
    height: 180,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    position: 'relative',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  cardImage: {
    width: '100%',
    height: '100%',
  },
  editorsPickBadge: {
    position: 'absolute',
    top: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#7C3AED',
    paddingHorizontal: 9,
    paddingVertical: 4.5,
    borderRadius: 12,
    zIndex: 2,
  },
  editorsPickText: {
    fontSize: 11,
    fontFamily: t.fonts.bold,
    color: '#FFFFFF',
    letterSpacing: 0.1,
  },
  heartButton: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 3,
    zIndex: 2,
  },
  bottomOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 12,
    zIndex: 2,
  },
  bottomLeftDetails: {
    flex: 1,
    paddingRight: 10,
  },
  propertyTitle: {
    fontSize: 17,
    fontFamily: t.fonts.bold,
    color: '#FFFFFF',
    textShadowColor: 'rgba(0, 0, 0, 0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 2,
    marginBottom: 4,
  },
  locationText: {
    fontSize: 11.5,
    fontFamily: t.fonts.medium,
    color: 'rgba(255, 255, 255, 0.9)',
    textShadowColor: 'rgba(0, 0, 0, 0.4)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  priceText: {
    fontSize: 15,
    fontFamily: t.fonts.bold,
    color: '#FFFFFF',
    textShadowColor: 'rgba(0, 0, 0, 0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  perMonthText: {
    fontSize: 11,
    fontFamily: t.fonts.body,
    color: 'rgba(255, 255, 255, 0.85)',
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  verifiedText: {
    fontSize: 10.5,
    fontFamily: t.fonts.bold,
    color: '#059669',
  },
  arrowCircleButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 3,
  },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
  },
  dot: {
    height: 6,
  },
  dotActive: {
    width: 18,
    borderRadius: 3,
    backgroundColor: '#7C3AED',
  },
  dotInactive: {
    width: 6,
    borderRadius: 3,
    backgroundColor: '#CBD5E1',
  },
});
