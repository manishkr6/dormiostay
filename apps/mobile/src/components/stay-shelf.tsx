import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { ScrollView } from 'react-native';
import { ArrowRight } from 'lucide-react-native';
import type { PublicPropertySearchItem } from '../../../discovery-search';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { tokens as t } from '../theme';
import { HomeStayCard, HomeStayCardSkeleton, type HomeStayCardActions } from './home-stay-card';

const GAP = 12;
const MARGIN = 20;
const TRACK = 56;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Stay cards leave about a quarter of the screen to the next one, which shows the row scrolls. */
export function shelfSizes(screenWidth: number, count: number) {
  const card = clamp(Math.round(screenWidth * 0.62), 208, 264);
  const end = clamp(Math.round(screenWidth * 0.46), 156, 168);
  const content = 2 * MARGIN + count * (card + GAP) + end;
  const max = Math.max(0, content - screenWidth);
  // Each stay in turn, then the true end of the row: the end card is narrower than a stay, so a
  // plain interval would leave it cut off.
  const stops = Array.from({ length: count }, (_, i) => i * (card + GAP)).filter((x) => x < max);
  return { card, end, content, max, stops: [...stops, max] };
}

function ExploreAllCard({ width, onPress }: { width: number; onPress: () => void }) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Explore all stays, full list and map"
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[styles.end, { width }, pressed ? { opacity: 0.75 } : null]}
      testID="explore-all-card"
    >
      <View style={styles.endIcon}>
        <ArrowRight size={20} color={t.colors.surface} accessible={false} />
      </View>
      <Text style={styles.endTitle} maxFontSizeMultiplier={1.6}>
        Explore all
      </Text>
      <Text style={styles.endText} maxFontSizeMultiplier={1.6}>
        Full list & map
      </Text>
    </Pressable>
  );
}

export interface StayShelfProps {
  items: readonly PublicPropertySearchItem[];
  /** Names the current search; the row goes back to its start when this changes. */
  searchKey: string;
  cardActions: (item: PublicPropertySearchItem) => HomeStayCardActions;
  onExploreAll: () => void;
}

/** One row of equally tall stay cards, ending in a way to the full list. */
export function StayShelf({ items, searchKey, cardActions, onExploreAll }: StayShelfProps) {
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const sizes = useMemo(() => shelfSizes(width, items.length), [width, items.length]);
  const scroller = useRef<ScrollView>(null);
  const [offset] = useState(() => new Animated.Value(0));
  const [onScroll] = useState(() =>
    Animated.event([{ nativeEvent: { contentOffset: { x: offset } } }], { useNativeDriver: true }),
  );

  const shownKey = useRef(searchKey);
  useEffect(() => {
    if (shownKey.current === searchKey) return;
    shownKey.current = searchKey;
    scroller.current?.scrollTo({ x: 0, animated: !reduced });
  }, [searchKey, reduced]);

  const segment = Math.max(14, Math.round((TRACK * width) / sizes.content));
  return (
    <View>
      <Animated.ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToOffsets={sizes.stops}
        snapToAlignment="start"
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={styles.row}
        accessibilityRole="list"
        accessibilityLabel="Stays, scrolls sideways"
        testID="stay-shelf"
      >
        {items.map((item) => (
          <HomeStayCard
            key={item.id}
            item={item}
            variant="shelf"
            width={sizes.card}
            {...cardActions(item)}
          />
        ))}
        <ExploreAllCard width={sizes.end} onPress={onExploreAll} />
      </Animated.ScrollView>
      {items.length >= 2 && sizes.max > 0 && (
        <View
          style={styles.track}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          testID="shelf-progress"
        >
          <Animated.View
            style={[
              styles.segment,
              {
                width: segment,
                transform: [
                  {
                    translateX: offset.interpolate({
                      inputRange: [0, sizes.max],
                      outputRange: [0, TRACK - segment],
                      extrapolate: 'clamp',
                    }),
                  },
                ],
              },
            ]}
          />
        </View>
      )}
    </View>
  );
}

/** Holds the same space as the loaded row. */
export function StayShelfSkeleton() {
  const { width } = useWindowDimensions();
  const { card } = shelfSizes(width, 2);
  return (
    <View
      accessible
      accessibilityLabel="Loading stays"
      accessibilityLiveRegion="polite"
      style={styles.loading}
    >
      <View style={styles.row}>
        {[0, 1, 2].map((key) => (
          <HomeStayCardSkeleton key={key} width={card} />
        ))}
      </View>
      <View style={[styles.track, { opacity: 0 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  // Stretch makes every card as tall as the tallest; the padding leaves room for the shadows.
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: GAP,
    paddingHorizontal: MARGIN,
    paddingTop: 4,
    paddingBottom: 14,
  },
  loading: { overflow: 'hidden' },
  end: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    padding: 12,
    borderRadius: t.radius.card,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.pastelPurple,
  },
  endIcon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
    borderRadius: 22,
    backgroundColor: t.colors.violet,
  },
  endTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    lineHeight: 22,
    textAlign: 'center',
    color: t.colors.navy,
  },
  endText: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
    color: '#475569',
  },
  track: {
    width: TRACK,
    height: 3,
    alignSelf: 'center',
    overflow: 'hidden',
    borderRadius: 2,
    backgroundColor: t.colors.cardOutline,
  },
  segment: { height: 3, borderRadius: 2, backgroundColor: t.colors.violet },
});
