import { matchesCatalog, locationLabels } from '../../catalog-filters';
import { usePublicMasterData } from '../src/lib/master-data-api';
import { useState, useMemo, useEffect } from 'react';
import { Pressable, Text, View, StyleSheet, FlatList } from 'react-native';
import { useRouter } from 'expo-router';
import { Screen } from '../src/components/screen';
import { Button, Card, EmptyState } from '../src/components/ui';
import { PropertyCard } from '../src/components/property-card';
import { HomeHero } from '../src/components/home-hero';
import { QuickFilterCards, type QuickFilterType } from '../src/components/quick-filter-cards';
import { FeaturedStayCard } from '../src/components/featured-stay-card';
import { StayCategoriesSection } from '../src/components/stay-categories-section';
import { HandpickedSection } from '../src/components/handpicked-section';
import { BottomTabBar } from '../src/components/bottom-tab-bar';
import { SearchModal } from '../src/components/search-modal';
import { AuthGateModal } from '../src/components/auth-gate-modal';
import {
  SearchFilterSheet,
  INITIAL_MOBILE_FILTERS,
  type MobileFilterState,
} from '../src/components/search-filter-sheet';
import { useFeedback } from '../src/providers/feedback';
import { useSession } from '../src/providers/session-context';
import {
  MOCK_LISTINGS,
  FEATURED_STAYS,
  HANDPICKED_PROPERTIES,
  type PropertyListing,
  type StayCategory,
} from '../src/fixtures/mock-listings';
import { isDevelopment } from '../src/lib/config';
import { tokens as t } from '../src/theme';

export default function ExploreScreen() {
  const router = useRouter();
  const showFeedback = useFeedback();
  const { isGuest, isAuthenticated, hasSeenWelcome, isWelcomeReady, savedIds, toggleSave } =
    useSession();

  useEffect(() => {
    if (isWelcomeReady && !isAuthenticated && !hasSeenWelcome) {
      router.replace('/welcome');
    }
  }, [isWelcomeReady, isAuthenticated, hasSeenWelcome, router]);

  const [filters, setFilters] = useState<MobileFilterState>(INITIAL_MOBILE_FILTERS);
  const [activeQuickFilter, setActiveQuickFilter] = useState<QuickFilterType | null>(null);
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [searchModalVisible, setSearchModalVisible] = useState(false);
  const [authGateVisible, setAuthGateVisible] = useState(false);
  const [selectedPropertyForGate, setSelectedPropertyForGate] = useState<PropertyListing | null>(
    null,
  );

  const { locations } = usePublicMasterData(filters.locationId ? ['locations'] : []);
  const filteredListings = useMemo(() => {
    return MOCK_LISTINGS.filter((item) => {
      if (!matchesCatalog(filters, item)) return false;
      if (
        filters.sharing !== 'All' &&
        !item.sharingTypes.includes(filters.sharing as 'Single' | 'Double' | 'Triple')
      ) {
        return false;
      }
      if (filters.maxBudget > 0 && item.monthlyRent > filters.maxBudget) return false;
      if (filters.gender !== 'All' && item.gender !== filters.gender && item.gender !== 'Co-ed') {
        return false;
      }
      if (filters.verifiedOnly && !item.isVerified) return false;
      if (filters.amenities.length > 0) {
        const hasAll = filters.amenities.every((a) =>
          item.amenities.some((m) => m.toLowerCase().includes(a.toLowerCase())),
        );
        if (!hasAll) return false;
      }
      return true;
    });
  }, [filters]);

  const handleToggleSave = (id: string) => {
    if (isGuest) {
      const targetProperty =
        FEATURED_STAYS.find((p) => p.id === id) ||
        HANDPICKED_PROPERTIES.find((p) => p.id === id) ||
        MOCK_LISTINGS.find((p) => p.id === id) ||
        null;
      setSelectedPropertyForGate(targetProperty);
      setAuthGateVisible(true);
      return;
    }
    const nowSaved = toggleSave(id);
    showFeedback({
      message: nowSaved ? 'Saved to your favorites' : 'Removed from saved stays',
      tone: nowSaved ? 'success' : 'info',
    });
  };

  const handleQuickFilterSelect = (filterKey: QuickFilterType) => {
    if (activeQuickFilter === filterKey) {
      // Toggle off
      setActiveQuickFilter(null);
      setFilters(INITIAL_MOBILE_FILTERS);
      return;
    }

    setActiveQuickFilter(filterKey);
    switch (filterKey) {
      case 'nearCampus':
        setActiveQuickFilter(null);
        setSearchModalVisible(true);
        break;
      case 'under8k':
        setFilters((prev) => ({ ...prev, maxBudget: 8000 }));
        break;
      case 'girls':
        setFilters((prev) => ({ ...prev, gender: 'Girls' }));
        break;
      case 'boys':
        setFilters((prev) => ({ ...prev, gender: 'Boys' }));
        break;
    }
  };

  const handleCategorySelect = (category: StayCategory) => {
    setFilters((prev) => ({ ...prev, categoryId: category.id }));
  };

  const activeFilterCount =
    (filters.locationId ? 1 : 0) +
    (filters.categoryId ? 1 : 0) +
    (filters.sharing !== 'All' ? 1 : 0) +
    (filters.maxBudget > 0 ? 1 : 0) +
    (filters.gender !== 'All' ? 1 : 0) +
    (filters.verifiedOnly ? 1 : 0) +
    filters.amenities.length;

  return (
    <View style={styles.screenWrapper}>
      <Screen bleedTop safeBottom={false} noPadding>
        {/* 1. Header & Hero: Brand, Location, Find your home in the hills / Find a place that feels like home, Search */}
        <HomeHero
          onOpenSearch={() => setSearchModalVisible(true)}
          onOpenFilters={() => setFilterSheetVisible(true)}
          onClearLocality={() => setFilters((prev) => ({ ...prev, locationId: null }))}
          activeFilterCount={activeFilterCount}
          onSelectLocality={(loc) => setFilters((prev) => ({ ...prev, locationId: loc }))}
          selectedLocality={
            filters.locationId
              ? (locationLabels(locations.data ?? []).get(filters.locationId) ??
                'Unavailable location')
              : 'All Areas'
          }
        />

        {/* 2. Quick Filter Shortcut Cards (4 pastel cards: Near Campus, Under ₹8k, Girls PG, Boys PG) */}
        <QuickFilterCards
          activeFilter={activeQuickFilter}
          onSelectFilter={handleQuickFilterSelect}
        />

        {/* 3. Featured Stay (Large image-led card: Mountain View Residency, Editor's Pick, ₹8,500/mo, Verified) */}
        <FeaturedStayCard
          onSelectProperty={() => router.push('/property-preview')}
          onToggleSave={handleToggleSave}
          savedIds={savedIds}
          onSeeAll={() => setFilterSheetVisible(true)}
        />

        {/* 4. Explore your kind of stay (4 Categories: Boys PG, Girls PG, Co-living, Hostels) */}
        <StayCategoriesSection onSelectCategory={handleCategorySelect} />

        {/* 5. Handpicked for you (Horizontal cards: Alpine Nest PG, etc. with amenities & verified badges) */}
        <HandpickedSection
          onSelectProperty={() => router.push('/property-preview')}
          onToggleSave={handleToggleSave}
          savedIds={savedIds}
          onSeeAll={() => setFilterSheetVisible(true)}
        />

        {/* 6. All Stays Near Campus (Filtered listing stream with 16dp spacing) */}
        <View style={styles.listingsSection}>
          <View style={styles.listingsHeaderRow}>
            <View>
              <Text style={styles.listingsTitle}>All Stays Near Campus</Text>
              <Text style={styles.listingsSubtitle}>
                Showing <Text style={styles.boldCount}>{filteredListings.length}</Text> verified
                accommodations
              </Text>
            </View>
            {activeFilterCount > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear all active filters"
                onPress={() => {
                  setFilters(INITIAL_MOBILE_FILTERS);
                  setActiveQuickFilter(null);
                }}
                style={styles.clearFilterButton}
              >
                <Text style={styles.clearFilterText}>Clear filters</Text>
              </Pressable>
            )}
          </View>

          {filteredListings.length > 0 ? (
            <FlatList
              data={filteredListings}
              keyExtractor={(item) => item.id}
              scrollEnabled={false}
              ItemSeparatorComponent={() => <View style={{ height: 16 }} />}
              renderItem={({ item }) => (
                <PropertyCard
                  listing={item}
                  isSaved={savedIds.has(item.id)}
                  onToggleSave={handleToggleSave}
                  onPress={() => router.push('/property-preview')}
                />
              )}
            />
          ) : (
            <EmptyState
              title="No accommodations found matching filters"
              message="Try broadening your rent budget or selecting 'All Areas' to see available Sikkim stays."
            />
          )}

          {/* Developer Verification Link (Keeps test coverage intact in dev mode) */}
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

      {/* Docked Persistent 5-Tab Native Bottom Navigation Bar */}
      <BottomTabBar activeTab="explore" />

      {/* Interactive Search Modal */}
      <SearchModal
        visible={searchModalVisible}
        onClose={() => setSearchModalVisible(false)}
        onSelectProperty={() => router.push('/property-preview')}
        onApplyLocality={(loc) => {
          setFilters((prev) => ({ ...prev, locationId: loc }));
        }}
        onOpenFilters={() => setFilterSheetVisible(true)}
        activeFilterCount={activeFilterCount}
      />

      {/* Filter Bottom Sheet Modal */}
      <SearchFilterSheet
        visible={filterSheetVisible}
        filters={filters}
        onApply={(updated) => {
          setFilters(updated);
          setFilterSheetVisible(false);
        }}
        onClose={() => setFilterSheetVisible(false)}
      />

      {/* In-Context Guest Authentication Gate Modal */}
      <AuthGateModal
        visible={authGateVisible}
        property={selectedPropertyForGate}
        intendedAction={selectedPropertyForGate ? 'save this stay' : 'access student features'}
        onClose={() => setAuthGateVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screenWrapper: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  listingsSection: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 24,
  },
  listingsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  listingsTitle: {
    fontSize: 20,
    fontFamily: t.fonts.bold,
    color: '#111827',
  },
  listingsSubtitle: {
    fontSize: 13,
    fontFamily: t.fonts.body,
    color: '#64748B',
    marginTop: 2,
  },
  boldCount: {
    fontFamily: t.fonts.bold,
    color: '#7C3AED',
  },
  clearFilterButton: {
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  clearFilterText: {
    fontSize: 13,
    fontFamily: t.fonts.bold,
    color: '#7C3AED',
  },
  devCard: {
    marginTop: 24,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    gap: 10,
  },
  devTitle: {
    fontSize: 12,
    fontFamily: t.fonts.bold,
    color: '#64748B',
  },
});
