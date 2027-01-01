import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  normalizeSearchParams,
  toSearchRouteParams,
  type PublicPropertySearchItem,
  type PublicPropertySearchParams,
} from '../../../discovery-search';
import { useExploreRoute } from '../hooks/use-explore-route';
import { useSaveAttempt } from '../hooks/use-save-attempt';
import { usePublicHomeHero } from '../lib/home-hero-api';
import { usePublicMasterData } from '../lib/master-data-api';
import { useDiscoveryQueryClient } from '../lib/public-discovery-api';
import { ExploreStaysSection } from './explore-stays-section';
import { FeaturedResidencesCarousel } from './featured-residences-carousel';
import { useFloatingTabBarSpace } from './floating-tab-bar';
import { HOME_AREAS, HomeHero, type HomeShortcut } from './home-hero';
import { HomeFooter } from './home-footer';
import { HomeFooterBanner } from './home-footer-banner';
import { HomeOwnerCta } from './home-owner-cta';
import type { HomeStayCardActions } from './home-stay-card';
import { HomeStudentBelts } from './home-student-belts';
import { HomeCompactBar } from './home-top-bar';
import { HomeTrustSection } from './home-trust-section';
import { VisitChecklistCard } from './home-visit-checklist';
import { legalRoute } from './legal-document';
import { Screen } from './screen';
import { SearchFilterSheet } from './search-filter-sheet';
import type { CatalogSelection } from './place-results';
import { SearchModal } from './search-modal';
import { TabBarBackdrop } from './tab-bar-backdrop';
import { VisitsBanner } from './visits-banner';

// The public API has no featured placements yet (T-48), so there is nothing live to show.
const NO_FEATURED: readonly PublicPropertySearchItem[] = [];

export interface ExploreHomeProps {
  /** Live featured placements, once T-48 provides them. The section is hidden without any. */
  featured?: readonly PublicPropertySearchItem[];
}

/**
 * Home for guests (`/`) and the Tenant Home tab. Listings come only from the
 * public API; no sample listings, ratings or invented counts.
 */
export function ExploreHome({ featured = NO_FEATURED }: ExploreHomeProps) {
  const router = useRouter();
  const exploreRoute = useExploreRoute();
  const insets = useSafeAreaInsets();
  const tabBarSpace = useFloatingTabBarSpace();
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
  /** `area` picks the Home area; `campus` opens the stays near one. */
  const [selector, setSelector] = useState<'area' | 'campus' | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [heroEnd, setHeroEnd] = useState(Infinity);
  const [scrolledPast, setScrolledPast] = useState(false);
  const [isFocused, setIsFocused] = useState(true);
  const { theme: heroTheme } = usePublicHomeHero();
  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      setStatusBarStyle(scrolledPast ? 'dark' : 'light', true);
      return () => {
        setIsFocused(false);
        setStatusBarStyle('dark', true);
      };
    }, [scrolledPast]),
  );
  const filterTriggerRef = useRef<View>(null);
  // Cancel/Back returns focus to the filter button; Apply navigates away, so focus is not restored.
  const [restoreFilterFocus, setRestoreFilterFocus] = useState(true);
  /** A starting point, not a detected position. Null is all of Sikkim. */
  const [chosen, setChosen] = useState<{ name: string; id?: string } | null>({
    name: HOME_AREAS[0],
  });

  const { locations, amenities } = usePublicMasterData(['locations', 'amenities']);
  const rows = locations.data ?? [];
  const findArea = (name: string) =>
    rows.find(
      (place) => place.name === name && (place.type === 'city' || place.type === 'neighbourhood'),
    );
  /** The catalog id when the area is known, else a free-text area search. */
  const areaParams = (name: string, place = findArea(name)): PublicPropertySearchParams =>
    place ? { location_id: place.id } : { location_query: name };
  const row =
    chosen && (chosen.id ? rows.find(({ id }) => id === chosen.id) : findArea(chosen.name));
  const parent = row && rows.find((place) => place.id === row.parent_id);
  const areaLabel = !chosen
    ? 'All of Sikkim'
    : row && parent?.type === 'city'
      ? `${row.name}, ${parent.name}`
      : chosen.name;
  const area = chosen && { name: chosen.name, params: areaParams(chosen.name, row ?? undefined) };

  const openResults = (params: PublicPropertySearchParams) =>
    router.push({ pathname: exploreRoute, params: toSearchRouteParams(params) });
  // Only the search fields ask for the keyboard; every other way into Explore shows results.
  const openSearch = () => router.push({ pathname: exploreRoute, params: { focus: '1' } });

  const onSelectCatalog = (selection: CatalogSelection) => {
    const pickingArea = selector === 'area';
    setSelector(null);
    if (selection.kind === 'location') {
      if (pickingArea)
        setChosen({
          id: selection.location_id,
          name: rows.find(({ id }) => id === selection.location_id)?.name ?? selection.label,
        });
      else openResults({ location_id: selection.location_id });
    } else if (selection.kind === 'institution')
      // Distance sort only when the campus has public coordinates; otherwise the API refuses it.
      openResults({
        institution_id: selection.institution_id,
        ...(selection.has_coordinates ? { sort: 'distance' as const } : {}),
      });
    else openResults({ location_query: selection.location_query });
  };

  const openFilters = () => {
    setRestoreFilterFocus(true);
    setFiltersOpen(true);
  };

  const onShortcut = (shortcut: HomeShortcut) => {
    if (shortcut === 'campus') setSelector('campus');
    else if (shortcut === 'single') openResults({ ...area?.params, sharing_type: 'single' });
    else if (shortcut === 'verified') openResults({ ...area?.params, verified_only: true });
    else {
      const meals = amenities.data?.find(
        ({ icon, name }) => icon === 'utensils' || /\bmeals?\b/i.test(name),
      );
      // Without the amenity catalog there is no id to filter by, so let the student choose.
      if (meals) openResults({ ...area?.params, amenities: [meals.id] });
      else openFilters();
    }
  };

  const cardActions = (item: PublicPropertySearchItem): HomeStayCardActions => ({
    onPress: () => router.push({ pathname: '/properties/[slug]', params: { slug: item.slug } }),
    onSaveAttempt,
    saved: isSaved(item.id),
    savePending: isPending(item.id),
    saveDisabled: !saveReady,
    showSave: canSave,
  });

  return (
    <View style={styles.wrapper}>
      <Screen
        bleedTop
        safeBottom={false}
        noPadding
        backgroundColor={CANVAS_BG}
        onScroll={({ nativeEvent }) => setScrolledPast(nativeEvent.contentOffset.y > heroEnd)}
        refreshing={refreshing}
        onRefresh={() => {
          setRefreshing(true);
          void queryClient
            .invalidateQueries({ queryKey: ['public'] })
            .finally(() => setRefreshing(false));
        }}
      >
        <View
          testID="home-hero"
          onLayout={({ nativeEvent: { layout } }) => setHeroEnd(layout.y + layout.height)}
        >
          <HomeHero
            topInset={insets.top}
            areaLabel={areaLabel}
            theme={heroTheme}
            isFocused={isFocused}
            onOpenArea={() => setSelector('area')}
            onOpenSearch={openSearch}
            onOpenFilters={openFilters}
            filterButtonRef={filterTriggerRef}
            onShortcut={onShortcut}
          />
        </View>

        <FeaturedResidencesCarousel items={featured} cardActions={cardActions} />

        <ExploreStaysSection
          area={area}
          ready={!locations.isLoading}
          onClearArea={() => setChosen(null)}
          onViewAll={openResults}
          cardActions={cardActions}
        />

        <HomeStudentBelts onOpenArea={(name) => openResults(areaParams(name))} />
        <VisitsBanner onLearnMore={() => router.push(legalRoute('faq'))} />
        <VisitChecklistCard onOpenVerification={() => router.push(legalRoute('verification'))} />

        <HomeTrustSection onOpenVerification={() => router.push(legalRoute('verification'))} />

        <HomeOwnerCta />
        <HomeFooter />
        <HomeFooterBanner />

        <View style={{ height: tabBarSpace }} testID="home-end" />
      </Screen>
      <TabBarBackdrop color={CANVAS_BG} />

      {scrolledPast && (
        <HomeCompactBar top={insets.top} areaLabel={areaLabel} onOpenSearch={openSearch} />
      )}

      <SearchModal
        visible={selector !== null}
        initialMode={selector === 'campus' ? 'campus' : 'all'}
        onClose={() => setSelector(null)}
        onSelect={onSelectCatalog}
      />
      <SearchFilterSheet
        visible={filtersOpen}
        filters={normalizeSearchParams(area?.params ?? {})}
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

const CANVAS_BG = '#f6f6fb';

const styles = StyleSheet.create({
  wrapper: { flex: 1, backgroundColor: CANVAS_BG },
});
