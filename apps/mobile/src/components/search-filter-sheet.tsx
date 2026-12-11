import { type CatalogFilters, locationLabels } from '../../../catalog-filters';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View, StyleSheet } from 'react-native';
import { Modal } from './overlay';
import { Button, Checkbox, Switch } from './ui';
import { tokens as t } from '../theme';
import { SHARING_TYPES } from '../fixtures/mock-listings';
import { usePublicMasterData } from '../lib/master-data-api';

export interface MobileFilterState extends CatalogFilters {
  sharing: string;
  maxBudget: number;
  gender: string;
  verifiedOnly: boolean;
  amenities: string[];
  sortBy: 'recommended' | 'price-asc' | 'price-desc' | 'distance';
}

export const INITIAL_MOBILE_FILTERS: MobileFilterState = {
  locationId: null,
  categoryId: null,
  sharing: 'All',
  maxBudget: 0,
  gender: 'All',
  verifiedOnly: false,
  amenities: [],
  sortBy: 'recommended',
};

export interface SearchFilterSheetProps {
  visible: boolean;
  onClose: () => void;
  filters: MobileFilterState;
  onApply: (filters: MobileFilterState) => void;
  totalCount?: number;
}

export function SearchFilterSheet({
  visible,
  onClose,
  filters,
  onApply,
  totalCount = 6,
}: SearchFilterSheetProps) {
  const [prevFilters, setPrevFilters] = useState<MobileFilterState>(filters);
  const [draft, setDraft] = useState<MobileFilterState>(filters);

  if (filters !== prevFilters) {
    setPrevFilters(filters);
    setDraft(filters);
  }

  const toggleAmenity = (amenity: string) => {
    setDraft((prev) => {
      const exists = prev.amenities.includes(amenity);
      return {
        ...prev,
        amenities: exists
          ? prev.amenities.filter((a) => a !== amenity)
          : [...prev.amenities, amenity],
      };
    });
  };

  const { locations, amenities } = usePublicMasterData(visible ? ['locations', 'amenities'] : []);
  const rows = locations.isError ? [] : (locations.data ?? []);
  const labels = locationLabels(rows);
  const dynamicAreas = [
    { id: null, label: 'All Areas' },
    ...rows
      .filter((row) => row.type === 'city' || row.type === 'neighbourhood')
      .map((row) => ({ id: row.id, label: labels.get(row.id) })),
  ];
  const amenityNames = (amenities.isError ? [] : (amenities.data ?? [])).map((a) => a.name);

  return (
    <Modal visible={visible} title="Filter Stays" onClose={onClose} sheet>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {(locations.isError || amenities.isError) && (
          <Text accessibilityRole="alert">Unable to load some filter options.</Text>
        )}
        <View style={styles.verifiedBox}>
          <Switch
            label="Verified stays only (physically checked)"
            value={draft.verifiedOnly}
            onChange={(val) => setDraft((p) => ({ ...p, verifiedOnly: val }))}
          />
        </View>

        {/* Location Selection */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Sikkim Location / Campus</Text>
          <View style={styles.chipRow}>
            {dynamicAreas.map((a) => (
              <Pressable
                key={a.id ?? 'all'}
                accessibilityRole="button"
                accessibilityLabel={a.label}
                accessibilityState={{ selected: draft.locationId === a.id }}
                onPress={() => setDraft((p) => ({ ...p, locationId: a.id }))}
                style={[styles.chip, draft.locationId === a.id && styles.chipActive]}
              >
                <Text style={[styles.chipText, draft.locationId === a.id && styles.chipTextActive]}>
                  {a.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Room Sharing */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Room Sharing</Text>
          <View style={styles.chipRow}>
            {SHARING_TYPES.map((s) => (
              <Pressable
                key={s}
                accessibilityRole="button"
                accessibilityLabel={s}
                accessibilityState={{ selected: draft.sharing === s }}
                onPress={() => setDraft((p) => ({ ...p, sharing: s }))}
                style={[styles.chip, draft.sharing === s && styles.chipActive]}
              >
                <Text style={[styles.chipText, draft.sharing === s && styles.chipTextActive]}>
                  {s}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Max Budget */}
        <View style={styles.section}>
          <View style={styles.budgetHeader}>
            <Text style={styles.sectionTitle}>Max Monthly Rent</Text>
            <Text style={styles.budgetValue}>
              {draft.maxBudget > 0 ? `≤ ₹${draft.maxBudget.toLocaleString('en-IN')}` : 'Any budget'}
            </Text>
          </View>
          <View style={styles.chipRow}>
            {[0, 6000, 8000, 10000, 12000].map((b) => (
              <Pressable
                key={b}
                accessibilityRole="button"
                accessibilityState={{ selected: draft.maxBudget === b }}
                onPress={() => setDraft((p) => ({ ...p, maxBudget: b }))}
                style={[styles.chip, draft.maxBudget === b && styles.chipActive]}
              >
                <Text style={[styles.chipText, draft.maxBudget === b && styles.chipTextActive]}>
                  {b === 0 ? 'Any' : `≤ ₹${b / 1000}k`}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* PG / Hostel Gender */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Hostel Type</Text>
          <View style={styles.chipRow}>
            {['All', 'Boys', 'Girls', 'Co-ed'].map((g) => (
              <Pressable
                key={g}
                accessibilityRole="button"
                accessibilityState={{ selected: draft.gender === g }}
                onPress={() => setDraft((p) => ({ ...p, gender: g }))}
                style={[styles.chip, draft.gender === g && styles.chipActive]}
              >
                <Text style={[styles.chipText, draft.gender === g && styles.chipTextActive]}>
                  {g}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Amenities */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Essential Amenities</Text>
          <View style={{ gap: 8 }}>
            {amenityNames.map((am) => (
              <Checkbox
                key={am}
                label={am}
                value={draft.amenities.includes(am)}
                onChange={() => toggleAmenity(am)}
              />
            ))}
          </View>
        </View>

        {/* Action Buttons */}
        <View style={styles.footerRow}>
          <Button
            label="Clear All"
            variant="ghost"
            onPress={() => {
              setDraft(INITIAL_MOBILE_FILTERS);
              onApply(INITIAL_MOBILE_FILTERS);
              onClose();
            }}
          />
          <View style={{ flex: 1 }}>
            <Button
              label={`Show ${totalCount} Stays`}
              variant="primary"
              onPress={() => {
                onApply(draft);
                onClose();
              }}
            />
          </View>
        </View>
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    paddingBottom: 24,
    gap: 16,
  },
  verifiedBox: {
    backgroundColor: t.colors.lavender,
    padding: 12,
    borderRadius: t.radius.control,
    borderWidth: 1,
    borderColor: 'rgba(109, 74, 255, 0.2)',
  },
  section: {
    gap: 8,
  },
  sectionTitle: {
    fontSize: 12,
    fontFamily: t.fonts.bold,
    color: t.colors.slate,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  budgetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  budgetValue: {
    fontSize: 13,
    fontFamily: t.fonts.bold,
    color: t.colors.indigo,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: t.radius.control,
    backgroundColor: t.colors.surface,
    borderWidth: 1,
    borderColor: t.colors.border,
  },
  chipActive: {
    backgroundColor: t.colors.violet,
    borderColor: t.colors.violet,
  },
  chipText: {
    fontSize: 12,
    fontFamily: t.fonts.medium,
    color: t.colors.charcoal,
  },
  chipTextActive: {
    color: t.colors.surface,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: t.colors.border,
  },
});
