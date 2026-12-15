import { useEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import 'maplibre-gl/dist/maplibre-gl.css';
import { loadMapLibre } from '../../../lib/map/load-maplibre';

export interface PropertyLocationMapProps {
  latitude: number;
  longitude: number;
  onPinChange: (lat: number, lon: number) => void;
  disabled?: boolean;
}

export function PropertyLocationMap({
  latitude,
  longitude,
  onPinChange,
  disabled = false,
}: PropertyLocationMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<import('maplibre-gl').Map | null>(null);
  const markerRef = useRef<import('maplibre-gl').Marker | null>(null);
  const onPinChangeRef = useRef(onPinChange);
  const initialCoordsRef = useRef({ latitude, longitude });

  useEffect(() => {
    initialCoordsRef.current = { latitude, longitude };
  }, [latitude, longitude]);

  useEffect(() => {
    onPinChangeRef.current = onPinChange;
  }, [onPinChange]);

  const browserMapKey = (import.meta.env.VITE_GEOAPIFY_MAP_KEY ?? '').trim();
  const [mapError, setMapError] = useState<string | null>(
    browserMapKey
      ? null
      : 'Interactive map tiles are not configured in this environment. Use the latitude and longitude fields below to place your pin.',
  );

  useEffect(() => {
    if (!browserMapKey || mapError || !containerRef.current) return;

    let cancelled = false;
    let localMap: import('maplibre-gl').Map | null = null;

    async function initMap() {
      try {
        // Shared loader registers the emitted worker asset (T-26); without it production builds
        // request an unemitted worker, MapLibre fails and the wizard drops to manual pin entry.
        const maplibre = await loadMapLibre();
        if (cancelled || !containerRef.current) return;

        const { latitude: initLat, longitude: initLon } = initialCoordsRef.current;
        const styleUrl = `https://maps.geoapify.com/v1/styles/osm-bright/style.json?apiKey=${encodeURIComponent(browserMapKey)}`;
        localMap = new maplibre.Map({
          container: containerRef.current,
          style: styleUrl,
          center: [initLon, initLat],
          zoom: 14,
          attributionControl: false,
        });

        localMap.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right');
        localMap.addControl(
          new maplibre.AttributionControl({
            compact: true,
            customAttribution: '© Geoapify · © OpenStreetMap contributors',
          }),
        );

        const marker = new maplibre.Marker({
          color: '#6D4AFF',
          draggable: !disabled,
        })
          .setLngLat([initLon, initLat])
          .addTo(localMap);

        marker.on('dragend', () => {
          const lngLat = marker.getLngLat();
          onPinChangeRef.current(Number(lngLat.lat.toFixed(6)), Number(lngLat.lng.toFixed(6)));
        });

        localMap.on('click', (event) => {
          if (disabled) return;
          marker.setLngLat(event.lngLat);
          onPinChangeRef.current(
            Number(event.lngLat.lat.toFixed(6)),
            Number(event.lngLat.lng.toFixed(6)),
          );
        });

        localMap.on('error', () => {
          if (!cancelled) {
            setMapError(
              'Map tiles could not be loaded right now. You can continue using the manual latitude and longitude inputs below.',
            );
          }
        });

        mapRef.current = localMap;
        markerRef.current = marker;
      } catch {
        if (!cancelled) {
          setMapError(
            'Interactive map preview is unavailable in this browser. Use the manual latitude and longitude inputs below.',
          );
        }
      }
    }

    void initMap();

    return () => {
      cancelled = true;
      markerRef.current?.remove();
      markerRef.current = null;
      localMap?.remove();
      mapRef.current = null;
    };
  }, [browserMapKey, disabled, mapError]);

  useEffect(() => {
    if (markerRef.current && mapRef.current) {
      markerRef.current.setLngLat([longitude, latitude]);
      mapRef.current.easeTo({ center: [longitude, latitude], duration: 250 });
    }
  }, [latitude, longitude]);

  if (mapError) {
    return (
      <div
        role="region"
        aria-label="Manual map pin fallback"
        className="flex flex-col items-start justify-between gap-3 rounded-[16px] border border-[#E5E2DA] bg-[#F3F1EC] p-4 sm:flex-row sm:items-center"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EDE9FE] text-[#312E81]">
            <MapPin className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#312E81]">Manual pin placement active</p>
            <p className="text-xs leading-relaxed text-[#64748B]">{mapError}</p>
            <p className="text-xs font-medium text-[#171923]">
              Current pin: {latitude.toFixed(6)}, {longitude.toFixed(6)}
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        role="region"
        aria-label="Interactive property location map"
        className="h-64 w-full overflow-hidden rounded-[16px] border border-[#E5E2DA] bg-[#F3F1EC] sm:h-72"
      />
      <p className="text-xs text-[#64748B]">
        Click the map or drag the violet pin to refine your exact building entrance. Map data ©
        Geoapify &amp; OpenStreetMap contributors.
      </p>
    </div>
  );
}
