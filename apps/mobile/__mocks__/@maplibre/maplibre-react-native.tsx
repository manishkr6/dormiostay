// Jest stand-in for @maplibre/maplibre-react-native (T-26M). Native map views cannot run in Jest;
// this records props and camera calls on `globalThis.__maplibreMock` so tests can drive load,
// failure, gestures, presses and drags. Reading the record never loads this module, so tests can
// also assert that the map library has not been loaded at all.
import { forwardRef, useImperativeHandle, type ReactNode } from 'react';
import { View } from 'react-native';

type LngLat = [number, number];
type AnyProps = Record<string, unknown> & { children?: ReactNode };

export interface MapLibreMockState {
  loads: number;
  mapProps: AnyProps | null;
  cameraProps: AnyProps | null;
  cameraCalls: { method: string; args: unknown[] }[];
  annotations: Record<string, AnyProps>;
  markers: Record<string, AnyProps>;
  zoom: number;
  center: LngLat;
  project: (lngLat: LngLat) => [number, number];
  /**
   * Optional and absent after a reset: the map ref's `unproject` then rejects, and the screen
   * offers no searchable area (it never falls back to cached camera-event bounds). Tests install
   * a live projection; see `installLiveMap` and `showMap` in native-map.test.tsx.
   */
  unproject?: ((point: [number, number]) => LngLat) | undefined;
  showAttribution: jest.Mock;
  /** Restores the defaults between tests (keeps `loads`). */
  reset: () => void;
}

export function resetMapLibreMock(state: MapLibreMockState) {
  state.mapProps = null;
  state.cameraProps = null;
  state.cameraCalls = [];
  state.annotations = {};
  state.markers = {};
  state.zoom = 12;
  state.center = [88.6138, 27.3314];
  // About 100,000 dp per degree: listings a few hundred metres apart stay separate markers.
  state.project = ([lng, lat]) => [lng * 100_000, -lat * 100_000];
  state.unproject = undefined;
}

const g = globalThis as { __maplibreMock?: MapLibreMockState };
if (!g.__maplibreMock) {
  g.__maplibreMock = {
    loads: 0,
    showAttribution: jest.fn(),
  } as unknown as MapLibreMockState;
  resetMapLibreMock(g.__maplibreMock);
  g.__maplibreMock.reset = () => resetMapLibreMock(g.__maplibreMock as MapLibreMockState);
}
const mock = g.__maplibreMock;
mock.loads += 1;

/** Records what a component rendered with (kept outside render so components stay pure). */
function record(update: (state: MapLibreMockState) => void) {
  update(mock);
}

export const Map = forwardRef<unknown, AnyProps>(function Map(props, ref) {
  record((state) => {
    state.mapProps = props;
  });
  useImperativeHandle(ref, () => ({
    project: async (lngLat: LngLat) => mock.project(lngLat),
    // Read at call time, so a test can install it after the map has rendered.
    unproject: async (point: [number, number]) => {
      if (!mock.unproject) throw new Error('unproject not available');
      return mock.unproject(point);
    },
    getZoom: async () => mock.zoom,
    getCenter: async () => mock.center,
    getBounds: async () => [0, 0, 0, 0],
    showAttribution: mock.showAttribution,
  }));
  return (
    <View testID="maplibre-map" accessibilityLabel={props.accessibilityLabel as string | undefined}>
      {props.children as ReactNode}
    </View>
  );
});

export const Camera = forwardRef<unknown, AnyProps>(function Camera(props, ref) {
  record((state) => {
    state.cameraProps = props;
  });
  useImperativeHandle(ref, () =>
    Object.fromEntries(
      ['fitBounds', 'jumpTo', 'easeTo', 'flyTo', 'zoomTo', 'setStop'].map((method) => [
        method,
        (...args: unknown[]) => {
          mock.cameraCalls.push({ method, args });
        },
      ]),
    ),
  );
  return null;
});

export function Marker(props: AnyProps) {
  record((state) => {
    state.markers[String(props.id)] = props;
  });
  return <View testID={`marker:${String(props.id)}`}>{props.children as ReactNode}</View>;
}

type PressHandler = (event: { nativeEvent: unknown; stopPropagation: () => void }) => void;

/**
 * Simulates the native Android marker press: MapLibre hit-tests the marker and emits the Marker's
 * bubbling `onPress`, which then reaches the Map's `onPress` unless a handler stops propagation.
 */
export function pressNativeMarker(state: MapLibreMockState, id: string) {
  let stopped = false;
  const event = {
    nativeEvent: { id, lngLat: [0, 0], point: [0, 0] },
    stopPropagation: () => {
      stopped = true;
    },
  };
  (state.markers[id]?.onPress as PressHandler | undefined)?.(event);
  if (!stopped) (state.mapProps?.onPress as PressHandler | undefined)?.(event);
}

export function ViewAnnotation(props: AnyProps) {
  record((state) => {
    state.annotations[String(props.id)] = props;
  });
  return <View testID={`annotation:${String(props.id)}`}>{props.children as ReactNode}</View>;
}

export const GeoJSONSource = ({ children }: AnyProps) => <>{children as ReactNode}</>;
export const Layer = () => null;
