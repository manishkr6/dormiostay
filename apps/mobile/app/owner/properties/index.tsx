import React, { useEffect, useMemo, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { type Href, useNavigation, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  BedDouble,
  Building2,
  Check,
  ChevronDown,
  ExternalLink,
  Home,
  Image as ImageIcon,
  MapPin,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react-native';
import { OwnerAccessNotice } from '../../../src/components/owner/OwnerAccessNotice';
import { Screen } from '../../../src/components/screen';
import { Badge, Button, Card, EmptyState, Skeleton } from '../../../src/components/ui';
import { useOwnerAccess } from '../../../src/hooks/use-owner-access';
import { useScreenFocus } from '../../../src/hooks/use-screen-focus';
import { propertyRoute } from '../../../src/lib/linking';
import { readOwnerData } from '../../../src/lib/owner-access';
import {
  formatRupees,
  isAvailabilityEditable,
  isPropertyEditable,
  listOwnerProperties,
  ownerPropertyQueryKeys,
  statusLabel,
  type OwnerPropertyDetail,
  type PropertyStatus,
} from '../../../src/lib/owner-properties-api';
import { tokens as t } from '../../../src/theme';

type StatusFilter = 'all' | PropertyStatus;
type SortMode = 'status' | 'name' | 'beds';

const STATUS_PRIORITY: Record<PropertyStatus, number> = {
  changes_requested: 0,
  rejected: 1,
  suspended: 2,
  draft: 3,
  pending_review: 4,
  approved: 5,
  archived: 6,
};

const FILTER_ORDER: PropertyStatus[] = [
  'approved',
  'changes_requested',
  'pending_review',
  'draft',
  'rejected',
  'suspended',
  'archived',
];

const SHORT_STATUS_LABEL: Record<PropertyStatus, string> = {
  approved: 'Approved',
  changes_requested: 'Changes',
  pending_review: 'Pending',
  draft: 'Draft',
  rejected: 'Rejected',
  suspended: 'Suspended',
  archived: 'Archived',
};

const STATUS_PALETTE: Record<
  PropertyStatus,
  { stripe: string; bg: string; fg: string; dot: string; bar: string }
> = {
  approved: {
    stripe: '#059669',
    bg: '#dcfce7',
    fg: '#047857',
    dot: '#059669',
    bar: '#10b981',
  },
  pending_review: {
    stripe: '#d97706',
    bg: '#fef3c7',
    fg: '#b45309',
    dot: '#d97706',
    bar: '#f59e0b',
  },
  changes_requested: {
    stripe: '#ea580c',
    bg: '#ffedd5',
    fg: '#c2410c',
    dot: '#ea580c',
    bar: '#f97316',
  },
  draft: {
    stripe: '#2563eb',
    bg: '#dbeafe',
    fg: '#1d4ed8',
    dot: '#2563eb',
    bar: '#3b82f6',
  },
  rejected: {
    stripe: '#e11d48',
    bg: '#ffe4e6',
    fg: '#be123c',
    dot: '#e11d48',
    bar: '#f43f5e',
  },
  suspended: {
    stripe: '#9f1239',
    bg: '#ffe4e6',
    fg: '#9f1239',
    dot: '#9f1239',
    bar: '#e11d48',
  },
  archived: {
    stripe: '#64748b',
    bg: '#e2e8f0',
    fg: '#475569',
    dot: '#64748b',
    bar: '#94a3b8',
  },
};

const SORT_OPTIONS: { value: SortMode; label: string; hint: string }[] = [
  { value: 'status', label: 'Status priority', hint: 'Needs action first' },
  { value: 'name', label: 'Name (A–Z)', hint: 'Alphabetical order' },
  { value: 'beds', label: 'Most beds open', hint: 'Highest availability first' },
];
const SORT_LABELS: Record<SortMode, string> = {
  status: 'Status',
  name: 'Name',
  beds: 'Beds',
};

function getCoverImageUrl(item: OwnerPropertyDetail): string | null {
  const active = item.images.filter((img) => img.is_active && img.url);
  if (active.length === 0) return null;
  const cover = active.find((img) => img.is_cover) ?? active[0];
  return cover?.url ?? null;
}

export default function OwnerPropertiesScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const access = useOwnerAccess();
  const { ownerId, sessionGeneration, session: wizardSession, profileQuery } = access;
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('status');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [isFocused, setIsFocused] = useState(() => {
    const navWithFocus = navigation as unknown as { isFocused?: () => boolean };
    return navWithFocus.isFocused ? navWithFocus.isFocused() : true;
  });

  useEffect(() => {
    const navAny = navigation as unknown as {
      addListener?: (event: string, cb: () => void) => () => void;
    };
    const unsubFocus = navAny.addListener?.('focus', () => setIsFocused(true));
    const unsubBlur = navAny.addListener?.('blur', () => setIsFocused(false));
    return () => {
      unsubFocus?.();
      unsubBlur?.();
    };
  }, [navigation]);

  useEffect(() => {
    if (!isFocused || !access.authActive || !access.approved) return undefined;
    setStatusBarStyle('light');
    return () => setStatusBarStyle('dark');
  }, [access.authActive, access.approved, isFocused]);

  const propertiesQuery = useQuery({
    queryKey: ownerPropertyQueryKeys.list(ownerId, sessionGeneration),
    enabled: access.canRead,
    retry: false,
    networkMode: 'always',
    queryFn: ({ signal }) =>
      readOwnerData(access.scope, access.bearer, (token) =>
        listOwnerProperties(token, ownerId, signal),
      ),
  });

  const reload = async () => {
    if (access.canRead) await propertiesQuery.refetch({ cancelRefetch: false });
    else if (access.authActive && !access.refused)
      await profileQuery.refetch({ cancelRefetch: false });
  };
  useScreenFocus(() => void reload());

  const items = useMemo(() => propertiesQuery.data ?? [], [propertiesQuery.data]);

  const statusCounts = useMemo(() => {
    const counts: Partial<Record<PropertyStatus, number>> = {};
    for (const item of items) {
      counts[item.status] = (counts[item.status] ?? 0) + 1;
    }
    return counts;
  }, [items]);

  const approvedCount = statusCounts.approved ?? 0;

  const filteredItems = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    const list = items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!needle) return true;
      const area = item.location?.public_address_text.toLowerCase() ?? '';
      return item.name.toLowerCase().includes(needle) || area.includes(needle);
    });
    return [...list].sort((a, b) => {
      if (sortMode === 'name') return a.name.localeCompare(b.name);
      if (sortMode === 'beds') {
        const bedsA = a.rooms.filter((r) => r.is_active).reduce((s, r) => s + r.available_beds, 0);
        const bedsB = b.rooms.filter((r) => r.is_active).reduce((s, r) => s + r.available_beds, 0);
        return bedsB - bedsA || a.name.localeCompare(b.name);
      }
      return STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status] || a.name.localeCompare(b.name);
    });
  }, [items, searchQuery, sortMode, statusFilter]);

  if (!access.authActive) {
    return (
      <Screen title="Properties" subtitle="Checking session">
        <Skeleton />
      </Screen>
    );
  }

  if (!access.approved) {
    return (
      <OwnerAccessNotice
        access={access}
        title="Properties"
        approvalMessage="Complete and obtain approval for your Owner application before creating property listings."
      />
    );
  }

  const createDisabled = wizardSession.createPending || wizardSession.createUncertain;
  const createLabel = wizardSession.createPending
    ? 'Creating…'
    : wizardSession.createUncertain
      ? 'Pending'
      : 'Create';
  const createAccessibilityLabel = wizardSession.createPending
    ? 'Creating draft...'
    : wizardSession.createUncertain
      ? 'Resolve pending draft before creating'
      : 'Create property';

  const hasActiveFilter = statusFilter !== 'all' || searchQuery.trim().length > 0;
  const hasSheetOverrides = statusFilter !== 'all' || sortMode !== 'status';

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={t.colors.violet}
            onRefresh={() => {
              setRefreshing(true);
              void reload().finally(() => setRefreshing(false));
            }}
          />
        }
      >
        {/* Solid Deep Navy curved hero header (no purple glow) */}
        <View style={[styles.hero, { paddingTop: Math.max(insets.top, 16) + 8 }]}>
          <View style={styles.heroTopRow}>
            <View style={styles.heroTitleCol}>
              <Text accessibilityRole="header" style={styles.heroTitle}>
                Properties
              </Text>
              <Text style={styles.heroSubtitle}>
                {items.length > 0
                  ? `${approvedCount} live · ${items.length} total stays · Sikkim`
                  : 'Create drafts, upload photos, and submit for review'}
              </Text>
            </View>

            <View style={styles.heroActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Explore stays"
                onPress={() => router.push('/')}
                style={styles.heroIconBtn}
              >
                <Home size={18} color="#ffffff" accessible={false} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={createAccessibilityLabel}
                accessibilityState={{ disabled: createDisabled }}
                disabled={createDisabled}
                onPress={() => router.push('/owner/properties/new' as Href)}
                style={[styles.heroCreatePill, createDisabled && styles.heroCreateDisabled]}
              >
                <Plus size={15} color={t.colors.navy} strokeWidth={2.6} accessible={false} />
                <Text style={styles.heroCreateText}>{createLabel}</Text>
              </Pressable>
            </View>
          </View>
        </View>

        {/* Overlapping search bar */}
        <View style={styles.searchWrap}>
          <View style={styles.searchBar}>
            <Search size={17} color={t.colors.slate} accessible={false} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search property or area…"
              placeholderTextColor="#94a3b8"
              accessibilityLabel="Search properties"
              returnKeyType="search"
              autoCorrect={false}
              style={styles.searchInput}
            />
            {searchQuery.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                onPress={() => setSearchQuery('')}
                style={styles.clearSearchBtn}
                hitSlop={6}
              >
                <X size={15} color={t.colors.slate} accessible={false} />
              </Pressable>
            ) : null}
            <View style={styles.searchDivider} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Filter and sort options. Sorted by ${SORT_LABELS[sortMode]}. Tap to choose.`}
              onPress={() => setFilterSheetOpen(true)}
              style={[styles.sortBtn, hasSheetOverrides && styles.sortBtnActive]}
            >
              <SlidersHorizontal size={13} color={t.colors.violet} accessible={false} />
              <Text style={styles.sortText}>{SORT_LABELS[sortMode]}</Text>
              <ChevronDown size={12} color={t.colors.violet} accessible={false} />
            </Pressable>
          </View>
        </View>

        {/* Status filter pills */}
        {items.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
          >
            <FilterChip
              label="All"
              count={items.length}
              active={statusFilter === 'all'}
              dotColor={t.colors.violet}
              onPress={() => setStatusFilter('all')}
            />
            {FILTER_ORDER.filter((s) => (statusCounts[s] ?? 0) > 0).map((status) => (
              <FilterChip
                key={status}
                label={SHORT_STATUS_LABEL[status]}
                count={statusCounts[status] ?? 0}
                active={statusFilter === status}
                dotColor={STATUS_PALETTE[status].dot}
                onPress={() => setStatusFilter((prev) => (prev === status ? 'all' : status))}
              />
            ))}
          </ScrollView>
        ) : null}

        <View style={styles.body}>
          {wizardSession.createUncertain ? (
            <Card>
              <View style={styles.noticeStack}>
                <Badge
                  label={
                    wizardSession.createError ??
                    'A previous draft creation did not finish cleanly. Refresh below to check whether it was saved.'
                  }
                  tone="warning"
                />
                <Button
                  label="Refresh listings"
                  variant="secondary"
                  onPress={() => void propertiesQuery.refetch()}
                />
              </View>
            </Card>
          ) : null}

          {propertiesQuery.isLoading ? <Skeleton /> : null}

          {propertiesQuery.isError ? (
            <Card>
              <View style={styles.noticeStack}>
                <Badge
                  label={
                    propertiesQuery.error instanceof Error
                      ? propertiesQuery.error.message
                      : 'Could not load your listings.'
                  }
                  tone="error"
                />
                <Button
                  label="Retry"
                  variant="secondary"
                  onPress={() => void propertiesQuery.refetch()}
                />
              </View>
            </Card>
          ) : null}

          {!propertiesQuery.isLoading && !propertiesQuery.isError && items.length === 0 ? (
            <EmptyState
              title="No listings yet"
              message="Create your first PG or hostel draft to add rooms, map pin, and photos."
            />
          ) : null}

          {!propertiesQuery.isLoading &&
          !propertiesQuery.isError &&
          items.length > 0 &&
          filteredItems.length === 0 ? (
            <View style={styles.emptyFilterCard}>
              <Text style={styles.emptyFilterTitle}>No matching stays</Text>
              <Text style={styles.emptyFilterText}>
                Try another search term or clear your status filter.
              </Text>
              {hasActiveFilter ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear filters"
                  onPress={() => {
                    setSearchQuery('');
                    setStatusFilter('all');
                  }}
                  style={styles.clearFiltersPill}
                >
                  <Text style={styles.clearFiltersText}>Clear filters</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {filteredItems.map((item) => (
            <PropertyCard
              key={item.id}
              item={item}
              onEdit={() => router.push(`/owner/properties/${item.id}/edit` as Href)}
              onViewPublic={() =>
                router.push(propertyRoute({ slug: item.slug, institutionId: null }) as Href)
              }
              onUpdateBeds={() =>
                router.push(`/owner/availability?property=${encodeURIComponent(item.id)}` as Href)
              }
            />
          ))}
        </View>
      </ScrollView>

      {/* Filter & Sort bottom sheet modal */}
      <Modal
        visible={filterSheetOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setFilterSheetOpen(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setFilterSheetOpen(false)}>
          <Pressable style={styles.sheetCard} onPress={() => undefined}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Filter & sort</Text>
              <View style={styles.sheetHeaderRight}>
                {hasSheetOverrides ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Reset filter and sort"
                    onPress={() => {
                      setStatusFilter('all');
                      setSortMode('status');
                    }}
                    style={styles.resetPill}
                  >
                    <Text style={styles.resetPillText}>Reset</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close filter and sort"
                  onPress={() => setFilterSheetOpen(false)}
                  style={styles.sheetCloseBtn}
                >
                  <X size={18} color={t.colors.navy} accessible={false} />
                </Pressable>
              </View>
            </View>

            <ScrollView style={styles.sheetScroll} showsVerticalScrollIndicator={false}>
              <View style={styles.sheetSection}>
                <View style={styles.sheetSectionHead}>
                  <ArrowUpDown size={14} color={t.colors.violet} accessible={false} />
                  <Text style={styles.sheetSectionLabel}>SORT BY</Text>
                </View>
                <View style={styles.sheetOptionList}>
                  {SORT_OPTIONS.map((opt) => {
                    const selected = sortMode === opt.value;
                    return (
                      <Pressable
                        key={opt.value}
                        accessibilityRole="radio"
                        accessibilityLabel={`Sort by ${opt.label}`}
                        accessibilityState={{ selected }}
                        onPress={() => setSortMode(opt.value)}
                        style={[styles.sheetOptionRow, selected && styles.sheetOptionRowSelected]}
                      >
                        <View style={styles.sheetOptionTextCol}>
                          <Text
                            style={[
                              styles.sheetOptionTitle,
                              selected && styles.sheetOptionTitleSelected,
                            ]}
                          >
                            {opt.label}
                          </Text>
                          <Text style={styles.sheetOptionHint}>{opt.hint}</Text>
                        </View>
                        <View style={[styles.sheetCheck, selected && styles.sheetCheckSelected]}>
                          {selected ? (
                            <Check size={12} color="#ffffff" strokeWidth={3} accessible={false} />
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.sheetSection}>
                <View style={styles.sheetSectionHead}>
                  <SlidersHorizontal size={14} color={t.colors.violet} accessible={false} />
                  <Text style={styles.sheetSectionLabel}>STATUS</Text>
                </View>
                <View style={styles.sheetOptionList}>
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityLabel={`Filter status All (${items.length})`}
                    accessibilityState={{ selected: statusFilter === 'all' }}
                    onPress={() => setStatusFilter('all')}
                    style={[
                      styles.sheetStatusRow,
                      statusFilter === 'all' && styles.sheetOptionRowSelected,
                    ]}
                  >
                    <View style={[styles.filterDot, { backgroundColor: t.colors.violet }]} />
                    <Text
                      style={[
                        styles.sheetOptionTitle,
                        styles.flex1,
                        statusFilter === 'all' && styles.sheetOptionTitleSelected,
                      ]}
                    >
                      All statuses
                    </Text>
                    <View style={styles.sheetCountPill}>
                      <Text style={styles.sheetCountText}>{items.length}</Text>
                    </View>
                    <View
                      style={[
                        styles.sheetCheck,
                        statusFilter === 'all' && styles.sheetCheckSelected,
                      ]}
                    >
                      {statusFilter === 'all' ? (
                        <Check size={12} color="#ffffff" strokeWidth={3} accessible={false} />
                      ) : null}
                    </View>
                  </Pressable>

                  {FILTER_ORDER.map((status) => {
                    const count = statusCounts[status] ?? 0;
                    const selected = statusFilter === status;
                    const palette = STATUS_PALETTE[status];
                    return (
                      <Pressable
                        key={status}
                        accessibilityRole="radio"
                        accessibilityLabel={`Filter status ${statusLabel(status)} (${count})`}
                        accessibilityState={{ selected }}
                        onPress={() => setStatusFilter(status)}
                        style={[styles.sheetStatusRow, selected && styles.sheetOptionRowSelected]}
                      >
                        <View style={[styles.filterDot, { backgroundColor: palette.dot }]} />
                        <Text
                          style={[
                            styles.sheetOptionTitle,
                            styles.flex1,
                            selected && styles.sheetOptionTitleSelected,
                          ]}
                        >
                          {statusLabel(status)}
                        </Text>
                        <View style={[styles.sheetCountPill, { backgroundColor: palette.bg }]}>
                          <Text style={[styles.sheetCountText, { color: palette.fg }]}>
                            {count}
                          </Text>
                        </View>
                        <View style={[styles.sheetCheck, selected && styles.sheetCheckSelected]}>
                          {selected ? (
                            <Check size={12} color="#ffffff" strokeWidth={3} accessible={false} />
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </ScrollView>

            <View style={[styles.sheetFooter, { paddingBottom: Math.max(insets.bottom, 14) }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Show ${filteredItems.length} stays`}
                onPress={() => setFilterSheetOpen(false)}
                style={styles.sheetApplyBtn}
              >
                <Text style={styles.sheetApplyText}>
                  Show {filteredItems.length} {filteredItems.length === 1 ? 'stay' : 'stays'}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function FilterChip({
  label,
  count,
  active,
  dotColor,
  onPress,
}: {
  label: string;
  count: number;
  active: boolean;
  dotColor: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${label} (${count})`}
      onPress={onPress}
      style={[styles.filterChip, active && styles.filterChipActive]}
    >
      {!active ? <View style={[styles.filterDot, { backgroundColor: dotColor }]} /> : null}
      <Text style={[styles.filterLabel, active && styles.filterLabelActive]}>{label}</Text>
      <View style={[styles.filterCountPill, active && styles.filterCountPillActive]}>
        <Text style={[styles.filterCountText, active && styles.filterCountTextActive]}>
          {count}
        </Text>
      </View>
    </Pressable>
  );
}

function PropertyCard({
  item,
  onEdit,
  onViewPublic,
  onUpdateBeds,
}: {
  item: OwnerPropertyDetail;
  onEdit: () => void;
  onViewPublic: () => void;
  onUpdateBeds: () => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const palette = STATUS_PALETTE[item.status];
  const editable = isPropertyEditable(item.status);
  const activeRooms = item.rooms.filter((r) => r.is_active);
  const minRent =
    activeRooms.length > 0 ? Math.min(...activeRooms.map((r) => r.monthly_rent)) : null;
  const totalBeds = activeRooms.reduce((sum, r) => sum + r.total_beds, 0);
  const availableBeds = activeRooms.reduce((sum, r) => sum + r.available_beds, 0);
  const fillRatio = totalBeds > 0 ? Math.min(1, Math.max(0, availableBeds / totalBeds)) : 0;
  const activeImageCount = item.images.filter((img) => img.is_active).length;
  const coverUrl = getCoverImageUrl(item);
  const showImage = Boolean(coverUrl) && !imageFailed;
  const isArchived = item.status === 'archived';
  const canUpdateBeds = isAvailabilityEditable(item.status) && activeRooms.length > 0;
  const primaryLabel = editable
    ? item.status === 'changes_requested'
      ? 'Fix requested changes'
      : 'Resume draft'
    : 'View status';

  return (
    <View style={styles.card}>
      {/* Left status-color accent stripe (Option C touch) */}
      <View style={[styles.cardStripe, { backgroundColor: palette.stripe }]} />

      <View style={styles.cardContent}>
        <View style={styles.cardTopRow}>
          {/* Square PG thumbnail with graceful fallback */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open ${item.name}`}
            onPress={onEdit}
            style={[styles.thumbWrap, isArchived && styles.thumbArchived]}
          >
            {showImage ? (
              <Image
                source={{ uri: coverUrl! }}
                style={styles.thumbImage}
                resizeMode="cover"
                onError={() => setImageFailed(true)}
              />
            ) : (
              <View style={styles.thumbFallback}>
                <Building2 size={26} color="#94a3b8" accessible={false} />
              </View>
            )}
            {activeImageCount > 0 ? (
              <View style={styles.photoCountBadge}>
                <ImageIcon size={10} color="#ffffff" accessible={false} />
                <Text style={styles.photoCountText}>{activeImageCount}</Text>
              </View>
            ) : null}
          </Pressable>

          {/* Scannable metadata column */}
          <View style={styles.metaCol}>
            <View style={styles.titleRow}>
              <Text style={styles.cardTitle} numberOfLines={1}>
                {item.name}
              </Text>
              <View style={[styles.statusPill, { backgroundColor: palette.bg }]}>
                <View style={[styles.statusDot, { backgroundColor: palette.dot }]} />
                <Text style={[styles.statusText, { color: palette.fg }]}>
                  {statusLabel(item.status)}
                </Text>
              </View>
            </View>

            <View style={styles.locationRow}>
              <MapPin size={12} color={t.colors.slate} accessible={false} />
              <Text style={styles.locationText} numberOfLines={1}>
                {item.location?.public_address_text ?? 'Location not set'}
              </Text>
            </View>

            <View style={styles.priceRow}>
              <Text style={styles.priceText}>
                From {formatRupees(minRent)}
                <Text style={styles.priceUnit}>/mo</Text>
              </Text>
              <Text style={styles.metaDot}>·</Text>
              <Text style={styles.photoMeta}>{activeImageCount} photo(s)</Text>
            </View>

            <View style={styles.bedsRow}>
              <View style={styles.bedTrack}>
                <View
                  style={[
                    styles.bedFill,
                    {
                      width: `${Math.round(fillRatio * 100)}%`,
                      backgroundColor: palette.bar,
                    },
                  ]}
                />
              </View>
              <Text style={styles.bedsLabel}>
                {availableBeds}/{totalBeds} beds
              </Text>
            </View>
          </View>
        </View>

        {/* Inline reason / review note banners */}
        {item.review_notes ? (
          <View style={styles.noteBanner}>
            <AlertTriangle size={14} color="#b45309" accessible={false} />
            <Text style={styles.noteText}>Note: {item.review_notes}</Text>
          </View>
        ) : null}
        {item.rejection_reason ? (
          <View style={styles.errorBanner}>
            <AlertCircle size={14} color="#be123c" accessible={false} />
            <Text style={styles.errorText}>Rejection reason: {item.rejection_reason}</Text>
          </View>
        ) : null}
        {item.suspension_reason ? (
          <View style={styles.errorBanner}>
            <AlertCircle size={14} color="#9f1239" accessible={false} />
            <Text style={styles.errorText}>Suspension reason: {item.suspension_reason}</Text>
          </View>
        ) : null}

        {/* Compact single-row action pills */}
        <View style={styles.actionsRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={primaryLabel}
            onPress={onEdit}
            style={[
              styles.actionPill,
              editable ? styles.actionPillPrimary : styles.actionPillNeutral,
            ]}
          >
            {editable ? <Pencil size={13} color="#ffffff" accessible={false} /> : null}
            <Text
              style={[
                styles.actionText,
                editable ? styles.actionTextPrimary : styles.actionTextNeutral,
              ]}
            >
              {primaryLabel}
            </Text>
          </Pressable>

          {item.status === 'approved' ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`View the public page of ${item.name}`}
              onPress={onViewPublic}
              style={[styles.actionPill, styles.actionPillNeutral]}
            >
              <ExternalLink size={13} color={t.colors.navy} accessible={false} />
              <Text style={[styles.actionText, styles.actionTextNeutral]}>Public page</Text>
            </Pressable>
          ) : null}

          {canUpdateBeds ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Update beds for ${item.name}`}
              onPress={onUpdateBeds}
              style={[styles.actionPill, styles.actionPillTint]}
            >
              <BedDouble size={13} color={t.colors.violet} accessible={false} />
              <Text style={[styles.actionText, styles.actionTextTint]}>Update beds</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#f6f6fb',
  },
  scrollContent: {
    paddingBottom: 24,
  },
  hero: {
    backgroundColor: t.colors.navy,
    paddingHorizontal: 16,
    paddingBottom: 38,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  heroTitleCol: {
    flex: 1,
    gap: 2,
  },
  heroTitle: {
    fontFamily: t.fonts.heading,
    fontSize: 25,
    lineHeight: 31,
    color: '#ffffff',
  },
  heroSubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    color: 'rgba(255,255,255,0.78)',
  },
  heroActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCreatePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ffffff',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 999,
    minHeight: 38,
  },
  heroCreateDisabled: {
    opacity: 0.65,
  },
  heroCreateText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.navy,
  },
  searchWrap: {
    paddingHorizontal: 12,
    marginTop: -22,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 999,
    paddingHorizontal: 14,
    minHeight: 46,
    gap: 8,
    borderWidth: 1,
    borderColor: '#e8e6f2',
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 4,
  },
  searchInput: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 14,
    color: t.colors.navy,
    paddingVertical: 10,
  },
  clearSearchBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchDivider: {
    width: 1,
    height: 20,
    backgroundColor: '#e8e6f2',
  },
  sortBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 999,
  },
  sortBtnActive: {
    backgroundColor: '#ede9fe',
  },
  sortText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: t.colors.violet,
  },
  flex1: {
    flex: 1,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.45)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '82%',
    paddingTop: 10,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#cbd5e1',
    marginBottom: 8,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e8e6f2',
  },
  sheetTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 17,
    color: t.colors.navy,
  },
  sheetHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  resetPill: {
    backgroundColor: '#ede9fe',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  resetPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: t.colors.violet,
  },
  sheetCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScroll: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  sheetSection: {
    marginBottom: 18,
    gap: 8,
  },
  sheetSectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sheetSectionLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    letterSpacing: 0.6,
    color: t.colors.slate,
  },
  sheetOptionList: {
    gap: 7,
  },
  sheetOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: '#e8e6f2',
    backgroundColor: '#f8f7fc',
    gap: 10,
  },
  sheetStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: '#e8e6f2',
    backgroundColor: '#f8f7fc',
    gap: 9,
  },
  sheetOptionRowSelected: {
    borderColor: t.colors.violet,
    backgroundColor: '#f5f3ff',
  },
  sheetOptionTextCol: {
    flex: 1,
    gap: 1,
  },
  sheetOptionTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 13.5,
    color: t.colors.navy,
  },
  sheetOptionTitleSelected: {
    color: t.colors.indigo,
  },
  sheetOptionHint: {
    fontFamily: t.fonts.body,
    fontSize: 11.5,
    color: t.colors.slate,
  },
  sheetCountPill: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  sheetCountText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: t.colors.navy,
  },
  sheetCheck: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#cbd5e1',
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCheckSelected: {
    borderColor: t.colors.violet,
    backgroundColor: t.colors.violet,
  },
  sheetFooter: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e8e6f2',
    backgroundColor: '#ffffff',
  },
  sheetApplyBtn: {
    minHeight: 48,
    borderRadius: 999,
    backgroundColor: t.colors.violet,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetApplyText: {
    fontFamily: t.fonts.bold,
    fontSize: 14.5,
    color: '#ffffff',
  },
  filterRow: {
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 2,
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e8e6f2',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 7,
    minHeight: 34,
  },
  filterChipActive: {
    backgroundColor: t.colors.navy,
    borderColor: t.colors.navy,
  },
  filterDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  filterLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: t.colors.navy,
  },
  filterLabelActive: {
    color: '#ffffff',
  },
  filterCountPill: {
    backgroundColor: '#f1f5f9',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  filterCountPillActive: {
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  filterCountText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    color: t.colors.slate,
  },
  filterCountTextActive: {
    color: '#ffffff',
  },
  body: {
    paddingHorizontal: 12,
    paddingTop: 12,
    gap: 10,
  },
  noticeStack: {
    gap: t.spacing.md,
  },
  emptyFilterCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e8e6f2',
    padding: 20,
    alignItems: 'center',
    gap: 6,
  },
  emptyFilterTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    color: t.colors.navy,
  },
  emptyFilterText: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    color: t.colors.slate,
    textAlign: 'center',
  },
  clearFiltersPill: {
    marginTop: 6,
    backgroundColor: '#ede9fe',
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  clearFiltersText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    color: t.colors.violet,
  },
  card: {
    flexDirection: 'row',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e8e6f2',
    overflow: 'hidden',
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  cardStripe: {
    width: 4,
  },
  cardContent: {
    flex: 1,
    padding: 12,
    gap: 10,
  },
  cardTopRow: {
    flexDirection: 'row',
    gap: 11,
  },
  thumbWrap: {
    width: 84,
    height: 84,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#f1f0f7',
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
    backgroundColor: '#eef0f8',
  },
  photoCountBadge: {
    position: 'absolute',
    right: 5,
    bottom: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(15,23,42,0.72)',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 6,
  },
  photoCountText: {
    fontFamily: t.fonts.bold,
    fontSize: 10,
    color: '#ffffff',
  },
  metaCol: {
    flex: 1,
    justifyContent: 'space-between',
    gap: 4,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardTitle: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 14.5,
    lineHeight: 19,
    color: t.colors.navy,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusDot: {
    width: 5.5,
    height: 5.5,
    borderRadius: 3,
  },
  statusText: {
    fontFamily: t.fonts.bold,
    fontSize: 10.5,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  locationText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 12,
    color: t.colors.slate,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  priceText: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.navy,
  },
  priceUnit: {
    fontFamily: t.fonts.body,
    fontSize: 11.5,
    color: t.colors.slate,
  },
  metaDot: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    color: '#94a3b8',
  },
  photoMeta: {
    fontFamily: t.fonts.body,
    fontSize: 11.5,
    color: t.colors.slate,
  },
  bedsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 1,
  },
  bedTrack: {
    flex: 1,
    height: 5,
    borderRadius: 999,
    backgroundColor: '#eef0f8',
    overflow: 'hidden',
  },
  bedFill: {
    height: '100%',
    borderRadius: 999,
  },
  bedsLabel: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    color: t.colors.slate,
  },
  noteBanner: {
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
  noteText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: '#92400e',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  errorText: {
    flex: 1,
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: '#9f1239',
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#eceaf5',
    paddingTop: 10,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  actionPillPrimary: {
    backgroundColor: t.colors.violet,
  },
  actionPillNeutral: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  actionPillTint: {
    backgroundColor: '#ede9fe',
    borderWidth: 1,
    borderColor: '#ddd6fe',
  },
  actionText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
  },
  actionTextPrimary: {
    color: '#ffffff',
  },
  actionTextNeutral: {
    color: t.colors.navy,
  },
  actionTextTint: {
    color: t.colors.violet,
  },
});
