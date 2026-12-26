import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Keyboard,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Check, ChevronDown, CircleAlert, LocateFixed, MapPin, X } from 'lucide-react-native';
import type { LocalityChoice, LocalityDetection } from '../../../hooks/use-locality-detection';
import type { PublicLocation } from '../../../lib/master-data-api';
import { tokens as t } from '../../../theme';
import { HostButton, HostPressable, styles as shared } from './parts';
import { host, tones } from './theme';

const normalize = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

/** A searchable list of localities with a responsive GPS auto-detection bar. */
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
  const [manualMode, setManualMode] = useState(false);
  const searchInputRef = useRef<TextInput>(null);
  const { fill, detecting, error } = detection;
  const disabled = locked || busy;
  const cannotDetect = disabled || detecting;

  const selected = locations.find((location) => location.id === value.id);
  const text = value.text ?? selected?.name ?? '';
  const needle = normalize(value.text ?? '');
  const options = locations.filter((location) =>
    [location.name, ...location.aliases].some((name) => normalize(name).includes(needle)),
  );
  const unmatched = !value.id && needle !== '';
  const expanded = !disabled && listState === 'ready' && open && (focused || unmatched);
  const problem =
    disabled || focused || listState !== 'ready'
      ? null
      : value.id && !selected
        ? 'Your saved locality is no longer listed. Pick another one, or clear it.'
        : unmatched
          ? 'Pick your locality from the list, or clear it.'
          : null;

  const message = locked || detecting ? null : (error?.message ?? fill?.note ?? null);
  const banner = tones[!error && fill?.addressKept ? 'neutral' : 'warning'];
  // Only these two are decided in this app's own settings.
  const settingsHelp = error?.kind === 'denied' || error?.kind === 'vague';
  useEffect(() => {
    if (message && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
  }, [message]);

  const showResultBar = Boolean(selected) && !manualMode && !unmatched;

  const type = (next: string) => {
    const typed = normalize(next);
    const exact =
      locations.find((location) => normalize(location.name) === typed) ??
      locations.find((location) => location.aliases.some((alias) => normalize(alias) === typed));
    detection.choose({ id: exact?.id ?? '', text: next });
    // The input stays while it is typed in, even when the text already names a locality.
    setManualMode(true);
    setOpen(true);
  };

  const pick = (location: PublicLocation) => {
    detection.choose({ id: location.id, text: null });
    setManualMode(false);
    setOpen(false);
    Keyboard.dismiss();
  };

  const handleDetect = () => {
    if (cannotDetect) return;
    setOpen(false);
    setManualMode(false);
    Keyboard.dismiss();
    if (listState === 'failed') {
      onRetry();
    }
    detection.detect();
  };

  const handleChangePress = () => {
    if (disabled) return;
    setManualMode(true);
    setOpen(true);
    setTimeout(() => searchInputRef.current?.focus(), 30);
  };

  const toggleList = () => {
    if (expanded) {
      setOpen(false);
      Keyboard.dismiss();
      return;
    }
    setOpen(true);
    searchInputRef.current?.focus();
  };

  const borderColor = problem ? host.required : focused ? host.violet : host.fieldBorder;

  return (
    <View style={styles.wrap}>
      <View style={styles.headerRow}>
        <Text style={styles.label}>Locality / City</Text>
        {locked ? null : (
          <HostPressable
            testID="use-current-location"
            accessibilityRole="button"
            accessibilityLabel="Use Current Location"
            accessibilityState={{ disabled: cannotDetect, busy: detecting }}
            disabled={cannotDetect}
            hitSlop={6}
            onPress={handleDetect}
            style={[styles.locatePill, disabled ? styles.dimmed : null]}
            pressedStyle={styles.locatePillPressed}
          >
            {detecting ? (
              <ActivityIndicator size="small" color={host.violetPressed} />
            ) : (
              <LocateFixed size={15} color={host.violetPressed} accessible={false} />
            )}
            <Text style={styles.locatePillText} numberOfLines={2}>
              {detecting ? 'Detecting...' : 'Use Current Location'}
            </Text>
          </HostPressable>
        )}
      </View>

      {showResultBar && selected ? (
        <View style={styles.resultGroup}>
          <View
            testID="locality-detected-bar"
            style={[styles.resultBar, { backgroundColor: locked ? host.readOnly : host.card }]}
          >
            <View style={styles.fixed}>
              <MapPin size={16} color={host.muted} accessible={false} />
            </View>
            <Text style={styles.resultName} numberOfLines={1} ellipsizeMode="tail">
              {selected.name}
            </Text>
            {detection.localityFilled ? (
              <View style={styles.autoBadge}>
                <Check
                  size={12}
                  color={tones.success.accent}
                  strokeWidth={2.5}
                  accessible={false}
                />
                <Text style={styles.autoBadgeText}>Auto-detected</Text>
              </View>
            ) : null}
            {!disabled ? (
              <HostPressable
                accessibilityRole="button"
                accessibilityLabel="Change locality"
                hitSlop={8}
                onPress={handleChangePress}
                style={styles.changeBtn}
                pressedStyle={styles.changeBtnPressed}
              >
                <Text style={styles.changeText}>Change</Text>
              </HostPressable>
            ) : null}
          </View>
          {detection.localityFilled ? (
            <Text style={styles.microCopy}>
              {`GPS detected: ${selected.name}. Tap "Change" to search manually.`}
            </Text>
          ) : null}
        </View>
      ) : (
        <View
          style={[
            styles.inputBox,
            { backgroundColor: disabled ? host.readOnly : host.card, borderColor },
          ]}
        >
          <View style={styles.inputIcon}>
            <MapPin size={16} color={host.muted} accessible={false} />
          </View>
          <TextInput
            ref={searchInputRef}
            value={text}
            editable={!disabled}
            maxLength={120}
            selectTextOnFocus
            placeholder="Search locality (optional)"
            placeholderTextColor="#9CA3AF"
            autoCorrect={false}
            autoCapitalize="words"
            accessibilityLabel="Locality / City"
            accessibilityState={{ expanded, disabled }}
            onChangeText={type}
            onPressIn={() => setOpen(true)}
            onFocus={() => {
              setFocused(true);
              setOpen(true);
            }}
            onBlur={() => {
              setFocused(false);
              setManualMode(false);
            }}
            style={styles.input}
          />
          {!disabled && (text || value.id) ? (
            <HostPressable
              accessibilityRole="button"
              accessibilityLabel="Clear locality"
              onPress={() => {
                detection.choose({ id: '', text: null });
                setManualMode(true);
              }}
              style={styles.inputAction}
            >
              <X size={18} color={host.muted} accessible={false} />
            </HostPressable>
          ) : null}
          {disabled ? null : (
            <HostPressable
              accessibilityRole="button"
              accessibilityLabel={expanded ? 'Hide localities' : 'Show localities'}
              disabled={listState !== 'ready'}
              onPress={toggleList}
              style={styles.inputAction}
            >
              <ChevronDown size={18} color={host.muted} accessible={false} />
            </HostPressable>
          )}
        </View>
      )}

      {problem ? (
        <Text style={styles.problemText} accessibilityLiveRegion="polite">
          {problem}
        </Text>
      ) : null}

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
              <HostPressable
                key={location.id}
                accessibilityRole="button"
                accessibilityLabel={`Select locality ${location.name}`}
                accessibilityState={{ selected: isSelected }}
                onPress={() => pick(location)}
                style={[styles.option, isSelected ? styles.optionActive : null]}
                pressedStyle={styles.optionActive}
              >
                <Text style={[styles.optionText, isSelected ? styles.optionTextSelected : null]}>
                  {location.name}
                </Text>
                {isSelected ? (
                  <Check size={16} color={host.violetPressed} accessible={false} />
                ) : null}
              </HostPressable>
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

      {message ? (
        <View
          testID="locality-message"
          accessibilityLiveRegion="polite"
          style={[
            styles.banner,
            { backgroundColor: banner.background, borderColor: banner.border },
          ]}
        >
          <View style={styles.bannerIcon}>
            <CircleAlert size={16} color={banner.accent} accessible={false} />
          </View>
          <View style={styles.bannerBody}>
            <Text style={[styles.bannerText, { color: banner.text }]}>{message}</Text>
            {settingsHelp ? (
              <HostButton
                label="Open Settings"
                variant="quiet"
                compact
                style={styles.settingsBtn}
                onPress={() => void Linking.openSettings().catch(() => undefined)}
              />
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  label: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    lineHeight: 20,
    color: host.heading,
    flexShrink: 1,
  },
  // As a whole it moves to its own line when the row is too narrow; icon and text stay together.
  locatePill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: host.pillBg,
    borderWidth: 1,
    borderColor: host.pillBorder,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 36,
    maxWidth: '100%',
    flexShrink: 0,
    alignSelf: 'flex-start',
  },
  locatePillPressed: { backgroundColor: host.pillPressed, opacity: 0.85 },
  locatePillText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    lineHeight: 16,
    color: host.violetPressed,
    flexShrink: 1,
  },
  fixed: { flexShrink: 0 },
  dimmed: { opacity: 0.5 },
  resultGroup: { gap: 6 },
  resultBar: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: host.fieldBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  resultName: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    color: host.text,
  },
  autoBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: tones.success.background,
    borderWidth: 1,
    borderColor: tones.success.border,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
    flexShrink: 0,
  },
  autoBadgeText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    lineHeight: 15,
    color: tones.success.text,
  },
  changeBtn: {
    paddingHorizontal: 4,
    borderRadius: 6,
    flexShrink: 0,
  },
  changeBtnPressed: {
    backgroundColor: host.pillBg,
  },
  changeText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    lineHeight: 18,
    color: host.violetPressed,
  },
  microCopy: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: host.muted,
  },
  inputBox: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  inputIcon: { paddingLeft: 12, flexShrink: 0 },
  input: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 8,
    paddingVertical: 10,
    fontFamily: t.fonts.body,
    fontSize: 15,
    lineHeight: 20,
    color: host.text,
  },
  inputAction: {
    width: 40,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  problemText: {
    fontFamily: t.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: host.required,
  },
  list: {
    maxHeight: 232,
    borderWidth: 1,
    borderColor: host.outline,
    borderRadius: 12,
    backgroundColor: host.card,
  },
  option: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  optionActive: { backgroundColor: host.lavender },
  optionText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: host.text,
  },
  optionTextSelected: { fontFamily: t.fonts.bold, color: host.heading },
  empty: { padding: 12 },
  failed: { gap: 6, alignItems: 'flex-start' },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderWidth: 1,
    borderRadius: 12,
  },
  bannerIcon: { paddingTop: 2, flexShrink: 0 },
  bannerBody: { flex: 1, gap: 8 },
  bannerText: { fontFamily: t.fonts.medium, fontSize: 13, lineHeight: 20 },
  settingsBtn: { alignSelf: 'flex-start' },
});
