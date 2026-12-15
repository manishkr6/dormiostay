// MapLibre GL JS 6 derives its worker URL at runtime from `import.meta.url`, which bundlers
// cannot see: neither the Vite dev server nor the production build serves that file. Emitting
// the self-contained worker as a hashed asset and registering it keeps the map working in both.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

export async function loadMapLibre(): Promise<typeof import('maplibre-gl')> {
  const lib = await import('maplibre-gl');
  lib.setWorkerUrl(workerUrl);
  return lib;
}
