// Deterministic in-memory stand-in for MapLibre GL JS (no WebGL, tiles or provider calls).
// Projection: 1 degree = 10,000 px, so ~0.0052 degrees (~580 m) is the 52 px cluster radius.
type Handler = (event?: Record<string, unknown>) => void;

export interface FakeBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export class FakeMap {
  static instances: FakeMap[] = [];
  /** Source attributions of the next maps' style (a local fixture style by default). */
  static styleSources: Record<string, { attribution?: string }> = {
    fixture: { attribution: 'Local fixture style — not provider tiles' },
  };
  readonly sources = { ...FakeMap.styleSources };
  readonly options: Record<string, unknown>;
  readonly container: HTMLElement;
  readonly controls: unknown[] = [];
  readonly calls: { method: string; args: unknown[] }[] = [];
  private handlers = new Map<string, Set<Handler>>();
  removed = false;
  zoom = 12;
  bounds: FakeBounds = { west: 88.55, south: 27.28, east: 88.68, north: 27.38 };
  touchZoomRotate = { disableRotation: () => undefined };

  constructor(options: Record<string, unknown>) {
    this.options = options;
    this.container = options.container as HTMLElement;
    FakeMap.instances.push(this);
  }
  on(event: string, handler: Handler) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(handler);
    return this;
  }
  off(event: string, handler: Handler) {
    this.handlers.get(event)?.delete(handler);
    return this;
  }
  emit(event: string, data: Record<string, unknown> = {}) {
    for (const handler of [...(this.handlers.get(event) ?? [])]) handler(data);
  }
  listenerCount() {
    let n = 0;
    for (const set of this.handlers.values()) n += set.size;
    return n;
  }
  getStyle() {
    return { sources: Object.fromEntries(Object.keys(this.sources).map((id) => [id, {}])) };
  }
  getSource(id: string) {
    return this.sources[id];
  }
  addControl(control: unknown) {
    this.controls.push(control);
    return this;
  }
  remove() {
    this.removed = true;
    this.handlers.clear();
  }
  getContainer() {
    return this.container;
  }
  panBy(...args: unknown[]) {
    this.calls.push({ method: 'panBy', args });
  }
  resize() {
    this.calls.push({ method: 'resize', args: [] });
  }
  getZoom() {
    return this.zoom;
  }
  getBounds() {
    const b = this.bounds;
    return {
      getWest: () => b.west,
      getSouth: () => b.south,
      getEast: () => b.east,
      getNorth: () => b.north,
    };
  }
  project([lon, lat]: [number, number]) {
    return { x: (lon - 88.5) * 10_000, y: (27.5 - lat) * 10_000 };
  }
  fitBounds(...args: unknown[]) {
    this.calls.push({ method: 'fitBounds', args });
  }
  jumpTo(...args: unknown[]) {
    this.calls.push({ method: 'jumpTo', args });
  }
  /** Simulates the user panning: MapLibre includes originalEvent for user input only. */
  userMoveTo(bounds: FakeBounds) {
    this.bounds = bounds;
    this.emit('moveend', { originalEvent: new Event('mouseup') });
  }
}

export class FakeMarker {
  static live = new Set<FakeMarker>();
  readonly element: HTMLElement;
  lngLat: [number, number] = [0, 0];
  constructor(options: { element: HTMLElement }) {
    this.element = options.element;
  }
  setLngLat(lngLat: [number, number]) {
    this.lngLat = lngLat;
    return this;
  }
  addTo(map: FakeMap) {
    map.container.appendChild(this.element);
    FakeMarker.live.add(this);
    return this;
  }
  remove() {
    this.element.remove();
    FakeMarker.live.delete(this);
  }
}

export class FakeNavigationControl {
  constructor(readonly options: unknown) {}
}

export class FakeAttributionControl {
  constructor(readonly options: { customAttribution?: string | string[]; compact?: boolean }) {}
}

export function resetFakeMapLibre() {
  FakeMap.instances = [];
  FakeMap.styleSources = {
    fixture: { attribution: 'Local fixture style — not provider tiles' },
  };
  FakeMarker.live = new Set();
}

export const fakeMapLibreModule = {
  Map: FakeMap,
  Marker: FakeMarker,
  NavigationControl: FakeNavigationControl,
  AttributionControl: FakeAttributionControl,
} as unknown as typeof import('maplibre-gl');

export function liveMap(): FakeMap {
  const live = FakeMap.instances.filter((m) => !m.removed);
  if (live.length !== 1) throw new Error(`Expected exactly one live map, found ${live.length}`);
  return live[0]!;
}
