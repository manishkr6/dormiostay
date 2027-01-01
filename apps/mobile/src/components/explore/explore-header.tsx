import { useState, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Search, SlidersHorizontal, X } from 'lucide-react-native';
import { MAX_LOCATION_QUERY_LENGTH } from '../../../../discovery-search';
import { tokens as t } from '../../theme';

export interface ExploreHeaderProps {
  inputRef: RefObject<TextInput | null>;
  filterRef: RefObject<View | null>;
  value: string;
  editing: boolean;
  filterCount: number;
  onFocus: () => void;
  onChangeText: (text: string) => void;
  onSubmit: () => void;
  onClear: () => void;
  onCancel: () => void;
  onOpenFilters: () => void;
}

/** Search field for areas and campuses, with the filter button (Cancel while typing). */
export function ExploreHeader({
  inputRef,
  filterRef,
  value,
  editing,
  filterCount,
  onFocus,
  onChangeText,
  onSubmit,
  onClear,
  onCancel,
  onOpenFilters,
}: ExploreHeaderProps) {
  const [pressed, setPressed] = useState<'clear' | 'action' | null>(null);
  const press = (key: 'clear' | 'action') => ({
    onPressIn: () => setPressed(key),
    onPressOut: () => setPressed(null),
  });
  return (
    <View style={styles.row}>
      <View style={styles.field}>
        <Search size={19} color={t.colors.violet} accessible={false} />
        <TextInput
          ref={inputRef}
          accessibilityLabel="Search areas and campuses"
          placeholder="Search campus or area..."
          placeholderTextColor={t.colors.slate}
          value={value}
          onFocus={onFocus}
          onChangeText={onChangeText}
          onSubmitEditing={onSubmit}
          selectTextOnFocus
          autoCorrect={false}
          returnKeyType="search"
          maxLength={MAX_LOCATION_QUERY_LENGTH}
          maxFontSizeMultiplier={1.6}
          style={styles.input}
        />
        {value.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            onPress={onClear}
            {...press('clear')}
            style={[styles.clear, pressed === 'clear' ? styles.pressed : null]}
          >
            <X size={17} color={t.colors.slate} accessible={false} />
          </Pressable>
        )}
      </View>
      {editing ? (
        <Pressable
          key="cancel"
          accessibilityRole="button"
          accessibilityLabel="Cancel search"
          onPress={onCancel}
          {...press('action')}
          style={[styles.cancel, pressed === 'action' ? styles.pressed : null]}
        >
          <Text maxFontSizeMultiplier={1.4} style={styles.cancelText}>
            Cancel
          </Text>
        </Pressable>
      ) : (
        <Pressable
          key="filters"
          ref={filterRef}
          accessibilityRole="button"
          accessibilityLabel={`Filters${filterCount > 0 ? `, ${filterCount} active` : ''}`}
          onPress={onOpenFilters}
          {...press('action')}
          style={[styles.filter, pressed === 'action' ? styles.pressed : null]}
        >
          <SlidersHorizontal size={20} color={t.colors.surface} accessible={false} />
          {filterCount > 0 && (
            <View style={styles.badge} testID="filter-count">
              <Text allowFontScaling={false} style={styles.badgeText}>
                {filterCount}
              </Text>
            </View>
          )}
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    backgroundColor: t.colors.surface,
  },
  field: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 16,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: '#e4e1f2',
    backgroundColor: '#f4f2fb',
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    paddingVertical: 0,
    paddingRight: 8,
    fontFamily: t.fonts.medium,
    fontSize: 15,
    color: t.colors.navy,
  },
  clear: { width: 42, height: 46, alignItems: 'center', justifyContent: 'center' },
  filter: {
    width: 48,
    height: 48,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
    backgroundColor: t.colors.violet,
    shadowColor: t.colors.violet,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
    elevation: 4,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 21,
    height: 21,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: t.colors.surface,
    backgroundColor: t.colors.navy,
  },
  badgeText: { fontFamily: t.fonts.bold, fontSize: 11, lineHeight: 14, color: t.colors.surface },
  cancel: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 4 },
  cancelText: { fontFamily: t.fonts.bold, fontSize: 15, color: t.colors.violetPressed },
  pressed: { opacity: 0.72 },
});
