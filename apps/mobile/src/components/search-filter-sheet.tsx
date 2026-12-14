import { locationLabels } from '../../../catalog-filters';
import {
  formatSharingLabel,
  GENDER_POLICIES,
  formatGenderLabel,
  MAX_SEARCH_AMENITIES,
  normalizeSearchParams,
  SHARING_TYPES,
  validateRentInputs,
  type GenderPolicy,
  type NormalizedSearchParams,
  type SharingType,
} from '../../../discovery-search';
import { useState, type ReactNode, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { BottomSheet } from './overlay';
import { Button, Checkbox, Input, Switch } from './ui';
import { tokens as t } from '../theme';
import { usePublicMasterData } from '../lib/master-data-api';

export interface SearchFilterSheetProps {
  visible: boolean;
  /** The committed filters. The sheet edits a draft copy until Apply. */
  filters: NormalizedSearchParams;
  onApply: (filters: NormalizedSearchParams) => void;
  onClose: () => void;
  /** Trigger that receives accessibility focus again when the sheet closes. */
  returnFocus?: RefObject<View | null>;
}

interface Draft {
  location_id: string | null;
  institution_id: string | null;
  location_query: string | null;
  minText: string;
  maxText: string;
  sharing_type: SharingType | null;
  gender_policy: GenderPolicy | null;
  amenities: string[];
  available_only: boolean;
  verified_only: boolean;
}

function toDraft(filters: NormalizedSearchParams): Draft {
  return {
    location_id: filters.location_id,
    institution_id: filters.institution_id,
    location_query: filters.location_query,
    minText: filters.min_rent === null ? '' : String(filters.min_rent),
    maxText: filters.max_rent === null ? '' : String(filters.max_rent),
    sharing_type: filters.sharing_type,
    gender_policy: filters.gender_policy,
    amenities: filters.amenities,
    available_only: filters.available_only,
    verified_only: filters.verified_only,
  };
}

const EMPTY_DRAFT: Draft = toDraft(normalizeSearchParams({}));

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section} accessibilityRole="radiogroup" accessibilityLabel={title}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {title}
      </Text>
      <View style={styles.chipRow}>{children}</View>
    </View>
  );
}

/**
 * Filter sheet for GET /api/v1/properties. Editing happens on a draft; Close/Back discards it, so
 * committed filters only change through Apply. Catalog options use real public UUIDs.
 */
export function SearchFilterSheet({
  visible,
  filters,
  onApply,
  onClose,
  returnFocus,
}: SearchFilterSheetProps) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(filters));
  const [wasVisible, setWasVisible] = useState(visible);
  // Every opening starts from the committed filters.
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setDraft(toDraft(filters));
  }

  const { locations, institutions, amenities } = usePublicMasterData(
    visible ? ['locations', 'institutions', 'amenities'] : [],
  );
  const locationRows = locations.data ?? [];
  const labels = locationLabels(locationRows);
  const areas = locationRows.filter((row) => row.type === 'city' || row.type === 'neighbourhood');
  const campusRows = institutions.data ?? [];
  const amenityRows = amenities.data ?? [];
  const catalogFailed = locations.isError || institutions.isError || amenities.isError;

  const rent = validateRentInputs(draft.minText, draft.maxText);
  const invalid = Boolean(rent.minError || rent.maxError);

  const update = (patch: Partial<Draft>) => setDraft((prev) => ({ ...prev, ...patch }));
  // The API accepts at most 20 amenities; further choices are blocked here, never dropped later.
  const amenityLimitReached = draft.amenities.length >= MAX_SEARCH_AMENITIES;
  const toggleAmenity = (id: string) =>
    setDraft((prev) => {
      if (prev.amenities.includes(id))
        return { ...prev, amenities: prev.amenities.filter((a) => a !== id) };
      if (prev.amenities.length >= MAX_SEARCH_AMENITIES) return prev;
      return { ...prev, amenities: [...prev.amenities, id] };
    });

  const apply = () => {
    if (invalid) return;
    onApply(
      normalizeSearchParams({
        location_id: draft.location_id,
        location_query: draft.location_query,
        institution_id: draft.institution_id,
        min_rent: rent.minRent,
        max_rent: rent.maxRent,
        sharing_type: draft.sharing_type,
        gender_policy: draft.gender_policy,
        amenities: draft.amenities,
        available_only: draft.available_only,
        verified_only: draft.verified_only,
        // Distance sort only survives with a campus; normalisation falls back to relevance.
        sort: filters.sort,
      }),
    );
  };

  return (
    <BottomSheet
      visible={visible}
      title="Filter stays"
      onClose={onClose}
      {...(returnFocus ? { returnFocus } : {})}
      closeLabel="Cancel"
      footer={
        <View style={styles.footer}>
          <View style={styles.footerAction}>
            <Button label="Clear all" variant="ghost" onPress={() => setDraft(EMPTY_DRAFT)} />
          </View>
          <View style={styles.footerAction}>
            <Button label="Apply filters" onPress={apply} disabled={invalid} />
          </View>
        </View>
      }
    >
      {catalogFailed && (
        <View style={styles.catalogError} accessibilityLiveRegion="polite">
          <Text accessibilityRole="alert" style={styles.catalogErrorText}>
            Some filter options could not load.
          </Text>
          <Button
            label="Retry loading options"
            variant="secondary"
            onPress={() => {
              void locations.refetch();
              void institutions.refetch();
              void amenities.refetch();
            }}
          />
        </View>
      )}

      {draft.location_query && (
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            Area search
          </Text>
          <Chip
            label={`“${draft.location_query}” (remove)`}
            selected
            onPress={() => update({ location_query: null })}
          />
        </View>
      )}

      <Section title="Area">
        <Chip
          label="Any area"
          selected={draft.location_id === null}
          onPress={() => update({ location_id: null })}
        />
        {areas.map((row) => (
          <Chip
            key={row.id}
            label={labels.get(row.id) ?? row.name}
            selected={draft.location_id === row.id}
            onPress={() => update({ location_id: row.id })}
          />
        ))}
      </Section>

      <Section title="Campus">
        <Chip
          label="Any campus"
          selected={draft.institution_id === null}
          onPress={() => update({ institution_id: null })}
        />
        {campusRows.map((row) => (
          <Chip
            key={row.id}
            label={row.name}
            selected={draft.institution_id === row.id}
            onPress={() => update({ institution_id: row.id })}
          />
        ))}
      </Section>

      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          Monthly rent (₹, inclusive)
        </Text>
        <View style={styles.rentRow}>
          <View style={styles.rentField}>
            <Input
              label="Minimum rent"
              value={draft.minText}
              onChangeText={(text) => update({ minText: text })}
              keyboardType="number-pad"
              inputMode="numeric"
              returnKeyType="done"
              placeholder="Any"
              error={rent.minError ?? undefined}
            />
          </View>
          <View style={styles.rentField}>
            <Input
              label="Maximum rent"
              value={draft.maxText}
              onChangeText={(text) => update({ maxText: text })}
              keyboardType="number-pad"
              inputMode="numeric"
              returnKeyType="done"
              placeholder="Any"
              error={rent.maxError ?? undefined}
            />
          </View>
        </View>
      </View>

      <Section title="Room sharing">
        <Chip
          label="Any sharing"
          selected={draft.sharing_type === null}
          onPress={() => update({ sharing_type: null })}
        />
        {SHARING_TYPES.map((sharing) => (
          <Chip
            key={sharing}
            label={formatSharingLabel(sharing)}
            selected={draft.sharing_type === sharing}
            onPress={() => update({ sharing_type: sharing })}
          />
        ))}
      </Section>

      <Section title="Stay for">
        <Chip
          label="Anyone"
          selected={draft.gender_policy === null}
          onPress={() => update({ gender_policy: null })}
        />
        {GENDER_POLICIES.map((policy) => (
          <Chip
            key={policy}
            label={formatGenderLabel(policy) ?? policy}
            selected={draft.gender_policy === policy}
            onPress={() => update({ gender_policy: policy })}
          />
        ))}
      </Section>

      <View style={styles.section}>
        <Switch
          label="Verified stays only"
          value={draft.verified_only}
          onChange={(value) => update({ verified_only: value })}
        />
        <Switch
          label="Only stays with available beds"
          value={draft.available_only}
          onChange={(value) => update({ available_only: value })}
        />
      </View>

      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          Amenities (must have all)
        </Text>
        <Text
          testID="amenity-limit-note"
          accessibilityLiveRegion="polite"
          style={amenityLimitReached ? styles.limitReached : styles.muted}
        >
          {amenityLimitReached
            ? `Limit reached: ${MAX_SEARCH_AMENITIES} of ${MAX_SEARCH_AMENITIES} amenities selected. Remove one to choose another.`
            : `Choose up to ${MAX_SEARCH_AMENITIES} amenities (${draft.amenities.length} selected).`}
        </Text>
        {amenityRows.length === 0 && !amenities.isError ? (
          <Text style={styles.muted}>No amenities to choose from yet.</Text>
        ) : (
          amenityRows.map((row) => (
            <Checkbox
              key={row.id}
              label={row.name}
              value={draft.amenities.includes(row.id)}
              disabled={amenityLimitReached && !draft.amenities.includes(row.id)}
              onChange={() => toggleAmenity(row.id)}
            />
          ))
        )}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  sectionTitle: { fontFamily: t.fonts.bold, fontSize: 15, color: t.colors.textHeading },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: t.target,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.colors.border,
    backgroundColor: t.colors.surface,
  },
  chipSelected: { borderColor: t.colors.violet, backgroundColor: t.colors.lavender },
  chipPressed: { opacity: 0.8 },
  chipText: { fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.charcoal },
  chipTextSelected: { fontFamily: t.fonts.bold, color: t.colors.indigo },
  rentRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  rentField: { flexGrow: 1, flexBasis: 140 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  footerAction: { flexGrow: 1, flexBasis: 140 },
  catalogError: { gap: 8, padding: 12, borderRadius: 12, backgroundColor: t.colors.warningBg },
  catalogErrorText: { fontFamily: t.fonts.medium, color: t.colors.warningText },
  muted: { fontFamily: t.fonts.body, color: t.colors.slate },
  limitReached: { fontFamily: t.fonts.medium, color: t.colors.warningText },
});
