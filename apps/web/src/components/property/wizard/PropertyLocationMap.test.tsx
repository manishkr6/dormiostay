import { act, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PropertyLocationMap } from './PropertyLocationMap';

const controls = vi.hoisted(() => ({
  mapOptions: vi.fn(),
  markerPosition: vi.fn(),
  removeMap: vi.fn(),
  removeMarker: vi.fn(),
  mapEvents: new Map<string, () => void>(),
  markerEvents: new Map<string, () => void>(),
  setWorkerUrl: vi.fn(),
}));
vi.mock('maplibre-gl', () => ({
  Map: class {
    constructor(options: unknown) {
      controls.mapOptions(options);
    }
    addControl() {}
    easeTo() {}
    on(event: string, callback: () => void) {
      controls.mapEvents.set(event, callback);
    }
    remove() {
      controls.removeMap();
    }
  },
  Marker: class {
    setLngLat(coords: number[]) {
      controls.markerPosition(coords);
      return this;
    }
    addTo() {
      return this;
    }
    on(event: string, cb: () => void) {
      controls.markerEvents.set(event, cb);
    }
    getLngLat() {
      return { lat: 27.34, lng: 88.63 };
    }
    remove() {
      controls.removeMarker();
    }
  },
  AttributionControl: class {},
  NavigationControl: class {},
  setWorkerUrl: controls.setWorkerUrl,
}));

it('places and moves the pin in longitude/latitude order and releases the map after a tile error', async () => {
  vi.stubEnv('VITE_GEOAPIFY_MAP_KEY', 'public-test-key');
  try {
    const changed = vi.fn();
    const view = render(
      <PropertyLocationMap latitude={27.33} longitude={88.61} onPinChange={changed} />,
    );
    await waitFor(() => expect(controls.mapOptions).toHaveBeenCalled());
    // The emitted worker asset is registered before the map is constructed.
    expect(controls.setWorkerUrl).toHaveBeenCalledWith(
      expect.stringContaining('maplibre-gl-worker'),
    );
    expect(controls.setWorkerUrl.mock.invocationCallOrder[0]).toBeLessThan(
      controls.mapOptions.mock.invocationCallOrder[0]!,
    );
    await waitFor(() =>
      expect(controls.mapOptions).toHaveBeenCalledWith(
        expect.objectContaining({
          center: [88.61, 27.33],
          style: 'https://maps.geoapify.com/v1/styles/osm-bright/style.json?apiKey=public-test-key',
        }),
      ),
    );
    act(() => controls.markerEvents.get('dragend')!());
    expect(changed).toHaveBeenCalledWith(27.34, 88.63);
    view.rerender(<PropertyLocationMap latitude={27.4} longitude={88.7} onPinChange={changed} />);
    expect(controls.markerPosition).toHaveBeenLastCalledWith([88.7, 27.4]);
    act(() => controls.mapEvents.get('error')!());
    expect(screen.getByRole('region', { name: 'Manual map pin fallback' })).toBeVisible();
    expect(controls.removeMap).toHaveBeenCalledTimes(1);
    expect(controls.removeMarker).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllEnvs();
  }
});
