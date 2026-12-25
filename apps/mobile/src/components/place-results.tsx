import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GraduationCap, MapPin, Search } from 'lucide-react-native';
import { locationLabels } from '../../../catalog-filters';
import { MAX_LOCATION_QUERY_LENGTH } from '../../../discovery-search';
import {
  usePublicMasterData,
  type PublicInstitution,
  type PublicLocation,
} from '../lib/master-data-api';
import { tokens as t } from '../theme';
import { Button } from './ui';

export type CatalogSelection =
  | { kind: 'location'; location_id: string; label: string }
  | { kind: 'institution'; institution_id: string; label: string; has_coordinates: boolean }
  | { kind: 'query'; location_query: string; label: string };

function matches(text: string, needle: string, aliases: readonly string[] = []) {
  return [text, ...aliases].some((value) => value.toLowerCase().includes(needle));
}

/** Typed text as the API takes it. */
export const toLocationQuery = (text: string) =>
  text.trim().replace(/\s+/g, ' ').slice(0, MAX_LOCATION_QUERY_LENGTH);

const isArea = (row: PublicLocation) => row.type === 'city' || row.type === 'neighbourhood';

const campusSelection = (row: PublicInstitution): CatalogSelection => ({
  kind: 'institution',
  institution_id: row.id,
  label: row.name,
  has_coordinates: row.latitude != null && row.longitude != null,
});

/**
 * What submitted text means. The API matches free text against areas only, so a campus has to be
 * recognised here: by its full name or alias, or as the only place that matches.
 */
export function resolvePlace(
  text: string,
  locations: readonly PublicLocation[],
  institutions: readonly PublicInstitution[],
): CatalogSelection | null {
  const query = toLocationQuery(text);
  if (!query) return null;
  const needle = query.toLowerCase();
  const exact = (row: { name: string; aliases: readonly string[] }) =>
    [row.name, ...row.aliases].some((value) => value.toLowerCase() === needle);
  const areas = locations.filter(isArea);
  const area = areas.filter(exact);
  if (area.length === 1 && area[0])
    return { kind: 'location', location_id: area[0].id, label: area[0].name };
  const campus = institutions.find(exact);
  if (area.length === 0 && campus) return campusSelection(campus);
  const campuses = institutions.filter((row) => matches(row.name, needle, row.aliases));
  if (
    campuses.length === 1 &&
    campuses[0] &&
    !areas.some((row) => matches(row.name, needle, row.aliases))
  )
    return campusSelection(campuses[0]);
  return { kind: 'query', location_query: query, label: query };
}

export interface PlaceResultsProps {
  query: string;
  enabled: boolean;
  campusFirst?: boolean;
  bottomSpace: number;
  onChoose: (selection: CatalogSelection) => void;
}

/** Areas and campuses of the public catalog that match `query`, and a free-text area search. */
export function PlaceResults({
  query,
  enabled,
  campusFirst = false,
  bottomSpace,
  onChoose,
}: PlaceResultsProps) {
  const { locations, institutions } = usePublicMasterData(
    enabled ? ['locations', 'institutions'] : [],
  );
  const needle = query.trim().toLowerCase();

  const { areaOptions, campusOptions } = useMemo(() => {
    const rows = locations.data ?? [];
    const labels = locationLabels(rows);
    const areaOptions = rows
      .filter(isArea)
      .filter((row) => !needle || matches(row.name, needle, row.aliases))
      .map((row) => ({ id: row.id, label: labels.get(row.id) ?? row.name }));
    const campusOptions = (institutions.data ?? [])
      .filter((row) => !needle || matches(row.name, needle, row.aliases))
      .map((row) => ({
        id: row.id,
        label: row.name,
        area: labels.get(row.location_id) ?? null,
        selection: campusSelection(row),
      }));
    return { areaOptions, campusOptions };
  }, [locations.data, institutions.data, needle]);

  const loading = locations.isLoading || institutions.isLoading;
  const failed = locations.isError || institutions.isError;
  const freeText = toLocationQuery(query);

  const campusSection = (
    <View style={styles.block} key="campus">
      <Text accessibilityRole="header" style={styles.heading}>
        Campuses
      </Text>
      {campusOptions.map((option) => (
        <Pressable
          key={option.id}
          accessibilityRole="button"
          accessibilityLabel={`Stays near ${option.label}${option.area ? `, ${option.area}` : ''}`}
          onPress={() => onChoose(option.selection)}
          style={[styles.row]}
        >
          <GraduationCap size={18} color={t.colors.violet} accessible={false} />
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{option.label}</Text>
            {option.area && <Text style={styles.rowSubtitle}>{option.area}</Text>}
          </View>
        </Pressable>
      ))}
      {!loading && !failed && campusOptions.length === 0 && (
        <Text style={styles.muted}>No campuses match.</Text>
      )}
    </View>
  );
  const areaSection = (
    <View style={styles.block} key="area">
      <Text accessibilityRole="header" style={styles.heading}>
        Areas
      </Text>
      {areaOptions.map((option) => (
        <Pressable
          key={option.id}
          accessibilityRole="button"
          accessibilityLabel={`Stays in ${option.label}`}
          onPress={() =>
            onChoose({ kind: 'location', location_id: option.id, label: option.label })
          }
          style={[styles.row]}
        >
          <MapPin size={18} color={t.colors.violet} accessible={false} />
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{option.label}</Text>
          </View>
        </Pressable>
      ))}
      {!loading && !failed && areaOptions.length === 0 && (
        <Text style={styles.muted}>No areas match.</Text>
      )}
    </View>
  );

  return (
    <ScrollView
      contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      {freeText.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Search stays matching the area “${freeText}”`}
          onPress={() => onChoose({ kind: 'query', location_query: freeText, label: freeText })}
          style={[styles.row, styles.queryRow]}
        >
          <Search size={18} color={t.colors.indigo} accessible={false} />
          <Text style={styles.rowTitle}>Search areas matching “{freeText}”</Text>
        </Pressable>
      )}
      {loading && (
        <Text style={styles.muted} accessibilityLiveRegion="polite">
          Loading areas and campuses…
        </Text>
      )}
      {failed && (
        <View style={styles.block} accessibilityLiveRegion="polite">
          <Text accessibilityRole="alert" style={styles.muted}>
            Areas and campuses could not load. You can still search by typing an area.
          </Text>
          <Button
            label="Retry"
            variant="secondary"
            onPress={() => {
              void locations.refetch();
              void institutions.refetch();
            }}
          />
        </View>
      )}
      {!loading &&
        !failed &&
        (campusFirst ? [campusSection, areaSection] : [areaSection, campusSection])}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 20 },
  block: { gap: 6 },
  heading: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: t.colors.slate,
  },
  row: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: t.colors.surface,
  },
  queryRow: { borderWidth: 1, borderColor: t.colors.lavender },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { flexShrink: 1, fontFamily: t.fonts.medium, fontSize: 15, color: t.colors.charcoal },
  rowSubtitle: { fontFamily: t.fonts.body, fontSize: 13, color: t.colors.slate },
  muted: { fontFamily: t.fonts.body, fontSize: 14, color: t.colors.slate },
});
