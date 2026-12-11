import React from 'react';
import { View, Text, Image, Pressable, StyleSheet, type ImageSourcePropType } from 'react-native';
import { Bed, User, Users, Building } from 'lucide-react-native';
import { usePublicMasterData } from '../lib/master-data-api';
import { tokens as t } from '../theme';
import { type StayCategory } from '../fixtures/mock-listings';
import catBoysImage from '../../assets/cat-boys.jpg';
import catGirlsImage from '../../assets/cat-girls.jpg';
import catColivingImage from '../../assets/cat-coliving.jpg';
import catHostelsImage from '../../assets/cat-hostels.jpg';

export interface StayCategoriesSectionProps {
  onSelectCategory?: (category: StayCategory) => void;
}

export function StayCategoriesSection({ onSelectCategory }: StayCategoriesSectionProps) {
  const { categories: catalog } = usePublicMasterData(['categories']);
  const presentation: {
    id: string;
    name: string;
    subtitle: string;
    imageSource: ImageSourcePropType;
    bgColor: string;
    textColor: string;
    icon: (color: string) => React.ReactNode;
  }[] = [
    {
      id: 'cat-boys',
      name: 'Boys PG',
      subtitle: 'Verified male student stays',
      imageSource: catBoysImage,
      bgColor: '#F3F0FF',
      textColor: '#6D4AFF',
      icon: (color) => <Bed size={13} color={color} strokeWidth={2.4} />,
    },
    {
      id: 'cat-girls',
      name: 'Girls PG',
      subtitle: 'Secure gated female stays',
      imageSource: catGirlsImage,
      bgColor: '#FDF2F8',
      textColor: '#DB2777',
      icon: (color) => <User size={13} color={color} strokeWidth={2.4} />,
    },
    {
      id: 'cat-coliving',
      name: 'Co-living',
      subtitle: 'Shared spaces & community',
      imageSource: catColivingImage,
      bgColor: '#FFF7ED',
      textColor: '#D97706',
      icon: (color) => <Users size={13} color={color} strokeWidth={2.4} />,
    },
    {
      id: 'cat-hostels',
      name: 'Hostels',
      subtitle: 'Budget dorms & student hubs',
      imageSource: catHostelsImage,
      bgColor: '#EFF6FF',
      textColor: '#2563EB',
      icon: (color) => <Building size={13} color={color} strokeWidth={2.4} />,
    },
  ];

  const categories = (catalog.data ?? []).map((item) => {
    const matched = presentation.find(
      (entry) => entry.name.toLowerCase() === item.name.toLowerCase(),
    );
    return matched
      ? { ...matched, id: item.id, name: item.name }
      : { ...presentation[3]!, id: item.id, name: item.name, subtitle: '' };
  });

  return (
    <View style={styles.sectionContainer}>
      {/* Section Header */}
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>Explore your kind of stay</Text>
      </View>

      {catalog.isError && <Text accessibilityRole="alert">Unable to load stay categories.</Text>}
      {catalog.isSuccess && !categories.length && <Text>No active stay categories.</Text>}
      <View style={styles.cardsRow}>
        {!catalog.isError &&
          categories.map((category) => (
            <Pressable
              key={category.id}
              accessibilityRole="button"
              accessibilityLabel={`Category: ${category.name}`}
              onPress={() =>
                onSelectCategory?.({
                  id: category.id,
                  name: category.name,
                  subtitle: category.subtitle,
                  image: '',
                  bgColor: category.bgColor,
                  textColor: category.textColor,
                  iconName: 'Bed',
                })
              }
              style={styles.cardPressable}
            >
              <View style={styles.categoryCard}>
                {/* Category Photo */}
                <View style={styles.imageWrapper}>
                  <Image
                    source={category.imageSource}
                    style={styles.categoryImage}
                    resizeMode="cover"
                    accessibilityLabel={`${category.name} room photo`}
                  />
                </View>

                {/* Pastel Footer with Icon and Title */}
                <View style={[styles.cardFooter, { backgroundColor: category.bgColor }]}>
                  {category.icon(category.textColor)}
                  <Text style={[styles.categoryName, { color: category.textColor }]}>
                    {category.name}
                  </Text>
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
