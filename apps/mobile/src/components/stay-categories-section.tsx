import React from 'react';
import { View, Text, Image, Pressable, StyleSheet, type ImageSourcePropType } from 'react-native';
import { Bed, User, Users, BedDouble } from 'lucide-react-native';
import type { PublicPropertySearchParams } from '../../../discovery-search';
import { tokens as t } from '../theme';
import catBoysImage from '../../assets/cat-boys.jpg';
import catGirlsImage from '../../assets/cat-girls.jpg';
import catColivingImage from '../../assets/cat-coliving.jpg';
import catHostelsImage from '../../assets/cat-hostels.jpg';

export interface StayKind {
  key: 'boys' | 'girls' | 'coed' | 'available';
  name: string;
  /** The real search filter this card opens. */
  params: PublicPropertySearchParams;
}

export interface StayCategoriesSectionProps {
  onSelectKind: (kind: StayKind) => void;
}

// Each card maps to a filter GET /api/v1/properties supports. The public search has no
// category filter, so there are no Co-living or Hostel cards; Co-ed is a gender policy.
const KINDS: (StayKind & {
  imageSource: ImageSourcePropType;
  bgColor: string;
  textColor: string;
  icon: (color: string) => React.ReactNode;
})[] = [
  {
    key: 'boys',
    name: 'Boys PG',
    params: { gender_policy: 'boys' },
    imageSource: catBoysImage,
    bgColor: '#F3F0FF',
    textColor: '#6D4AFF',
    icon: (color) => <Bed size={13} color={color} strokeWidth={2.4} />,
  },
  {
    key: 'girls',
    name: 'Girls PG',
    params: { gender_policy: 'girls' },
    imageSource: catGirlsImage,
    bgColor: '#FDF2F8',
    textColor: '#BE185D',
    icon: (color) => <User size={13} color={color} strokeWidth={2.4} />,
  },
  {
    key: 'coed',
    name: 'Co-ed stays',
    params: { gender_policy: 'coed' },
    imageSource: catColivingImage,
    bgColor: '#FFF7ED',
    textColor: '#B45309',
    icon: (color) => <Users size={13} color={color} strokeWidth={2.4} />,
  },
  {
    key: 'available',
    name: 'Beds available',
    params: { available_only: true },
    imageSource: catHostelsImage,
    bgColor: '#EFF6FF',
    textColor: '#1D4ED8',
    icon: (color) => <BedDouble size={13} color={color} strokeWidth={2.4} />,
  },
];

export function StayCategoriesSection({ onSelectKind }: StayCategoriesSectionProps) {
  return (
    <View style={styles.sectionContainer}>
      <View style={styles.headerRow}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          Explore your kind of stay
        </Text>
      </View>
      <View style={styles.cardsRow}>
        {KINDS.map((kind) => (
          <Pressable
            key={kind.key}
            accessibilityRole="button"
            accessibilityLabel={`Browse ${kind.name}`}
            onPress={() => onSelectKind({ key: kind.key, name: kind.name, params: kind.params })}
            style={[styles.cardPressable]}
          >
            <View style={styles.categoryCard}>
              <View style={styles.imageWrapper}>
                <Image
                  source={kind.imageSource}
                  style={styles.categoryImage}
                  resizeMode="cover"
                  accessible={false}
                />
              </View>
              <View style={[styles.cardFooter, { backgroundColor: kind.bgColor }]}>
                {kind.icon(kind.textColor)}
                <Text style={[styles.categoryName, { color: kind.textColor }]}>{kind.name}</Text>
              </View>
            </View>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionContainer: {
    marginVertical: 14,
    paddingHorizontal: 20,
  },
  headerRow: {
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 21,
    fontFamily: t.fonts.bold,
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  cardsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardPressable: {
    flex: 1,
  },
  categoryCard: {
    width: '100%',
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  cardPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
  imageWrapper: {
    width: '100%',
    height: 52,
    backgroundColor: '#F1F5F9',
  },
  categoryImage: {
    width: '100%',
    height: '100%',
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 2,
  },
  categoryName: {
    fontSize: 10.5,
    fontFamily: t.fonts.bold,
    textAlign: 'center',
  },
});
