import React from 'react';
import { View, Text, Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import { GraduationCap, Wallet, User } from 'lucide-react-native';
import { tokens as t } from '../theme';

export type QuickFilterType = 'nearCampus' | 'budget' | 'girls' | 'boys';

export interface QuickFilterCardsProps {
  activeFilter?: QuickFilterType | null;
  onSelectFilter: (filter: QuickFilterType) => void;
  /** Inclusive maximum monthly rent from the homepage configuration. */
  budgetThreshold?: number;
}

export function QuickFilterCards({
  activeFilter,
  onSelectFilter,
  budgetThreshold = 8000,
}: QuickFilterCardsProps) {
  // Large system text: two cards per row so labels wrap at word boundaries instead of shrinking.
  const largeText = useWindowDimensions().fontScale >= 1.3;
  const cards: {
    key: QuickFilterType;
    label: string;
    bgColor: string;
    borderColor: string;
    iconColor: string;
    icon: (color: string) => React.ReactNode;
  }[] = [
    {
      key: 'nearCampus',
      label: 'Near Campus',
      bgColor: '#F3F0FF',
      borderColor: '#EDE9FE',
      iconColor: '#7C3AED',
      icon: (color) => <GraduationCap size={22} color={color} strokeWidth={2.2} />,
    },
    {
      key: 'budget',
      label: `Up to\n₹${budgetThreshold.toLocaleString('en-IN')}`,
      bgColor: '#FFF7ED',
      borderColor: '#FED7AA',
      iconColor: '#EA580C',
      icon: (color) => <Wallet size={22} color={color} strokeWidth={2.2} />,
    },
    {
      key: 'girls',
      label: 'Girls PG',
      bgColor: '#FDF2F8',
      borderColor: '#FBCFE8',
      iconColor: '#DB2777',
      icon: (color) => <User size={22} color={color} strokeWidth={2.2} />,
    },
    {
      key: 'boys',
      label: 'Boys PG',
      bgColor: '#EFF6FF',
      borderColor: '#BAE6FD',
      iconColor: '#2563EB',
      icon: (color) => <User size={22} color={color} strokeWidth={2.2} />,
    },
  ];

  return (
    <View style={[styles.container, largeText && styles.containerLarge]}>
      {cards.map((card) => {
        const isActive = activeFilter === card.key;
        return (
          <Pressable
            key={card.key}
            accessibilityRole="button"
            accessibilityLabel={`Filter: ${card.label.replace('\n', ' ')}`}
            accessibilityState={{ selected: isActive }}
            onPress={() => onSelectFilter(card.key)}
            style={[styles.cardPressable, largeText && styles.cardPressableLarge]}
          >
            <View
              style={[
                styles.card,
                { backgroundColor: card.bgColor, borderColor: card.borderColor },
                isActive && styles.cardActive,
              ]}
            >
              <View style={styles.iconContainer}>{card.icon(card.iconColor)}</View>
              <Text style={styles.cardLabel}>{card.label}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginVertical: 10,
    paddingHorizontal: 20,
  },
  containerLarge: { flexWrap: 'wrap', alignItems: 'stretch' },
  cardPressable: {
    flex: 1,
  },
  cardPressableLarge: { flexBasis: '45%' },
  card: {
    flexGrow: 1,
    width: '100%',
    minHeight: 84,
    borderRadius: 18,
    paddingVertical: 10,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  cardActive: {
    borderColor: '#7C3AED',
    borderWidth: 2,
  },
  cardPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.98 }],
  },
  iconContainer: {
    marginBottom: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardLabel: {
    fontSize: 11,
    fontFamily: t.fonts.bold,
    color: '#0F172A',
    textAlign: 'center',
    lineHeight: 14,
  },
});
