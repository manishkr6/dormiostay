// T-27M native property detail sections. Every value comes from the public API projection;
// missing information is stated honestly and nothing is invented (no offers, dates,
// payments or bookings). Wording follows the accepted T-27 Web page.
import { Component, lazy, Suspense, useState, type ReactNode, type Ref } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import {
  BedDouble,
  Car,
  Check,
  ChevronDown,
  ChevronUp,
  CigaretteOff,
  Clock,
  Droplets,
  FileText,
  Flag,
  GraduationCap,
  IndianRupee,
  MapPin,
  Navigation,
  Shield,
  ShieldCheck,
  Sparkles,
  Star,
  UserPlus,
  Users,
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
  formatSharingLabel,
  type PublicPropertySearchItem,
} from '../../../../discovery-search';
import { formatRupeeAmount } from '../../../../discovery-map';
import type { NativePropertyDetail, NativePropertyRoom } from '../../lib/property-detail-api';
import type { NativeMapConfiguration } from '../../lib/map-config';
import type { PublicInstitution } from '../../lib/master-data-api';
import { tokens as t } from '../../theme';
import { ExploreStayCard, exploreAmenityVisual } from '../explore/explore-stay-card';
import { SpringSheet } from '../spring-sheet';
import { StayTags } from '../stay-tags';
import { StyledPressable } from '../styled-pressable';
import { Badge, Button } from '../ui';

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

export type DetailSectionTab = 'overview' | 'rooms' | 'rules' | 'location' | 'reviews';

const JUMP_TABS: readonly { key: DetailSectionTab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'rooms', label: 'Rooms' },
  { key: 'rules', label: 'Rules' },
  { key: 'location', label: 'Map' },
  { key: 'reviews', label: 'Reviews' },
];

export function SectionHeading({
  children,
  icon: Icon,
  iconBg = t.colors.pastelPurple,
  iconColor = t.colors.violetPressed,
  ref,
}: {
  children: string;
  icon?: LucideIcon;
  iconBg?: string;
  iconColor?: string;
  ref?: Ref<Text> | undefined;
}) {
  return (
    <View style={styles.sectionHeader}>
      {Icon ? (
        <View style={[styles.sectionIconWell, { backgroundColor: iconBg }]}>
          <Icon size={16} color={iconColor} accessible={false} />
        </View>
      ) : null}
      <Text ref={ref} accessibilityRole="header" style={styles.sectionHeading}>
        {children}
      </Text>
    </View>
  );
}

export function Section({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View style={styles.section} testID={testID}>
      {children}
    </View>
  );
}

function shortFoodValue(policy: NativePropertyDetail['food_policy']): {
  value: string;
  caption: string;
  color: string;
} {
  if (policy === 'included') {
    return { value: 'Included', caption: 'daily meals', color: t.colors.successText };
  }
  if (policy === 'optional') {
    return { value: 'Optional', caption: 'meals extra', color: t.colors.violetPressed };
  }
  if (policy === 'not_provided') {
    return { value: 'No meals', caption: 'self-catered', color: t.colors.slate };
  }
  return { value: 'Ask owner', caption: 'food policy', color: t.colors.slate };
}

/** Overlapping white summary sheet with quick-stats bento row & section jump tabs. */
export function PropertySummaryBlock({
  detail,
  summary,
  activeTab = 'overview',
  onJumpTab,
}: {
  detail: NativePropertyDetail;
  summary: PropertySummary;
  activeTab?: DetailSectionTab;
  onJumpTab?: (tab: DetailSectionTab) => void;
}) {
  const { fontScale } = useWindowDimensions();
  const stackStats = fontScale >= 1.5;
  const locality = localityText(detail);
  const rent = rentText(summary);
  const rating =
    detail.rating_avg && detail.rating_count
      ? {
          average: detail.rating_avg.toFixed(1),
          count: `${detail.rating_count} ${detail.rating_count === 1 ? 'review' : 'reviews'}`,
        }
      : null;

  const totalAvailable = (detail.rooms ?? []).reduce(
    (sum, r) => sum + Math.max(0, r.available_beds),
    0,
  );
  const bedsStat =
    detail.rooms.length === 0
      ? { value: '—', caption: 'not listed', color: t.colors.slate }
      : totalAvailable > 0
        ? {
            value: totalAvailable === 1 ? '1 bed' : `${totalAvailable} beds`,
            caption: 'available',
            color: t.colors.successText,
          }
        : { value: 'Full', caption: 'right now', color: t.colors.warningText };
  const foodStat = shortFoodValue(detail.food_policy);
  const shortRent =
    summary.minRent !== null
      ? summary.minRent === summary.maxRent
        ? formatRupeeAmount(summary.minRent)
        : `${formatRupeeAmount(summary.minRent)}+`
      : '—';

  return (
    <View style={styles.summarySheet} testID="property-summary">
      <View style={styles.badgeRow}>
        <StayTags item={detail} />
        {detail.category_name ? (
          <View style={styles.tag}>
            <Text style={styles.tagText}>{detail.category_name}</Text>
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
          <Star size={15} color={t.colors.amber} fill={t.colors.amber} accessible={false} />
          <Text style={styles.ratingValue}>{rating.average}</Text>
          <Text style={styles.meta}>{`(${rating.count})`}</Text>
        </View>
      ) : null}

      {locality ? (
        <View style={styles.metaRow}>
          <MapPin size={15} color={t.colors.violet} accessible={false} />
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

      <View style={styles.freshnessRow}>
        <Clock size={13} color={t.colors.slate} accessible={false} />
        <Text style={styles.small}>{summary.freshness.text}</Text>
      </View>

      {/* 3-column quick-stats bento row (Option A) */}
      <View style={[styles.statsRow, stackStats && styles.statsRowStacked]}>
        <View style={styles.statTile}>
          <View style={[styles.statIconWell, { backgroundColor: t.colors.lavender }]}>
            <IndianRupee size={15} color={t.colors.violetPressed} accessible={false} />
          </View>
          <Text style={styles.statValue} numberOfLines={1}>
            {shortRent}
          </Text>
          <Text style={styles.statCaption}>per month</Text>
        </View>

        <View style={styles.statTile}>
          <View
            style={[
              styles.statIconWell,
              {
                backgroundColor: totalAvailable > 0 ? t.colors.verifiedBg : t.colors.warningBg,
              },
            ]}
          >
            <BedDouble size={15} color={bedsStat.color} accessible={false} />
          </View>
          <Text style={[styles.statValue, { color: bedsStat.color }]} numberOfLines={1}>
            {bedsStat.value}
          </Text>
          <Text style={styles.statCaption}>{bedsStat.caption}</Text>
        </View>

        <View style={styles.statTile}>
          <View
            style={[
              styles.statIconWell,
              {
                backgroundColor:
                  detail.food_policy === 'included' ? t.colors.verifiedBg : t.colors.pastelPurple,
              },
            ]}
          >
            <Utensils size={14} color={foodStat.color} accessible={false} />
          </View>
          <Text style={[styles.statValue, { color: foodStat.color }]} numberOfLines={1}>
            {foodStat.value}
          </Text>
          <Text style={styles.statCaption}>{foodStat.caption}</Text>
        </View>
      </View>

      {/* Compact single-row jump tabs (fits all 5 cleanly on 360dp+; scrolls only on large font) */}
      {onJumpTab ? (
        fontScale >= 1.4 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.jumpTabsScroll}
          >
            {JUMP_TABS.map((tab) => {
              const active = tab.key === activeTab;
              return (
                <StyledPressable
                  key={tab.key}
                  accessibilityRole="tab"
                  accessibilityLabel={`Jump to ${tab.label}`}
                  accessibilityState={{ selected: active }}
                  onPress={() => onJumpTab(tab.key)}
                  style={[styles.jumpTabScroll, active && styles.jumpTabActive]}
                  pressedStyle={styles.pressed}
                >
                  <Text style={[styles.jumpTabText, active && styles.jumpTabTextActive]}>
                    {tab.label}
                  </Text>
                </StyledPressable>
              );
            })}
          </ScrollView>
        ) : (
          <View style={styles.jumpTrack} accessibilityRole="tablist">
            {JUMP_TABS.map((tab) => {
              const active = tab.key === activeTab;
              return (
                <StyledPressable
                  key={tab.key}
                  accessibilityRole="tab"
                  accessibilityLabel={`Jump to ${tab.label}`}
                  accessibilityState={{ selected: active }}
                  onPress={() => onJumpTab(tab.key)}
                  style={[styles.jumpTabFit, active && styles.jumpTabActive]}
                  pressedStyle={styles.pressed}
                >
                  <Text
                    numberOfLines={1}
                    style={[styles.jumpTabTextFit, active && styles.jumpTabTextActive]}
                  >
                    {tab.label}
                  </Text>
                </StyledPressable>
              );
            })}
          </View>
        )
      ) : null}
    </View>
  );
}

export function AboutSection({ description }: { description: string | null }) {
  const text = description?.trim();
  return (
    <Section>
      <SectionHeading
        icon={FileText}
        iconBg={t.colors.pastelPurple}
        iconColor={t.colors.violetPressed}
      >
        About this stay
      </SectionHeading>
      <Text style={text ? styles.body : styles.muted}>
        {text || 'The owner hasn’t added a description yet.'}
      </Text>
    </Section>
  );
}

function RoomCard({ room }: { room: NativePropertyRoom }) {
  const [expanded, setExpanded] = useState(false);
  const sharing = formatSharingLabel(room.sharing_type);
  const available = room.available_beds > 0;
  const beds = available
    ? `${room.available_beds} of ${room.total_beds} beds available`
    : `All ${room.total_beds} beds taken`;
  const ratio =
    room.total_beds > 0 ? Math.max(0, Math.min(1, room.available_beds / room.total_beds)) : 0;
  const rent = formatRupeeAmount(room.monthly_rent);
  const deposit = formatRupeeAmount(room.security_deposit);
  const hasMore = Boolean(room.description?.trim() || room.additional_charges?.trim());

  return (
    <View
      style={[styles.roomCard, !available && styles.roomCardFull]}
      accessible
      accessibilityLabel={`${sharing}. ${rent} per month. Security deposit ${deposit}. ${beds}.`}
      testID="room-card"
    >
      <View style={styles.roomTop}>
        <View style={styles.roomIconWell}>
          <BedDouble size={16} color={t.colors.violetPressed} accessible={false} />
        </View>
        <View style={styles.roomMain}>
          <View style={styles.roomHeaderLine}>
            <Text style={styles.label}>{sharing}</Text>
            <Text style={styles.roomRent}>
              {rent}
              <Text style={styles.perMonth}>/mo</Text>
            </Text>
          </View>
          <View style={styles.roomSubLine}>
            <Text style={styles.roomDeposit}>{`Security deposit ${deposit}`}</Text>
            <View style={[styles.bedPill, available ? styles.bedPillOpen : styles.bedPillFull]}>
              <Text style={[styles.bedPillText, available ? styles.available : styles.full]}>
                {beds}
              </Text>
            </View>
          </View>
        </View>
      </View>

      <View style={styles.progressTrack}>
        <View
          style={[
            styles.progressFill,
            {
              width: `${Math.round(ratio * 100)}%`,
              backgroundColor: available ? t.colors.verifiedGreen : t.colors.amber,
            },
          ]}
        />
      </View>

      {hasMore ? (
        <>
          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel={expanded ? `Hide ${sharing} details` : `Show ${sharing} details`}
            accessibilityState={{ expanded }}
            onPress={() => setExpanded((prev) => !prev)}
            style={styles.roomToggle}
            pressedStyle={styles.pressed}
          >
            <Text style={styles.roomToggleText}>{expanded ? 'Hide details' : 'Room details'}</Text>
            {expanded ? (
              <ChevronUp size={14} color={t.colors.violetPressed} accessible={false} />
            ) : (
              <ChevronDown size={14} color={t.colors.violetPressed} accessible={false} />
            )}
          </StyledPressable>
          {expanded ? (
            <View style={styles.roomDetails}>
              {room.description?.trim() ? (
                <Text style={styles.roomBody}>{room.description}</Text>
              ) : null}
              {room.additional_charges?.trim() ? (
                <Text style={styles.roomExtra}>
                  {`Additional charges: ${room.additional_charges}`}
                </Text>
              ) : null}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

export function RoomsSection({ rooms }: { rooms: readonly NativePropertyRoom[] }) {
  return (
    <Section>
      <SectionHeading
        icon={BedDouble}
        iconBg={t.colors.lavender}
        iconColor={t.colors.violetPressed}
      >
        Rooms and pricing
      </SectionHeading>
      {rooms.length === 0 ? (
        <Text style={styles.muted}>The owner hasn’t listed rooms yet.</Text>
      ) : (
        <View style={styles.roomList}>
          {rooms.map((room) => (
            <RoomCard key={room.id} room={room} />
          ))}
        </View>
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
      <SectionHeading icon={Sparkles} iconBg={t.colors.warningBg} iconColor={t.colors.warningText}>
        Amenities
      </SectionHeading>
      {amenities.length === 0 ? (
        <Text style={styles.muted}>The owner hasn’t listed amenities yet.</Text>
      ) : (
        <View style={styles.amenityGrid}>
          {amenities.map((amenity) => {
            const visual = exploreAmenityVisual(amenity.name, amenity.icon);
            const Icon = visual.icon;
            return (
              <View
                key={amenity.id}
                style={[styles.amenity, { backgroundColor: visual.bg }]}
                accessible
              >
                <Icon size={15} color={visual.iconColor} accessible={false} />
                <Text style={[styles.amenityText, { color: visual.textColor }]}>
                  {amenity.name}
                </Text>
              </View>
            );
          })}
        </View>
      )}
    </Section>
  );
}

function RuleRow({
  icon: Icon,
  iconBg,
  iconColor,
  label,
  value,
  last = false,
}: {
  icon: LucideIcon;
  iconBg: string;
  iconColor: string;
  label: string;
  value: string | null;
  last?: boolean;
}) {
  const shown = value ?? NOT_SPECIFIED;
  return (
    <View
      style={[styles.ruleRow, last && styles.ruleRowLast]}
      accessible
      accessibilityLabel={`${label}: ${shown}`}
    >
      <View style={[styles.ruleIconWell, { backgroundColor: iconBg }]}>
        <Icon size={15} color={iconColor} accessible={false} />
      </View>
      <Text style={styles.ruleLabel}>{label}</Text>
      <Text style={value ? styles.ruleValue : styles.ruleMissing}>{shown}</Text>
    </View>
  );
}

export function HouseRulesSection({ detail }: { detail: NativePropertyDetail }) {
  return (
    <Section>
      <SectionHeading icon={ShieldCheck} iconBg={t.colors.infoBg} iconColor={t.colors.infoText}>
        House rules
      </SectionHeading>
      <View style={styles.ruleList}>
        <RuleRow
          icon={Users}
          iconBg={t.colors.lavender}
          iconColor={t.colors.violetPressed}
          label="Who can stay"
          value={genderPolicyLabel(detail.gender_policy) ?? null}
        />
        <RuleRow
          icon={Utensils}
          iconBg={t.colors.verifiedBg}
          iconColor={t.colors.successText}
          label="Food"
          value={foodPolicyLabel(detail.food_policy) ?? null}
        />
        <RuleRow
          icon={UserPlus}
          iconBg={t.colors.infoBg}
          iconColor={t.colors.infoText}
          label="Visitors"
          value={visitorPolicyLabel(detail.visitor_policy) ?? null}
        />
        <RuleRow
          icon={Clock}
          iconBg={t.colors.warningBg}
          iconColor={t.colors.warningText}
          label="Curfew"
          value={formatCurfew(detail.curfew_time) ?? 'No curfew listed'}
        />
        <RuleRow
          icon={CigaretteOff}
          iconBg={t.colors.errorBg}
          iconColor={t.colors.errorText}
          label="Smoking"
          value={smokingPolicyLabel(detail.smoking_policy) ?? null}
          last
        />
      </View>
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
  const [open, setOpen] = useState(false);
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
  const shown = selected?.name ?? 'Choose an option';

  return (
    <View style={styles.field}>
      <StyledPressable
        accessibilityRole="button"
        accessibilityLabel={`Distance to your campus: ${shown}`}
        onPress={() => setOpen(true)}
        style={styles.campusPicker}
        pressedStyle={styles.campusPickerPressed}
      >
        <View style={styles.campusIconWell}>
          <GraduationCap size={17} color={t.colors.infoText} accessible={false} />
        </View>
        <View style={styles.campusPickerText}>
          <Text style={styles.campusLabel}>Distance to your campus</Text>
          <Text
            style={[styles.campusValue, !selected && styles.campusPlaceholder]}
            numberOfLines={1}
          >
            {shown}
          </Text>
        </View>
        <ChevronDown size={18} color={t.colors.violetPressed} accessible={false} />
      </StyledPressable>

      {selected ? (
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel="Clear campus"
          onPress={() => campus.onSelect(null)}
          style={styles.clearCampusBtn}
          pressedStyle={styles.pressed}
        >
          <Text style={styles.clearCampusText}>Clear campus</Text>
        </StyledPressable>
      ) : null}

      <SpringSheet
        visible={open}
        title="Choose campus"
        subtitle="See straight-line distance from this stay"
        closeLabel="Close campus list"
        canvasColor="#f6f6fb"
        onClose={() => setOpen(false)}
      >
        <View style={styles.campusSheetList} accessibilityRole="radiogroup">
          {campus.institutions.map((institution, idx) => {
            const isSelected = institution.id === campus.selectedId;
            return (
              <StyledPressable
                key={institution.id}
                accessibilityRole="radio"
                accessibilityLabel={institution.name}
                accessibilityState={{ checked: isSelected }}
                onPress={() => {
                  campus.onSelect(institution.id);
                  setOpen(false);
                }}
                style={[
                  styles.campusOption,
                  idx > 0 && styles.campusOptionDivider,
                  isSelected && styles.campusOptionSelected,
                ]}
                pressedStyle={styles.campusPickerPressed}
              >
                <GraduationCap
                  size={16}
                  color={isSelected ? t.colors.violetPressed : t.colors.slate}
                  accessible={false}
                />
                <Text
                  style={[styles.campusOptionText, isSelected && styles.campusOptionTextSelected]}
                >
                  {institution.name}
                </Text>
                <View style={[styles.radioCircle, isSelected && styles.radioCircleSelected]}>
                  {isSelected ? (
                    <Check size={12} color={t.colors.surface} accessible={false} />
                  ) : null}
                </View>
              </StyledPressable>
            );
          })}
        </View>
      </SpringSheet>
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
      <SectionHeading icon={MapPin} iconBg={t.colors.lavender} iconColor={t.colors.violetPressed}>
        Location
      </SectionHeading>
      {location ? (
        <>
          <View style={styles.metaRow}>
            <View style={styles.locationBadge}>
              <MapPin size={13} color={t.colors.violetPressed} accessible={false} />
              <Text style={styles.locationBadgeText}>
                {exact ? 'Exact location' : 'Approximate area'}
              </Text>
            </View>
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
      <View style={styles.distanceCallout} accessibilityLiveRegion="polite">
        <Navigation size={14} color={t.colors.violetPressed} accessible={false} />
        <Text style={styles.distanceText} testID="distance-text">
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
    <View style={styles.similarSection} testID="similar-stays">
      <View style={styles.similarHeadingWrap}>
        <SectionHeading>{title}</SectionHeading>
      </View>
      {loading ? (
        <Text style={[styles.small, styles.similarPad]}>Loading nearby stays…</Text>
      ) : failed ? (
        <Text style={[styles.muted, styles.similarPad]}>Nearby stays couldn’t load right now.</Text>
      ) : items.length === 0 ? (
        <Text style={[styles.muted, styles.similarPad]}>
          No other stays are listed in this area yet.
        </Text>
      ) : (
        <FlatList
          horizontal
          data={items}
          keyExtractor={(item) => item.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.similarList}
          renderItem={({ item }) => (
            <ExploreStayCard
              item={item}
              width={300}
              onPress={onOpen}
              onSaveAttempt={onSaveAttempt}
              saved={isSaved?.(item.id) ?? false}
              savePending={isPending?.(item.id) ?? false}
              saveDisabled={saveDisabled}
              showSave={showSave}
            />
          )}
        />
      )}
    </View>
  );
}

export function ReportRow({ onPress }: { onPress: () => void }) {
  return (
    <StyledPressable
      accessibilityRole="button"
      accessibilityLabel="Report this listing"
      onPress={onPress}
      style={styles.report}
      pressedStyle={styles.reportPressed}
    >
      <Flag size={15} color={t.colors.error} accessible={false} />
      <Text style={styles.reportText}>Report this listing</Text>
    </StyledPressable>
  );
}

/** Floating dark navy pill bar with rent + Royal Violet visit CTA (wraps under enlarged text). */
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
  const pillContent = (
    <View style={styles.barPill}>
      <View style={styles.barPrice}>
        {summary.minRent !== null ? (
          <Text
            style={styles.barLine}
            accessibilityLabel={`${single ? '' : 'From '}${formatRupeeAmount(summary.minRent)} per month`}
          >
            <Text style={styles.barMuted}>{single ? 'Rent ' : 'From '}</Text>
            <Text style={styles.barRent}>{formatRupeeAmount(summary.minRent)}</Text>
            <Text style={styles.barMuted}>/mo</Text>
          </Text>
        ) : (
          <Text style={styles.barMuted}>Rent not listed yet</Text>
        )}
      </View>
      {onRequestVisit ? (
        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel="Request a visit"
          onPress={onRequestVisit}
          style={styles.visitBtn}
          pressedStyle={styles.visitBtnPressed}
        >
          <Text style={styles.visitBtnText}>Request a visit</Text>
        </StyledPressable>
      ) : null}
    </View>
  );

  if (inline) {
    return (
      <View
        style={[styles.barPill, styles.barInlineWrap]}
        onLayout={(event) => onLayoutHeight?.(event.nativeEvent.layout.height)}
        testID="sticky-action-bar"
      >
        <View style={styles.barPrice}>
          {summary.minRent !== null ? (
            <Text
              style={styles.barLine}
              accessibilityLabel={`${single ? '' : 'From '}${formatRupeeAmount(summary.minRent)} per month`}
            >
              <Text style={styles.barMuted}>{single ? 'Rent ' : 'From '}</Text>
              <Text style={styles.barRent}>{formatRupeeAmount(summary.minRent)}</Text>
              <Text style={styles.barMuted}>/mo</Text>
            </Text>
          ) : (
            <Text style={styles.barMuted}>Rent not listed yet</Text>
          )}
        </View>
        {onRequestVisit ? (
          <StyledPressable
            accessibilityRole="button"
            accessibilityLabel="Request a visit"
            onPress={onRequestVisit}
            style={styles.visitBtn}
            pressedStyle={styles.visitBtnPressed}
          >
            <Text style={styles.visitBtnText}>Request a visit</Text>
          </StyledPressable>
        ) : null}
      </View>
    );
  }

  return (
    <View
      pointerEvents="box-none"
      style={[styles.barPinnedWrap, { paddingBottom: Math.max(bottomInset, 12) }]}
      onLayout={(event) => onLayoutHeight?.(event.nativeEvent.layout.height)}
      testID="sticky-action-bar"
    >
      {pillContent}
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.72 },
  summarySheet: {
    gap: 8,
    marginTop: -24,
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 16,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    backgroundColor: t.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: '#e9e7f2',
  },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: t.radius.full,
    backgroundColor: '#f1f5f9',
  },
  tagText: { fontFamily: t.fonts.bold, fontSize: 11, color: t.colors.navy },
  title: {
    fontFamily: t.fonts.bold,
    fontSize: 23,
    lineHeight: 29,
    color: t.colors.navy,
    letterSpacing: -0.3,
  },
  ratingValue: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.navy,
  },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  meta: {
    fontFamily: t.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: t.colors.slate,
    flexShrink: 1,
  },
  freshnessRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  price: {
    fontFamily: t.fonts.bold,
    fontSize: 22,
    lineHeight: 28,
    color: t.colors.navy,
    fontVariant: ['tabular-nums'],
  },
  perMonth: { fontFamily: t.fonts.body, fontSize: 13.5, color: t.colors.slate },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  statsRowStacked: {
    flexDirection: 'column',
  },
  statTile: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: 15,
    backgroundColor: '#f6f6fb',
    borderWidth: 1,
    borderColor: '#ebe9f4',
  },
  statIconWell: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 1,
  },
  statValue: {
    fontFamily: t.fonts.bold,
    fontSize: 14.5,
    lineHeight: 19,
    color: t.colors.navy,
    fontVariant: ['tabular-nums'],
  },
  statCaption: {
    fontFamily: t.fonts.body,
    fontSize: 11.5,
    lineHeight: 15,
    color: t.colors.slate,
    textAlign: 'center',
  },
  jumpTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    padding: 4,
    borderRadius: t.radius.full,
    backgroundColor: '#f3f1fa',
    marginTop: 6,
  },
  jumpTabFit: {
    flex: 1,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    paddingVertical: 6,
    borderRadius: t.radius.full,
  },
  jumpTabTextFit: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 15,
    color: t.colors.navy,
  },
  jumpTabsScroll: {
    flexDirection: 'row',
    gap: 6,
    paddingTop: 6,
  },
  jumpTabScroll: {
    minHeight: 36,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: t.radius.full,
    backgroundColor: '#f3f1fa',
    justifyContent: 'center',
  },
  jumpTabActive: {
    backgroundColor: t.colors.violet,
  },
  jumpTabText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    lineHeight: 17,
    color: t.colors.navy,
  },
  jumpTabTextActive: {
    color: t.colors.surface,
  },
  section: {
    gap: 11,
    marginHorizontal: 12,
    marginTop: 12,
    padding: 15,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e7e5f0',
    backgroundColor: t.colors.surface,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  sectionIconWell: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHeading: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 17.5,
    lineHeight: 23,
    color: t.colors.navy,
    letterSpacing: -0.2,
  },
  body: { fontFamily: t.fonts.body, fontSize: 14.5, lineHeight: 21, color: '#334155' },
  small: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.slate,
    flexShrink: 1,
  },
  muted: { fontFamily: t.fonts.body, fontSize: 14, lineHeight: 20, color: t.colors.slate },
  label: {
    fontFamily: t.fonts.bold,
    fontSize: 15.5,
    lineHeight: 21,
    color: t.colors.navy,
    flexShrink: 1,
  },
  field: { gap: t.spacing.sm },
  roomList: {
    gap: 9,
  },
  roomCard: {
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: '#fafafe',
    borderWidth: 1,
    borderColor: '#e7e4f2',
  },
  roomCardFull: {
    backgroundColor: '#fffdf7',
    borderColor: '#fde68a',
  },
  roomTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  roomIconWell: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: t.colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  roomMain: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  roomHeaderLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: 8,
  },
  roomSubLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
  },
  roomDeposit: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.slate,
  },
  roomRent: {
    fontFamily: t.fonts.bold,
    fontSize: 16.5,
    lineHeight: 20,
    color: t.colors.navy,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: '#e9e7f2',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  bedPill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: t.radius.full,
  },
  bedPillOpen: { backgroundColor: t.colors.verifiedBg },
  bedPillFull: { backgroundColor: t.colors.warningBg },
  bedPillText: { fontFamily: t.fonts.bold, fontSize: 11, lineHeight: 14 },
  available: { color: t.colors.successText },
  full: { color: t.colors.warningText },
  roomToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 3,
    paddingTop: 1,
  },
  roomToggleText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.violetPressed,
  },
  roomDetails: {
    gap: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#eceaf4',
  },
  roomBody: { fontFamily: t.fonts.body, fontSize: 13, lineHeight: 18, color: '#475569' },
  roomExtra: { fontFamily: t.fonts.medium, fontSize: 12, lineHeight: 17, color: t.colors.slate },
  amenityGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  amenity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: t.radius.full,
  },
  amenityText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    lineHeight: 17,
    flexShrink: 1,
  },
  ruleList: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#eceaf4',
    overflow: 'hidden',
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f0f7',
    backgroundColor: t.colors.surface,
  },
  ruleRowLast: {
    borderBottomWidth: 0,
  },
  ruleIconWell: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ruleLabel: {
    fontFamily: t.fonts.medium,
    fontSize: 14,
    color: t.colors.slate,
    flex: 1,
  },
  ruleValue: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    color: t.colors.navy,
    flexShrink: 1,
    textAlign: 'right',
  },
  ruleMissing: {
    fontFamily: t.fonts.body,
    fontSize: 13.5,
    color: t.colors.slate,
    flexShrink: 1,
    textAlign: 'right',
  },
  campusPicker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 54,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#dfdbf5',
    backgroundColor: '#f8f7fd',
  },
  campusPickerPressed: {
    backgroundColor: '#efecfb',
  },
  campusIconWell: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: t.colors.infoBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  campusPickerText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  campusLabel: {
    fontFamily: t.fonts.medium,
    fontSize: 11.5,
    lineHeight: 15,
    color: t.colors.slate,
  },
  campusValue: {
    fontFamily: t.fonts.bold,
    fontSize: 14.5,
    lineHeight: 19,
    color: t.colors.navy,
  },
  campusPlaceholder: {
    fontFamily: t.fonts.medium,
    color: t.colors.slate,
  },
  clearCampusBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  clearCampusText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    color: t.colors.violetPressed,
  },
  campusSheetList: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e9e7f2',
    backgroundColor: t.colors.surface,
    overflow: 'hidden',
  },
  campusOption: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  campusOptionDivider: {
    borderTopWidth: 1,
    borderTopColor: '#f1f0f7',
  },
  campusOptionSelected: {
    backgroundColor: '#f5f2ff',
  },
  campusOptionText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 14.5,
    lineHeight: 20,
    color: t.colors.navy,
  },
  campusOptionTextSelected: {
    fontFamily: t.fonts.bold,
    color: t.colors.violetPressed,
  },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleSelected: {
    borderColor: t.colors.violet,
    backgroundColor: t.colors.violet,
  },
  locationBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4.5,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.pastelPurple,
  },
  locationBadgeText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: t.colors.violetPressed,
  },
  map: {
    height: 200,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: t.colors.cardBorder,
  },
  mapPlaceholder: { flex: 1, backgroundColor: t.colors.cardBorder },
  notice: {
    gap: t.spacing.sm,
    padding: t.spacing.md,
    borderRadius: t.radius.control,
    borderWidth: 1,
    borderColor: t.colors.cardOutline,
    backgroundColor: t.colors.surface,
  },
  distanceCallout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#f5f3ff',
    borderWidth: 1,
    borderColor: '#e4dff8',
  },
  distanceText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: t.colors.navy,
  },
  similarSection: {
    gap: 10,
    marginTop: 16,
  },
  similarHeadingWrap: {
    paddingHorizontal: 14,
  },
  similarPad: {
    paddingHorizontal: 14,
  },
  similarList: { gap: 12, paddingHorizontal: 12 },
  similarItem: { width: 280 },
  report: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 44,
    marginTop: 16,
    marginHorizontal: 12,
    paddingHorizontal: 18,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
  },
  reportPressed: { backgroundColor: t.colors.errorBg },
  reportText: { fontFamily: t.fonts.bold, fontSize: 13.5, color: t.colors.errorText },
  barPinnedWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  barInlineWrap: {
    marginHorizontal: 12,
    marginTop: 12,
  },
  barPill: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingLeft: 20,
    paddingRight: 7,
    paddingVertical: 7,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.navy,
    shadowColor: t.colors.navy,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
    elevation: 10,
  },
  barPrice: { flexShrink: 1, minWidth: 110, paddingVertical: 4 },
  barLine: {
    fontVariant: ['tabular-nums'],
  },
  barMuted: {
    fontFamily: t.fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: '#c9c6df',
  },
  barRent: {
    fontFamily: t.fonts.bold,
    fontSize: 17.5,
    lineHeight: 22,
    color: t.colors.surface,
    fontVariant: ['tabular-nums'],
  },
  visitBtn: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.violet,
  },
  visitBtnPressed: {
    backgroundColor: t.colors.violetPressed,
  },
  visitBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: t.colors.surface,
  },
});
