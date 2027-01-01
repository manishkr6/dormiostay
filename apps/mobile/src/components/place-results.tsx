import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  AlertCircle,
  Building2,
  ChevronRight,
  GraduationCap,
  LocateFixed,
  MapPin,
  Search,
} from 'lucide-react-native';
import { locationLabels } from '../../../catalog-filters';
import { MAX_LOCATION_QUERY_LENGTH } from '../../../discovery-search';
import { readDevicePosition } from '../lib/device-location';
import { haversineDistanceKm } from '../lib/geo-api';
import {
  usePublicMasterData,
  type PublicInstitution,
  type PublicLocation,
} from '../lib/master-data-api';
import { tokens as t } from '../theme';
import { StyledPressable } from './styled-pressable';

export type CatalogSelection =
  | { kind: 'location'; location_id: string; label: string }
  | { kind: 'institution'; institution_id: string; label: string; has_coordinates: boolean }
  | { kind: 'query'; location_query: string; label: string };

/** Maximum distance from a catalog area before reporting no nearby DormioStay areas. */
const NEAREST_AREA_MAX_KM = 50;

function matches(text: string, needle: string, aliases: readonly string[] = []) {
  return [text, ...aliases].some((value) => value.toLowerCase().includes(needle));
}

/** Typed text as the API takes it. */
export const toLocationQuery = (text: string) =>
  text.trim().replace(/\s+/g, ' ').slice(0, MAX_LOCATION_QUERY_LENGTH);

const isArea = (row: PublicLocation) => row.type === 'city' || row.type === 'neighbourhood';

const hasCoords = (
  row: PublicLocation,
): row is PublicLocation & { latitude: number; longitude: number } =>
  row.latitude !== null &&
  row.longitude !== null &&
  Number.isFinite(row.latitude) &&
  Number.isFinite(row.longitude) &&
  !(row.latitude === 0 && row.longitude === 0);

const campusSelection = (row: PublicInstitution): CatalogSelection => ({
  kind: 'institution',
  institution_id: row.id,
  label: row.name,
  has_coordinates: row.latitude != null && row.longitude != null,
});

/**
 * Closest catalog area to a device GPS reading, preferring neighbourhoods when one lies nearby.
 * Returns null if no area has coordinates or the device is outside the supported radius.
 */
function findNearestArea(
  latitude: number,
  longitude: number,
  rows: readonly PublicLocation[],
): { location: PublicLocation; distanceKm: number } | 'no-coords' | 'outside' {
  const candidates = rows.filter(isArea).filter(hasCoords);
  if (candidates.length === 0) return 'no-coords';

  let bestNeighbourhood: { location: PublicLocation; distanceKm: number } | null = null;
  let bestAny: { location: PublicLocation; distanceKm: number } | null = null;

  for (const location of candidates) {
    const distanceKm = haversineDistanceKm(
      latitude,
      longitude,
      location.latitude,
      location.longitude,
    );
    if (!bestAny || distanceKm < bestAny.distanceKm) {
      bestAny = { location, distanceKm };
    }
    if (
      location.type === 'neighbourhood' &&
      (!bestNeighbourhood || distanceKm < bestNeighbourhood.distanceKm)
    ) {
      bestNeighbourhood = { location, distanceKm };
    }
  }

  if (bestNeighbourhood && bestNeighbourhood.distanceKm <= 30) return bestNeighbourhood;
  if (bestAny && bestAny.distanceKm <= NEAREST_AREA_MAX_KM) return bestAny;
  return 'outside';
}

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

/** Areas and campuses of the public catalog that match `query`, current location, and free-text search. */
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
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const { labels, areaOptions, campusOptions } = useMemo(() => {
    const rows = locations.data ?? [];
    const byId = new Map(rows.map((row) => [row.id, row]));
    const labels = locationLabels(rows);
    const areaOptions = rows
      .filter(isArea)
      .filter((row) => !needle || matches(row.name, needle, row.aliases))
      .map((row) => {
        const parent = row.parent_id ? byId.get(row.parent_id) : undefined;
        const subtitle =
          parent &&
          parent.name !== row.name &&
          (parent.type === 'city' || parent.type === 'district')
            ? parent.name
            : null;
        return {
          id: row.id,
          title: row.name,
          subtitle,
          isCity: row.type === 'city',
          label: labels.get(row.id) ?? row.name,
        };
      });
    const campusOptions = (institutions.data ?? [])
      .filter((row) => !needle || matches(row.name, needle, row.aliases))
      .map((row) => ({
        id: row.id,
        label: row.name,
        area: labels.get(row.location_id) ?? null,
        selection: campusSelection(row),
      }));
    return { labels, areaOptions, campusOptions };
  }, [locations.data, institutions.data, needle]);

  const loading = locations.isLoading || institutions.isLoading;
  const failed = locations.isError || institutions.isError;
  const freeText = toLocationQuery(query);

  const handleUseCurrentLocation = async () => {
    if (locating) return;
    setLocating(true);
    setLocationError(null);
    try {
      const result = await readDevicePosition();
      if (!mountedRef.current) return;
      if (result.status === 'off') {
        setLocationError('Turn on Location Services to find the nearest area.');
        return;
      }
      if (result.status === 'denied') {
        setLocationError(
          'Location permission denied. Pick an area below or allow access in Settings.',
        );
        return;
      }
      if (result.status === 'unavailable') {
        setLocationError("Couldn't read your current location. Pick an area below.");
        return;
      }
      const match = findNearestArea(
        result.position.latitude,
        result.position.longitude,
        locations.data ?? [],
      );
      if (match === 'no-coords') {
        setLocationError("Area coordinates aren't available yet. Pick an area below.");
        return;
      }
      if (match === 'outside') {
        setLocationError(
          'No DormioStay areas found near your location yet. Pick an area in Sikkim below.',
        );
        return;
      }
      onChoose({
        kind: 'location',
        location_id: match.location.id,
        label: labels.get(match.location.id) ?? match.location.name,
      });
    } finally {
      if (mountedRef.current) setLocating(false);
    }
  };

  const campusSection = (
    <View style={styles.block} key="campus">
      <View style={styles.sectionHeader}>
        <Text accessibilityRole="header" style={styles.heading}>
          Campuses
        </Text>
        {!loading && !failed && campusOptions.length > 0 && (
          <View style={styles.countPill}>
            <Text style={styles.countText}>{campusOptions.length}</Text>
          </View>
        )}
      </View>
      {campusOptions.length > 0 ? (
        <View style={styles.groupCard}>
          {campusOptions.map((option, index) => (
            <View key={option.id}>
              {index > 0 && <View style={styles.divider} />}
              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel={`Stays near ${option.label}${option.area ? `, ${option.area}` : ''}`}
                onPress={() => onChoose(option.selection)}
                style={styles.row}
                pressedStyle={styles.rowPressed}
              >
                <View style={[styles.iconWell, styles.campusIconWell]}>
                  <GraduationCap size={18} color="#0284c7" accessible={false} />
                </View>
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle}>{option.label}</Text>
                  {option.area && <Text style={styles.rowSubtitle}>{option.area}</Text>}
                </View>
                <ChevronRight size={17} color="#94a3b8" accessible={false} />
              </StyledPressable>
            </View>
          ))}
        </View>
      ) : !loading && !failed ? (
        <View style={styles.emptyCard}>
          <Text style={styles.muted}>No campuses match.</Text>
        </View>
      ) : null}
    </View>
  );

  const areaSection = (
    <View style={styles.block} key="area">
      <View style={styles.sectionHeader}>
        <Text accessibilityRole="header" style={styles.heading}>
          Areas
        </Text>
        {!loading && !failed && areaOptions.length > 0 && (
          <View style={styles.countPill}>
            <Text style={styles.countText}>{areaOptions.length}</Text>
          </View>
        )}
      </View>
      {areaOptions.length > 0 ? (
        <View style={styles.groupCard}>
          {areaOptions.map((option, index) => {
            const Icon = option.isCity ? Building2 : MapPin;
            return (
              <View key={option.id}>
                {index > 0 && <View style={styles.divider} />}
                <StyledPressable
                  accessibilityRole="button"
                  accessibilityLabel={`Stays in ${option.label}`}
                  onPress={() =>
                    onChoose({ kind: 'location', location_id: option.id, label: option.label })
                  }
                  style={styles.row}
                  pressedStyle={styles.rowPressed}
                >
                  <View
                    style={[
                      styles.iconWell,
                      option.isCity ? styles.cityIconWell : styles.areaIconWell,
                    ]}
                  >
                    <Icon
                      size={17}
                      color={option.isCity ? t.colors.navy : t.colors.violet}
                      accessible={false}
                    />
                  </View>
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle}>{option.title}</Text>
                    {option.subtitle && <Text style={styles.rowSubtitle}>{option.subtitle}</Text>}
                  </View>
                  <ChevronRight size={17} color="#94a3b8" accessible={false} />
                </StyledPressable>
              </View>
            );
          })}
        </View>
      ) : !loading && !failed ? (
        <View style={styles.emptyCard}>
          <Text style={styles.muted}>No areas match.</Text>
        </View>
      ) : null}
    </View>
  );

  return (
    <ScrollView
      contentContainerStyle={[styles.content, { paddingBottom: bottomSpace }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      {freeText.length > 0 && (
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel={`Search stays matching the area “${freeText}”`}
          onPress={() => onChoose({ kind: 'query', location_query: freeText, label: freeText })}
          style={styles.queryCard}
          pressedStyle={styles.rowPressed}
        >
          <View style={[styles.iconWell, styles.queryIconWell]}>
            <Search size={17} color={t.colors.surface} accessible={false} />
          </View>
          <View style={styles.rowText}>
            <Text style={styles.queryTitle} numberOfLines={2}>
              Search areas matching “{freeText}”
            </Text>
            <Text style={styles.rowSubtitle}>Free-text area search</Text>
          </View>
          <ChevronRight size={17} color={t.colors.violet} accessible={false} />
        </StyledPressable>
      )}

      {freeText.length === 0 && (
        <View style={styles.locationBlock}>
          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel="Use current location"
            accessibilityState={{ busy: locating, disabled: locating || loading }}
            disabled={locating || loading}
            onPress={() => void handleUseCurrentLocation()}
            style={styles.currentLocationCard}
            pressedStyle={styles.rowPressed}
          >
            <View style={[styles.iconWell, styles.locateIconWell]}>
              {locating ? (
                <ActivityIndicator size="small" color={t.colors.violet} />
              ) : (
                <LocateFixed size={19} color={t.colors.violet} accessible={false} />
              )}
            </View>
            <View style={styles.rowText}>
              <Text style={styles.locateTitle}>
                {locating ? 'Finding your location…' : 'Use current location'}
              </Text>
              <Text style={styles.rowSubtitle}>
                {locating ? 'Checking nearest area in Sikkim' : 'Match the nearest DormioStay area'}
              </Text>
            </View>
            {!locating && <ChevronRight size={17} color={t.colors.violet} accessible={false} />}
          </StyledPressable>

          {locationError && (
            <View style={styles.errorBanner} accessibilityLiveRegion="polite">
              <AlertCircle size={16} color="#b45309" accessible={false} />
              <Text accessibilityRole="alert" style={styles.errorText}>
                {locationError}
              </Text>
            </View>
          )}
        </View>
      )}

      {loading && (
        <View style={styles.emptyCard} accessibilityLiveRegion="polite">
          <Text style={styles.muted}>Loading areas and campuses…</Text>
        </View>
      )}

      {failed && (
        <View style={styles.failedCard} accessibilityLiveRegion="polite">
          <Text accessibilityRole="alert" style={styles.muted}>
            Areas and campuses could not load. You can still search by typing an area.
          </Text>
          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel="Retry"
            onPress={() => {
              void locations.refetch();
              void institutions.refetch();
            }}
            style={styles.retryButton}
            pressedStyle={styles.retryPressed}
          >
            <Text style={styles.retryText}>Retry</Text>
          </StyledPressable>
        </View>
      )}

      {!loading &&
        !failed &&
        (campusFirst ? [campusSection, areaSection] : [areaSection, campusSection])}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 14, paddingTop: 14, gap: 18 },
  locationBlock: { gap: 8 },
  block: { gap: 8 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 4,
  },
  heading: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: t.colors.slate,
  },
  countPill: {
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 999,
    backgroundColor: '#eae6f8',
  },
  countText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    color: t.colors.violetPressed,
  },
  currentLocationCard: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#dcd5f8',
    backgroundColor: t.colors.surface,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  locateIconWell: {
    backgroundColor: t.colors.lavender,
  },
  locateTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.navy,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#fde68a',
    backgroundColor: '#fffbeb',
  },
  errorText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: '#92400e',
  },
  queryCard: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#d7cff7',
    backgroundColor: '#f2effb',
  },
  queryIconWell: {
    backgroundColor: t.colors.violet,
  },
  queryTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 14.5,
    lineHeight: 20,
    color: t.colors.navy,
  },
  groupCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#ebe8f5',
    backgroundColor: t.colors.surface,
    overflow: 'hidden',
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#eeecf5',
    marginLeft: 64,
  },
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: t.colors.surface,
  },
  rowPressed: {
    backgroundColor: '#f4f2fb',
  },
  iconWell: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  areaIconWell: {
    backgroundColor: '#f2effb',
  },
  cityIconWell: {
    backgroundColor: '#eef2f6',
  },
  campusIconWell: {
    backgroundColor: '#e0f2fe',
  },
  rowText: { flex: 1, minWidth: 0, gap: 1 },
  rowTitle: {
    flexShrink: 1,
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.navy,
  },
  rowSubtitle: {
    fontFamily: t.fonts.medium,
    fontSize: 12.5,
    lineHeight: 17,
    color: t.colors.slate,
  },
  emptyCard: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#ebe8f5',
    backgroundColor: t.colors.surface,
  },
  failedCard: {
    padding: 16,
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#ebe8f5',
    backgroundColor: t.colors.surface,
  },
  retryButton: {
    minHeight: 42,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    paddingHorizontal: 20,
    borderRadius: 999,
    backgroundColor: t.colors.violet,
  },
  retryPressed: {
    backgroundColor: t.colors.violetPressed,
  },
  retryText: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    color: t.colors.surface,
  },
  muted: {
    fontFamily: t.fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.slate,
  },
});
