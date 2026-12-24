// T-27M native property details. Public, read-only: the screen shows only the accepted T-27
// public projection, never requests an Owner/Admin preview, and counts at most one best-effort
// view per screen visit, only from fresh, publicly visible details. Links navigate but never
// authorize: visibility is always decided by the API for the current viewer.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Heart, Share2 } from 'lucide-react-native';
import {
  isValidPropertySlug,
  normalizeInstitutionId,
  orderGalleryPhotos,
  summarizeProperty,
} from '../../../property-detail';
import type { PublicPropertySearchItem } from '../../../discovery-search';
import {
  AboutSection,
  AmenitiesSection,
  HouseRulesSection,
  LocationSection,
  PropertySummaryBlock,
  ReportRow,
  RoomsSection,
  SimilarStaysSection,
  StickyActionBar,
  type CampusState,
} from '../../src/components/property-detail/property-detail-sections';
import {
  PhotoViewer,
  PropertyGallery,
} from '../../src/components/property-detail/property-gallery';
import { ReportSheet, type ReportTarget } from '../../src/components/reports/ReportSheet';
import { AuthGateModal } from '../../src/components/auth-gate-modal';
import { RequestVisitSheet } from '../../src/components/visits/RequestVisitSheet';
import { Button } from '../../src/components/ui';
import { useNow } from '../../src/lib/visit-form';
import { useVisitsSession } from '../../src/lib/visits-session';
import { useSaveAttempt } from '../../src/hooks/use-save-attempt';
import { propertyRoute } from '../../src/lib/linking';
import { resolveNativeMapConfiguration } from '../../src/lib/map-config';
import { usePublicMasterData } from '../../src/lib/master-data-api';
import {
  propertyDetailErrorKind,
  useNativePropertyDetail,
  useSettledViewerKey,
} from '../../src/lib/property-detail-api';
import { usePublicPropertySearch } from '../../src/lib/public-discovery-api';
import { shareProperty } from '../../src/lib/property-share';
import { recordNativePropertyView } from '../../src/lib/property-view';
import { useAuth } from '../../src/providers/auth-context';
import { useFeedback } from '../../src/providers/feedback';
import { useSession } from '../../src/providers/session-context';
import { tokens as t } from '../../src/theme';

type Param = string | string[] | undefined;
const first = (value: Param) => (Array.isArray(value) ? value[0] : value);

const INVALID_CAMPUS_NOTICE = 'That campus is no longer listed, so no distance is shown.';

type Gate = 'visit' | 'report' | null;

/** Holds the report sheet above the details, so a report being written outlives a refetch. */
export default function PropertyDetailScreen() {
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const closeReport = useCallback(() => setReportTarget(null), []);
  return (
    <>
      <PropertyDetails onReportListing={setReportTarget} />
      <ReportSheet target={reportTarget} onClose={closeReport} />
    </>
  );
}

function PropertyDetails({ onReportListing }: { onReportListing: (target: ReportTarget) => void }) {
  const router = useRouter();
  const params = useLocalSearchParams<{
    slug?: string | string[];
    institution_id?: string | string[];
    map_fixture?: string | string[];
  }>();
  const slug = first(params.slug) ?? '';
  const validSlug = isValidPropertySlug(slug);
  const institutionId = normalizeInstitutionId(first(params.institution_id) ?? null);
  const mapFixture = __DEV__ && first(params.map_fixture) === '1';
  const mapConfig = useMemo(
    () => resolveNativeMapConfiguration({ fixture: mapFixture }),
    [mapFixture],
  );

  const auth = useAuth();
  const { isGuest } = useSession();
  const showFeedback = useFeedback();
  const viewerKey = useSettledViewerKey(auth);
  const query = useNativePropertyDetail(slug, institutionId, viewerKey ?? 'unsettled', {
    enabled: validSlug && viewerKey !== null,
  });
  const detail = query.visibleData;
  const errorKind = query.isError ? propertyDetailErrorKind(query.error) : null;

  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  // Enlarged text: the action bar joins the page flow so it never covers most of the screen.
  const largeText = fontScale >= 1.3;
  const galleryHeight = Math.min(Math.round(width * 0.8), 440);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const galleryRef = useRef<View>(null);
  const [barHeight, setBarHeight] = useState(0);
  // Once the gallery scrolls away, a solid header sits behind Back and Share so they never cover
  // section text.
  const [solidHeader, setSolidHeader] = useState(false);
  const [gate, setGate] = useState<Gate>(null);
  const [visitSheetOpen, setVisitSheetOpen] = useState(false);
  const now = useNow();
  const [visitsSession, visitsSnapshot] = useVisitsSession(
    auth.user
      ? { role: auth.user.role === 'owner' ? 'owner' : 'tenant', userId: auth.user.id }
      : null,
    auth.sessionGeneration,
  );
  const [campusNotice, setCampusNotice] = useState<string | null>(null);
  const {
    canSave,
    ready: saveReady,
    isSaved,
    isPending,
    onSaveAttempt,
    gate: saveGate,
  } = useSaveAttempt({
    returnTo: propertyRoute({ slug: detail?.slug ?? slug, institutionId }),
  });

  const { institutions } = usePublicMasterData(['institutions']);

  const selectCampus = (id: string | null) => {
    setCampusNotice(null);
    router.setParams({ institution_id: id ?? undefined });
  };

  // A campus the API no longer recognises (or that is absent from the loaded public catalogue)
  // is dropped with a notice, like Web; the details themselves stay available without it.
  const catalogueMissesCampus =
    institutionId !== null &&
    institutions.isSuccess &&
    !institutions.data.some((i) => i.id === institutionId);
  const invalidCampus = errorKind === 'invalid-institution' || catalogueMissesCampus;
  const [droppedCampus, setDroppedCampus] = useState<string | null>(null);
  if (invalidCampus && institutionId !== droppedCampus) {
    setDroppedCampus(institutionId);
    setCampusNotice(INVALID_CAMPUS_NOTICE);
  }
  useEffect(() => {
    if (invalidCampus) router.setParams({ institution_id: undefined });
  }, [invalidCampus, router]);

  // One best-effort view per screen visit, only from fresh, publicly visible details and never
  // while the authorization context is settling. Failures never affect the screen.
  const counted = useRef<string | null>(null);
  useEffect(() => {
    if (!query.fresh || query.denied || !detail || auth.status === 'loading') return;
    if (counted.current === detail.slug) return;
    counted.current = detail.slug;
    let bearer: string | null = null;
    if (auth.status === 'authenticated' && auth.user) {
      try {
        bearer = auth.credentialForUser(auth.user.id);
      } catch {
        bearer = null;
      }
    }
    void recordNativePropertyView(detail.slug, bearer);
  }, [query.fresh, query.denied, detail, auth]);

  const locationId = detail?.location?.location_id ?? null;
  const similar = usePublicPropertySearch(
    { location_id: locationId, institution_id: institutionId },
    { enabled: Boolean(detail && locationId) },
  );
  const similarItems = useMemo(
    () => (similar.data?.items ?? []).filter((item) => item.id !== detail?.id).slice(0, 4),
    [similar.data, detail?.id],
  );

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const openProperty = (item: PublicPropertySearchItem) =>
    router.push(propertyRoute({ slug: item.slug, institutionId }) as Href);

  const onShare = async () => {
    if (!detail) return;
    const result = await shareProperty(detail.slug, detail.name);
    if (result === 'unavailable') {
      showFeedback({ message: 'Sharing isn’t available in this build.', tone: 'info' });
    } else if (result === 'failed') {
      showFeedback({ message: 'Couldn’t open sharing. Try again.', tone: 'error' });
    }
  };

  const onRequestVisit = () => {
    if (isGuest) setGate('visit');
    else setVisitSheetOpen(true);
  };
  const visitAction = auth.user?.role === 'owner' ? null : onRequestVisit;
  const onReport = () => {
    if (isGuest) setGate('report');
    else if (auth.user?.role === 'admin')
      showFeedback({ message: 'Admins don’t send reports.', tone: 'info' });
    // The public details never say who owns the listing, so the API refuses an owner's own one.
    else if (detail)
      onReportListing({ kind: 'listing', propertyId: detail.id, label: detail.name });
  };

  // Denied, missing or malformed: one safe answer that reveals nothing about the listing.
  if (!validSlug || query.denied) {
    return (
      <StatusScreen
        insetsTop={insets.top}
        onBack={goBack}
        title="This stay isn’t available"
        message="It may have been removed or is no longer listed. You can keep exploring other stays."
        action={{ label: 'Explore stays', onPress: () => router.replace('/search' as Href) }}
        testID="property-unavailable"
      />
    );
  }

  if (!detail) {
    if (errorKind && errorKind !== 'invalid-institution') {
      const copy =
        errorKind === 'unavailable'
          ? {
              title: 'Property details aren’t available right now',
              message: 'Details can’t be shown at the moment. Try again later.',
            }
          : errorKind === 'offline'
            ? {
                title: 'You’re offline',
                message: 'Check your connection and try again.',
              }
            : {
                title: 'Something went wrong',
                message: 'Something went wrong on our side. Try again in a moment.',
              };
      return (
        <StatusScreen
          insetsTop={insets.top}
          onBack={goBack}
          title={copy.title}
          message={copy.message}
          action={{ label: 'Try again', onPress: () => void query.refetch() }}
          testID={`property-error-${errorKind}`}
        />
      );
    }
    return (
      <View style={[styles.fill, { paddingTop: insets.top }]} testID="property-loading">
        <TopBar onBack={goBack} />
        <View
          style={styles.loading}
          accessible
          accessibilityLabel="Loading property details"
          accessibilityLiveRegion="polite"
        >
          <View style={[styles.skeleton, { height: galleryHeight * 0.6 }]} />
          <View style={[styles.skeleton, { height: 28, width: '70%' }]} />
          <View style={[styles.skeleton, { height: 18, width: '45%' }]} />
          <ActivityIndicator color={t.colors.violet} />
        </View>
      </View>
    );
  }

  const summary = summarizeProperty(detail);
  const photos = orderGalleryPhotos(detail.images, detail.name);
  const locationName = detail.location?.location_name?.trim();
  const campus: CampusState = {
    institutions: institutions.data ?? [],
    loading: institutions.isPending && institutions.fetchStatus !== 'idle',
    failed: institutions.isError,
    onRetry: () => void institutions.refetch(),
    selectedId: institutionId,
    onSelect: selectCampus,
    calculating: query.isPlaceholderData,
    notice: campusNotice,
  };

  return (
    <View style={styles.fill} testID="property-detail">
      <ScrollView
        testID="property-detail-scroll"
        scrollEventThrottle={32}
        onScroll={(event) => {
          const solid = event.nativeEvent.contentOffset.y > galleryHeight - t.target - t.spacing.lg;
          if (solid !== solidHeader) setSolidHeader(solid);
        }}
        contentContainerStyle={{
          paddingBottom: (largeText ? insets.bottom : barHeight) + t.spacing.lg,
        }}
      >
        <PropertyGallery
          ref={galleryRef}
          photos={photos}
          height={galleryHeight + insets.top}
          onOpen={setViewerIndex}
        />
        <PropertySummaryBlock detail={detail} summary={summary} />
        {largeText ? (
          <StickyActionBar inline summary={summary} bottomInset={0} onRequestVisit={visitAction} />
        ) : null}
        <AboutSection description={detail.description} />
        <RoomsSection rooms={detail.rooms} />
        <AmenitiesSection amenities={detail.amenities} />
        <HouseRulesSection detail={detail} />
        <LocationSection detail={detail} mapConfig={mapConfig} campus={campus} />
        {locationId ? (
          <SimilarStaysSection
            title={locationName ? `More stays in ${locationName}` : 'More stays nearby'}
            items={similarItems}
            loading={similar.isPending && similar.fetchStatus !== 'idle'}
            failed={similar.isError}
            onOpen={openProperty}
            onSaveAttempt={onSaveAttempt}
            isSaved={isSaved}
            isPending={isPending}
            saveDisabled={!saveReady}
            showSave={canSave}
          />
        ) : null}
        <ReportRow onPress={onReport} />
      </ScrollView>

      {solidHeader ? (
        <View
          style={[styles.header, { height: insets.top + t.target + t.spacing.md }]}
          testID="property-header"
        >
          {/* Repeats the page heading for orientation only: capped and hidden from screen readers. */}
          <Text
            style={styles.headerTitle}
            numberOfLines={1}
            maxFontSizeMultiplier={1.3}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {detail.name}
          </Text>
        </View>
      ) : null}
      <View style={[styles.floating, { top: insets.top + t.spacing.sm }]} pointerEvents="box-none">
        <RoundButton label="Back" onPress={goBack}>
          <ArrowLeft size={22} color={t.colors.charcoal} accessible={false} />
        </RoundButton>
        <View style={{ flexDirection: 'row', gap: t.spacing.xs }} pointerEvents="box-none">
          {canSave ? (
            <RoundButton
              label={
                isSaved(detail.id) ? `Remove ${detail.name} from saved` : `Save ${detail.name}`
              }
              accessibilityState={{
                selected: isSaved(detail.id),
                busy: isPending(detail.id),
                disabled: !saveReady,
              }}
              disabled={!saveReady}
              onPress={() => onSaveAttempt({ id: detail.id, name: detail.name })}
            >
              <Heart
                size={20}
                color={isSaved(detail.id) ? t.colors.violet : t.colors.charcoal}
                fill={isSaved(detail.id) ? t.colors.violet : 'transparent'}
                accessible={false}
              />
            </RoundButton>
          ) : null}
          <RoundButton label={`Share ${detail.name}`} onPress={() => void onShare()}>
            <Share2 size={20} color={t.colors.charcoal} accessible={false} />
          </RoundButton>
        </View>
      </View>

      {largeText ? null : (
        <StickyActionBar
          summary={summary}
          bottomInset={insets.bottom}
          onRequestVisit={visitAction}
          onLayoutHeight={setBarHeight}
        />
      )}

      <PhotoViewer
        photos={photos}
        visible={viewerIndex !== null}
        initialIndex={viewerIndex ?? 0}
        onClose={() => setViewerIndex(null)}
        returnFocus={galleryRef}
      />
      <AuthGateModal
        visible={gate !== null}
        property={null}
        title={gate === 'report' ? 'Sign in to report this listing' : 'Sign in to request a visit'}
        subtitle="Sign in or create an account, then you’ll come back to this stay."
        featureContext={gate === 'visit' ? 'visits' : 'action'}
        intendedAction={propertyRoute({ slug: detail.slug, institutionId })}
        onClose={() => setGate(null)}
      />
      <RequestVisitSheet
        visible={visitSheetOpen}
        propertyId={detail.id}
        propertyName={detail.name}
        rooms={(detail.rooms ?? []).map((room) => ({
          id: room.id,
          sharing_type: room.sharing_type,
          monthly_rent: room.monthly_rent,
          available_beds: room.available_beds,
          is_active: true,
        }))}
        session={visitsSession}
        snapshot={visitsSnapshot}
        now={now}
        onClose={() => setVisitSheetOpen(false)}
        onViewMyVisits={() => router.push('/tenant/visits' as Href)}
      />
      {saveGate}
    </View>
  );
}

function RoundButton({
  label,
  onPress,
  disabled = false,
  accessibilityState,
  children,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  accessibilityState?: { selected?: boolean; busy?: boolean; disabled?: boolean };
  children: ReactNode;
}) {
  // Static style arrays: the floating controls must keep their opaque surface over any photo.
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={accessibilityState}
      disabled={disabled}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      hitSlop={4}
      style={[
        styles.round,
        disabled && { opacity: 0.55 },
        pressed && !disabled && styles.roundPressed,
      ]}
    >
      {children}
    </Pressable>
  );
}

function TopBar({ onBack }: { onBack: () => void }) {
  return (
    <View style={styles.topBar}>
      <RoundButton label="Back" onPress={onBack}>
        <ArrowLeft size={22} color={t.colors.charcoal} accessible={false} />
      </RoundButton>
    </View>
  );
}

function StatusScreen({
  insetsTop,
  onBack,
  title,
  message,
  action,
  testID,
}: {
  insetsTop: number;
  onBack: () => void;
  title: string;
  message: string;
  action: { label: string; onPress: () => void };
  testID: string;
}) {
  return (
    <View style={[styles.fill, { paddingTop: insetsTop }]} testID={testID}>
      <TopBar onBack={onBack} />
      <View style={styles.status} accessibilityLiveRegion="polite">
        <Text accessibilityRole="header" style={styles.statusTitle}>
          {title}
        </Text>
        <Text style={styles.statusText}>{message}</Text>
        <Button label={action.label} variant="secondary" onPress={action.onPress} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: t.colors.ivory },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    justifyContent: 'flex-end',
    paddingBottom: t.spacing.md,
    paddingHorizontal: t.target + t.spacing.xl,
    backgroundColor: t.colors.ivory,
    borderBottomWidth: 1,
    borderBottomColor: t.colors.border,
  },
  headerTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 17,
    lineHeight: 24,
    color: t.colors.indigo,
    textAlign: 'center',
  },
  floating: {
    position: 'absolute',
    left: t.spacing.lg,
    right: t.spacing.lg,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  round: {
    width: t.target,
    height: t.target,
    borderRadius: t.radius.full,
    backgroundColor: t.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: t.colors.charcoal,
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  roundPressed: { backgroundColor: t.colors.lavender },
  topBar: { paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.sm },
  loading: { gap: t.spacing.md, padding: t.spacing.lg },
  skeleton: {
    width: '100%',
    borderRadius: t.radius.control,
    backgroundColor: t.colors.surfaceMuted,
  },
  status: {
    gap: t.spacing.md,
    margin: t.spacing.lg,
    padding: t.spacing.lg,
    borderRadius: t.radius.card,
    borderWidth: 1,
    borderColor: t.colors.border,
    backgroundColor: t.colors.surface,
  },
  statusTitle: {
    fontFamily: t.fonts.heading,
    fontSize: 24,
    lineHeight: 32,
    color: t.colors.indigo,
  },
  statusText: { fontFamily: t.fonts.body, fontSize: 16, lineHeight: 24, color: t.colors.charcoal },
});
