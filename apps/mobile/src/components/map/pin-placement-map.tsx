// T-26M reusable Owner pin-placement adapter (consumed by the T-21M native wizard).
// The pin is placed by dragging, tapping the map, nudge buttons or typed coordinates, so every
// gesture has an accessible alternative and a map failure never blocks manual entry. It never
// geocodes: address lookup stays behind the shared FastAPI Geoapify endpoints.
import { Component, lazy, Suspense, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Input } from '../ui';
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

export function PinPlacementMap({ value, onChange, fixture, configuration }: PinPlacementMapProps) {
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
        <View style={styles.map}>
          <MapBoundary key={mapAttempt} onError={() => setMapFailed(true)}>
            <Suspense fallback={<View style={styles.mapPlaceholder} />}>
              <PinMapCanvas
                mapStyle={config.mapStyle}
                credit={config.credit}
                value={current}
                onPlace={commit}
                onFailure={() => setMapFailed(true)}
                centreRef={centreRef}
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
            <Button
              label="Retry map"
              variant="secondary"
              onPress={() => {
                setMapFailed(false);
                setMapAttempt((n) => n + 1);
              }}
            />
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
              <Text style={styles.nudgeText}>{n.text}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {mapAvailable && (
        <Button
          label="Place pin at map centre"
          variant="secondary"
          onPress={() => {
            void centreRef.current?.().then((centre) => commit(centre));
          }}
        />
      )}

      <Input
        label="Latitude"
        value={latText}
        onChangeText={setLatText}
        keyboardType="numbers-and-punctuation"
        autoCorrect={false}
        error={errors.latitude ?? undefined}
        helper="Decimal degrees, for example 27.3314"
      />
      <Input
        label="Longitude"
        value={lonText}
        onChangeText={setLonText}
        keyboardType="numbers-and-punctuation"
        autoCorrect={false}
        error={errors.longitude ?? undefined}
        helper="Decimal degrees, for example 88.6138"
      />
      <Button label="Use these coordinates" variant="secondary" onPress={applyTyped} />
      <Text style={styles.status} accessibilityLiveRegion="polite">
        {current
          ? `Pin at ${formatPinCoordinate(current.latitude)}, ${formatPinCoordinate(current.longitude)}`
          : 'No pin placed yet'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: t.spacing.md },
  map: {
    height: 280,
    borderRadius: t.radius.card,
    overflow: 'hidden',
    backgroundColor: t.colors.surfaceMuted,
  },
  mapPlaceholder: { flex: 1, backgroundColor: t.colors.surfaceMuted },
  notice: {
    gap: t.spacing.sm,
    padding: t.spacing.md,
    borderRadius: t.radius.control,
    backgroundColor: t.colors.warningBg,
  },
  noticeText: { fontFamily: t.fonts.medium, fontSize: 13, color: t.colors.warningText },
  nudges: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm },
  nudge: {
    minHeight: t.target,
    minWidth: 72,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: t.colors.border,
    backgroundColor: t.colors.surface,
  },
  nudgeText: { fontFamily: t.fonts.bold, fontSize: 14, color: t.colors.indigo },
  status: { fontFamily: t.fonts.medium, fontSize: 13, color: t.colors.slate },
});
