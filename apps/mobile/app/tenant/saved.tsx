import { useCallback, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Heart,
  SearchX,
  Trash2,
} from 'lucide-react-native';
import { SAVED_PROPERTY_LIMIT, type SavedPropertyEntry } from '../../../saved-properties';
import { BottomTabBar } from '../../src/components/bottom-tab-bar';
import { useFloatingTabBarSpace } from '../../src/components/floating-tab-bar';
import {
  arrangeSaved,
  PillButton,
  SAVED_GUTTER,
  SavedFilterRow,
  SavedHeader,
  SavedMetaRow,
  SavedStateCard,
  type SavedFilter,
  type SavedSort,
} from '../../src/components/saved/saved-screen-parts';
import { SavedStayCard } from '../../src/components/saved/saved-stay-card';
import { StyledPressable } from '../../src/components/styled-pressable';
import { tenantCard } from '../../src/components/tenant-ui';
import { Button } from '../../src/components/ui';
import { propertyRoute } from '../../src/lib/linking';
import { useOptionalAuth } from '../../src/providers/auth-context';
import { useSavedProperties } from '../../src/providers/saved-properties-context';
import { useSession } from '../../src/providers/session-context';
import { tokens as t } from '../../src/theme';

const CANVAS_BG = '#f6f6fb';

/** The header with one card under it, for everything but the list. */
function StatePage({ bottomSpace, children }: { bottomSpace: number; children: ReactNode }) {
  return (
    <View style={styles.screen}>
      <SavedHeader quota={null} />
      <ScrollView
        style={styles.canvas}
        contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
      >
        {children}
      </ScrollView>
    </View>
  );
}

export default function TenantSavedScreen() {
  const router = useRouter();
  const tabBarSpace = useFloatingTabBarSpace();
  const auth = useOptionalAuth();
  const status = auth?.status ?? 'guest';
  const user = auth?.user ?? null;
  const { setIntendedDestination } = useSession();
  const saved = useSavedProperties();
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<SavedFilter>('all');
  const [sort, setSort] = useState<SavedSort>('recent');

  // Dark status bar icons on the white header; other screens may have left them light.
  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle('dark', true);
    }, []),
  );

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
      <StatePage bottomSpace={tabBarSpace}>
        <View style={styles.loadingCard} testID="saved-loading">
          <ActivityIndicator
            size="small"
            color={t.colors.violet}
            accessibilityLabel="Loading saved stays"
          />
          <Text style={styles.loadingText}>Loading your saved stays…</Text>
        </View>
      </StatePage>
    );
  }

  if (mode === 'guest') {
    return (
      <View style={styles.screen}>
        <StatePage bottomSpace={t.spacing.lg}>
          <SavedStateCard
            testID="saved-guest-prompt"
            icon={<Bookmark size={24} color={t.colors.violet} accessible={false} />}
            title="Save your favourite stays"
            message="Sign in to shortlist student PGs near your campus, compare your saved stays, and request visits."
          >
            <View style={styles.benefit}>
              <CheckCircle2 size={16} color={t.colors.successText} accessible={false} />
              <Text style={styles.benefitText}>Keep a curated shortlist synced across devices</Text>
            </View>
            <View style={styles.benefit}>
              <CheckCircle2 size={16} color={t.colors.successText} accessible={false} />
              <Text style={styles.benefitText}>Compare rents, deposits, and student amenities</Text>
            </View>
            <Button label="Sign in to your account" variant="primary" onPress={handleSignIn} />
            <Button label="Create student account" variant="secondary" onPress={handleSignUp} />
            <StyledPressable
              accessibilityRole="button"
              accessibilityLabel="Continue exploring stays"
              onPress={() => router.replace('/')}
              style={styles.textButton}
              pressedStyle={styles.pressed}
            >
              <Text style={styles.textButtonLabel}>Continue exploring</Text>
              <ArrowRight size={14} color={t.colors.slate} accessible={false} />
            </StyledPressable>
          </SavedStateCard>
        </StatePage>
        <BottomTabBar activeTab="saved" />
      </View>
    );
  }

  if (mode === 'unavailable' || !saved) {
    return (
      <StatePage bottomSpace={tabBarSpace}>
        <SavedStateCard
          testID="saved-unavailable-role"
          icon={<Bookmark size={24} color={t.colors.violet} accessible={false} />}
          title="Saved stays are for student accounts"
          message={
            user && user.role !== 'tenant'
              ? 'Switch to a student account to save and manage shortlisted stays.'
              : 'Saved properties are currently unavailable.'
          }
        >
          <Button label="Explore stays" variant="secondary" onPress={() => router.replace('/')} />
        </SavedStateCard>
      </StatePage>
    );
  }

  if (saved.list.status === 'error' && !saved.list.data) {
    return (
      <StatePage bottomSpace={tabBarSpace}>
        <SavedStateCard
          testID="saved-error"
          icon={<AlertCircle size={24} color={t.colors.errorText} accessible={false} />}
          title="Couldn’t load your saved stays"
          message="Check your connection and try again."
        >
          <Button label="Retry" variant="primary" onPress={() => saved.list.refetch()} />
        </SavedStateCard>
      </StatePage>
    );
  }

  const visible = arrangeSaved(items, filter, sort);

  const renderItem = ({ item }: { item: SavedPropertyEntry }) => {
    if (item.available && item.property) {
      const prop = item.property;
      return (
        <SavedStayCard
          item={prop}
          saved={saved.isSaved(prop.id)}
          savePending={saved.isPending(prop.id)}
          saveDisabled={!saved.ready}
          onPress={(selected) =>
            router.push(propertyRoute({ slug: selected.slug, institutionId: null }) as Href)
          }
          onToggleSave={(selected) => saved.toggle({ id: selected.id, name: selected.name })}
        />
      );
    }

    const pending = saved.isPending(item.property_id);
    return (
      <View style={styles.goneCard} testID="saved-unavailable-entry">
        <View style={styles.goneText}>
          <Text style={styles.goneTitle}>This stay is no longer available</Text>
          <Text style={styles.goneBody}>
            The listing was removed or hidden by its owner or DormioStay.
          </Text>
        </View>
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel="Remove unavailable stay from saved"
          accessibilityState={{ busy: pending, disabled: pending }}
          disabled={pending}
          onPress={() => saved.remove({ id: item.property_id, name: null })}
          style={[styles.removeBtn, pending && styles.dimmed]}
          pressedStyle={pending ? null : styles.pressed}
        >
          <Trash2 size={15} color={t.colors.errorText} accessible={false} />
          <Text style={styles.removeBtnText}>{pending ? 'Removing…' : 'Remove'}</Text>
        </StyledPressable>
      </View>
    );
  };

  return (
    <View style={styles.screen}>
      <SavedHeader quota={{ total, limit }} />
      <FlatList
        testID="saved-list"
        style={styles.canvas}
        data={visible}
        keyExtractor={(entry) => entry.property_id}
        renderItem={renderItem}
        ItemSeparatorComponent={ListGap}
        contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing || saved.list.isFetching}
            onRefresh={() => void onRefresh()}
            tintColor={t.colors.violet}
            colors={[t.colors.violet]}
          />
        }
        ListHeaderComponent={
          items.length > 0 || saved.list.refreshError ? (
            <View style={styles.listHeader}>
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
                <>
                  <SavedFilterRow value={filter} count={items.length} onChange={setFilter} />
                  <SavedMetaRow shown={visible.length} total={total} sort={sort} onSort={setSort} />
                </>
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
          items.length > 0 ? (
            <SavedStateCard
              testID="saved-filtered-empty"
              icon={<SearchX size={24} color={t.colors.violet} accessible={false} />}
              title="No saved stays match this filter"
              message="Your other saved stays are still here."
            >
              <View style={styles.centered}>
                <PillButton label="Clear filters" onPress={() => setFilter('all')} />
              </View>
            </SavedStateCard>
          ) : (
            <SavedStateCard
              testID="saved-empty"
              icon={<Heart size={24} color={t.colors.violet} accessible={false} />}
              title="No saved stays yet"
              message="Tap the heart on any stay you like to compare options here."
            >
              <Button label="Browse stays" variant="primary" onPress={() => router.replace('/')} />
            </SavedStateCard>
          )
        }
      />
    </View>
  );
}

function ListGap() {
  return <View style={styles.gap} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: CANVAS_BG },
  canvas: { flex: 1, backgroundColor: CANVAS_BG },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
    paddingHorizontal: SAVED_GUTTER,
    paddingTop: 10,
  },
  gap: { height: 14 },
  listHeader: { gap: 2, marginBottom: 4 },
  centered: { alignItems: 'center' },
  pressed: { opacity: 0.75 },
  dimmed: { opacity: 0.55 },
  loadingCard: {
    ...tenantCard,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 18,
  },
  loadingText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.navy,
  },
  refreshErrorBanner: {
    gap: 8,
    padding: 12,
    marginBottom: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: t.colors.errorBg,
  },
  refreshErrorText: {
    fontFamily: t.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.errorText,
  },
  limitNote: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 6,
    color: t.colors.warningText,
  },
  goneCard: { ...tenantCard, gap: 10, padding: 14 },
  goneText: { gap: 3 },
  goneTitle: { fontFamily: t.fonts.bold, fontSize: 15, lineHeight: 20, color: t.colors.navy },
  goneBody: { fontFamily: t.fonts.body, fontSize: 13, lineHeight: 18, color: t.colors.slate },
  removeBtn: {
    alignSelf: 'flex-start',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: t.colors.surface,
  },
  removeBtnText: { fontFamily: t.fonts.bold, fontSize: 13.5, color: t.colors.errorText },
  benefit: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  benefitText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.charcoal,
  },
  textButton: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'transparent',
  },
  textButtonLabel: { fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.slate },
});
