import { FlatList, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { PublicPropertySearchItem } from '../../../discovery-search';
import { tokens as t } from '../theme';
import { HomeSectionHeader } from './home-section-header';
import { HomeStayCard, type HomeStayCardActions } from './home-stay-card';

const GAP = 12;

export interface FeaturedResidencesCarouselProps {
  /** Live featured placements. Without any, the whole section is left out. */
  items: readonly PublicPropertySearchItem[];
  cardActions: (item: PublicPropertySearchItem) => HomeStayCardActions;
  /** Opens the full list of featured placements, once there is one to open. */
  onSeeAll?: () => void;
}

/** Swipeable row of paid placements, always labelled as sponsored and separate from Verified. */
export function FeaturedResidencesCarousel({
  items,
  cardActions,
  onSeeAll,
}: FeaturedResidencesCarouselProps) {
  const { width } = useWindowDimensions();
  if (items.length === 0) return null;
  // Part of the next card stays visible, which shows that the row can be swiped.
  const cardWidth = Math.min(width - 60, 340);

  return (
    <View style={styles.section}>
      <HomeSectionHeader
        title="Featured Residences"
        link={
          onSeeAll && {
            label: 'See all',
            accessibilityLabel: 'See all featured residences',
            onPress: onSeeAll,
          }
        }
      />
      <Text style={styles.sponsored}>Sponsored</Text>
      <FlatList
        horizontal
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <HomeStayCard item={item} variant="wide" width={cardWidth} {...cardActions(item)} />
        )}
        ItemSeparatorComponent={() => <View style={{ width: GAP }} />}
        showsHorizontalScrollIndicator={false}
        snapToInterval={cardWidth + GAP}
        decelerationRate="fast"
        contentContainerStyle={styles.list}
        initialNumToRender={2}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingTop: 16 },
  sponsored: {
    marginTop: -8,
    paddingHorizontal: 20,
    fontFamily: t.fonts.medium,
    fontSize: 12,
    color: t.colors.slate,
  },
  list: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12 },
});
