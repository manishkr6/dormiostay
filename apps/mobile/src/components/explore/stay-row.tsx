import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Home, MapPin } from 'lucide-react-native';
import {
  formatDistance,
  formatGenderLabel,
  type PublicPropertySearchItem,
} from '../../../../discovery-search';
import { tokens as t } from '../../theme';
import { publicAreaLabel, publicImageUri } from '../public-property-card';
import { StayTags } from '../stay-tags';

const THUMB = 68;

export interface StayRowProps {
  item: PublicPropertySearchItem;
  selected: boolean;
  onPress: () => void;
  onShowOnMap: () => void;
}

/** One stay in the map's results sheet. */
export function StayRow({ item, selected, onPress, onShowOnMap }: StayRowProps) {
  const [failed, setFailed] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [mapPressed, setMapPressed] = useState(false);
  const uri = publicImageUri(item.cover_image?.url, THUMB * 3);
  const area = publicAreaLabel(item);
  const distance = formatDistance(item);
  const gender = formatGenderLabel(item.gender_policy);
  const rent = item.starting_monthly_rent;
  const full = item.total_available_beds === 0;
  const summary = [
    item.name,
    area,
    item.verification_status === 'verified' ? 'Verified' : null,
    gender ? `${gender} stay` : null,
    rent !== null ? `From ${rent} rupees per month` : 'Rent on request',
    full ? 'Currently full' : null,
    distance,
  ]
    .filter(Boolean)
    .join('. ');

  return (
    <View style={[styles.card, selected ? styles.selected : null]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={summary}
        accessibilityHint="Opens the property details page"
        onPress={onPress}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={[styles.main, pressed ? { opacity: 0.75 } : null]}
      >
        <View style={styles.thumb}>
          {uri && !failed ? (
            <Image
              source={{ uri }}
              recyclingKey={item.id}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
              accessible={false}
              onError={() => setFailed(true)}
            />
          ) : (
            <Home size={20} color={t.colors.violet} accessible={false} />
          )}
        </View>
        <View style={styles.text}>
          <View style={styles.titleRow}>
            <Text style={styles.name} numberOfLines={2}>
              {item.name}
            </Text>
            <Text style={styles.price}>
              {rent === null ? 'Rent on request' : `₹${rent.toLocaleString('en-IN')}/mo`}
            </Text>
          </View>
          <Text style={styles.meta} numberOfLines={1}>
            {area}
          </Text>
          {distance && <Text style={styles.meta}>{distance}</Text>}
          {full && <Text style={styles.full}>Currently full</Text>}
          <View style={styles.tags}>
            <StayTags item={item} />
          </View>
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Show ${item.name} on the map`}
        accessibilityState={{ selected }}
        onPress={onShowOnMap}
        onPressIn={() => setMapPressed(true)}
        onPressOut={() => setMapPressed(false)}
        style={[styles.mapLink, mapPressed ? { opacity: 0.6 } : null]}
      >
        <MapPin size={14} color={t.colors.violetPressed} accessible={false} />
        <Text style={styles.mapLinkText}>{selected ? 'Selected on map' : 'Show on map'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: t.radius.card,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  selected: { borderColor: t.colors.violet },
  main: { flexDirection: 'row', gap: 12, padding: 10, paddingBottom: 0 },
  thumb: {
    width: THUMB,
    height: THUMB,
    flexShrink: 0,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radius.control,
    backgroundColor: t.colors.pastelPurple,
  },
  text: { flex: 1, minWidth: 0, gap: 3 },
  titleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: 8,
  },
  name: {
    flexShrink: 1,
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.navy,
  },
  price: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.navy,
    fontVariant: ['tabular-nums'],
  },
  meta: { fontFamily: t.fonts.body, fontSize: 12, lineHeight: 17, color: '#475569' },
  full: { fontFamily: t.fonts.medium, fontSize: 12, lineHeight: 17, color: t.colors.warningText },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 2 },
  mapLink: {
    alignSelf: 'flex-end',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
  },
  mapLinkText: { fontFamily: t.fonts.bold, fontSize: 13, color: t.colors.violetPressed },
});
