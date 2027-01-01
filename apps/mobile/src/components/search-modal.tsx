import { MAX_LOCATION_QUERY_LENGTH } from '../../../discovery-search';
import { useState } from 'react';
import { Keyboard, Modal, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Search, X } from 'lucide-react-native';
import { useReducedMotion } from '../hooks/use-reduced-motion';
import { tokens as t } from '../theme';
import { PlaceResults, toLocationQuery, type CatalogSelection } from './place-results';
import { StyledPressable } from './styled-pressable';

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
  const [focused, setFocused] = useState(false);

  const close = () => {
    Keyboard.dismiss();
    setQuery('');
    setFocused(false);
    onClose();
  };
  const choose = (selection: CatalogSelection) => {
    Keyboard.dismiss();
    setQuery('');
    setFocused(false);
    onSelect(selection);
  };

  return (
    <Modal
      visible={visible}
      animationType={reduced ? 'none' : 'slide'}
      onRequestClose={close}
      presentationStyle="fullScreen"
    >
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 4 }]}>
          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel="Close search"
            onPress={close}
            style={styles.backButton}
            pressedStyle={styles.pressed}
          >
            <ArrowLeft size={20} color={t.colors.navy} accessible={false} />
          </StyledPressable>

          <View style={[styles.inputWrapper, focused && styles.inputWrapperFocused]}>
            <Search size={18} color={t.colors.violet} accessible={false} />
            <TextInput
              style={styles.input}
              placeholder="Area, neighbourhood or campus"
              placeholderTextColor={t.colors.slate}
              value={query}
              onChangeText={setQuery}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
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
              <StyledPressable
                accessibilityRole="button"
                accessibilityLabel="Clear search text"
                onPress={() => setQuery('')}
                style={styles.clearButton}
                pressedStyle={styles.pressed}
              >
                <View style={styles.clearCircle}>
                  <X size={13} color={t.colors.navy} accessible={false} />
                </View>
              </StyledPressable>
            )}
          </View>
        </View>

        <PlaceResults
          key={visible ? 'open' : 'closed'}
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
  container: { flex: 1, backgroundColor: '#f6f6fb' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 12,
    backgroundColor: t.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: '#ebe8f5',
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  backButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 21,
    backgroundColor: '#f4f2fb',
  },
  inputWrapper: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 14,
    paddingRight: 4,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: '#e6e3f2',
    backgroundColor: '#f4f2fb',
  },
  inputWrapperFocused: {
    borderColor: t.colors.violet,
    backgroundColor: t.colors.surface,
  },
  input: {
    flex: 1,
    minHeight: 42,
    fontFamily: t.fonts.medium,
    fontSize: 15,
    color: t.colors.navy,
  },
  clearButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  clearCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#e5e2f2',
  },
  pressed: { opacity: 0.72 },
});
