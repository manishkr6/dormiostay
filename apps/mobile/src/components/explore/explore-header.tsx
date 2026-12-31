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
        <Search size={19} color={t.colors.slate} accessible={false} />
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
    paddingTop: 8,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  field: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 14,
    borderRadius: t.radius.control,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: '#f8f7fc',
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    paddingVertical: 0,
    paddingRight: 8,
    fontFamily: t.fonts.body,
    fontSize: 15,
    color: t.colors.navy,
  },
  clear: { width: 44, height: 46, alignItems: 'center', justifyContent: 'center' },
  filter: {
    width: 48,
    height: 48,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radius.control,
    backgroundColor: t.colors.violet,
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -6,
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
  pressed: { opacity: 0.6 },
});
