// T-27M immersive photo gallery and full-screen viewer. Only the listing's real, active photos are
// shown (cover first, then the Owner's order); nothing is duplicated or invented.
import { forwardRef, useCallback, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  FlatList,
  PixelRatio,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { Image } from 'expo-image';
import { ChevronLeft, ChevronRight, Home, ImageOff, Images } from 'lucide-react-native';
import type { GalleryPhoto } from '../../../../property-detail';
import { useReducedMotion } from '../../hooks/use-reduced-motion';
import { tokens as t } from '../../theme';
import { publicImageUri } from '../public-property-card';
import { Lightbox } from '../overlay';
import { Button } from '../ui';

/** A bounded Cloudinary width for the rendered size; non-HTTPS URLs are treated as missing. */
export function galleryImageUri(url: string, widthDp: number): string | null {
  return publicImageUri(url, Math.min(1600, widthDp * PixelRatio.get()));
}

function Photo({
  photo,
  width,
  height,
  fit,
  dark = false,
}: {
  photo: GalleryPhoto;
  width: number;
  height: number;
  fit: 'cover' | 'contain';
  dark?: boolean;
}) {
  const uri = galleryImageUri(photo.url, width);
  const [failed, setFailed] = useState(false);
  if (!uri || failed) {
    return (
      <View
        style={[styles.missing, { width, height }, dark && styles.missingDark]}
        accessible
        accessibilityLabel={`${photo.alt}. Photo unavailable`}
      >
        <ImageOff size={28} color={dark ? t.colors.lavender : t.colors.slate} accessible={false} />
        <Text style={[styles.missingText, dark && { color: t.colors.lavender }]}>
          Photo unavailable
        </Text>
      </View>
    );
  }
  return (
    <Image
      source={{ uri }}
      style={{ width, height }}
      contentFit={fit}
      transition={0}
      cachePolicy="memory-disk"
      accessible
      accessibilityLabel={photo.alt}
      onError={() => setFailed(true)}
    />
  );
}

export interface PropertyGalleryProps {
  photos: readonly GalleryPhoto[];
  height: number;
  onOpen: (index: number) => void;
}

/** Swipeable hero gallery with the real photo position and count. */
export const PropertyGallery = forwardRef<View, PropertyGalleryProps>(function PropertyGallery(
  { photos, height, onOpen },
  openerRef,
) {
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const list = useRef<FlatList<GalleryPhoto>>(null);
  const [index, setIndex] = useState(0);
  const [pillPressed, setPillPressed] = useState(false);
  const count = photos.length;

  const goTo = useCallback(
    (next: number) => {
      const bounded = Math.max(0, Math.min(count - 1, next));
      setIndex(bounded);
      list.current?.scrollToIndex({ index: bounded, animated: !reduced });
    },
    [count, reduced],
  );

  if (count === 0) {
    return (
      <View
        style={[styles.empty, { height }]}
        accessible
        accessibilityLabel="No photos have been added for this stay yet"
      >
        <Home size={36} color={t.colors.violet} accessible={false} />
        <Text style={styles.emptyText}>No photos yet</Text>
      </View>
    );
  }

  const onScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(event.nativeEvent.contentOffset.x / Math.max(1, width));
    if (next !== index) setIndex(Math.max(0, Math.min(count - 1, next)));
  };

  return (
    <View style={{ height, width }}>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Property photos"
        accessibilityValue={{ text: `Photo ${index + 1} of ${count}: ${photos[index]?.alt ?? ''}` }}
        accessibilityHint="Swipe up or down to change photo. Double-tap to view full screen."
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }, { name: 'activate' }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'increment') goTo(index + 1);
          else if (event.nativeEvent.actionName === 'decrement') goTo(index - 1);
          else onOpen(index);
        }}
        style={StyleSheet.absoluteFill}
      >
        <FlatList
          ref={list}
          data={photos as GalleryPhoto[]}
          keyExtractor={(photo) => photo.id}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={onScrollEnd}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          initialNumToRender={1}
          windowSize={3}
          renderItem={({ item, index: i }) => (
            <Pressable
              onPress={() => onOpen(i)}
              importantForAccessibility="no-hide-descendants"
              accessibilityElementsHidden
            >
              <Photo photo={item} width={width} height={height} fit="cover" />
            </Pressable>
          )}
        />
      </View>
      <View pointerEvents="box-none" style={styles.overlayRow}>
        <Pressable
          ref={openerRef}
          accessibilityRole="button"
          accessibilityLabel={`View all ${count} ${count === 1 ? 'photo' : 'photos'} full screen`}
          onPress={() => onOpen(index)}
          onPressIn={() => setPillPressed(true)}
          onPressOut={() => setPillPressed(false)}
          style={[styles.pill, pillPressed && styles.pressed]}
        >
          <Images size={15} color={t.colors.navy} accessible={false} />
          <Text style={styles.pillText}>View photos</Text>
        </Pressable>

        {count > 1 ? (
          <View
            style={styles.dotsPill}
            accessible={false}
            importantForAccessibility="no-hide-descendants"
          >
            {Array.from({ length: Math.min(count, 7) }, (_, idx) => {
              const active =
                count > 7
                  ? Math.round((index / Math.max(1, count - 1)) * 6) === idx
                  : idx === index;
              return <View key={idx} style={[styles.dot, active && styles.dotActive]} />;
            })}
          </View>
        ) : null}

        <View style={styles.counter} accessible={false} importantForAccessibility="no">
          <Text style={styles.counterText}>{`${index + 1} / ${count}`}</Text>
        </View>
      </View>
    </View>
  );
});

export interface PhotoViewerProps {
  photos: readonly GalleryPhoto[];
  visible: boolean;
  initialIndex: number;
  onClose: () => void;
  returnFocus?: React.RefObject<View | null>;
}

/** Full-screen viewer: swipe, previous/next buttons, close, Android Back, announced position. */
export function PhotoViewer({
  photos,
  visible,
  initialIndex,
  onClose,
  returnFocus,
}: PhotoViewerProps) {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const list = useRef<FlatList<GalleryPhoto>>(null);
  const count = photos.length;
  const [index, setIndex] = useState(initialIndex);

  // Each opening starts at the chosen photo (state adjusted during render, not in an effect).
  const [openedAt, setOpenedAt] = useState<number | null>(null);
  const opening = visible ? initialIndex : null;
  if (opening !== openedAt) {
    setOpenedAt(opening);
    if (opening !== null) setIndex(Math.max(0, Math.min(count - 1, opening)));
  }

  const goTo = (next: number) => {
    const bounded = Math.max(0, Math.min(count - 1, next));
    if (bounded === index) return;
    setIndex(bounded);
    list.current?.scrollToIndex({ index: bounded, animated: !reduced });
    AccessibilityInfo.announceForAccessibility(`Photo ${bounded + 1} of ${count}`);
  };

  if (count === 0) return null;
  const photoHeight = Math.max(200, height * 0.68);
  const current = photos[index];
  return (
    <Lightbox
      visible={visible}
      title={`Photo ${index + 1} of ${count}`}
      closeLabel="Close photo viewer"
      onClose={onClose}
      {...(returnFocus ? { returnFocus } : {})}
    >
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <FlatList
          ref={list}
          data={photos as GalleryPhoto[]}
          keyExtractor={(photo) => photo.id}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={Math.max(0, Math.min(count - 1, initialIndex))}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={(event) => {
            const next = Math.round(event.nativeEvent.contentOffset.x / Math.max(1, width));
            if (next !== index) {
              setIndex(next);
              AccessibilityInfo.announceForAccessibility(`Photo ${next + 1} of ${count}`);
            }
          }}
          windowSize={3}
          renderItem={({ item, index: i }) => (
            <View
              style={{ width, height: photoHeight, justifyContent: 'center' }}
              importantForAccessibility={i === index ? 'auto' : 'no-hide-descendants'}
              accessibilityElementsHidden={i !== index}
            >
              <Photo photo={item} width={width} height={photoHeight} fit="contain" dark />
            </View>
          )}
        />
      </View>
      <Text style={styles.caption} accessibilityLiveRegion="polite">
        {current?.alt}
      </Text>
      <View style={styles.viewerControls}>
        <Button
          label="Previous photo"
          variant="secondary"
          disabled={index === 0}
          icon={<ChevronLeft size={20} color={t.colors.navy} accessible={false} />}
          onPress={() => goTo(index - 1)}
        />
        <Button
          label="Next photo"
          variant="secondary"
          disabled={index >= count - 1}
          icon={<ChevronRight size={20} color={t.colors.navy} accessible={false} />}
          onPress={() => goTo(index + 1)}
        />
      </View>
    </Lightbox>
  );
}

const styles = StyleSheet.create({
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing.sm,
    backgroundColor: t.colors.pastelPurple,
  },
  emptyText: { fontFamily: t.fonts.bold, fontSize: 16, color: t.colors.navy },
  missing: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing.sm,
    backgroundColor: t.colors.cardBorder,
  },
  missingDark: { backgroundColor: 'rgba(255,255,255,0.06)' },
  missingText: { fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.navy },
  overlayRow: {
    position: 'absolute',
    left: t.spacing.md,
    right: t.spacing.md,
    bottom: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing.sm,
  },
  pill: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: t.radius.full,
    backgroundColor: 'rgba(255,255,255,0.94)',
  },
  pillText: { fontFamily: t.fonts.bold, fontSize: 13, color: t.colors.navy, flexShrink: 1 },
  dotsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: t.radius.full,
    backgroundColor: 'rgba(15,23,42,0.45)',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.5)',
  },
  dotActive: {
    width: 15,
    backgroundColor: t.colors.surface,
  },
  counter: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: t.radius.full,
    backgroundColor: 'rgba(23,25,35,0.72)',
  },
  counterText: { fontFamily: t.fonts.bold, fontSize: 12.5, color: t.colors.surface },
  caption: {
    fontFamily: t.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: t.colors.lavender,
    textAlign: 'center',
    paddingHorizontal: t.spacing.xl,
    paddingVertical: t.spacing.md,
  },
  viewerControls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: t.spacing.md,
    paddingHorizontal: t.spacing.lg,
    paddingBottom: t.spacing.lg,
  },
  pressed: { opacity: 0.85 },
});
