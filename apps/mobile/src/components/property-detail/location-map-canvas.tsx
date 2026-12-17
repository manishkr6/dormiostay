// T-27M read-only single-pin location map; loaded lazily with the map library. It shows only the
// API's public coordinates (exact or approximate as the Owner chose) and keeps the required
// attribution visible. Gestures are disabled so the page scrolls normally; the locality and
// distance text next to the map are the accessible alternative.
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  Camera,
  Map as MapLibreMap,
  ViewAnnotation,
  type StyleSpecification,
} from '@maplibre/maplibre-react-native';
import { MapPin } from 'lucide-react-native';
import { FIT_MAX_ZOOM, STYLE_LOAD_TIMEOUT_MS } from '../../lib/map-config';
import { tokens as t } from '../../theme';

export default function LocationMapCanvas({
  mapStyle,
  credit,
  latitude,
  longitude,
  exact,
  label,
  onFailure,
}: {
  mapStyle: string | StyleSpecification;
  credit: string;
  latitude: number;
  longitude: number;
  exact: boolean;
  label: string;
  onFailure: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (loaded) return;
    const timer = setTimeout(onFailure, STYLE_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [loaded, onFailure]);

  return (
    <View style={styles.container} testID="property-location-map">
      <MapLibreMap
        style={StyleSheet.absoluteFill}
        mapStyle={mapStyle}
        attribution
        attributionPosition={{ top: 8, left: 8 }}
        logo={false}
        compass={false}
        dragPan={false}
        touchZoom={false}
        doubleTapZoom={false}
        doubleTapHoldZoom={false}
        touchRotate={false}
        touchPitch={false}
        onDidFinishLoadingMap={() => setLoaded(true)}
        onDidFailLoadingMap={onFailure}
        accessibilityLabel={label}
      >
        <Camera
          initialViewState={{
            center: [longitude, latitude],
            zoom: exact ? FIT_MAX_ZOOM : FIT_MAX_ZOOM - 1.5,
          }}
        />
        <ViewAnnotation id="property-location" lngLat={[longitude, latitude]} anchor="bottom">
          <View style={styles.pin} accessible={false}>
            <MapPin size={36} color={t.colors.violet} fill={t.colors.surface} />
          </View>
        </ViewAnnotation>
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
