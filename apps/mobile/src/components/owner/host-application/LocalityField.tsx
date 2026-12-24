import { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LocateFixed, X } from 'lucide-react-native';
import type { LocalityChoice, LocalityDetection } from '../../../hooks/use-locality-detection';
import type { PublicLocation } from '../../../lib/master-data-api';
import { tokens as t } from '../../../theme';
import { HostButton, HostField, Notice, styles as shared } from './parts';
import { host } from './theme';

const normalize = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

/** A searchable list of localities, with an optional suggestion from this device's position. */
export function LocalityField({
  locations,
  listState,
  onRetry,
  value,
  locked,
  busy,
  detection,
}: {
  locations: readonly PublicLocation[];
  listState: 'loading' | 'ready' | 'failed';
  onRetry: () => void;
  value: LocalityChoice;
  /** Read-only, so nothing here can be changed or detected. */
  locked: boolean;
  /** Something is being saved or uploaded. */
  busy: boolean;
  detection: LocalityDetection;
}) {
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  const { fill, detecting, error } = detection;
  const disabled = locked || busy;
  const cannotDetect = disabled || detecting || listState !== 'ready';

  const selected = locations.find((location) => location.id === value.id);
  const text = value.text ?? selected?.name ?? '';
  const needle = normalize(value.text ?? '');
  const options = locations.filter((location) =>
    [location.name, ...location.aliases].some((name) => normalize(name).includes(needle)),
  );
  const unmatched = !value.id && needle !== '';
  // Text that matches nothing keeps its suggestions after the keyboard closes, as they are the fix.
  const expanded = !disabled && listState === 'ready' && open && (focused || unmatched);
  const problem =
    disabled || focused || listState !== 'ready'
      ? null
      : value.id && !selected
        ? 'Your saved locality is no longer listed. Pick another one, or clear it.'
        : unmatched
          ? 'Pick your locality from the list, or clear it.'
          : null;

  const note =
    fill?.note && !detecting
      ? `${fill.note} Only your locality was filled in, so please enter your street address.`
      : null;
  const message = locked ? null : (error ?? note);
  useEffect(() => {
    // Android reads the notice itself, as a live region.
    if (message && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
  }, [message]);

  const type = (next: string) => {
    // A name typed in full counts as picked. Any other text belongs to no locality.
    const typed = normalize(next);
    const exact =
      locations.find((location) => normalize(location.name) === typed) ??
      locations.find((location) => location.aliases.some((alias) => normalize(alias) === typed));
    detection.choose({ id: exact?.id ?? '', text: next });
    setOpen(true);
  };
  const pick = (location: PublicLocation) => {
    detection.choose({ id: location.id, text: null });
    setOpen(false);
    Keyboard.dismiss();
  };

  return (
    <View style={styles.wrap}>
      <HostField
        label="Locality / City"
        value={text}
        editable={!disabled}
        error={problem}
        highlighted={detection.localityFilled}
        maxLength={120}
        placeholder="Type to search (optional)"
        autoCorrect={false}
        autoCapitalize="words"
        accessibilityState={{ expanded }}
        onChangeText={type}
        onPressIn={() => setOpen(true)}
        onFocus={() => {
          setFocused(true);
          setOpen(true);
        }}
        onBlur={() => setFocused(false)}
        accessory={
          locked ? null : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Use current location"
              accessibilityState={{ disabled: cannotDetect, busy: detecting }}
              disabled={cannotDetect}
              onPress={() => {
                setOpen(false);
                Keyboard.dismiss();
                detection.detect();
              }}
              style={({ pressed }) => [
                styles.locate,
                pressed ? styles.locatePressed : null,
                cannotDetect ? styles.dimmed : null,
              ]}
            >
              <LocateFixed size={15} color={host.violetText} accessible={false} />
              <Text style={styles.locateText}>Use current location</Text>
            </Pressable>
          )
        }
        trailing={
          !disabled && (text || value.id) ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear locality"
              onPress={() => detection.choose({ id: '', text: null })}
              style={styles.clear}
            >
              <X size={18} color={host.muted} accessible={false} />
            </Pressable>
          ) : null
        }
      />
      {expanded ? (
        <ScrollView
          accessibilityRole="list"
          accessibilityLabel="Localities"
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          style={styles.list}
        >
          {options.map((location) => {
            const isSelected = location.id === value.id;
            return (
              <Pressable
                key={location.id}
                accessibilityRole="button"
                accessibilityLabel={`Select locality ${location.name}`}
                accessibilityState={{ selected: isSelected }}
                onPress={() => pick(location)}
                style={({ pressed }) => [
                  styles.option,
                  pressed || isSelected ? styles.optionActive : null,
                ]}
              >
                <Text style={[styles.optionText, isSelected ? styles.optionTextSelected : null]}>
                  {location.name}
                </Text>
              </Pressable>
            );
          })}
          {options.length === 0 ? (
            <Text style={[shared.muted, styles.empty]} accessibilityLiveRegion="polite">
              No listed locality matches.
            </Text>
          ) : null}
        </ScrollView>
      ) : null}
      {!locked && listState === 'failed' ? (
        <View style={styles.failed}>
          <Text style={shared.mutedSmall}>The list of localities couldn’t load.</Text>
          <HostButton label="Reload localities" variant="quiet" compact onPress={onRetry} />
        </View>
      ) : null}
      {!locked && detecting ? (
        <View style={styles.detecting} accessible accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color={host.violet} />
          <Text style={styles.detectingText}>Detecting location...</Text>
        </View>
      ) : null}
      {message ? <Notice tone="warning">{message}</Notice> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  locate: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
    borderRadius: 10,
    marginRight: -4,
  },
  locatePressed: { backgroundColor: host.lavender },
  dimmed: { opacity: 0.5 },
  locateText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    lineHeight: 18,
    color: host.violetText,
    flexShrink: 1,
  },
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  list: {
    maxHeight: 232,
    borderWidth: 1,
    borderColor: host.outline,
    borderRadius: 12,
    backgroundColor: host.card,
  },
  option: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8 },
  optionActive: { backgroundColor: host.lavender },
  optionText: { fontFamily: t.fonts.body, fontSize: 15, lineHeight: 22, color: host.text },
  optionTextSelected: { fontFamily: t.fonts.bold, color: host.heading },
  empty: { padding: 12 },
  failed: { gap: 6, alignItems: 'flex-start' },
  detecting: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: host.lavender,
  },
  detectingText: {
    fontFamily: t.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: host.indigo,
    flexShrink: 1,
  },
});
