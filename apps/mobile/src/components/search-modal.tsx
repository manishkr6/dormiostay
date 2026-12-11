import { locationLabels } from '../../../catalog-filters';
import React, { useState, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  StyleSheet,
  Platform,
  Keyboard,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Search, X, SlidersHorizontal, MapPin, Building, ArrowLeft } from 'lucide-react-native';
import { tokens as t } from '../theme';
import { MOCK_LISTINGS, type PropertyListing } from '../fixtures/mock-listings';
import { usePublicMasterData } from '../lib/master-data-api';

export interface SearchModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectProperty: (listing: PropertyListing) => void;
  onApplyLocality: (locality: string) => void;
  onOpenFilters: () => void;
  activeFilterCount?: number;
  initialQuery?: string;
}

export function SearchModal({
  visible,
  onClose,
  onSelectProperty,
  onApplyLocality,
  onOpenFilters,
  activeFilterCount = 0,
  initialQuery = '',
}: SearchModalProps) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState(initialQuery);
  const { locations, institutions } = usePublicMasterData(
    visible ? ['locations', 'institutions'] : [],
  );

  const dynamicSuggestions = useMemo(() => {
    const locationList = locations.data ?? [];
    const labels = locationLabels(locationList);
    const locationById = new Map(locationList.map((l) => [l.id, l]));
    const instLocationIds = new Set<string>();
    const items: { key: string; name: string; value: string }[] = [];

    for (const inst of institutions.data ?? []) {
      const loc = locationById.get(inst.location_id);
      if (!loc) continue;
      instLocationIds.add(loc.id);
      items.push({
        key: inst.id,
        name: `${labels.get(loc.id)} (${inst.name})`,
        value: loc.id,
      });
    }

    for (const loc of locationList) {
      if ((loc.type === 'city' || loc.type === 'neighbourhood') && !instLocationIds.has(loc.id)) {
        items.push({ key: loc.id, name: labels.get(loc.id) ?? loc.name, value: loc.id });
      }
    }

    return items;
  }, [locations.data, institutions.data]);

  const trimmed = query.trim().toLowerCase();

  const filteredProperties = useMemo(() => {
    if (!trimmed) return MOCK_LISTINGS;
    return MOCK_LISTINGS.filter(
      (item) =>
        item.name.toLowerCase().includes(trimmed) ||
        item.area.toLowerCase().includes(trimmed) ||
        item.campus.toLowerCase().includes(trimmed) ||
        item.address.toLowerCase().includes(trimmed) ||
        item.tagline.toLowerCase().includes(trimmed),
    );
  }, [trimmed]);

  if (!visible) return null;

  const handleSelectCampus = (val: string) => {
    onApplyLocality(val);
    Keyboard.dismiss();
    onClose();
  };

  const handleClear = () => {
    setQuery('');
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.container, { paddingTop: Math.max(insets.top, 16) }]}>
        {/* Search Header Bar */}
        <View style={styles.headerBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close search"
            hitSlop={8}
            onPress={onClose}
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
          >
            <ArrowLeft size={22} color={t.colors.charcoal} />
          </Pressable>

          <View style={styles.searchInputWrapper}>
            <Search size={18} color={t.colors.violet} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search Tadong, 5th Mile, SMIT, ICFAI..."
              placeholderTextColor={t.colors.slate}
              value={query}
              onChangeText={setQuery}
              autoFocus
              returnKeyType="search"
              clearButtonMode="while-editing"
              accessibilityLabel="Search campus accommodation"
            />
            {query.length > 0 && Platform.OS !== 'ios' && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search text"
                onPress={handleClear}
                hitSlop={8}
              >
                <X size={16} color={t.colors.slate} />
              </Pressable>
            )}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open filters"
            hitSlop={8}
            onPress={() => {
              onClose();
              onOpenFilters();
            }}
            style={({ pressed }) => [styles.filterBtn, pressed && styles.pressed]}
          >
            <SlidersHorizontal size={18} color={t.colors.violet} />
            {activeFilterCount > 0 && (
              <View style={styles.filterDot}>
                <Text style={styles.filterDotText}>{activeFilterCount}</Text>
              </View>
            )}
          </Pressable>
        </View>

        {/* Scrollable Content: Suggestions or Results */}
        <ScrollView
          style={styles.scrollContent}
          contentContainerStyle={styles.scrollInner}
          keyboardShouldPersistTaps="handled"
        >
          {/* If no search typed yet, show Campus Suggestions */}
          {!trimmed && (
            <View style={styles.suggestionsBlock}>
              <Text style={styles.sectionHeading}>LOCATIONS AND CAMPUSES</Text>
              <View style={styles.chipsRow}>
                {(locations.isError || institutions.isError) && (
                  <Text accessibilityRole="alert">Unable to load campus locations.</Text>
                )}
                {!locations.isError &&
                  !institutions.isError &&
                  dynamicSuggestions.map((camp) => (
                    <Pressable
                      key={camp.key}
                      accessibilityRole="button"
                      accessibilityLabel={`Filter by ${camp.name}`}
                      onPress={() => handleSelectCampus(camp.value)}
                      style={({ pressed }) => [
                        styles.suggestionChip,
                        pressed && styles.chipPressed,
                      ]}
                    >
                      <MapPin size={13} color={t.colors.violet} />
                      <Text style={styles.chipText}>{camp.name}</Text>
                    </Pressable>
                  ))}
              </View>
            </View>
          )}

          {/* Results List */}
          <View style={styles.resultsBlock}>
            <View style={styles.resultsHeader}>
              <Text style={styles.sectionHeading}>
                {trimmed ? `MATCHING STAYS (${filteredProperties.length})` : 'ALL AVAILABLE STAYS'}
              </Text>
            </View>

            {filteredProperties.length > 0 ? (
              filteredProperties.map((listing) => (
                <Pressable
                  key={listing.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${listing.name}, ${listing.area}. Rent from ${listing.monthlyRent} rupees.`}
                  onPress={() => {
                    Keyboard.dismiss();
                    onClose();
                    onSelectProperty(listing);
                  }}
                  style={({ pressed }) => [styles.listingRow, pressed && styles.pressed]}
                >
                  <View style={styles.listingIcon}>
                    <Building size={18} color={t.colors.violet} />
                  </View>
                  <View style={styles.listingDetails}>
                    <Text style={styles.listingName} numberOfLines={1}>
                      {listing.name}
                    </Text>
                    <Text style={styles.listingLoc} numberOfLines={1}>
                      📍 {listing.area} • {listing.distanceToCampus}
                    </Text>
                  </View>
                  <View style={styles.listingPrice}>
                    <Text style={styles.rentText}>
                      ₹{listing.monthlyRent.toLocaleString('en-IN')}
                    </Text>
                    <Text style={styles.rentPeriod}>/mo</Text>
                  </View>
                </Pressable>
              ))
            ) : (
              <View style={styles.emptyBlock}>
                <Text style={styles.emptyTitle}>No Sikkim stays match "{query}"</Text>
                <Text style={styles.emptyText}>
                  Try searching by college name like "ICFAI", "SMIT", or area like "Tadong" or "5th
                  Mile".
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear search query"
                  onPress={handleClear}
                  style={styles.clearBtn}
                >
                  <Text style={styles.clearBtnText}>Clear search query</Text>
                </Pressable>
              </View>
            )}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  backBtn: {
    padding: 6,
  },
  searchInputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    height: 46,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: t.fonts.body,
    color: t.colors.charcoal,
    paddingVertical: 0,
  },
  filterBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  filterDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: t.colors.violet,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterDotText: {
    fontSize: 9,
    fontFamily: t.fonts.bold,
    color: '#FFFFFF',
  },
  scrollContent: {
    flex: 1,
  },
  scrollInner: {
    padding: 16,
    gap: 20,
  },
  suggestionsBlock: {
    gap: 10,
  },
  sectionHeading: {
    fontSize: 11,
    fontFamily: t.fonts.bold,
    color: t.colors.slate,
    letterSpacing: 0.8,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  suggestionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipPressed: {
    backgroundColor: '#EEF2FF',
  },
  chipText: {
    fontSize: 12,
    fontFamily: t.fonts.medium,
    color: t.colors.charcoal,
  },
  resultsBlock: {
    gap: 10,
  },
  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  listingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F1F5F9',
    borderRadius: 14,
    padding: 12,
    gap: 12,
  },
  listingIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  listingDetails: {
    flex: 1,
    gap: 2,
  },
  listingName: {
    fontSize: 14,
    fontFamily: t.fonts.bold,
    color: t.colors.charcoal,
  },
  listingLoc: {
    fontSize: 12,
    fontFamily: t.fonts.body,
    color: t.colors.slate,
  },
  listingPrice: {
    alignItems: 'flex-end',
  },
  rentText: {
    fontSize: 14,
    fontFamily: t.fonts.bold,
    color: t.colors.violet,
  },
  rentPeriod: {
    fontSize: 10,
    fontFamily: t.fonts.body,
    color: t.colors.slate,
  },
  emptyBlock: {
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 16,
    gap: 8,
  },
  emptyTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    color: t.colors.charcoal,
    textAlign: 'center',
  },
  emptyText: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    color: t.colors.slate,
    textAlign: 'center',
    lineHeight: 18,
  },
  clearBtn: {
    marginTop: 8,
    backgroundColor: t.colors.violet,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 12,
  },
  clearBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.8,
  },
});
