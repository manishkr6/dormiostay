import { useState, type ReactNode, type RefObject } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  ArrowUpDown,
  BadgeCheck,
  BedDouble,
  BedSingle,
  Check,
  Clock,
  GraduationCap,
  IndianRupee,
  LayoutGrid,
  MapPin,
  Mars,
  Navigation,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
  Venus,
  type LucideIcon,
} from 'lucide-react-native';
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
  type PropertySearchSort,
} from '../../../discovery-search';
import { usePublicMasterData } from '../lib/master-data-api';
import { tokens as t } from '../theme';
import { exploreAmenityVisual } from './explore/explore-stay-card';
import { SHEET_TEXT_MAX_SCALE, SpringSheet } from './spring-sheet';
import { StyledPressable } from './styled-pressable';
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

const SORT_ICONS: Record<PropertySearchSort, LucideIcon> = {
  relevance: Sparkles,
  price_asc: TrendingDown,
  price_desc: TrendingUp,
  recent: Clock,
  distance: Navigation,
};

function Chip({
  label,
  selected,
  role = 'radio',
  disabled = false,
  icon: Icon,
  accentColor = t.colors.violet,
  tintBg,
  tintIconColor,
  onPress,
}: {
  label: string;
  selected: boolean;
  role?: 'radio' | 'checkbox';
  disabled?: boolean;
  icon?: LucideIcon;
  accentColor?: string;
  tintBg?: string;
  tintIconColor?: string;
  onPress: () => void;
}) {
  return (
    <StyledPressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      hitSlop={{ top: 3, bottom: 3 }}
      onPress={onPress}
      style={[
        styles.chip,
        !selected && tintBg ? { backgroundColor: tintBg, borderColor: 'transparent' } : null,
        selected ? { borderColor: accentColor, backgroundColor: accentColor } : null,
        disabled ? styles.chipDisabled : null,
      ]}
      pressedStyle={styles.chipPressed}
    >
      {Icon ? (
        <Icon
          size={14}
          color={selected ? t.colors.surface : (tintIconColor ?? accentColor)}
          accessible={false}
        />
      ) : null}
      <Text
        style={[
          styles.chipText,
          selected ? styles.chipTextSelected : null,
          !selected && tintIconColor ? { color: t.colors.navy } : null,
        ]}
      >
        {label}
      </Text>
    </StyledPressable>
  );
}

function FilterCard({
  title,
  icon: Icon,
  iconBg,
  iconColor,
  badge,
  radio = true,
  children,
}: {
  title: string;
  icon: LucideIcon;
  iconBg: string;
  iconColor: string;
  badge?: string;
  radio?: boolean;
  children: ReactNode;
}) {
  return (
    <View
      style={styles.card}
      {...(radio ? { accessibilityRole: 'radiogroup', accessibilityLabel: title } : {})}
    >
      <View style={styles.cardHeader}>
        <View style={[styles.sectionIconWell, { backgroundColor: iconBg }]}>
          <Icon size={15} color={iconColor} accessible={false} />
        </View>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          {title}
        </Text>
        {badge ? (
          <View style={styles.sectionBadge}>
            <Text style={styles.sectionBadgeText}>{badge}</Text>
          </View>
        ) : null}
      </View>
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
  return (
    <StyledPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={[styles.footerButton, primary ? styles.footerPrimary : styles.footerSecondary]}
      pressedStyle={primary ? styles.footerPrimaryPressed : styles.footerSecondaryPressed}
    >
      <Text
        maxFontSizeMultiplier={SHEET_TEXT_MAX_SCALE}
        style={[styles.footerText, primary ? styles.footerTextPrimary : null]}
      >
        {label}
      </Text>
    </StyledPressable>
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
  const activeDraftCount =
    [
      draft.gender_policy,
      draft.sharing_type,
      draft.verified_only,
      draft.available_only,
      draft.min_rent !== null || draft.max_rent !== null,
    ].filter(Boolean).length + draft.amenities.length;

  return (
    <SpringSheet
      visible={visible}
      title="Filters"
      subtitle="Refine stays by area, budget, room type & amenities"
      closeLabel="Close filters"
      onClose={onClose}
      canvasColor="#f6f6fb"
      backdropTestID="filters-backdrop"
      {...(returnFocus ? { returnFocus } : {})}
      headerAction={
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel="Reset all filters"
          hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
          onPress={() => setDraft(EMPTY)}
          style={styles.reset}
          pressedStyle={styles.resetPressed}
        >
          <Text maxFontSizeMultiplier={SHEET_TEXT_MAX_SCALE} style={styles.resetText}>
            Reset all
          </Text>
        </StyledPressable>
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
              label={activeDraftCount > 0 ? `Apply Filters (${activeDraftCount})` : 'Apply Filters'}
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

      <FilterCard title="Stay type" icon={Users} iconBg={t.colors.pastelPink} iconColor="#be123c">
        <Chip
          label="Anyone"
          icon={LayoutGrid}
          accentColor={t.colors.violet}
          selected={draft.gender_policy === null}
          onPress={() => update({ gender_policy: null })}
        />
        {GENDER_POLICIES.map((policy) => {
          const icon = policy === 'girls' ? Venus : policy === 'boys' ? Mars : Users;
          const accent =
            policy === 'girls' ? '#e11d48' : policy === 'boys' ? '#2563eb' : t.colors.purple;
          return (
            <Chip
              key={policy}
              label={formatGenderLabel(policy) ?? policy}
              icon={icon}
              accentColor={accent}
              selected={draft.gender_policy === policy}
              onPress={() => update({ gender_policy: policy })}
            />
          );
        })}
      </FilterCard>

      <FilterCard
        title="Room sharing"
        icon={BedDouble}
        iconBg={t.colors.lavender}
        iconColor={t.colors.violetPressed}
      >
        <Chip
          label="Any sharing"
          icon={LayoutGrid}
          accentColor={t.colors.violet}
          selected={draft.sharing_type === null}
          onPress={() => update({ sharing_type: null })}
        />
        {SHARING_TYPES.map((sharing) => (
          <Chip
            key={sharing}
            label={formatSharingLabel(sharing)}
            icon={sharing === 'single' ? BedSingle : BedDouble}
            accentColor={t.colors.violet}
            selected={draft.sharing_type === sharing}
            onPress={() => update({ sharing_type: sharing })}
          />
        ))}
      </FilterCard>

      <FilterCard
        title="Monthly budget"
        icon={IndianRupee}
        iconBg={t.colors.verifiedBg}
        iconColor={t.colors.successText}
      >
        {budgets.map(({ min, max, label }) => (
          <Chip
            key={label}
            label={label}
            accentColor={t.colors.verifiedGreen}
            selected={draft.min_rent === min && draft.max_rent === max}
            onPress={() => update({ min_rent: min, max_rent: max })}
          />
        ))}
      </FilterCard>

      {/* Quick toggles grouped in a crisp white inset card */}
      <View style={styles.toggleCard}>
        <View style={styles.toggleRow}>
          <View style={[styles.sectionIconWell, { backgroundColor: t.colors.verifiedBg }]}>
            <BadgeCheck size={16} color={t.colors.successText} accessible={false} />
          </View>
          <View style={styles.toggleControl}>
            <Switch
              label="Verified stays only"
              value={draft.verified_only}
              onChange={(value) => update({ verified_only: value })}
            />
          </View>
        </View>
        <View style={styles.toggleDivider} />
        <View style={styles.toggleRow}>
          <View style={[styles.sectionIconWell, { backgroundColor: t.colors.infoBg }]}>
            <BedDouble size={16} color={t.colors.infoText} accessible={false} />
          </View>
          <View style={styles.toggleControl}>
            <Switch
              label="Only stays with available beds"
              value={draft.available_only}
              onChange={(value) => update({ available_only: value })}
            />
          </View>
        </View>
      </View>

      <FilterCard
        title="Amenities (must have all)"
        icon={Sparkles}
        iconBg={t.colors.warningBg}
        iconColor={t.colors.warningText}
        badge={`${draft.amenities.length} / ${MAX_SEARCH_AMENITIES}`}
        radio={false}
      >
        {amenityRows.length === 0 && !amenities.isError ? (
          <Text style={styles.muted}>No amenities to choose from yet.</Text>
        ) : (
          amenityRows.map((row) => {
            const visual = exploreAmenityVisual(row.name, row.icon);
            return (
              <Chip
                key={row.id}
                role="checkbox"
                label={row.name}
                icon={visual.icon}
                accentColor={t.colors.violet}
                tintBg={visual.bg}
                tintIconColor={visual.iconColor}
                selected={draft.amenities.includes(row.id)}
                disabled={amenityLimitReached && !draft.amenities.includes(row.id)}
                onPress={() => toggleAmenity(row.id)}
              />
            );
          })
        )}
        {amenityLimitReached && (
          <Text accessibilityLiveRegion="polite" style={styles.limitReached}>
            {MAX_SEARCH_AMENITIES} amenities is the limit. Remove one to choose another.
          </Text>
        )}
      </FilterCard>

      <FilterCard
        title="Area or student belt"
        icon={MapPin}
        iconBg={t.colors.pastelPurple}
        iconColor={t.colors.violet}
      >
        <Chip
          label="All Sikkim"
          icon={MapPin}
          accentColor={t.colors.violet}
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
      </FilterCard>

      <FilterCard
        title="Campus"
        icon={GraduationCap}
        iconBg={t.colors.infoBg}
        iconColor={t.colors.infoText}
      >
        <Chip
          label="Any campus"
          icon={GraduationCap}
          accentColor={t.colors.info}
          selected={draft.institution_id === null}
          onPress={() => update({ institution_id: null })}
        />
        {(institutions.data ?? []).map((row) => (
          <Chip
            key={row.id}
            label={row.name}
            accentColor={t.colors.info}
            selected={draft.institution_id === row.id}
            onPress={() => update({ institution_id: row.id })}
          />
        ))}
      </FilterCard>

      <View style={styles.card} accessibilityRole="radiogroup" accessibilityLabel="Sort by">
        <View style={styles.cardHeader}>
          <View style={[styles.sectionIconWell, { backgroundColor: t.colors.pastelPurple }]}>
            <ArrowUpDown size={15} color={t.colors.violetPressed} accessible={false} />
          </View>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            Sort by
          </Text>
        </View>
        <View style={styles.sortList}>
          {SEARCH_SORTS.map((sort, idx) => {
            const unsupported = sort === 'distance' && distance === 'unsupported';
            const selected = draft.sort === sort && !unsupported;
            const SortIcon = SORT_ICONS[sort];
            const label = unsupported
              ? draft.institution_id
                ? 'Distance (Campus Location Unavailable)'
                : 'Distance (Select Campus First)'
              : SORT_LABELS[sort];
            return (
              <StyledPressable
                key={sort}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityState={{ checked: selected, disabled: unsupported }}
                disabled={unsupported}
                onPress={() => update({ sort })}
                style={[
                  styles.sortRow,
                  idx > 0 && styles.sortDivider,
                  selected && styles.sortRowSelected,
                  unsupported && styles.chipDisabled,
                ]}
                pressedStyle={styles.sortRowPressed}
              >
                <SortIcon
                  size={16}
                  color={selected ? t.colors.violetPressed : t.colors.slate}
                  accessible={false}
                />
                <Text style={[styles.sortLabel, selected && styles.sortLabelSelected]}>
                  {label}
                </Text>
                <View style={[styles.radioCircle, selected && styles.radioCircleSelected]}>
                  {selected ? (
                    <Check size={12} color={t.colors.surface} accessible={false} />
                  ) : null}
                </View>
              </StyledPressable>
            );
          })}
        </View>
      </View>
    </SpringSheet>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 11,
    padding: 13,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e9e7f2',
    backgroundColor: t.colors.surface,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  sectionIconWell: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.navy,
  },
  sectionBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.pastelPurple,
  },
  sectionBadgeText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    lineHeight: 15,
    color: t.colors.violetPressed,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#e4e2ef',
    backgroundColor: '#f8f8fc',
  },
  chipPressed: { opacity: 0.78 },
  chipDisabled: { opacity: 0.48 },
  chipText: { fontFamily: t.fonts.bold, fontSize: 13, lineHeight: 17, color: t.colors.navy },
  chipTextSelected: { color: t.colors.surface },
  toggleCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e9e7f2',
    backgroundColor: t.colors.surface,
    paddingHorizontal: 13,
    paddingVertical: 4,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 1,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  toggleControl: { flex: 1 },
  toggleDivider: { height: 1, backgroundColor: '#f1f0f7', marginLeft: 40 },
  sortList: {
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#edeaf6',
    overflow: 'hidden',
  },
  sortRow: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: t.colors.surface,
  },
  sortDivider: { borderTopWidth: 1, borderTopColor: '#f1f0f7' },
  sortRowSelected: { backgroundColor: '#f5f2ff' },
  sortRowPressed: { backgroundColor: '#f8f7fc' },
  sortLabel: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 14,
    lineHeight: 19,
    color: t.colors.navy,
  },
  sortLabelSelected: { fontFamily: t.fonts.bold, color: t.colors.violetPressed },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleSelected: {
    borderColor: t.colors.violet,
    backgroundColor: t.colors.violet,
  },
  reset: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: t.colors.lavender,
  },
  resetPressed: { backgroundColor: '#ddd6fe' },
  resetText: { fontFamily: t.fonts.bold, fontSize: 13, color: t.colors.violetPressed },
  footer: {
    gap: 9,
    paddingHorizontal: 20,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#e8e5f3',
    backgroundColor: t.colors.surface,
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
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 24,
  },
  footerSecondary: {
    backgroundColor: '#f1f0f7',
  },
  footerSecondaryPressed: {
    backgroundColor: '#e5e3f0',
  },
  footerPrimary: {
    flexGrow: 2,
    backgroundColor: t.colors.violet,
    shadowColor: t.colors.violet,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  footerPrimaryPressed: {
    backgroundColor: t.colors.violetPressed,
  },
  footerText: { fontFamily: t.fonts.bold, fontSize: 15, color: t.colors.navy },
  footerTextPrimary: { color: t.colors.surface },
  catalogError: { gap: 8, padding: 12, borderRadius: 14, backgroundColor: t.colors.warningBg },
  catalogErrorText: { fontFamily: t.fonts.medium, color: t.colors.warningText },
  muted: { fontFamily: t.fonts.body, color: t.colors.slate },
  limitReached: { width: '100%', fontFamily: t.fonts.medium, color: t.colors.warningText },
});
