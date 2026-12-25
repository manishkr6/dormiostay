import type { RefObject } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { SEARCH_SORTS, SORT_LABELS, type PropertySearchSort } from '../../../discovery-search';
import { tokens as t } from '../theme';
import { SpringSheet } from './spring-sheet';

export interface SearchSortSheetProps {
  visible: boolean;
  value: PropertySearchSort;
  /** Distance sorting needs a selected campus (institution). */
  hasInstitution: boolean;
  /** False when the selected campus has no public coordinates, so the API cannot sort by distance. */
  campusHasCoordinates?: boolean;
  onSelect: (sort: PropertySearchSort) => void;
  onClose: () => void;
  /** Trigger that receives accessibility focus again when the sheet closes. */
  returnFocus?: RefObject<View | null>;
}

/** Every backend sort option; choosing one applies it immediately and closes the sheet. */
export function SearchSortSheet({
  visible,
  value,
  hasInstitution,
  campusHasCoordinates = true,
  onSelect,
  onClose,
  returnFocus,
}: SearchSortSheetProps) {
  return (
    <SpringSheet
      visible={visible}
      title="Sort stays"
      closeLabel="Close sort options"
      onClose={onClose}
      {...(returnFocus ? { returnFocus } : {})}
    >
      <View accessibilityRole="radiogroup" accessibilityLabel="Sort order" style={styles.group}>
        {SEARCH_SORTS.map((sort) => {
          const disabled = sort === 'distance' && (!hasInstitution || !campusHasCoordinates);
          const selected = value === sort;
          const label = !disabled
            ? SORT_LABELS[sort]
            : hasInstitution
              ? 'Distance (Campus Location Unavailable)'
              : 'Distance (Select Campus First)';
          return (
            <Pressable
              key={sort}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ checked: selected, disabled }}
              disabled={disabled}
              onPress={() => onSelect(sort)}
              style={[styles.option, selected && styles.optionSelected]}
            >
              <Text
                style={[
                  styles.label,
                  selected && styles.labelSelected,
                  disabled && styles.labelDisabled,
                ]}
              >
                {label}
              </Text>
              {selected && <Check size={18} color={t.colors.violet} accessible={false} />}
            </Pressable>
          );
        })}
      </View>
    </SpringSheet>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  option: {
    minHeight: t.target,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
  },
  optionSelected: { borderColor: t.colors.violet, backgroundColor: t.colors.lavender },
  label: { flex: 1, fontFamily: t.fonts.medium, fontSize: 15, color: t.colors.charcoal },
  labelSelected: { fontFamily: t.fonts.bold, color: t.colors.navy },
  labelDisabled: { color: t.colors.slate },
});
