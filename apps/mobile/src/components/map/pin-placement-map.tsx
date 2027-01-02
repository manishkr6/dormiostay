// T-26M reusable Owner pin-placement adapter (consumed by the T-21M native wizard).
// The pin is placed by dragging, tapping the map, nudge buttons or typed coordinates, so every
// gesture has an accessible alternative and a map failure never blocks manual entry. It never
// geocodes: address lookup stays behind the shared FastAPI Geoapify endpoints.
import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Crosshair,
  MapPin,
  RefreshCw,
} from 'lucide-react-native';
import {
  formatPinCoordinate,
  normalizePinCoordinate,
  nudgePinCoordinate,
  parseCoordinateInput,
  type NudgeDirection,
  type PinCoordinate,
} from '../../lib/pin-placement';
import { resolveNativeMapConfiguration, type NativeMapConfiguration } from '../../lib/map-config';
import { tokens as t } from '../../theme';

// Loaded on first render of the map, like the search map (see app/search.tsx).
const PinMapCanvas = lazy(
  async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('./pin-map-canvas') as typeof import('./pin-map-canvas'),
);

class MapBoundary extends Component<{ onError: () => void; children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export interface PinPlacementMapProps {
  /** The existing pin, if any (for example from a saved draft or a server geocode result). */
  value: PinCoordinate | null;
  onChange: (value: PinCoordinate) => void;
  /** Optional callback notified when the user starts/ends interacting with the map. */
  onInteractionChange?: ((active: boolean) => void) | undefined;
  /** Development-only deterministic local map (ignored in release builds). */
  fixture?: boolean;
  /** Injected configuration, for tests and previews. */
  configuration?: NativeMapConfiguration;
}

const NUDGES: { direction: NudgeDirection; label: string; text: string }[] = [
  { direction: 'north', label: 'Move pin north', text: 'North' },
  { direction: 'west', label: 'Move pin west', text: 'West' },
  { direction: 'east', label: 'Move pin east', text: 'East' },
  { direction: 'south', label: 'Move pin south', text: 'South' },
];

function NudgeIcon({ direction }: { direction: NudgeDirection }) {
  const color = t.colors.violet;
  if (direction === 'north') return <ArrowUp size={13} color={color} accessible={false} />;
  if (direction === 'south') return <ArrowDown size={13} color={color} accessible={false} />;
  if (direction === 'west') return <ArrowLeft size={13} color={color} accessible={false} />;
  return <ArrowRight size={13} color={color} accessible={false} />;
}

export function PinPlacementMap({
  value,
  onChange,
  onInteractionChange,
  fixture,
  configuration,
}: PinPlacementMapProps) {
  const current = normalizePinCoordinate(value);
  const config =
    configuration ?? resolveNativeMapConfiguration(fixture === undefined ? {} : { fixture });
  const [mapFailed, setMapFailed] = useState(false);
  const [mapAttempt, setMapAttempt] = useState(0);
  const [latText, setLatText] = useState(current ? formatPinCoordinate(current.latitude) : '');
  const [lonText, setLonText] = useState(current ? formatPinCoordinate(current.longitude) : '');
  const [errors, setErrors] = useState<{ latitude: string | null; longitude: string | null }>({
    latitude: null,
    longitude: null,
  });
  const centreRef = useRef<(() => Promise<PinCoordinate | null>) | null>(null);

  useEffect(() => {
    return () => {
      onInteractionChange?.(false);
    };
  }, [onInteractionChange]);

  // A pin moved on the map (or supplied or cleared by the caller) is reflected in the typed
  // fields (state adjusted during render, so the fields never lag a frame behind the pin). A
  // cleared pin empties both fields, so the old location cannot return without new input.
  const pinKey = current ? `${current.latitude},${current.longitude}` : null;
  const [shownPin, setShownPin] = useState(pinKey);
  if (shownPin !== pinKey) {
    setShownPin(pinKey);
    setLatText(current ? formatPinCoordinate(current.latitude) : '');
    setLonText(current ? formatPinCoordinate(current.longitude) : '');
    setErrors({ latitude: null, longitude: null });
  }

  const commit = (next: PinCoordinate | null) => {
    const normalized = normalizePinCoordinate(next);
    if (normalized) onChange(normalized);
  };

  const applyTyped = () => {
    const result = parseCoordinateInput(latText, lonText);
    if (result.ok) {
      setErrors({ latitude: null, longitude: null });
      commit(result.value);
    } else {
      setErrors({ latitude: result.latitudeError, longitude: result.longitudeError });
    }
  };

  const mapAvailable = config.ok && !mapFailed;

  return (
    <View style={styles.container}>
      {mapAvailable ? (
        <View
          style={styles.map}
          collapsable={false}
          onTouchStart={() => onInteractionChange?.(true)}
          onTouchEnd={() => onInteractionChange?.(false)}
          onTouchCancel={() => onInteractionChange?.(false)}
        >
          <MapBoundary key={mapAttempt} onError={() => setMapFailed(true)}>
            <Suspense fallback={<View style={styles.mapPlaceholder} />}>
              <PinMapCanvas
                mapStyle={config.mapStyle}
                credit={config.credit}
                value={current}
                onPlace={commit}
                onFailure={() => setMapFailed(true)}
                centreRef={centreRef}
                onInteractionChange={onInteractionChange}
              />
            </Suspense>
          </MapBoundary>
        </View>
      ) : (
        <View style={styles.notice} accessibilityLiveRegion="polite">
          <Text style={styles.noticeText}>
            {config.ok
              ? 'The map could not be loaded. Enter the coordinates below instead.'
              : 'The map is not available in this build. Enter the coordinates below instead.'}
          </Text>
          {config.ok && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Retry map"
              onPress={() => {
                setMapFailed(false);
                setMapAttempt((n) => n + 1);
              }}
              style={styles.pillBtnTint}
            >
              <RefreshCw size={14} color={t.colors.violet} accessible={false} />
              <Text style={styles.pillBtnTintText}>Retry map</Text>
            </Pressable>
          )}
        </View>
      )}

      {current && (
        <View style={styles.nudges} accessibilityLabel="Adjust the pin">
          {NUDGES.map((n) => (
            <Pressable
              key={n.direction}
              accessibilityRole="button"
              accessibilityLabel={n.label}
              onPress={() => commit(nudgePinCoordinate(current, n.direction))}
              style={styles.nudge}
            >
              <NudgeIcon direction={n.direction} />
              <Text style={styles.nudgeText}>{n.text}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {mapAvailable && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Place pin at map centre"
          onPress={() => {
            void centreRef.current?.().then((centre) => commit(centre));
          }}
          style={styles.pillBtnTint}
        >
          <Crosshair size={15} color={t.colors.violet} accessible={false} />
          <Text style={styles.pillBtnTintText}>Place pin at map centre</Text>
        </Pressable>
      )}

      <View style={styles.coordGrid}>
        <View style={styles.coordField}>
          <Text style={styles.fieldLabel}>Latitude</Text>
          <TextInput
            accessibilityLabel="Latitude"
            value={latText}
            onChangeText={setLatText}
            placeholder="27.3314"
            placeholderTextColor="#94a3b8"
            keyboardType="numbers-and-punctuation"
            autoCorrect={false}
            style={[styles.coordInput, Boolean(errors.latitude) && styles.coordInputError]}
          />
          <Text style={errors.latitude ? styles.fieldError : styles.fieldHelper}>
            {errors.latitude ?? 'e.g., 27.3314'}
          </Text>
        </View>

        <View style={styles.coordField}>
          <Text style={styles.fieldLabel}>Longitude</Text>
          <TextInput
            accessibilityLabel="Longitude"
            value={lonText}
            onChangeText={setLonText}
            placeholder="88.6138"
            placeholderTextColor="#94a3b8"
            keyboardType="numbers-and-punctuation"
            autoCorrect={false}
            style={[styles.coordInput, Boolean(errors.longitude) && styles.coordInputError]}
          />
          <Text style={errors.longitude ? styles.fieldError : styles.fieldHelper}>
            {errors.longitude ?? 'e.g., 88.6138'}
          </Text>
        </View>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Use these coordinates"
        onPress={applyTyped}
        style={styles.pillBtnNeutral}
      >
        <Check size={14} color={t.colors.navy} accessible={false} />
        <Text style={styles.pillBtnNeutralText}>Use these coordinates</Text>
      </Pressable>

      <View style={[styles.statusPill, current && styles.statusPillPlaced]}>
        <MapPin size={13} color={current ? '#059669' : '#64748b'} accessible={false} />
        <Text
          style={[styles.status, current && styles.statusPlaced]}
          accessibilityLiveRegion="polite"
        >
          {current
            ? `Pin at ${formatPinCoordinate(current.latitude)}, ${formatPinCoordinate(current.longitude)}`
            : 'No pin placed yet'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 11 },
  map: {
    height: 240,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#eef0f8',
    borderWidth: 1,
    borderColor: '#e4e1f0',
  },
  mapPlaceholder: { flex: 1, backgroundColor: '#eef0f8' },
  notice: {
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#fde68a',
    backgroundColor: '#fffbeb',
  },
  noticeText: {
    fontFamily: t.fonts.medium,
    fontSize: 12.5,
    lineHeight: 18,
    color: '#92400e',
  },
  nudges: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  nudge: {
    flex: 1,
    minWidth: 70,
    minHeight: 38,
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#ddd6fe',
    backgroundColor: '#f5f3ff',
  },
  nudgeText: { fontFamily: t.fonts.bold, fontSize: 12, color: t.colors.indigo },
  pillBtnTint: {
    minHeight: 42,
    borderRadius: 999,
    backgroundColor: '#ede9fe',
    borderWidth: 1,
    borderColor: '#ddd6fe',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 14,
  },
  pillBtnTintText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.violet,
  },
  pillBtnNeutral: {
    minHeight: 42,
    borderRadius: 999,
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#dcd9eb',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
  },
  pillBtnNeutralText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.navy,
  },
  coordGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  coordField: {
    flex: 1,
    gap: 5,
  },
  fieldLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    color: t.colors.navy,
  },
  coordInput: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#e4e1f0',
    backgroundColor: '#f8f7fc',
    paddingHorizontal: 11,
    fontFamily: t.fonts.body,
    fontSize: 14,
    color: t.colors.navy,
  },
  coordInputError: {
    borderColor: '#e11d48',
    backgroundColor: '#fff1f2',
  },
  fieldHelper: {
    fontFamily: t.fonts.body,
    fontSize: 11,
    color: t.colors.slate,
  },
  fieldError: {
    fontFamily: t.fonts.body,
    fontSize: 11.5,
    color: '#be123c',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#f1f5f9',
  },
  statusPillPlaced: {
    backgroundColor: '#dcfce7',
  },
  status: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: t.colors.slate,
  },
  statusPlaced: {
    color: '#047857',
  },
});
