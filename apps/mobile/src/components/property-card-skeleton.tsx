import { View, StyleSheet } from 'react-native';
import { tokens as t } from '../theme';

export function PropertyCardSkeleton() {
  return (
    <View style={styles.card} accessibilityLabel="Loading property listing">
      {/* 4:3 Aspect Ratio Image Skeleton */}
      <View style={styles.imageContainer} />

      {/* Body Details Skeleton */}
      <View style={styles.body}>
        <View style={[styles.skeletonBlock, { width: '75%', height: 18 }]} />
        <View style={[styles.skeletonBlock, { width: '50%', height: 14 }]} />
        <View style={[styles.skeletonBlock, { width: '40%', height: 12 }]} />
        <View style={styles.divider} />
        <View style={styles.footerRow}>
          <View style={[styles.skeletonBlock, { width: 90, height: 20 }]} />
          <View style={[styles.skeletonBlock, { width: 70, height: 24 }]} />
        </View>
      </View>

      {/* Crisp Border Overlay */}
      <View pointerEvents="none" style={styles.borderOverlay} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    overflow: 'hidden',
  },
  borderOverlay: {
    ...StyleSheet.absoluteFill,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    zIndex: 10,
  },
  imageContainer: {
    width: '100%',
    aspectRatio: 4 / 3,
    backgroundColor: t.colors.surfaceMuted,
  },
  body: {
    padding: 14,
    gap: 8,
  },
  skeletonBlock: {
    backgroundColor: t.colors.surfaceMuted,
    borderRadius: t.radius.small,
  },
  divider: {
    height: 1,
    backgroundColor: t.colors.border,
    marginVertical: 2,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
