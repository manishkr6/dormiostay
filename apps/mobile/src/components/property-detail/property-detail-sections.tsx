// T-27M native property detail sections. Every value comes from the public API projection;
// missing information is stated honestly and nothing is invented (no offers, dates,
// payments or bookings). Wording follows the accepted T-27 Web page.
import { Component, lazy, Suspense, useState, type ReactNode, type Ref } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  BedDouble,
  Car,
  Clock,
  Droplets,
  Flag,
  MapPin,
  Navigation,
  Shield,
  Sparkles,
  Star,
  Utensils,
  Wifi,
  Zap,
  type LucideIcon,
} from 'lucide-react-native';
import {
  formatCurfew,
  foodPolicyLabel,
  genderPolicyLabel,
  localityText,
  rentText,
  smokingPolicyLabel,
  visitorPolicyLabel,
  type PropertySummary,
} from '../../../../property-detail';
import {
  formatDistance,
  formatGenderLabel,
  formatSharingLabel,
  type PublicPropertySearchItem,
} from '../../../../discovery-search';
import { formatRupeeAmount } from '../../../../discovery-map';
import type { NativePropertyDetail, NativePropertyRoom } from '../../lib/property-detail-api';
import type { NativeMapConfiguration } from '../../lib/map-config';
import type { PublicInstitution } from '../../lib/master-data-api';
import { tokens as t } from '../../theme';
import { PublicPropertyCard } from '../public-property-card';
import { TrustBadge } from '../trust-badge';
import { Badge, Button, Select } from '../ui';

// Loaded only when a listing with a public location renders its map (like the search map).
const LocationMapCanvas = lazy(
  async () =>
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('./location-map-canvas') as typeof import('./location-map-canvas'),
);

class MapBoundary extends Component<{ onError: () => void; children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const NOT_SPECIFIED = 'Not specified by the owner';

export function SectionHeading({
  children,
  ref,
}: {
  children: string;
  ref?: Ref<Text> | undefined;
}) {
  return (
    <Text ref={ref} accessibilityRole="header" style={styles.sectionHeading}>
      {children}
    </Text>
  );
}

export function Section({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View style={styles.section} testID={testID}>
      {children}
    </View>
  );
}

/** Title, genuine badges, locality, rent, availability and freshness. */
export function PropertySummaryBlock({
  detail,
  summary,
}: {
  detail: NativePropertyDetail;
  summary: PropertySummary;
}) {
  const gender = formatGenderLabel(detail.gender_policy);
  const locality = localityText(detail);
  const rent = rentText(summary);
  const rating =
    detail.rating_avg && detail.rating_count
      ? {
          average: detail.rating_avg.toFixed(1),
          count: `${detail.rating_count} ${detail.rating_count === 1 ? 'review' : 'reviews'}`,
        }
      : null;
  return (
    <View style={styles.summary} testID="property-summary">
      <View style={styles.badgeRow}>
        {detail.verification_status === 'verified' && <TrustBadge kind="verified" />}
        {detail.category_name ? (
          <View style={styles.tag}>
            <Text style={styles.tagText}>{detail.category_name}</Text>
          </View>
        ) : null}
        {gender ? (
          <View style={styles.tag}>
            <Text style={styles.tagText}>{gender}</Text>
          </View>
        ) : null}
      </View>
      <Text accessibilityRole="header" style={styles.title}>
        {detail.name}
      </Text>
      {rating ? (
        <View
          style={styles.metaRow}
          accessible
          accessibilityLabel={`Rated ${rating.average} out of 5 from ${rating.count}`}
          testID="title-rating"
        >
          <Star size={16} color={t.colors.amber} fill={t.colors.amber} accessible={false} />
          <Text style={styles.label}>{rating.average}</Text>
          <Text style={styles.meta}>({rating.count})</Text>
        </View>
      ) : null}
      {locality ? (
        <View style={styles.metaRow}>
          <MapPin size={16} color={t.colors.coral} accessible={false} />
          <Text style={styles.meta}>{locality}</Text>
        </View>
      ) : null}
      <View style={styles.priceRow}>
        {rent ? (
          <Text style={styles.price} accessibilityLabel={`${rent} per month`}>
            {rent}
            <Text style={styles.perMonth}> / month</Text>
          </Text>
        ) : (
          <Text style={styles.muted}>Rent not listed yet</Text>
        )}
        {summary.availability ? (
          <Badge label={summary.availability.label} tone={summary.availability.tone} />
        ) : (
          <Text style={styles.muted}>Availability not listed yet</Text>
        )}
      </View>
      <View style={styles.metaRow}>
        <Clock size={14} color={t.colors.slate} accessible={false} />
        <Text style={styles.small}>{summary.freshness.text}</Text>
      </View>
    </View>
  );
}

export function AboutSection({ description }: { description: string | null }) {
  const text = description?.trim();
  return (
    <Section>
      <SectionHeading>About this stay</SectionHeading>
      <Text style={text ? styles.body : styles.muted}>
        {text || 'The owner hasn’t added a description yet.'}
      </Text>
    </Section>
  );
}

function RoomCard({ room }: { room: NativePropertyRoom }) {
  const sharing = formatSharingLabel(room.sharing_type);
  const beds =
    room.available_beds > 0
      ? `${room.available_beds} of ${room.total_beds} beds available`
      : `All ${room.total_beds} beds taken`;
  const rent = formatRupeeAmount(room.monthly_rent);
  const deposit = formatRupeeAmount(room.security_deposit);
  return (
    <View
      style={styles.roomCard}
      accessible
      accessibilityLabel={`${sharing}. ${rent} per month. Security deposit ${deposit}. ${beds}.`}
      testID="room-card"
    >
      <View style={styles.roomHeader}>
        <View style={styles.metaRow}>
          <BedDouble size={18} color={t.colors.violet} accessible={false} />
          <Text style={styles.label}>{sharing}</Text>
        </View>
        <Text style={styles.roomRent}>
          {rent}
          <Text style={styles.perMonth}> / month</Text>
        </Text>
      </View>
      <Text style={styles.small}>{`Security deposit ${deposit}`}</Text>
      <Text style={[styles.small, room.available_beds > 0 ? styles.available : styles.full]}>
        {beds}
      </Text>
      {room.description?.trim() ? <Text style={styles.body}>{room.description}</Text> : null}
      {room.additional_charges?.trim() ? (
        <Text style={styles.small}>{`Additional charges: ${room.additional_charges}`}</Text>
      ) : null}
    </View>
  );
}

export function RoomsSection({ rooms }: { rooms: readonly NativePropertyRoom[] }) {
  return (
    <Section>
      <SectionHeading>Rooms and pricing</SectionHeading>
      <Text style={styles.small}>
        Monthly rent and refundable security deposit, as listed by the owner.
      </Text>
      {rooms.length === 0 ? (
        <Text style={styles.muted}>The owner hasn’t listed rooms yet.</Text>
      ) : (
        rooms.map((room) => <RoomCard key={room.id} room={room} />)
      )}
    </Section>
  );
}

/** Same keyword mapping as the Web amenity icons; unknown amenities get a neutral icon. */
export function amenityIcon(name: string, icon: string | null): LucideIcon {
  const key = `${icon ?? ''} ${name}`.toLowerCase();
  if (/wifi|internet/.test(key)) return Wifi;
  if (/power|backup|electric/.test(key)) return Zap;
  if (/cctv|security|guard/.test(key)) return Shield;
  if (/meal|food|kitchen/.test(key)) return Utensils;
  if (/park/.test(key)) return Car;
  if (/water|geyser|hot/.test(key)) return Droplets;
  return Sparkles;
}

export function AmenitiesSection({ amenities }: { amenities: NativePropertyDetail['amenities'] }) {
  return (
    <Section>
      <SectionHeading>Amenities</SectionHeading>
      {amenities.length === 0 ? (
        <Text style={styles.muted}>The owner hasn’t listed amenities yet.</Text>
      ) : (
        <View style={styles.amenityGrid}>
          {amenities.map((amenity) => {
            const Icon = amenityIcon(amenity.name, amenity.icon);
            return (
              <View key={amenity.id} style={styles.amenity} accessible>
                <View style={styles.amenityIcon}>
                  <Icon size={18} color={t.colors.violet} accessible={false} />
                </View>
                <Text style={styles.amenityText}>{amenity.name}</Text>
              </View>
            );
          })}
        </View>
      )}
    </Section>
  );
}

function RuleRow({ label, value }: { label: string; value: string | null }) {
  const shown = value ?? NOT_SPECIFIED;
  return (
    <View style={styles.ruleRow} accessible accessibilityLabel={`${label}: ${shown}`}>
      <Text style={styles.ruleLabel}>{label}</Text>
      <Text style={value ? styles.ruleValue : styles.ruleMissing}>{shown}</Text>
    </View>
  );
}

export function HouseRulesSection({ detail }: { detail: NativePropertyDetail }) {
  return (
    <Section>
      <SectionHeading>House rules</SectionHeading>
      <RuleRow label="Who can stay" value={genderPolicyLabel(detail.gender_policy) ?? null} />
      <RuleRow label="Food" value={foodPolicyLabel(detail.food_policy) ?? null} />
      <RuleRow label="Visitors" value={visitorPolicyLabel(detail.visitor_policy) ?? null} />
      <RuleRow label="Curfew" value={formatCurfew(detail.curfew_time) ?? 'No curfew listed'} />
      <RuleRow label="Smoking" value={smokingPolicyLabel(detail.smoking_policy) ?? null} />
    </Section>
  );
}

export interface CampusState {
  institutions: readonly PublicInstitution[];
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** True while the distance for a newly chosen campus is still loading. */
  calculating: boolean;
  /** Shown when a campus from a link is no longer listed. */
  notice: string | null;
}

function CampusPicker({ campus }: { campus: CampusState }) {
  if (campus.loading) return <Text style={styles.small}>Loading campuses…</Text>;
  if (campus.failed) {
    return (
      <View style={styles.field}>
        <Text style={styles.small}>The campus list couldn’t load.</Text>
        <Button label="Retry" variant="secondary" onPress={campus.onRetry} />
      </View>
    );
  }
  const selected = campus.institutions.find((i) => i.id === campus.selectedId) ?? null;
  return (
    <View style={styles.field}>
      <Select
        label="Distance to your campus"
        value={selected?.name ?? ''}
        options={campus.institutions.map((i) => i.name)}
        onChange={(name) => {
          const match = campus.institutions.find((i) => i.name === name);
          campus.onSelect(match?.id ?? null);
        }}
      />
      {selected && (
        <Button label="Clear campus" variant="ghost" onPress={() => campus.onSelect(null)} />
      )}
    </View>
  );
}

export function distanceMessage(detail: NativePropertyDetail, campus: CampusState): string {
  const selected = campus.institutions.find((i) => i.id === campus.selectedId) ?? null;
  if (!selected) return 'Choose a campus to see the straight-line distance.';
  if (campus.calculating) return 'Calculating distance…';
  const distance = formatDistance({
    distance_km: detail.distance_km ?? null,
    distance_label: detail.distance_label ?? null,
    distance_is_approximate: detail.distance_is_approximate ?? null,
  });
  return (
    distance ?? `Distance to ${selected.name} isn’t available because a public location is missing.`
  );
}

export function LocationSection({
  detail,
  mapConfig,
  campus,
}: {
  detail: NativePropertyDetail;
  mapConfig: NativeMapConfiguration;
  campus: CampusState;
}) {
  const [mapFailed, setMapFailed] = useState(false);
  const [mapAttempt, setMapAttempt] = useState(0);
  const location = detail.location;
  const exact = location?.is_exact_location === true;
  const locality = localityText(detail);
  return (
    <Section testID="property-location">
      <SectionHeading>Location</SectionHeading>
      {location ? (
        <>
          <View style={styles.metaRow}>
            <MapPin size={16} color={t.colors.coral} accessible={false} />
            <Text style={styles.label}>{exact ? 'Exact location' : 'Approximate area'}</Text>
          </View>
          <Text style={styles.small}>
            {exact
              ? 'The owner has chosen to show this stay’s location on the map.'
              : 'The map shows the general area only, not the exact building.'}
          </Text>
          {locality ? <Text style={styles.body}>{locality}</Text> : null}
          {location.landmark?.trim() ? (
            <Text style={styles.small}>{`Landmark: ${location.landmark}`}</Text>
          ) : null}
          {mapConfig.ok && !mapFailed ? (
            <View style={styles.map} testID="location-map">
              <MapBoundary key={mapAttempt} onError={() => setMapFailed(true)}>
                <Suspense fallback={<View style={styles.mapPlaceholder} />}>
                  <LocationMapCanvas
                    mapStyle={mapConfig.mapStyle}
                    credit={mapConfig.credit}
                    latitude={location.public_latitude}
                    longitude={location.public_longitude}
                    exact={exact}
                    label={detail.name}
                    onFailure={() => setMapFailed(true)}
                  />
                </Suspense>
              </MapBoundary>
            </View>
          ) : (
            <View style={styles.notice} accessibilityLiveRegion="polite" testID="map-fallback">
              <Text style={styles.small}>
                {mapConfig.ok
                  ? 'The map could not be loaded. The area is described above.'
                  : 'The map is not available in this build. The area is described above.'}
              </Text>
              {mapConfig.ok && (
                <Button
                  label="Retry map"
                  variant="secondary"
                  onPress={() => {
                    setMapFailed(false);
                    setMapAttempt((n) => n + 1);
                  }}
                />
              )}
            </View>
          )}
        </>
      ) : (
        <Text style={styles.muted}>
          The owner hasn’t shared a public location for this stay yet.
        </Text>
      )}
      {campus.notice ? <Badge label={campus.notice} tone="info" /> : null}
      <CampusPicker campus={campus} />
      <View style={styles.metaRow} accessibilityLiveRegion="polite">
        <Navigation size={14} color={t.colors.slate} accessible={false} />
        <Text style={styles.small} testID="distance-text">
          {distanceMessage(detail, campus)}
        </Text>
      </View>
    </Section>
  );
}

export function SimilarStaysSection({
  title,
  items,
  loading,
  failed,
  onOpen,
  onSaveAttempt,
  isSaved,
  isPending,
  saveDisabled = false,
  showSave = true,
}: {
  title: string;
  items: readonly PublicPropertySearchItem[];
  loading: boolean;
  failed: boolean;
  onOpen: (item: PublicPropertySearchItem) => void;
  onSaveAttempt: (item: PublicPropertySearchItem) => void;
  isSaved?: (id: string) => boolean;
  isPending?: (id: string) => boolean;
  saveDisabled?: boolean;
  showSave?: boolean;
}) {
  return (
    <Section testID="similar-stays">
      <SectionHeading>{title}</SectionHeading>
      {loading ? (
        <Text style={styles.small}>Loading nearby stays…</Text>
      ) : failed ? (
        <Text style={styles.muted}>Nearby stays couldn’t load right now.</Text>
      ) : items.length === 0 ? (
        <Text style={styles.muted}>No other stays are listed in this area yet.</Text>
      ) : (
        <FlatList
          horizontal
          data={items}
          keyExtractor={(item) => item.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.similarList}
          renderItem={({ item }) => (
            <View style={styles.similarItem}>
              <PublicPropertyCard
                item={item}
                imageWidth={280}
                onPress={onOpen}
                onSaveAttempt={onSaveAttempt}
                saved={isSaved?.(item.id) ?? false}
                savePending={isPending?.(item.id) ?? false}
                saveDisabled={saveDisabled}
                showSave={showSave}
              />
            </View>
          )}
        />
      )}
    </Section>
  );
}

export function ReportRow({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Report this listing"
      onPress={onPress}
      style={styles.report}
    >
      <Flag size={16} color={t.colors.slate} accessible={false} />
      <Text style={styles.reportText}>Report this listing</Text>
    </Pressable>
  );
}

/** Rent plus the visit action, above the home indicator; wraps under enlarged text. */
export function StickyActionBar({
  summary,
  bottomInset,
  onRequestVisit,
  onLayoutHeight,
  inline = false,
}: {
  summary: PropertySummary;
  bottomInset: number;
  /** Null for Owners: only student accounts can request visits. */
  onRequestVisit: (() => void) | null;
  onLayoutHeight?: (height: number) => void;
  /** Under enlarged text the bar sits in the page flow instead of covering the content. */
  inline?: boolean;
}) {
  const single = summary.minRent !== null && summary.minRent === summary.maxRent;
  return (
    <View
      style={
        inline
          ? [styles.bar, styles.barInline]
          : [styles.bar, styles.barPinned, { paddingBottom: Math.max(bottomInset, t.spacing.md) }]
      }
      onLayout={(event) => onLayoutHeight?.(event.nativeEvent.layout.height)}
      testID="sticky-action-bar"
    >
      <View style={styles.barPrice}>
        {summary.minRent !== null ? (
          <>
            <Text style={styles.small}>{single ? 'Rent' : 'From'}</Text>
            <Text
              style={styles.barRent}
              accessibilityLabel={`${single ? '' : 'From '}${formatRupeeAmount(summary.minRent)} per month`}
            >
              {formatRupeeAmount(summary.minRent)}
              <Text style={styles.perMonth}> / month</Text>
            </Text>
          </>
        ) : (
          <Text style={styles.muted}>Rent not listed yet</Text>
        )}
      </View>
      {onRequestVisit ? (
        <View style={styles.barAction}>
          <Button label="Request a visit" onPress={onRequestVisit} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { gap: t.spacing.sm, paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.lg },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm },
  tag: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.lavender,
  },
  tagText: { fontFamily: t.fonts.medium, fontSize: 12, color: t.colors.indigo },
  title: { fontFamily: t.fonts.heading, fontSize: 28, lineHeight: 36, color: t.colors.indigo },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: t.spacing.xs, flexWrap: 'wrap' },
  meta: {
    fontFamily: t.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: t.colors.charcoal,
    flexShrink: 1,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: t.spacing.sm,
    marginTop: t.spacing.xs,
  },
  price: { fontFamily: t.fonts.bold, fontSize: 24, lineHeight: 32, color: t.colors.charcoal },
  perMonth: { fontFamily: t.fonts.body, fontSize: 14, color: t.colors.slate },
  section: {
    gap: t.spacing.md,
    marginHorizontal: t.spacing.lg,
    marginTop: t.spacing.lg,
    padding: t.spacing.lg,
    borderRadius: t.radius.card,
    borderWidth: 1,
    borderColor: t.colors.border,
    backgroundColor: t.colors.surface,
  },
  sectionHeading: {
    fontFamily: t.fonts.heading,
    fontSize: 20,
    lineHeight: 28,
    color: t.colors.indigo,
  },
  body: { fontFamily: t.fonts.body, fontSize: 16, lineHeight: 24, color: t.colors.charcoal },
  small: {
    fontFamily: t.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.slate,
    flexShrink: 1,
  },
  muted: { fontFamily: t.fonts.body, fontSize: 15, lineHeight: 22, color: t.colors.slate },
  label: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    lineHeight: 24,
    color: t.colors.indigo,
    flexShrink: 1,
  },
  field: { gap: t.spacing.sm },
  roomCard: {
    gap: t.spacing.xs,
    padding: t.spacing.md,
    borderRadius: t.radius.control,
    backgroundColor: t.colors.ivory,
    borderWidth: 1,
    borderColor: t.colors.border,
  },
  roomHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: t.spacing.sm,
  },
  roomRent: { fontFamily: t.fonts.bold, fontSize: 18, lineHeight: 24, color: t.colors.charcoal },
  available: { color: t.colors.successText },
  full: { color: t.colors.warningText },
  amenityGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.sm },
  amenity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.spacing.sm,
    minHeight: t.target,
    paddingHorizontal: t.spacing.md,
    borderRadius: t.radius.control,
    backgroundColor: t.colors.ivory,
    flexBasis: '47%',
    flexGrow: 1,
  },
  amenityIcon: {
    width: 32,
    height: 32,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amenityText: {
    fontFamily: t.fonts.medium,
    fontSize: 14,
    color: t.colors.charcoal,
    flexShrink: 1,
  },
  ruleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: t.spacing.sm,
    paddingVertical: t.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: t.colors.border,
  },
  ruleLabel: { fontFamily: t.fonts.medium, fontSize: 15, color: t.colors.charcoal },
  ruleValue: { fontFamily: t.fonts.body, fontSize: 15, color: t.colors.charcoal, flexShrink: 1 },
  ruleMissing: { fontFamily: t.fonts.body, fontSize: 15, color: t.colors.slate, flexShrink: 1 },
  map: {
    height: 200,
    borderRadius: t.radius.control,
    overflow: 'hidden',
    backgroundColor: t.colors.surfaceMuted,
  },
  mapPlaceholder: { flex: 1, backgroundColor: t.colors.surfaceMuted },
  notice: {
    gap: t.spacing.sm,
    padding: t.spacing.md,
    borderRadius: t.radius.control,
    backgroundColor: t.colors.surfaceMuted,
  },
  similarList: { gap: t.spacing.md },
  similarItem: { width: 280 },
  report: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: t.spacing.sm,
    minHeight: t.target,
    marginTop: t.spacing.lg,
  },
  reportText: { fontFamily: t.fonts.medium, fontSize: 14, color: t.colors.slate },
  bar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: t.spacing.md,
    paddingHorizontal: t.spacing.lg,
    paddingTop: t.spacing.md,
    backgroundColor: t.colors.surface,
  },
  barPinned: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: 1,
    borderTopColor: t.colors.border,
  },
  barInline: {
    marginHorizontal: t.spacing.lg,
    marginTop: t.spacing.lg,
    paddingBottom: t.spacing.md,
    borderRadius: t.radius.card,
    borderWidth: 1,
    borderColor: t.colors.border,
  },
  barPrice: { flexShrink: 1, minWidth: 120 },
  barRent: { fontFamily: t.fonts.bold, fontSize: 20, lineHeight: 28, color: t.colors.charcoal },
  barAction: { flexGrow: 1, minWidth: 170 },
});
