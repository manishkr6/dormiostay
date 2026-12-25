import { useState, type ReactNode, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { locationLabels } from '../../../catalog-filters';
import {
  distanceSortSupport,
  formatGenderLabel,
  formatSharingLabel,
  GENDER_POLICIES,
  MAX_SEARCH_AMENITIES,
  normalizeSearchParams,
  reconcileDistanceSort,
  SEARCH_SORTS,
  SHARING_TYPES,
  SORT_LABELS,
  type NormalizedSearchParams,
} from '../../../discovery-search';
import { usePublicMasterData } from '../lib/master-data-api';
import { tokens as t } from '../theme';
import { SHEET_TEXT_MAX_SCALE, SpringSheet } from './spring-sheet';
import { Button, Switch } from './ui';

export interface SearchFilterSheetProps {
  visible: boolean;
  /** The committed filters. The sheet edits a draft copy until Apply. */
  filters: NormalizedSearchParams;
  onApply: (filters: NormalizedSearchParams) => void;
  onClose: () => void;
  /** Trigger that receives accessibility focus again when the sheet closes. */
  returnFocus?: RefObject<View | null>;
}

const EMPTY = normalizeSearchParams({});

const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN')}`;
function rentLabel(min: number | null, max: number | null) {
  if (min !== null && max !== null) return `${rupees(min)} – ${rupees(max)}`;
  if (min !== null) return `From ${rupees(min)}`;
  return max !== null ? `Up to ${rupees(max)}` : 'Any budget';
}
/** The API limits are inclusive. */
const BUDGETS: readonly { min: number | null; max: number | null; label: string }[] = [
  { min: null, max: null, label: 'Any budget' },
  { min: null, max: 5999, label: 'Under ₹6,000' },
  { min: 6000, max: 8000, label: rentLabel(6000, 8000) },
  { min: 8000, max: 10000, label: rentLabel(8000, 10000) },
  { min: 10001, max: null, label: 'Above ₹10,000' },
];

function Chip({
  label,
  selected,
  role = 'radio',
  disabled = false,
  onPress,
}: {
  label: string;
  selected: boolean;
  role?: 'radio' | 'checkbox';
  disabled?: boolean;
  onPress: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      hitSlop={{ top: 3, bottom: 3 }}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[
        styles.chip,
        selected ? styles.chipSelected : null,
        disabled ? styles.chipDisabled : null,
        pressed ? { opacity: 0.7 } : null,
      ]}
    >
      <Text style={[styles.chipText, selected ? styles.chipTextSelected : null]}>{label}</Text>
    </Pressable>
  );
}

function Section({
  title,
  radio = true,
  children,
}: {
  title: string;
  radio?: boolean;
  children: ReactNode;
}) {
  return (
    <View
      style={styles.section}
      {...(radio ? { accessibilityRole: 'radiogroup', accessibilityLabel: title } : {})}
    >
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {title}
      </Text>
      <View style={styles.chipRow}>{children}</View>
    </View>
  );
}

function FooterButton({
  label,
  accessibilityLabel,
  primary = false,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  primary?: boolean;
  onPress: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[
        styles.footerButton,
        primary ? styles.footerPrimary : null,
        pressed ? { opacity: 0.8 } : null,
      ]}
    >
      <Text
        maxFontSizeMultiplier={SHEET_TEXT_MAX_SCALE}
        style={[styles.footerText, primary ? { color: t.colors.surface } : null]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Filter sheet for GET /api/v1/properties. Editing happens on a draft; closing discards it, so
 * committed filters only change through Apply. Catalog options use real public UUIDs.
 */
export function SearchFilterSheet({
  visible,
  filters,
  onApply,
  onClose,
  returnFocus,
}: SearchFilterSheetProps) {
  const [draft, setDraft] = useState(filters);
  const [wasVisible, setWasVisible] = useState(visible);
  const [resetPressed, setResetPressed] = useState(false);
  // Every opening starts from the committed filters.
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setDraft(filters);
  }

  const { locations, institutions, amenities } = usePublicMasterData(
    visible ? ['locations', 'institutions', 'amenities'] : [],
  );
  const locationRows = locations.data ?? [];
  const labels = locationLabels(locationRows);
  const areas = locationRows.filter((row) => row.type === 'city' || row.type === 'neighbourhood');
  const amenityRows = amenities.data ?? [];
  const catalogFailed = locations.isError || institutions.isError || amenities.isError;

  const update = (patch: Partial<NormalizedSearchParams>) =>
    setDraft((prev) => ({ ...prev, ...patch }));
  // The API accepts at most 20 amenities; further choices are blocked here, never dropped later.
  const amenityLimitReached = draft.amenities.length >= MAX_SEARCH_AMENITIES;
  const toggleAmenity = (id: string) =>
    setDraft((prev) => {
      if (prev.amenities.includes(id))
        return { ...prev, amenities: prev.amenities.filter((a) => a !== id) };
      if (prev.amenities.length >= MAX_SEARCH_AMENITIES) return prev;
      return { ...prev, amenities: [...prev.amenities, id] };
    });

  // A link can carry any rent range; it is offered beside the presets so it is never lost.
  const budgets = BUDGETS.some((b) => b.min === filters.min_rent && b.max === filters.max_rent)
    ? BUDGETS
    : [
        ...BUDGETS,
        {
          min: filters.min_rent,
          max: filters.max_rent,
          label: rentLabel(filters.min_rent, filters.max_rent),
        },
      ];
  const distance = distanceSortSupport(draft.institution_id, institutions.data);

  return (
    <SpringSheet
      visible={visible}
      title="Filters"
      closeLabel="Close filters"
      onClose={onClose}
      backdropTestID="filters-backdrop"
      {...(returnFocus ? { returnFocus } : {})}
      headerAction={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Reset all filters"
          hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
          onPress={() => setDraft(EMPTY)}
          onPressIn={() => setResetPressed(true)}
          onPressOut={() => setResetPressed(false)}
          style={[styles.reset, resetPressed ? { opacity: 0.5 } : null]}
        >
          <Text maxFontSizeMultiplier={SHEET_TEXT_MAX_SCALE} style={styles.resetText}>
            Reset all
          </Text>
        </Pressable>
      }
      footer={
        <View style={styles.footer}>
          <Text maxFontSizeMultiplier={SHEET_TEXT_MAX_SCALE} style={styles.caption}>
            The Verified badge is not an in-person inspection.
          </Text>
          <View style={styles.footerRow}>
            <FooterButton
              label="Clear"
              accessibilityLabel="Clear filters, keep the area and sort order"
              onPress={() =>
                setDraft((prev) => ({
                  ...EMPTY,
                  location_id: prev.location_id,
                  location_query: prev.location_query,
                  institution_id: prev.institution_id,
                  sort: prev.sort,
                }))
              }
            />
            <FooterButton
              label="Apply Filters"
              accessibilityLabel="Apply Filters"
              primary
              onPress={() =>
                onApply(reconcileDistanceSort(normalizeSearchParams(draft), institutions.data))
              }
            />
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

      <Section title="Area or student belt">
        <Chip
          label="All Sikkim"
          selected={draft.location_id === null && draft.location_query === null}
          onPress={() => update({ location_id: null, location_query: null })}
        />
        {filters.location_query && (
          <Chip
            label={`“${filters.location_query}”`}
            selected={draft.location_query === filters.location_query}
            onPress={() => update({ location_query: filters.location_query, location_id: null })}
          />
        )}
        {areas.map((row) => (
          <Chip
            key={row.id}
            label={labels.get(row.id) ?? row.name}
            selected={draft.location_id === row.id}
            onPress={() => update({ location_id: row.id, location_query: null })}
          />
        ))}
      </Section>

      <Section title="Campus">
        <Chip
          label="Any campus"
          selected={draft.institution_id === null}
          onPress={() => update({ institution_id: null })}
        />
        {(institutions.data ?? []).map((row) => (
          <Chip
            key={row.id}
            label={row.name}
            selected={draft.institution_id === row.id}
            onPress={() => update({ institution_id: row.id })}
          />
        ))}
      </Section>

      <Section title="Stay type">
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

      <Section title="Monthly budget">
        {budgets.map(({ min, max, label }) => (
          <Chip
            key={label}
            label={label}
            selected={draft.min_rent === min && draft.max_rent === max}
            onPress={() => update({ min_rent: min, max_rent: max })}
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

      <Section title="Amenities (must have all)" radio={false}>
        {amenityRows.length === 0 && !amenities.isError ? (
          <Text style={styles.muted}>No amenities to choose from yet.</Text>
        ) : (
          amenityRows.map((row) => (
            <Chip
              key={row.id}
              role="checkbox"
              label={row.name}
              selected={draft.amenities.includes(row.id)}
              disabled={amenityLimitReached && !draft.amenities.includes(row.id)}
              onPress={() => toggleAmenity(row.id)}
            />
          ))
        )}
        {amenityLimitReached && (
          <Text accessibilityLiveRegion="polite" style={styles.limitReached}>
            {MAX_SEARCH_AMENITIES} amenities is the limit. Remove one to choose another.
          </Text>
        )}
      </Section>

      <Section title="Sort by">
        {SEARCH_SORTS.map((sort) => (
          <Chip
            key={sort}
            label={
              sort === 'distance' && distance === 'unsupported'
                ? draft.institution_id
                  ? 'Distance (Campus Location Unavailable)'
                  : 'Distance (Select Campus First)'
                : SORT_LABELS[sort]
            }
            selected={draft.sort === sort && !(sort === 'distance' && distance === 'unsupported')}
            disabled={sort === 'distance' && distance === 'unsupported'}
            onPress={() => update({ sort })}
          />
        ))}
      </Section>
    </SpringSheet>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10, paddingTop: 6, paddingBottom: 8 },
  sectionTitle: { fontFamily: t.fonts.bold, fontSize: 15, color: t.colors.navy },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 42,
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  chipSelected: { borderColor: t.colors.navy, backgroundColor: t.colors.navy },
  chipDisabled: { opacity: 0.5 },
  chipText: { fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.navy },
  chipTextSelected: { color: t.colors.surface },
  reset: { minHeight: 38, justifyContent: 'center' },
  resetText: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.violet },
  footer: {
    gap: 10,
    paddingHorizontal: 20,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#e8e5f3',
  },
  caption: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
    color: '#475569',
  },
  footerRow: { flexDirection: 'row', gap: 10 },
  footerButton: {
    flexGrow: 1,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 25,
    borderWidth: 1,
    borderColor: t.colors.navy,
  },
  footerPrimary: { flexGrow: 2, borderColor: t.colors.violet, backgroundColor: t.colors.violet },
  footerText: { fontFamily: t.fonts.bold, fontSize: 15, color: t.colors.navy },
  catalogError: { gap: 8, padding: 12, borderRadius: 12, backgroundColor: t.colors.warningBg },
  catalogErrorText: { fontFamily: t.fonts.medium, color: t.colors.warningText },
  muted: { fontFamily: t.fonts.body, color: t.colors.slate },
  limitReached: { width: '100%', fontFamily: t.fonts.medium, color: t.colors.warningText },
});
