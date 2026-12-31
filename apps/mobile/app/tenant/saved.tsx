import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowRight, Bookmark, CheckCircle2, Trash2 } from 'lucide-react-native';
import { SAVED_PROPERTY_LIMIT, type SavedPropertyEntry } from '../../../saved-properties';
import { propertyRoute } from '../../src/lib/linking';
import { PublicPropertyCard } from '../../src/components/public-property-card';
import { BottomTabBar } from '../../src/components/bottom-tab-bar';
import { StyledPressable } from '../../src/components/styled-pressable';
import { Button, Card, EmptyState } from '../../src/components/ui';
import { useOptionalAuth } from '../../src/providers/auth-context';
import { useSavedProperties } from '../../src/providers/saved-properties-context';
import { useSession } from '../../src/providers/session-context';
import { tokens as t } from '../../src/theme';

export default function TenantSavedScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const auth = useOptionalAuth();
  const status = auth?.status ?? 'guest';
  const user = auth?.user ?? null;
  const { setIntendedDestination } = useSession();
  const saved = useSavedProperties();
  const [refreshing, setRefreshing] = useState(false);

  const cardWidth = Math.max(240, width - t.spacing.lg * 2);
  const mode = saved?.mode ?? (status === 'loading' ? 'loading' : 'guest');
  const items = saved?.list.data?.items ?? [];
  const total = saved?.list.data?.total ?? items.length;
  const limit = saved?.list.data?.limit ?? SAVED_PROPERTY_LIMIT;

  const handleSignIn = () => {
    setIntendedDestination('/tenant/saved');
    router.push('/auth/login');
  };

  const handleSignUp = () => {
    setIntendedDestination('/tenant/saved');
    router.push('/auth/signup');
  };

  const onRefresh = useCallback(async () => {
    if (!saved) return;
    setRefreshing(true);
    try {
      saved.list.refetch();
    } finally {
      setRefreshing(false);
    }
  }, [saved]);

  if (
    mode === 'loading' ||
    (mode === 'tenant' && saved?.list.status === 'loading' && !saved.list.data)
  ) {
    return (
      <View style={[styles.center, { paddingBottom: insets.bottom }]} testID="saved-loading">
        <ActivityIndicator
          size="large"
          color={t.colors.violet}
          accessibilityLabel="Loading saved stays"
        />
        <Text style={styles.statusText}>Loading your saved stays…</Text>
      </View>
    );
  }

  if (mode === 'guest') {
    return (
      <View style={styles.screenWrapper}>
        <ScrollView
          contentContainerStyle={[
            styles.container,
            { paddingBottom: insets.bottom + t.spacing.lg },
          ]}
        >
          <View style={styles.guestCard} testID="saved-guest-prompt">
            <View style={styles.iconCircle}>
              <Bookmark size={28} color={t.colors.violet} accessible={false} />
            </View>
            <Text accessibilityRole="header" style={styles.guestTitle}>
              Save your favourite stays
            </Text>
            <Text style={styles.guestDescription}>
              Sign in to shortlist student PGs near your campus, compare your saved stays, and
              request visits.
            </Text>
            <View style={styles.benefitsList}>
              <View style={styles.benefitItem}>
                <CheckCircle2 size={16} color={t.colors.successText} accessible={false} />
                <Text style={styles.benefitText}>
                  Keep a curated shortlist synced across devices
                </Text>
              </View>
              <View style={styles.benefitItem}>
                <CheckCircle2 size={16} color={t.colors.successText} accessible={false} />
                <Text style={styles.benefitText}>
                  Compare rents, deposits, and student amenities
                </Text>
              </View>
            </View>
            <View style={styles.guestActionBlock}>
              <Button label="Sign in to your account" variant="primary" onPress={handleSignIn} />
              <Button label="Create student account" variant="secondary" onPress={handleSignUp} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Continue exploring stays"
                onPress={() => router.replace('/')}
                style={styles.continueExploringBtn}
              >
                <Text style={styles.continueExploringText}>Continue exploring</Text>
                <ArrowRight size={14} color={t.colors.slate} accessible={false} />
              </Pressable>
            </View>
          </View>
        </ScrollView>
        <BottomTabBar activeTab="saved" />
      </View>
    );
  }

  if (mode === 'unavailable' || !saved) {
    return (
      <View
        style={[styles.center, { paddingBottom: insets.bottom }]}
        testID="saved-unavailable-role"
      >
        <EmptyState
          title="Saved stays are for student accounts"
          message={
            user && user.role !== 'tenant'
              ? 'Switch to a student account to save and manage shortlisted stays.'
              : 'Saved properties are currently unavailable.'
          }
        />
        <Button label="Explore stays" variant="secondary" onPress={() => router.replace('/')} />
      </View>
    );
  }

  if (saved.list.status === 'error' && !saved.list.data) {
    return (
      <View style={[styles.center, { paddingBottom: insets.bottom }]} testID="saved-error">
        <EmptyState
          title="Couldn’t load your saved stays"
          message="Check your connection and try again."
        />
        <Button label="Retry" variant="primary" onPress={() => saved.list.refetch()} />
      </View>
    );
  }

  const renderItem = ({ item }: { item: SavedPropertyEntry }) => {
    if (item.available && item.property) {
      const prop = item.property;
      return (
        <PublicPropertyCard
          item={prop}
          imageWidth={cardWidth}
          saved={saved.isSaved(prop.id)}
          savePending={saved.isPending(prop.id)}
          saveDisabled={!saved.ready}
          showSave
          onPress={(selected) =>
            router.push(propertyRoute({ slug: selected.slug, institutionId: null }) as Href)
          }
          onSaveAttempt={(selected) => saved.toggle({ id: selected.id, name: selected.name })}
        />
      );
    }

    const pending = saved.isPending(item.property_id);
    return (
      <Card style={styles.unavailableCard} testID="saved-unavailable-entry">
        <View style={styles.unavailableContent}>
          <Text style={styles.unavailableTitle}>This stay is no longer available</Text>
          <Text style={styles.unavailableBody}>
            The listing was removed or hidden by its owner or DormioStay.
          </Text>
        </View>
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel="Remove unavailable stay from saved"
          accessibilityState={{ busy: pending, disabled: pending }}
          disabled={pending}
          onPress={() => saved.remove({ id: item.property_id, name: null })}
          style={[styles.removeBtn, pending && styles.removeBtnDisabled]}
          pressedStyle={pending ? null : styles.removeBtnPressed}
        >
          <Trash2 size={16} color={t.colors.errorText} accessible={false} />
          <Text style={styles.removeBtnText}>{pending ? 'Removing…' : 'Remove'}</Text>
        </StyledPressable>
      </Card>
    );
  };

  return (
    <FlatList
      testID="saved-list"
      data={items}
      keyExtractor={(entry) => entry.property_id}
      renderItem={renderItem}
      ItemSeparatorComponent={() => <View style={{ height: t.spacing.md }} />}
      contentContainerStyle={[
        styles.listContent,
        { paddingBottom: Math.max(insets.bottom, t.spacing.lg) + t.spacing.lg },
      ]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing || saved.list.isFetching}
          onRefresh={() => void onRefresh()}
          tintColor={t.colors.violet}
        />
      }
      ListHeaderComponent={
        items.length > 0 || saved.list.refreshError ? (
          <View style={styles.headerMeta}>
            {saved.list.refreshError ? (
              <View
                style={styles.refreshErrorBanner}
                accessibilityLiveRegion="polite"
                testID="saved-refresh-error"
              >
                <Text style={styles.refreshErrorText}>{saved.list.refreshError}</Text>
                <Button label="Retry" variant="secondary" onPress={() => saved.list.refetch()} />
              </View>
            ) : null}
            {items.length > 0 ? (
              <Text style={styles.countText}>
                {total} of {limit} saved
              </Text>
            ) : null}
            {items.length > 0 && total >= limit ? (
              <Text style={styles.limitNote}>
                You’ve reached the {limit}-stay limit. Remove a stay to save another.
              </Text>
            ) : null}
          </View>
        ) : null
      }
      ListEmptyComponent={
        <View style={styles.emptyWrap} testID="saved-empty">
          <View style={styles.iconCircle}>
            <Bookmark size={28} color={t.colors.violet} accessible={false} />
          </View>
          <Text accessibilityRole="header" style={styles.guestTitle}>
            No saved stays yet
          </Text>
          <Text style={styles.guestDescription}>
            Tap the heart on any stay you like to compare options here.
          </Text>
          <Button label="Browse stays" variant="primary" onPress={() => router.replace('/')} />
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  screenWrapper: {
    flex: 1,
    backgroundColor: t.colors.surface,
  },
  container: {
    flexGrow: 1,
    backgroundColor: t.colors.surface,
    padding: t.spacing.lg,
    justifyContent: 'center',
  },
  center: {
    flex: 1,
    backgroundColor: t.colors.surface,
    padding: t.spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing.md,
  },
  statusText: {
    fontFamily: t.fonts.medium,
    fontSize: 15,
    color: t.colors.slate,
  },
  listContent: {
    flexGrow: 1,
    backgroundColor: t.colors.surface,
    paddingHorizontal: t.spacing.lg,
    paddingTop: t.spacing.md,
  },
  headerMeta: {
    marginBottom: t.spacing.md,
    gap: 8,
  },
  refreshErrorBanner: {
    padding: t.spacing.md,
    borderRadius: t.radius.control,
    backgroundColor: t.colors.pastelPurple,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    gap: t.spacing.xs,
  },
  refreshErrorText: {
    fontFamily: t.fonts.medium,
    fontSize: 13,
    color: t.colors.errorText,
  },
  countText: {
    fontFamily: t.fonts.medium,
    fontSize: 13,
    color: t.colors.slate,
  },
  limitNote: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    color: t.colors.warningText,
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
    gap: t.spacing.md,
    paddingVertical: t.spacing.xl,
  },
  unavailableCard: {
    padding: t.spacing.md,
    gap: t.spacing.sm,
    backgroundColor: t.colors.pastelPurple,
  },
  unavailableContent: {
    gap: 4,
  },
  unavailableTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    color: t.colors.navy,
  },
  unavailableBody: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    color: t.colors.charcoal,
  },
  removeBtn: {
    alignSelf: 'flex-start',
    minHeight: t.target,
    minWidth: t.target,
    paddingHorizontal: t.spacing.md,
    borderRadius: t.radius.control,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  removeBtnDisabled: { opacity: 0.55 },
  removeBtnPressed: { opacity: 0.75 },
  removeBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    color: t.colors.errorText,
  },
  guestCard: {
    backgroundColor: t.colors.surface,
    borderRadius: t.radius.card,
    padding: t.spacing.lg,
    gap: t.spacing.md,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  guestTitle: {
    fontFamily: t.fonts.heading,
    fontSize: 22,
    color: t.colors.navy,
    textAlign: 'center',
  },
  guestDescription: {
    fontFamily: t.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.slate,
    textAlign: 'center',
  },
  benefitsList: {
    gap: t.spacing.xs,
  },
  benefitItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing.xs,
  },
  benefitText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 13,
    color: t.colors.charcoal,
  },
  guestActionBlock: {
    gap: t.spacing.sm,
    marginTop: t.spacing.xs,
  },
  continueExploringBtn: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  continueExploringText: {
    fontFamily: t.fonts.medium,
    fontSize: 14,
    color: t.colors.slate,
  },
});
