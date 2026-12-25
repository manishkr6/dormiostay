import { MAX_LOCATION_QUERY_LENGTH } from '../../../discovery-search';
import { useState } from 'react';
import { Keyboard, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Search, X } from 'lucide-react-native';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { tokens as t } from '../theme';
import { PlaceResults, toLocationQuery, type CatalogSelection } from './place-results';

export interface SearchModalProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (selection: CatalogSelection) => void;
  /** Shows campuses first, e.g. for the Near Campus shortcut. */
  initialMode?: 'all' | 'campus';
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
                const text = toLocationQuery(query);
                if (text) choose({ kind: 'query', location_query: text, label: text });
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

        <PlaceResults
          query={query}
          enabled={visible}
          campusFirst={initialMode === 'campus'}
          bottomSpace={insets.bottom + 24}
          onChoose={choose}
        />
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
});
