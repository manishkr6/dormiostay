import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { type Href, useRouter } from 'expo-router';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  Eye,
  Info,
  MapPin,
  Pencil,
  Plus,
} from 'lucide-react-native';
import { describeFreshness } from '../../../../property-detail';
import { propertyRoute } from '../../lib/linking';
import type { OwnerAvailabilitySession } from '../../lib/owner-availability-session';
import type { OwnerDashboardPropertyItem } from '../../lib/owner-dashboard-api';
import {
  isAvailabilityEditable,
  isPropertyEditable,
  statusLabel,
  type PropertyStatus,
} from '../../lib/owner-properties-api';
import { tokens as t } from '../../theme';
import { RoomAvailabilityEditor } from './RoomAvailabilityEditor';

const STATUS_STRIPE: Record<PropertyStatus, { stripe: string; bg: string; fg: string }> = {
  approved: { stripe: '#059669', bg: '#dcfce7', fg: '#047857' },
  pending_review: { stripe: '#d97706', bg: '#fef3c7', fg: '#b45309' },
  changes_requested: { stripe: '#ea580c', bg: '#ffedd5', fg: '#c2410c' },
  draft: { stripe: '#2563eb', bg: '#dbeafe', fg: '#1d4ed8' },
  rejected: { stripe: '#e11d48', bg: '#ffe4e6', fg: '#be123c' },
  suspended: { stripe: '#9f1239', bg: '#ffe4e6', fg: '#9f1239' },
  archived: { stripe: '#64748b', bg: '#e2e8f0', fg: '#475569' },
};

export function OwnerAvailabilityCard({
  property,
  staleThresholdDays,
  session,
  bearer,
}: {
  property: OwnerDashboardPropertyItem;
  staleThresholdDays: number;
  session: OwnerAvailabilitySession;
  bearer: () => string | null;
}) {
  const router = useRouter();
  const [imageFailed, setImageFailed] = useState(false);
  const editable = isAvailabilityEditable(property.status);
  const palette = STATUS_STRIPE[property.status];
  const coverUrl = property.cover_image_url ?? null;
  const showImage = Boolean(coverUrl) && !imageFailed;
  const fillPct =
    property.total_beds > 0
      ? Math.min(100, Math.round((property.available_beds / property.total_beds) * 100))
      : 0;

  return (
    <View style={styles.card} testID={`availability-card-${property.id}`}>
      <View style={[styles.stripe, { backgroundColor: palette.stripe }]} />
      <View style={styles.content}>
        <View style={styles.header}>
          <View style={[styles.thumbWrap, property.status === 'archived' && styles.thumbArchived]}>
            {showImage ? (
              <Image
                source={{ uri: coverUrl! }}
                style={styles.thumbImage}
                resizeMode="cover"
                accessibilityLabel={`${property.name} photo`}
                onError={() => setImageFailed(true)}
              />
            ) : (
              <View style={styles.thumbFallback}>
                <Building2 size={22} color="#94a3b8" accessible={false} />
              </View>
            )}
          </View>
          <View style={styles.headerText}>
            <View style={styles.titleRow}>
              <Text style={styles.title} numberOfLines={1}>
                {property.name}
              </Text>
              <View style={[styles.statusPill, { backgroundColor: palette.bg }]}>
                <Text style={[styles.statusText, { color: palette.fg }]}>
                  {statusLabel(property.status)}
                </Text>
              </View>
            </View>
            <View style={styles.locRow}>
              <MapPin size={12} color={t.colors.slate} accessible={false} />
              <Text style={styles.locText} numberOfLines={1}>
                {property.public_address_text ?? 'Location not set'}
              </Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.freshnessText} numberOfLines={1}>
                {describeFreshness(property).text}
              </Text>
              {property.verification_status === 'verified' ? (
                <View style={styles.verifiedPill}>
                  <Check size={10} color="#047857" strokeWidth={3} accessible={false} />
                  <Text style={styles.verifiedText}>Verified</Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        <View style={styles.summaryRow}>
          <View style={styles.barTrack}>
            <View
              style={[
                styles.barFill,
                {
                  width: `${fillPct}%`,
                  backgroundColor: property.available_beds > 0 ? '#10b981' : '#f59e0b',
                },
              ]}
            />
          </View>
          <Text style={styles.summaryText}>
            {property.available_beds}/{property.total_beds} beds open
          </Text>
        </View>

        {property.is_availability_stale ? (
          <View style={styles.warnBanner}>
            <AlertTriangle size={14} color="#b45309" accessible={false} />
            <Text style={styles.warnText}>
              {property.last_availability_update_at === null
                ? 'Availability has never been confirmed. Check the bed counts below.'
                : `Last updated more than ${staleThresholdDays} days ago. Confirm or change the bed counts below.`}
            </Text>
          </View>
        ) : null}

        {!editable ? (
          <View style={styles.infoBanner}>
            <Info size={14} color="#1e40af" accessible={false} />
            <Text style={styles.infoText}>
              Bed counts can’t be changed while this listing is{' '}
              {statusLabel(property.status).toLowerCase()}.
            </Text>
          </View>
        ) : null}

        {property.rooms.length === 0 ? (
          <View style={styles.emptyRooms}>
            <Text style={styles.emptyRoomsText}>No active rooms yet.</Text>
            {isPropertyEditable(property.status) ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Add rooms to ${property.name}`}
                onPress={() => router.push(`/owner/properties/${property.id}/edit` as Href)}
                style={styles.addRoomsBtn}
              >
                <Plus size={14} color={t.colors.violet} accessible={false} />
                <Text style={styles.addRoomsText}>Add rooms</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View style={styles.roomsList}>
            {property.rooms.map((room) => (
              <RoomAvailabilityEditor
                key={room.id}
                propertyName={property.name}
                room={room}
                editable={editable}
                session={session}
                bearer={bearer}
              />
            ))}
          </View>
        )}

        <View style={styles.footerRow}>
          {property.status === 'approved' && property.slug ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`View the public page of ${property.name}`}
              onPress={() =>
                router.push(propertyRoute({ slug: property.slug, institutionId: null }) as Href)
              }
              style={styles.publicBtn}
            >
              <Eye size={13} color={t.colors.navy} accessible={false} />
              <Text style={styles.publicBtnText}>Public page</Text>
            </Pressable>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              isPropertyEditable(property.status)
                ? `Edit listing: ${property.name}`
                : `View summary: ${property.name}`
            }
            onPress={() => router.push(`/owner/properties/${property.id}/edit` as Href)}
            style={isPropertyEditable(property.status) ? styles.editBtn : styles.summaryBtn}
          >
            {isPropertyEditable(property.status) ? (
              <>
                <Pencil size={13} color={t.colors.violet} accessible={false} />
                <Text style={styles.editBtnText}>Edit listing</Text>
              </>
            ) : (
              <>
                <Text style={styles.summaryBtnText}>View summary</Text>
                <ArrowRight size={13} color={t.colors.navy} accessible={false} />
              </>
            )}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e8e6f2',
    overflow: 'hidden',
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  stripe: {
    width: 4,
  },
  content: {
    flex: 1,
    padding: 13,
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  thumbWrap: {
    width: 54,
    height: 54,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#eef0f8',
  },
  thumbArchived: {
    opacity: 0.6,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  thumbFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
    gap: 3,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 15,
    color: t.colors.navy,
  },
  locRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  locText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 12,
    color: t.colors.slate,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  freshnessText: {
    flexShrink: 1,
    fontFamily: t.fonts.body,
    fontSize: 11,
    color: t.colors.slate,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusText: {
    fontFamily: t.fonts.bold,
    fontSize: 10.5,
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#dcfce7',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
  },
  verifiedText: {
    fontFamily: t.fonts.bold,
    fontSize: 10.5,
    color: '#047857',
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  barTrack: {
    flex: 1,
    height: 5,
    borderRadius: 999,
    backgroundColor: '#eef0f8',
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 999,
  },
  summaryText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: t.colors.navy,
  },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  warnText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: '#92400e',
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  infoText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: '#1e40af',
  },
  emptyRooms: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#f8f7fc',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  emptyRoomsText: {
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    color: t.colors.slate,
  },
  addRoomsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ede9fe',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  addRoomsText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: t.colors.violet,
  },
  roomsList: {
    gap: 9,
  },
  footerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#eceaf5',
  },
  publicBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  publicBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: t.colors.navy,
  },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#ede9fe',
    borderWidth: 1,
    borderColor: '#ddd6fe',
  },
  editBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: t.colors.violet,
  },
  summaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  summaryBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: t.colors.navy,
  },
});
