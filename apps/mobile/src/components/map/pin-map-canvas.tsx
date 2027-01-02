// T-26M map canvas for the Owner pin-placement adapter; loaded lazily with the map library.
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  Camera,
  Map as MapLibreMap,
  ViewAnnotation,
  type MapRef,
  type StyleSpecification,
} from '@maplibre/maplibre-react-native';
import { MapPin } from 'lucide-react-native';
import type { PinCoordinate } from '../../lib/pin-placement';
import {
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_ZOOM,
  FIT_MAX_ZOOM,
  STYLE_LOAD_TIMEOUT_MS,
} from '../../lib/map-config';
import { tokens as t } from '../../theme';

export default function PinMapCanvas({
  mapStyle,
  credit,
  value,
  onPlace,
  onFailure,
  centreRef,
  onInteractionChange,
}: {
  mapStyle: string | StyleSpecification;
  credit: string;
  value: PinCoordinate | null;
  onPlace: (value: PinCoordinate) => void;
  onFailure: () => void;
  centreRef: MutableRefObject<(() => Promise<PinCoordinate | null>) | null>;
  onInteractionChange?: ((active: boolean) => void) | undefined;
}) {
  const mapRef = useRef<MapRef>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (loaded) return;
    const timer = setTimeout(onFailure, STYLE_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [loaded, onFailure]);

  useEffect(() => {
    centreRef.current = async () => {
      const centre = await mapRef.current?.getCenter();
      return centre ? { latitude: centre[1], longitude: centre[0] } : null;
    };
    return () => {
      centreRef.current = null;
    };
  }, [centreRef]);

  return (
    <View style={styles.container} testID="pin-map">
      <MapLibreMap
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        mapStyle={mapStyle}
        androidView="texture"
        dragPan
        touchZoom
        doubleTapZoom
        attribution
        attributionPosition={{ top: 8, left: 8 }}
        logo={false}
        compass={false}
        touchRotate={false}
        touchPitch={false}
        onRegionWillChange={() => onInteractionChange?.(true)}
        onRegionDidChange={() => onInteractionChange?.(false)}
        onDidFinishLoadingMap={() => setLoaded(true)}
        onDidFailLoadingMap={onFailure}
        onPress={(event) => {
          const [longitude, latitude] = event.nativeEvent.lngLat;
          onPlace({ latitude, longitude });
        }}
        accessibilityLabel="Map for placing the property pin. Use the buttons or coordinate fields below as an alternative."
      >
        <Camera
          initialViewState={
            value
              ? { center: [value.longitude, value.latitude], zoom: FIT_MAX_ZOOM }
              : { center: DEFAULT_MAP_CENTER, zoom: DEFAULT_MAP_ZOOM }
          }
        />
        {value && (
          <ViewAnnotation
            id="property-pin"
            lngLat={[value.longitude, value.latitude]}
            anchor="bottom"
            draggable
            onDragStart={() => onInteractionChange?.(true)}
            onDragEnd={(event) => {
              onInteractionChange?.(false);
              const [longitude, latitude] = event.nativeEvent.lngLat;
              onPlace({ latitude, longitude });
            }}
          >
            <View style={styles.pin} accessible={false}>
              <MapPin size={36} color={t.colors.violet} fill={t.colors.surface} />
            </View>
          </ViewAnnotation>
        )}
      </MapLibreMap>
      <Text style={styles.credit} accessibilityLabel={`Map data: ${credit}`}>
        {credit}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  pin: { width: 40, height: 40, alignItems: 'center', justifyContent: 'flex-end' },
  credit: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    right: 8,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: t.radius.small,
    backgroundColor: 'rgba(255,255,255,0.9)',
    fontFamily: t.fonts.body,
    fontSize: 11,
    color: t.colors.charcoal,
  },
});
