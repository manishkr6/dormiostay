import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { CheckCircle2, CircleAlert, Home, MapPin } from 'lucide-react-native';
import {
  describeAvailability,
  formatDistance,
  formatGenderLabel,
  type PublicPropertySearchItem,
} from '../../../../discovery-search';
import { tokens as t } from '../../theme';
import { publicAreaLabel, publicImageUri } from '../public-property-card';
import { StayTags } from '../stay-tags';
import { StyledPressable } from '../styled-pressable';

const THUMB = 82;

export interface StayRowProps {
  item: PublicPropertySearchItem;
  selected: boolean;
  onPress: () => void;
  onShowOnMap: () => void;
}

/** One stay in the map's results sheet: clear photo, tags, rent & map pin action. */
export function StayRow({ item, selected, onPress, onShowOnMap }: StayRowProps) {
  const [failed, setFailed] = useState(false);
  const uri = publicImageUri(item.cover_image?.url, THUMB * 3);
  const area = publicAreaLabel(item);
  const distance = formatDistance(item);
  const gender = formatGenderLabel(item.gender_policy);
  const rent = item.starting_monthly_rent;
  const startingPrice = rent !== null && item.sharing_types.length > 1;
  const availability = describeAvailability(item, false);
  const bedsColor =
    availability?.tone === 'success'
      ? t.colors.successText
      : availability
        ? t.colors.warningText
        : t.colors.slate;

  const summary = [
    item.name,
    area,
    item.verification_status === 'verified' ? 'Verified' : null,
    gender ? `${gender} stay` : null,
    rent !== null ? `From ${rent} rupees per month` : 'Rent on request',
    availability?.label ?? null,
    distance,
  ]
    .filter(Boolean)
    .join('. ');

  return (
    <View style={[styles.card, selected ? styles.selected : null]}>
      <StyledPressable
        accessibilityRole="button"
        accessibilityLabel={summary}
        accessibilityHint="Opens the property details page"
        onPress={onPress}
        style={styles.main}
        pressedStyle={styles.pressed}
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
            <Home size={22} color={t.colors.violet} accessible={false} />
          )}
        </View>

        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={1} ellipsizeMode="tail">
            {item.name}
          </Text>

          <View style={styles.locRow}>
            <MapPin size={12.5} color={t.colors.violet} accessible={false} />
            <Text style={styles.meta} numberOfLines={1} ellipsizeMode="tail">
              {area}
              {distance ? ` · ${distance}` : ''}
            </Text>
          </View>

          <View style={styles.tags}>
            <StayTags item={item} />
          </View>

          {availability ? (
            <View style={styles.bedsRow}>
              {availability.tone === 'success' ? (
                <CheckCircle2 size={12} color={bedsColor} accessible={false} />
              ) : (
                <CircleAlert size={12} color={bedsColor} accessible={false} />
              )}
              <Text style={[styles.bedsText, { color: bedsColor }]} numberOfLines={1}>
                {availability.label}
              </Text>
            </View>
          ) : null}
        </View>
      </StyledPressable>

      <View style={styles.divider} />

      <View style={styles.footer}>
        <Text style={styles.price}>
          {rent === null ? (
            'Rent on request'
          ) : (
            <>
              {startingPrice ? <Text style={styles.priceNote}>From </Text> : null}
              {`₹${rent.toLocaleString('en-IN')}`}
              <Text style={styles.priceNote}>/mo</Text>
            </>
          )}
        </Text>

        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel={`Show ${item.name} on the map`}
          accessibilityState={{ selected }}
          onPress={onShowOnMap}
          style={[styles.mapLink, selected && styles.mapLinkSelected]}
          pressedStyle={styles.mapLinkPressed}
        >
          <MapPin
            size={13.5}
            color={selected ? t.colors.surface : t.colors.violetPressed}
            accessible={false}
          />
          <Text style={[styles.mapLinkText, selected && styles.mapLinkTextSelected]}>
            {selected ? 'Selected on map' : 'Show on map'}
          </Text>
        </StyledPressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e5e4ee',
    backgroundColor: t.colors.surface,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  selected: {
    borderColor: t.colors.violet,
    borderWidth: 1.5,
  },
  pressed: { opacity: 0.8 },
  main: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 10,
  },
  thumb: {
    width: THUMB,
    height: THUMB,
    flexShrink: 0,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: t.colors.pastelPurple,
  },
  text: { flex: 1, minWidth: 0, gap: 4 },
  name: {
    fontFamily: t.fonts.bold,
    fontSize: 15.5,
    lineHeight: 20,
    color: t.colors.navy,
  },
  locRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  meta: {
    flexShrink: 1,
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    lineHeight: 17,
    color: t.colors.slate,
  },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 1 },
  bedsRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  bedsText: { fontFamily: t.fonts.bold, fontSize: 11.5, lineHeight: 15 },
  divider: {
    height: 1,
    marginHorizontal: 12,
    backgroundColor: '#f0eef6',
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  price: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    lineHeight: 21,
    color: t.colors.navy,
    fontVariant: ['tabular-nums'],
  },
  priceNote: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    color: t.colors.slate,
  },
  mapLink: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.lavender,
  },
  mapLinkSelected: {
    backgroundColor: t.colors.violet,
  },
  mapLinkPressed: {
    opacity: 0.78,
  },
  mapLinkText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    lineHeight: 16,
    color: t.colors.violetPressed,
  },
  mapLinkTextSelected: {
    color: t.colors.surface,
  },
});
