import { locationLabels } from '../../../catalog-filters';
import {
  normalizeSearchParams,
  toSearchRouteParams,
  type PublicPropertySearchItem,
  type PublicPropertySearchParams,
} from '../../../discovery-search';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MapPin } from 'lucide-react-native';
import { HomeHero } from './home-hero';
import { QuickFilterCards, type QuickFilterType } from './quick-filter-cards';
import { StayCategoriesSection } from './stay-categories-section';
import { PropertyRailSection } from './handpicked-section';
import { SearchModal, type CatalogSelection } from './search-modal';
import { SearchFilterSheet } from './search-filter-sheet';
import { Screen } from './screen';
import { Button, Card } from './ui';
import { usePublicMasterData } from '../lib/master-data-api';
import {
  FALLBACK_HOMEPAGE,
  useDiscoveryQueryClient,
  usePublicHomepage,
  usePublicPropertySearch,
} from '../lib/public-discovery-api';
import { isDevelopment } from '../lib/config';
import { useSaveAttempt } from '../hooks/use-save-attempt';
import { tokens as t } from '../theme';

/**
 * Explore homepage for guests (`/`) and the Tenant Explore tab. Every section is backed by the
 * public homepage, catalog or search APIs; no sample listings, sponsorship or invented counts.
 */
export function ExploreHome({ bottomPadding = 24 }: { bottomPadding?: number }) {
  const router = useRouter();
  const queryClient = useDiscoveryQueryClient();
  const {
    canSave,
    ready: saveReady,
    isSaved,
    isPending,
    onSaveAttempt,
    gate,
  } = useSaveAttempt({
    returnTo: '/',
  });
  const [selector, setSelector] = useState<'all' | 'campus' | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterTriggerRef = useRef<View>(null);
  // Cancel/Back returns focus to the hero trigger; Apply navigates away, so focus is not restored.
  const [restoreFilterFocus, setRestoreFilterFocus] = useState(true);

  const homepageQuery = usePublicHomepage();
  const homepage = homepageQuery.data ?? FALLBACK_HOMEPAGE;
  const budget = homepage.budget_threshold;

  const verifiedParams: PublicPropertySearchParams = { verified_only: true, sort: 'recent' };
  const budgetParams: PublicPropertySearchParams = { max_rent: budget, sort: 'price_asc' };
  const verified = usePublicPropertySearch(verifiedParams);
  const budgetFriendly = usePublicPropertySearch(budgetParams);
  const { locations } = usePublicMasterData(['locations']);
  const labels = locationLabels(locations.data ?? []);
  const areas = (locations.data ?? [])
    .filter((row) => row.type === 'city' || row.type === 'neighbourhood')
    .sort((a, b) => a.display_order - b.display_order);

  const openResults = (params: PublicPropertySearchParams) =>
    router.push({ pathname: '/search', params: toSearchRouteParams(params) });
  const openProperty = (item: PublicPropertySearchItem) =>
    router.push({ pathname: '/properties/[slug]', params: { slug: item.slug } });

  const onQuickFilter = (key: QuickFilterType) => {
    if (key === 'nearCampus') setSelector('campus');
    else if (key === 'budget') openResults({ max_rent: budget });
    else openResults({ gender_policy: key });
  };

  const onSelectCatalog = (selection: CatalogSelection) => {
    setSelector(null);
    if (selection.kind === 'location') openResults({ location_id: selection.location_id });
    else if (selection.kind === 'institution')
      // Distance sort only when the campus has public coordinates; otherwise the API refuses it.
      openResults({
        institution_id: selection.institution_id,
        ...(selection.has_coordinates ? { sort: 'distance' as const } : {}),
      });
    else openResults({ location_query: selection.location_query });
  };

  const refreshing =
    homepageQuery.isRefetching || verified.isRefetching || budgetFriendly.isRefetching;

  return (
    <View style={styles.wrapper}>
      <Screen
        bleedTop
        safeBottom={false}
        noPadding
        refreshing={refreshing}
        onRefresh={() => {
          void queryClient.invalidateQueries({ queryKey: ['public'] });
        }}
      >
        <HomeHero
          heroTitle={homepage.hero_title}
          heroSubtitle={homepage.hero_subtitle}
          onOpenSearch={() => setSelector('all')}
          onOpenLocation={() => setSelector('all')}
          filterButtonRef={filterTriggerRef}
          onOpenFilters={() => {
            setRestoreFilterFocus(true);
            setFiltersOpen(true);
          }}
        />

        <QuickFilterCards onSelectFilter={onQuickFilter} budgetThreshold={budget} />

        <PropertyRailSection
          title="Verified stays"
          subtitle="Recently updated listings checked by DormioStay"
          seeAllLabel="See all verified stays"
          items={verified.data?.items}
          isLoading={verified.isLoading}
          error={verified.error}
          onRetry={() => void verified.refetch()}
          onSeeAll={() => openResults({ verified_only: true })}
          onSelectProperty={openProperty}
          onSaveAttempt={onSaveAttempt}
          isSaved={isSaved}
          isPending={isPending}
          saveDisabled={!saveReady}
          showSave={canSave}
        />

        <StayCategoriesSection onSelectKind={(kind) => openResults(kind.params)} />

        <PropertyRailSection
          title="Budget-friendly stays"
          subtitle={`Rooms up to ₹${budget.toLocaleString('en-IN')} a month, lowest first`}
          seeAllLabel="See all budget-friendly stays"
          items={budgetFriendly.data?.items}
          isLoading={budgetFriendly.isLoading}
          error={budgetFriendly.error}
          roomFiltersActive
          onRetry={() => void budgetFriendly.refetch()}
          onSeeAll={() => openResults(budgetParams)}
          onSelectProperty={openProperty}
          onSaveAttempt={onSaveAttempt}
          isSaved={isSaved}
          isPending={isPending}
          saveDisabled={!saveReady}
          showSave={canSave}
        />

        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.title}>
            Browse by location
          </Text>
          {locations.isError ? (
            <View style={styles.inline}>
              <Text style={styles.muted}>Areas could not load.</Text>
              <Button
                label="Retry areas"
                variant="secondary"
                onPress={() => void locations.refetch()}
              />
            </View>
          ) : locations.isLoading ? (
            <Text style={styles.muted} accessibilityLiveRegion="polite">
              Loading areas…
            </Text>
          ) : (
            <View style={styles.chips}>
              {areas.map((row) => (
                <Pressable
                  key={row.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Stays in ${labels.get(row.id) ?? row.name}`}
                  onPress={() => openResults({ location_id: row.id })}
                  style={[styles.chip]}
                >
                  <MapPin size={13} color={t.colors.violet} accessible={false} />
                  <Text style={styles.chipText}>{labels.get(row.id) ?? row.name}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>

        <View style={[styles.section, { paddingBottom: bottomPadding }]}>
          <Button label="Explore all stays" onPress={() => openResults({})} />
          {isDevelopment() && (
            <Card style={styles.devCard}>
              <Text style={styles.devTitle}>Developer Verification (Development Only):</Text>
              <Button
                label="Open Component Showcase"
                variant="secondary"
                onPress={() => router.push('/showcase')}
              />
            </Card>
          )}
        </View>
      </Screen>

      <SearchModal
        visible={selector !== null}
        initialMode={selector ?? 'all'}
        onClose={() => setSelector(null)}
        onSelect={onSelectCatalog}
      />
      <SearchFilterSheet
        visible={filtersOpen}
        filters={normalizeSearchParams({})}
        {...(restoreFilterFocus ? { returnFocus: filterTriggerRef } : {})}
        onClose={() => setFiltersOpen(false)}
        onApply={(next) => {
          setRestoreFilterFocus(false);
          setFiltersOpen(false);
          openResults(next);
        }}
      />
      {gate}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { flex: 1, backgroundColor: t.colors.ivory },
  section: { paddingHorizontal: 20, paddingVertical: 14, gap: 12 },
  title: { fontFamily: t.fonts.bold, fontSize: 20, color: t.colors.textHeading },
  inline: { gap: 8 },
  muted: { fontFamily: t.fonts.body, fontSize: 14, color: t.colors.slate },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: t.target,
    maxWidth: '100%', // long area names wrap inside the chip instead of overflowing the row
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.colors.border,
    backgroundColor: t.colors.surface,
  },
  chipText: { flexShrink: 1, fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.indigo },
  pressed: { opacity: 0.75 },
  devCard: {
    marginTop: 12,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    gap: 10,
  },
  devTitle: { fontFamily: t.fonts.bold, fontSize: 12, color: '#64748B' },
});
