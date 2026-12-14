import { locationLabels } from '../../../catalog-filters';
import { MAX_LOCATION_QUERY_LENGTH } from '../../../discovery-search';
import { useMemo, useState } from 'react';
import {
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, GraduationCap, MapPin, Search, X } from 'lucide-react-native';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { usePublicMasterData } from '../lib/master-data-api';
import { tokens as t } from '../theme';
import { Button } from './ui';

export type CatalogSelection =
  | { kind: 'location'; location_id: string; label: string }
  | { kind: 'institution'; institution_id: string; label: string; has_coordinates: boolean }
  | { kind: 'query'; location_query: string; label: string };

export interface SearchModalProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (selection: CatalogSelection) => void;
  /** Shows campuses first, e.g. for the Near Campus shortcut. */
  initialMode?: 'all' | 'campus';
}

function matches(text: string, needle: string, aliases: readonly string[] = []) {
  return [text, ...aliases].some((value) => value.toLowerCase().includes(needle));
}

/**
 * Searchable area and campus selector over the public catalog (master data, not properties).
 * Selecting returns a catalog UUID; free text becomes the API's `location_query`.
 * There is no property-name search: the public API does not support it.
 */
export function SearchModal({ visible, onClose, onSelect, initialMode = 'all' }: SearchModalProps) {
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [query, setQuery] = useState('');
  const { locations, institutions } = usePublicMasterData(
    visible ? ['locations', 'institutions'] : [],
  );
  const needle = query.trim().toLowerCase();

  const { areaOptions, campusOptions } = useMemo(() => {
    const rows = locations.data ?? [];
    const labels = locationLabels(rows);
    const areaOptions = rows
      .filter((row) => row.type === 'city' || row.type === 'neighbourhood')
      .filter((row) => !needle || matches(row.name, needle, row.aliases))
      .map((row) => ({ id: row.id, label: labels.get(row.id) ?? row.name }));
    const campusOptions = (institutions.data ?? [])
      .filter((row) => !needle || matches(row.name, needle, row.aliases))
      .map((row) => ({
        id: row.id,
        label: row.name,
        area: labels.get(row.location_id) ?? null,
        hasCoordinates: row.latitude != null && row.longitude != null,
      }));
    return { areaOptions, campusOptions };
  }, [locations.data, institutions.data, needle]);

  const close = () => {
    Keyboard.dismiss();
    setQuery('');
    onClose();
  };
  const choose = (selection: CatalogSelection) => {
    Keyboard.dismiss();
    setQuery('');
    onSelect(selection);
  };

  const loading = locations.isLoading || institutions.isLoading;
  const failed = locations.isError || institutions.isError;
  const freeText = query.trim().replace(/\s+/g, ' ').slice(0, MAX_LOCATION_QUERY_LENGTH);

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
          onPress={() =>
            choose({
              kind: 'institution',
              institution_id: option.id,
              label: option.label,
              has_coordinates: option.hasCoordinates,
            })
          }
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
          onPress={() => choose({ kind: 'location', location_id: option.id, label: option.label })}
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
    <Modal
      visible={visible}
      animationType={reduced ? 'none' : 'slide'}
      onRequestClose={close}
      presentationStyle="fullScreen"
    >
      <View style={[styles.container, { paddingTop: Math.max(insets.top, 16) }]}>
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close search"
            onPress={close}
            style={[styles.iconButton]}
          >
            <ArrowLeft size={22} color={t.colors.charcoal} accessible={false} />
          </Pressable>
          <View style={styles.inputWrapper}>
            <Search size={18} color={t.colors.violet} accessible={false} />
            <TextInput
              style={styles.input}
              placeholder="Area, neighbourhood or campus"
              placeholderTextColor={t.colors.slate}
              value={query}
              onChangeText={setQuery}
              autoFocus
              autoCorrect={false}
              returnKeyType="search"
              maxLength={MAX_LOCATION_QUERY_LENGTH}
              accessibilityLabel="Search areas and campuses"
              onSubmitEditing={() => {
                if (freeText) choose({ kind: 'query', location_query: freeText, label: freeText });
              }}
            />
            {query.length > 0 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search text"
                onPress={() => setQuery('')}
                style={styles.clearButton}
              >
                <X size={16} color={t.colors.slate} accessible={false} />
              </Pressable>
            )}
          </View>
        </View>

        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {freeText.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Search stays matching the area “${freeText}”`}
              onPress={() => choose({ kind: 'query', location_query: freeText, label: freeText })}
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
            (initialMode === 'campus'
              ? [campusSection, areaSection]
              : [areaSection, campusSection])}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: t.colors.ivory },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border,
  },
  iconButton: {
    width: t.target,
    height: t.target,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.target / 2,
  },
  inputWrapper: {
    flex: 1,
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.colors.border,
    backgroundColor: t.colors.surface,
  },
  input: {
    flex: 1,
    minHeight: t.target,
    fontFamily: t.fonts.body,
    fontSize: 15,
    color: t.colors.charcoal,
  },
  clearButton: {
    width: t.target,
    height: t.target,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
  pressed: { opacity: 0.75 },
  muted: { fontFamily: t.fonts.body, fontSize: 14, color: t.colors.slate },
});
