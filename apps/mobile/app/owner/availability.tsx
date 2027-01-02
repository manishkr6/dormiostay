import { useEffect, useMemo, useState } from 'react';
import {
  AccessibilityInfo,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { type Href, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, ChevronRight, Home, Search, X } from 'lucide-react-native';
import { OwnerAccessNotice } from '../../src/components/owner/OwnerAccessNotice';
import { OwnerAvailabilityCard } from '../../src/components/owner/OwnerAvailabilityCard';
import { Badge, Button, EmptyState, ErrorState, Skeleton } from '../../src/components/ui';
import { useOwnerAccess, useOwnerDashboard } from '../../src/hooks/use-owner-access';
import { useScreenFocus } from '../../src/hooks/use-screen-focus';
import { useOwnerAvailabilitySession } from '../../src/lib/owner-availability-session';
import { DASHBOARD_MAX_OFFSET, DASHBOARD_PAGE_SIZE } from '../../src/lib/owner-dashboard-api';
import { isAvailabilityEditable } from '../../src/lib/owner-properties-api';
import { canonicalId, isSameId } from '../../src/lib/response-validation';
import { useAuth } from '../../src/providers/auth-context';
import { tokens as t } from '../../src/theme';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type AvailFilter = 'all' | 'stale' | 'full' | 'editable';

export default function OwnerAvailabilityScreen() {
  const { user, sessionGeneration } = useAuth();
  if (user?.role !== 'owner') return null;
  return (
    <OwnerAvailability
      key={`${user.id}:${sessionGeneration}`}
      ownerId={user.id}
      accountStatus={user.status}
    />
  );
}

function OwnerAvailability({ ownerId, accountStatus }: { ownerId: string; accountStatus: string }) {
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ property?: string | string[] }>();
  const linked = (Array.isArray(params.property) ? params.property[0] : params.property) || '';
  const selectedId = canonicalId(linked);
  const [offset, setOffset] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<AvailFilter>('all');
  const [isFocused, setIsFocused] = useState(() => {
    const navWithFocus = navigation as unknown as { isFocused?: () => boolean };
    return navWithFocus.isFocused ? navWithFocus.isFocused() : true;
  });
  const access = useOwnerAccess();
  const [session] = useOwnerAvailabilitySession(ownerId, access.sessionGeneration, accountStatus);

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
    if (!isFocused || !access.approved) return undefined;
    setStatusBarStyle('light');
    return () => setStatusBarStyle('dark');
  }, [access.approved, isFocused]);

  const pageQuery = useOwnerDashboard(access, accountStatus, { offset });
  const data = access.approved ? pageQuery.data : undefined;

  const onPage = data?.properties.find((property) => isSameId(property.id, selectedId));
  const loadSelected = data !== undefined && onPage === undefined && UUID.test(selectedId);
  const selectedQuery = useOwnerDashboard(access, accountStatus, {
    propertyId: selectedId,
    enabled: loadSelected,
  });
  const selected =
    onPage ??
    (loadSelected
      ? selectedQuery.data?.properties.find((property) => isSameId(property.id, selectedId))
      : undefined);

  const reload = async () => {
    if (!access.canRead) {
      if (access.authActive && !access.refused)
        await access.profileQuery.refetch({ cancelRefetch: false });
      return;
    }
    await Promise.all([
      pageQuery.refetch({ cancelRefetch: false }),
      loadSelected ? selectedQuery.refetch({ cancelRefetch: false }) : undefined,
    ]);
  };
  useScreenFocus(() => void reload());

  const others = useMemo(
    () =>
      data?.properties.filter((property) => !selected || !isSameId(property.id, selected.id)) ?? [],
    [data?.properties, selected],
  );

  const totals = useMemo(() => {
    const list = data?.properties ?? [];
    const totalBeds = list.reduce((s, p) => s + p.total_beds, 0);
    const openBeds = list.reduce((s, p) => s + p.available_beds, 0);
    const staleCount = list.filter((p) => p.is_availability_stale).length;
    const fullCount = list.filter((p) => p.rooms.some((r) => r.available_beds === 0)).length;
    const editableCount = list.filter((p) => isAvailabilityEditable(p.status)).length;
    return { totalBeds, openBeds, staleCount, fullCount, editableCount };
  }, [data?.properties]);

  const filteredOthers = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return others.filter((p) => {
      if (filter === 'stale' && !p.is_availability_stale) return false;
      if (filter === 'full' && !p.rooms.some((r) => r.available_beds === 0)) return false;
      if (filter === 'editable' && !isAvailabilityEditable(p.status)) return false;
      if (!needle) return true;
      const area = p.public_address_text?.toLowerCase() ?? '';
      return p.name.toLowerCase().includes(needle) || area.includes(needle);
    });
  }, [filter, others, searchQuery]);

  if (!access.approved)
    return (
      <OwnerAccessNotice
        access={access}
        title="Availability"
        approvalMessage="Once your Owner application is approved, you can update your bed counts here."
      />
    );

  if (data && data.properties.length === 0 && offset > 0) setOffset(0);

  const goToPage = (nextOffset: number) => {
    setOffset(nextOffset);
    AccessibilityInfo.announceForAccessibility(
      `Page ${Math.floor(nextOffset / DASHBOARD_PAGE_SIZE) + 1}`,
    );
  };

  const cardProps = {
    staleThresholdDays: data?.stale_threshold_days ?? 14,
    session,
    bearer: access.bearer,
  };

  const filterOptions: { key: AvailFilter; label: string; count: number; dot: string }[] = [
    { key: 'all', label: 'All', count: data?.properties.length ?? 0, dot: t.colors.violet },
    { key: 'editable', label: 'Editable', count: totals.editableCount, dot: '#059669' },
    { key: 'stale', label: 'Stale', count: totals.staleCount, dot: '#d97706' },
    { key: 'full', label: 'Has full', count: totals.fullCount, dot: '#e11d48' },
  ];

  const currentPage = Math.floor(offset / DASHBOARD_PAGE_SIZE) + 1;
  const totalPages = data ? Math.ceil(data.total_properties / DASHBOARD_PAGE_SIZE) : 1;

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
          <View style={styles.heroRow}>
            <View style={styles.heroTextCol}>
              <Text accessibilityRole="header" style={styles.heroTitle}>
                Availability
              </Text>
              <Text style={styles.heroSubtitle}>
                Keep bed counts current so students can trust them
              </Text>
            </View>
            <View style={styles.heroActions}>
              {data && totals.totalBeds > 0 ? (
                <View style={styles.bedsPill}>
                  <Text style={styles.bedsPillText}>
                    {totals.openBeds}/{totals.totalBeds} open
                  </Text>
                </View>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Explore stays"
                onPress={() => router.push('/')}
                style={styles.heroIconBtn}
              >
                <Home size={18} color="#ffffff" accessible={false} />
              </Pressable>
            </View>
          </View>
        </View>

        {/* Overlapping search bar */}
        {data && data.total_properties > 0 ? (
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
                >
                  <X size={14} color={t.colors.slate} accessible={false} />
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}

        {/* Filter chip strip */}
        {data && data.properties.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterStrip}
          >
            {filterOptions.map((opt) => {
              const active = filter === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${opt.label} (${opt.count})`}
                  onPress={() => setFilter(opt.key)}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                >
                  {!active ? (
                    <View style={[styles.filterDot, { backgroundColor: opt.dot }]} />
                  ) : null}
                  <Text style={[styles.filterText, active && styles.filterTextActive]}>
                    {opt.label}
                  </Text>
                  <View style={[styles.filterCount, active && styles.filterCountActive]}>
                    <Text style={[styles.filterCountText, active && styles.filterCountTextActive]}>
                      {opt.count}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        <View style={styles.body}>
          {!data ? (
            pageQuery.isError ? (
              <ErrorState
                message={pageQuery.error.message}
                onRetry={() => void pageQuery.refetch({ cancelRefetch: false })}
              />
            ) : (
              <Skeleton />
            )
          ) : (
            <>
              {pageQuery.isError ? (
                <Badge
                  label="Couldn’t refresh. Showing the last loaded bed counts."
                  tone="warning"
                />
              ) : null}

              {selectedId ? (
                <View style={styles.selectedBlock}>
                  {selected ? (
                    <OwnerAvailabilityCard property={selected} {...cardProps} />
                  ) : loadSelected && selectedQuery.isPending ? (
                    <Skeleton />
                  ) : loadSelected && selectedQuery.isError ? (
                    <ErrorState
                      message="Couldn’t load the selected listing."
                      onRetry={() => void selectedQuery.refetch({ cancelRefetch: false })}
                    />
                  ) : (
                    <Badge label="We couldn’t find that listing among yours." tone="warning" />
                  )}
                  <Button
                    label="Close selected listing"
                    variant="ghost"
                    onPress={() => router.setParams({ property: '' })}
                  />
                </View>
              ) : null}

              {data.total_properties === 0 ? (
                <View style={styles.emptyBlock}>
                  <EmptyState
                    title="No listings yet"
                    message="Create a property and add rooms to manage bed availability here."
                  />
                  <Button
                    label="Create property"
                    onPress={() => router.push('/owner/properties/new' as Href)}
                  />
                </View>
              ) : null}

              {data.total_properties > 0 && filteredOthers.length === 0 && !selectedId ? (
                <View style={styles.emptyFilterCard}>
                  <Text style={styles.emptyFilterTitle}>No matching stays</Text>
                  <Text style={styles.emptyFilterText}>
                    Try another search term or clear your filter.
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Clear filters"
                    onPress={() => {
                      setSearchQuery('');
                      setFilter('all');
                    }}
                    style={styles.clearFiltersPill}
                  >
                    <Text style={styles.clearFiltersText}>Clear filters</Text>
                  </Pressable>
                </View>
              ) : null}

              {filteredOthers.map((property) => (
                <OwnerAvailabilityCard key={property.id} property={property} {...cardProps} />
              ))}

              {data.total_properties > DASHBOARD_PAGE_SIZE ? (
                <View style={styles.pager}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Previous page of listings"
                    accessibilityState={{ disabled: offset === 0 }}
                    disabled={offset === 0}
                    onPress={() => goToPage(Math.max(0, offset - DASHBOARD_PAGE_SIZE))}
                    style={[styles.pagerBtn, offset === 0 && styles.pagerBtnDisabled]}
                  >
                    <ChevronLeft size={16} color={t.colors.navy} accessible={false} />
                    <Text style={styles.pagerBtnText}>Previous</Text>
                  </Pressable>
                  <Text style={styles.pagerInfo}>
                    Page {currentPage} of {totalPages}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Next page of listings"
                    accessibilityState={{
                      disabled:
                        offset + DASHBOARD_PAGE_SIZE >= data.total_properties ||
                        offset + DASHBOARD_PAGE_SIZE > DASHBOARD_MAX_OFFSET,
                    }}
                    disabled={
                      offset + DASHBOARD_PAGE_SIZE >= data.total_properties ||
                      offset + DASHBOARD_PAGE_SIZE > DASHBOARD_MAX_OFFSET
                    }
                    onPress={() => goToPage(offset + DASHBOARD_PAGE_SIZE)}
                    style={[
                      styles.pagerBtn,
                      (offset + DASHBOARD_PAGE_SIZE >= data.total_properties ||
                        offset + DASHBOARD_PAGE_SIZE > DASHBOARD_MAX_OFFSET) &&
                        styles.pagerBtnDisabled,
                    ]}
                  >
                    <Text style={styles.pagerBtnText}>Next</Text>
                    <ChevronRight size={16} color={t.colors.navy} accessible={false} />
                  </Pressable>
                </View>
              ) : null}
            </>
          )}
        </View>
      </ScrollView>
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
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  heroTextCol: {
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
  bedsPill: {
    backgroundColor: '#dcfce7',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  bedsPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: '#047857',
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
  searchWrap: {
    paddingHorizontal: 12,
    marginTop: -22,
    zIndex: 10,
    elevation: 5,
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
  filterStrip: {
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
  filterText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: t.colors.navy,
  },
  filterTextActive: {
    color: '#ffffff',
  },
  filterCount: {
    backgroundColor: '#f1f5f9',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  filterCountActive: {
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
    gap: 12,
  },
  selectedBlock: {
    gap: 8,
  },
  emptyBlock: {
    gap: 12,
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
  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 4,
  },
  pagerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 40,
    paddingHorizontal: 13,
    borderRadius: 999,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#dcd9eb',
  },
  pagerBtnDisabled: {
    opacity: 0.45,
  },
  pagerBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    color: t.colors.navy,
  },
  pagerInfo: {
    fontFamily: t.fonts.medium,
    fontSize: 12.5,
    color: t.colors.slate,
  },
});
