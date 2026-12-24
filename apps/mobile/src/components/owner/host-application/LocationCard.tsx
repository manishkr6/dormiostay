import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { CircleAlert, RefreshCw } from 'lucide-react-native';
import type { LocalityDetection } from '../../../hooks/use-locality-detection';
import { tokens as t } from '../../../theme';
import { HostButton } from './parts';
import { host, tabular, tones } from './theme';

const formatAccuracy = (metres: number) =>
  metres < 1000 ? `${Math.max(1, Math.round(metres))} m` : `${(metres / 1000).toFixed(1)} km`;

/** What was filled in from the position of this device, with the ways to change it. */
export function LocationCard({
  detection,
  locked,
  busy,
}: {
  detection: LocalityDetection;
  locked: boolean;
  busy: boolean;
}) {
  const { fill, detecting } = detection;
  if (locked || !fill || detecting) return null;
  return (
    <View testID="host-location-card" style={styles.card} accessibilityLiveRegion="polite">
      {/* A drawing, not a map: nothing here is loaded or placed by coordinates. */}
      <View
        style={styles.picture}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Svg width="100%" height="100%" viewBox="0 0 320 64" preserveAspectRatio="xMidYMid slice">
          <Path d="M0 64V44Q50 8 104 34T204 24T320 36V64Z" fill="#EDE9FE" />
          <Path
            d="M0 34Q50 -2 104 24T204 14T320 26M0 54Q50 20 104 45T204 36T320 47"
            stroke="#C4B5FD"
            fill="none"
          />
          <Path
            d="M0 60C70 58 82 40 150 42S238 58 320 20"
            stroke="#FFFFFF"
            strokeWidth={5}
            fill="none"
          />
          <Circle cx={160} cy={42} r={12} fill="#6D4AFF" fillOpacity={0.16} />
          <Circle cx={160} cy={42} r={5} fill="#6D4AFF" stroke="#FFFFFF" strokeWidth={2} />
        </Svg>
      </View>
      <View style={styles.row}>
        <Text style={styles.name}>
          {detection.localityFilled ? fill.name : 'Address filled from your location'}
        </Text>
        <View style={styles.accuracy}>
          <Text style={styles.accuracyText}>
            {`~${formatAccuracy(fill.accuracyMetres)} accuracy`}
          </Text>
        </View>
        {detection.addressFilled ? <Text style={styles.credit}>Powered by Geoapify</Text> : null}
      </View>
      {detection.addressFilled ? <Text style={styles.address}>{fill.address}</Text> : null}
      <View style={styles.check}>
        <View style={styles.checkIcon}>
          <CircleAlert size={14} color={tones.warning.accent} accessible={false} />
        </View>
        <Text style={styles.checkText}>
          Please verify the building landmark — indoor or hillside GPS can drift slightly.
        </Text>
      </View>
      <View style={styles.row}>
        <HostButton
          label="Re-detect"
          variant="quiet"
          compact
          icon={<RefreshCw size={14} color={host.heading} accessible={false} />}
          disabled={busy}
          onPress={detection.detect}
        />
        <HostButton
          label="Undo auto-fill"
          variant="ghost"
          compact
          disabled={busy}
          onPress={() => {
            detection.undo();
            AccessibilityInfo.announceForAccessibility('Auto-fill undone.');
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 10,
    padding: 14,
    borderWidth: 1,
    borderColor: '#DDD4FE',
    borderRadius: 16,
    backgroundColor: '#FAF8FF',
  },
  picture: {
    height: 88,
    borderWidth: 1,
    borderColor: '#DDD4FE',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: host.lavender,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  name: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 22,
    color: host.heading,
    flexShrink: 1,
  },
  accuracy: {
    borderWidth: 1,
    borderColor: host.lavenderLine,
    borderRadius: 999,
    backgroundColor: host.card,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  accuracyText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    lineHeight: 16,
    color: host.violetText,
    ...tabular,
  },
  credit: { fontFamily: t.fonts.body, fontSize: 11, lineHeight: 16, color: host.muted },
  address: { fontFamily: t.fonts.body, fontSize: 13, lineHeight: 19, color: host.muted },
  check: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  checkIcon: { paddingTop: 2 },
  checkText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 18,
    color: tones.warning.text,
  },
});
