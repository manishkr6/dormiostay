import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import type {
  OwnerAnalyticsBucket,
  OwnerAnalyticsRange,
  OwnerAnalyticsResponse,
  OwnerListingCounts,
} from '../../lib/owner-dashboard-api';
import { statusLabel, type PropertyStatus } from '../../lib/owner-properties-api';
import { tokens as t } from '../../theme';

const RANGES: readonly { id: OwnerAnalyticsRange; label: string }[] = [
  { id: '30d', label: '30D' },
  { id: '90d', label: '90D' },
  { id: '6m', label: '6M' },
];

const STATUS_META: readonly { status: PropertyStatus; color: string }[] = [
  { status: 'approved', color: '#10b981' },
  { status: 'pending_review', color: '#3b82f6' },
  { status: 'changes_requested', color: '#f59e0b' },
  { status: 'draft', color: '#6d4aff' },
  { status: 'rejected', color: '#ef4444' },
  { status: 'suspended', color: '#64748b' },
  { status: 'archived', color: '#94a3b8' },
];

function formatBucketLabel(isoDate: string, bucket: 'day' | 'month'): string {
  const parts = isoDate.split('-').map(Number);
  const year = parts[0] ?? 2027;
  const month = (parts[1] ?? 1) - 1;
  const day = parts[2] ?? 1;
  const date = new Date(Date.UTC(year, month, day));
  if (bucket === 'month') {
    return date.toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' });
  }
  return date.toLocaleString('en-IN', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0]!.x} ${points[0]!.y}`;
  let d = `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const cx = (prev.x + curr.x) / 2;
    d += ` C ${cx.toFixed(1)} ${prev.y.toFixed(1)}, ${cx.toFixed(1)} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }
  return d;
}

function buildAreaPath(points: { x: number; y: number }[], bottomY: number): string {
  if (points.length === 0) return '';
  const line = buildSmoothPath(points);
  const last = points[points.length - 1]!;
  const first = points[0]!;
  return `${line} L ${last.x.toFixed(1)} ${bottomY.toFixed(1)} L ${first.x.toFixed(1)} ${bottomY.toFixed(1)} Z`;
}

function bucketSeries(
  series: OwnerAnalyticsBucket[],
  targetGroups: number,
): OwnerAnalyticsBucket[] {
  if (series.length <= targetGroups) return series;
  const chunk = Math.ceil(series.length / targetGroups);
  const out: OwnerAnalyticsBucket[] = [];
  for (let i = 0; i < series.length; i += chunk) {
    const slice = series.slice(i, i + chunk);
    out.push({
      period_start: slice[0]!.period_start,
      views: slice.reduce((sum, item) => sum + item.views, 0),
      visits: slice.reduce((sum, item) => sum + item.visits, 0),
    });
  }
  return out;
}

export function ViewsVisitsChartCard({
  range,
  onChangeRange,
  analytics,
  isLoading,
  isError,
  onRetry,
}: {
  range: OwnerAnalyticsRange;
  onChangeRange: (next: OwnerAnalyticsRange) => void;
  analytics: OwnerAnalyticsResponse | undefined;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [chartWidth, setChartWidth] = useState(300);

  const series = useMemo(() => {
    if (!analytics?.views_series?.length) return [];
    return bucketSeries(analytics.views_series, analytics.bucket === 'month' ? 6 : 6);
  }, [analytics]);

  const padX = 12;
  const padTop = 18;
  const padBottom = 10;
  const chartHeight = 128;
  const plotW = Math.max(chartWidth - padX * 2, 120);
  const plotH = chartHeight - padTop - padBottom;
  const bottomY = padTop + plotH;

  const maxVal = useMemo(() => {
    const m = series.reduce((acc, item) => Math.max(acc, item.views, item.visits), 0);
    return Math.max(m, 4);
  }, [series]);

  const viewPts = useMemo(() => {
    if (series.length === 0) return [];
    return series.map((item, idx) => ({
      x: series.length === 1 ? plotW / 2 + padX : padX + (idx / (series.length - 1)) * plotW,
      y: bottomY - (item.views / maxVal) * plotH,
    }));
  }, [bottomY, maxVal, padX, plotH, plotW, series]);

  const visitPts = useMemo(() => {
    if (series.length === 0) return [];
    return series.map((item, idx) => ({
      x: series.length === 1 ? plotW / 2 + padX : padX + (idx / (series.length - 1)) * plotW,
      y: bottomY - (item.visits / maxVal) * plotH,
    }));
  }, [bottomY, maxVal, padX, plotH, plotW, series]);

  const activeIdx =
    selectedIndex !== null && selectedIndex < series.length
      ? selectedIndex
      : series.length > 0
        ? Math.floor(series.length / 2)
        : null;
  const activePoint = activeIdx !== null ? series[activeIdx] : null;
  const activeViewCoord = activeIdx !== null ? viewPts[activeIdx] : null;
  const activeVisitCoord = activeIdx !== null ? visitPts[activeIdx] : null;

  const handleRangePress = (next: OwnerAnalyticsRange) => {
    setSelectedIndex(null);
    onChangeRange(next);
  };

  const hasActivity = Boolean(
    analytics && (analytics.views_total > 0 || analytics.visits_total > 0),
  );

  return (
    <View style={styles.card}>
      <View style={styles.chartHeader}>
        <Text accessibilityRole="header" style={styles.cardTitle}>
          Views & Visits
        </Text>
        <View style={styles.rangeRow} accessibilityRole="tablist" accessibilityLabel="Chart range">
          {RANGES.map((item) => {
            const active = range === item.id;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Show ${item.label} analytics`}
                onPress={() => handleRangePress(item.id)}
                style={[styles.rangePill, active ? styles.rangePillActive : null]}
              >
                <Text style={[styles.rangeText, active ? styles.rangeTextActive : null]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {isLoading && !analytics ? (
        <View style={styles.chartPlaceholder}>
          <ActivityIndicator size="small" color={t.colors.violet} />
          <Text style={styles.mutedSmall}>Loading analytics…</Text>
        </View>
      ) : isError && !analytics ? (
        <View style={styles.chartPlaceholder}>
          <Text style={styles.mutedSmall}>Analytics could not be loaded right now.</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry analytics"
            onPress={onRetry}
            style={styles.retryPill}
          >
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : series.length === 0 ? (
        <View style={styles.chartPlaceholder}>
          <Text style={styles.mutedSmall}>No view or visit history in this range yet.</Text>
        </View>
      ) : (
        <View
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 100 && Math.abs(w - chartWidth) > 2) setChartWidth(w);
          }}
        >
          {activePoint ? (
            <View style={styles.tooltipRow}>
              <View style={styles.tooltipPill}>
                <Text style={styles.tooltipText}>
                  {formatBucketLabel(activePoint.period_start, analytics!.bucket)} ·{' '}
                  {activePoint.views} {activePoint.views === 1 ? 'view' : 'views'} ·{' '}
                  {activePoint.visits} {activePoint.visits === 1 ? 'visit' : 'visits'}
                </Text>
              </View>
            </View>
          ) : null}

          <View style={{ height: chartHeight }}>
            <Svg width={chartWidth} height={chartHeight}>
              <Defs>
                <LinearGradient id="viewsFill" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0%" stopColor={t.colors.violet} stopOpacity="0.24" />
                  <Stop offset="100%" stopColor={t.colors.violet} stopOpacity="0.01" />
                </LinearGradient>
                <LinearGradient id="visitsFill" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0%" stopColor="#10b981" stopOpacity="0.18" />
                  <Stop offset="100%" stopColor="#10b981" stopOpacity="0.01" />
                </LinearGradient>
              </Defs>

              {[0, 0.5, 1].map((ratio) => {
                const y = padTop + ratio * plotH;
                return (
                  <Line
                    key={ratio}
                    x1={padX}
                    x2={chartWidth - padX}
                    y1={y}
                    y2={y}
                    stroke="#ebe8f5"
                    strokeWidth={1}
                  />
                );
              })}

              {activeViewCoord ? (
                <Line
                  x1={activeViewCoord.x}
                  x2={activeViewCoord.x}
                  y1={padTop}
                  y2={bottomY}
                  stroke="#d8d2f0"
                  strokeWidth={1}
                  strokeDasharray="3,3"
                />
              ) : null}

              <Path d={buildAreaPath(viewPts, bottomY)} fill="url(#viewsFill)" />
              <Path d={buildAreaPath(visitPts, bottomY)} fill="url(#visitsFill)" />
              <Path
                d={buildSmoothPath(viewPts)}
                fill="none"
                stroke={t.colors.violet}
                strokeWidth={2.5}
                strokeLinecap="round"
              />
              <Path
                d={buildSmoothPath(visitPts)}
                fill="none"
                stroke="#10b981"
                strokeWidth={2.2}
                strokeLinecap="round"
              />

              {activeViewCoord ? (
                <>
                  <Circle cx={activeViewCoord.x} cy={activeViewCoord.y} r={6} fill="#ede9fe" />
                  <Circle
                    cx={activeViewCoord.x}
                    cy={activeViewCoord.y}
                    r={3.5}
                    fill={t.colors.violet}
                  />
                </>
              ) : null}
              {activeVisitCoord ? (
                <>
                  <Circle cx={activeVisitCoord.x} cy={activeVisitCoord.y} r={5.5} fill="#dcfce7" />
                  <Circle cx={activeVisitCoord.x} cy={activeVisitCoord.y} r={3} fill="#10b981" />
                </>
              ) : null}
            </Svg>

            {/* Interactive tap columns for selecting each period bucket */}
            <View style={styles.touchLayer}>
              {series.map((item, idx) => (
                <Pressable
                  key={item.period_start}
                  accessibilityRole="button"
                  accessibilityLabel={`${formatBucketLabel(item.period_start, analytics!.bucket)}: ${item.views} views, ${item.visits} visits`}
                  onPress={() => setSelectedIndex(idx)}
                  style={styles.touchCol}
                />
              ))}
            </View>
          </View>

          <View style={styles.axisRow}>
            {series.map((item, idx) => {
              const show = idx === 0 || idx === series.length - 1 || idx % 2 === 0;
              return (
                <Text
                  key={item.period_start}
                  style={[
                    styles.axisLabel,
                    activeIdx === idx ? styles.axisLabelActive : null,
                    !show ? styles.axisLabelHidden : null,
                  ]}
                  numberOfLines={1}
                >
                  {formatBucketLabel(item.period_start, analytics!.bucket)}
                </Text>
              );
            })}
          </View>
        </View>
      )}

      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: t.colors.violet }]} />
          <Text style={styles.legendText}>
            Listing views{analytics ? ` (${analytics.views_total})` : ''}
          </Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: '#10b981' }]} />
          <Text style={styles.legendText}>
            Visit requests{analytics ? ` (${analytics.visits_total})` : ''}
          </Text>
        </View>
      </View>

      {!isLoading && !isError && analytics && !hasActivity ? (
        <Text style={styles.emptyHint}>
          Activity will rise here as students view your listings and request visits.
        </Text>
      ) : null}
    </View>
  );
}

export function BedOccupancyCard({
  totalBeds,
  availableBeds,
  approvedCount,
  isPartial,
}: {
  totalBeds: number;
  availableBeds: number;
  approvedCount: number;
  isPartial: boolean;
}) {
  const occupied = Math.max(totalBeds - availableBeds, 0);
  const percent = totalBeds > 0 ? Math.round((occupied / totalBeds) * 100) : 0;

  const size = 96;
  const strokeWidth = 10;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const occupiedDash = totalBeds > 0 ? (occupied / totalBeds) * circumference : 0;

  return (
    <View style={styles.card}>
      <View style={styles.cardHeaderRow}>
        <Text accessibilityRole="header" style={styles.cardTitle}>
          Bed Occupancy
        </Text>
        {isPartial ? <Text style={styles.partialTag}>Loaded stays</Text> : null}
      </View>

      <View style={styles.occupancyRow}>
        <View style={styles.donutWrap}>
          <Svg width={size} height={size}>
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              stroke="#ede9fe"
              strokeWidth={strokeWidth}
              fill="none"
            />
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              stroke="#10b981"
              strokeWidth={strokeWidth}
              fill="none"
              strokeDasharray={`${occupiedDash} ${circumference}`}
              strokeLinecap="round"
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          </Svg>
          <View style={styles.donutCenter}>
            <Text style={styles.donutPercent}>{percent}%</Text>
            <Text style={styles.donutSub}>Filled</Text>
          </View>
        </View>

        <View style={styles.occupancyLegend}>
          <View style={styles.occRow}>
            <View style={[styles.dot, { backgroundColor: '#10b981' }]} />
            <Text style={styles.occValue}>{occupied}</Text>
            <Text style={styles.occLabel}>Occupied</Text>
          </View>
          <View style={styles.occRow}>
            <View style={[styles.dot, { backgroundColor: '#c4b5fd' }]} />
            <Text style={styles.occValue}>{availableBeds}</Text>
            <Text style={styles.occLabel}>Open beds</Text>
          </View>
          <View style={styles.occRow}>
            <View style={[styles.dot, { backgroundColor: t.colors.violet }]} />
            <Text style={styles.occValue}>{approvedCount}</Text>
            <Text style={styles.occLabel}>Approved stays</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

export function ListingBreakdownCard({ counts }: { counts: OwnerListingCounts }) {
  const total = Math.max(counts.total, 0);

  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.cardTitle}>
        Listing Breakdown
      </Text>

      <View style={styles.stackedBar}>
        {total === 0 ? (
          <View style={[styles.stackedSeg, { flex: 1, backgroundColor: '#e7e5f0' }]} />
        ) : (
          STATUS_META.map(({ status, color }) => {
            const val = counts[status];
            if (val <= 0) return null;
            return (
              <View
                key={status}
                style={[styles.stackedSeg, { flex: val, backgroundColor: color }]}
              />
            );
          })
        )}
      </View>

      <View style={styles.statusGrid}>
        {STATUS_META.map(({ status, color }) => {
          const val = counts[status];
          const label = statusLabel(status);
          return (
            <View
              key={status}
              accessible
              accessibilityLabel={`${label}: ${val}`}
              style={styles.statusCell}
            >
              <View style={styles.statusLeft}>
                <View style={[styles.dot, { backgroundColor: color }]} />
                <Text style={styles.statusLabel} numberOfLines={1}>
                  {label}
                </Text>
              </View>
              <Text style={[styles.statusVal, val > 0 ? styles.statusValActive : null]}>{val}</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: t.colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e7e5f0',
    padding: 16,
    gap: 12,
    shadowColor: '#1e1b4b',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    color: t.colors.navy,
  },
  partialTag: {
    fontFamily: t.fonts.medium,
    fontSize: 11,
    color: t.colors.slate,
    backgroundColor: '#f3f1fa',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  chartHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  rangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#f4f2fb',
    borderRadius: 999,
    padding: 3,
  },
  rangePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  rangePillActive: {
    backgroundColor: t.colors.violet,
  },
  rangeText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    color: t.colors.slate,
  },
  rangeTextActive: {
    color: '#ffffff',
  },
  chartPlaceholder: {
    minHeight: 112,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#faf9fd',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#ece9f5',
    paddingHorizontal: 16,
  },
  mutedSmall: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    color: t.colors.slate,
    textAlign: 'center',
  },
  retryPill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#d8d2ee',
    backgroundColor: '#ffffff',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  retryText: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: t.colors.violet,
  },
  tooltipRow: {
    alignItems: 'center',
    marginBottom: 4,
  },
  tooltipPill: {
    backgroundColor: '#f8f7fc',
    borderWidth: 1,
    borderColor: '#e2ddf2',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  tooltipText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    color: t.colors.navy,
  },
  touchLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
  },
  touchCol: {
    flex: 1,
  },
  axisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
    paddingHorizontal: 4,
  },
  axisLabel: {
    fontFamily: t.fonts.medium,
    fontSize: 10,
    color: t.colors.slate,
  },
  axisLabelActive: {
    color: t.colors.navy,
    fontFamily: t.fonts.bold,
  },
  axisLabelHidden: {
    opacity: 0,
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 16,
    paddingTop: 2,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendText: {
    fontFamily: t.fonts.medium,
    fontSize: 12,
    color: t.colors.slate,
  },
  emptyHint: {
    fontFamily: t.fonts.body,
    fontSize: 11,
    color: t.colors.slate,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    flexShrink: 0,
  },
  occupancyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 20,
  },
  donutWrap: {
    width: 96,
    height: 96,
    alignItems: 'center',
    justifyContent: 'center',
  },
  donutCenter: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  donutPercent: {
    fontFamily: t.fonts.bold,
    fontSize: 20,
    color: t.colors.navy,
  },
  donutSub: {
    fontFamily: t.fonts.medium,
    fontSize: 11,
    color: t.colors.slate,
    marginTop: -2,
  },
  occupancyLegend: {
    flex: 1,
    gap: 10,
  },
  occRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  occValue: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    color: t.colors.navy,
    minWidth: 22,
  },
  occLabel: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    color: t.colors.slate,
  },
  stackedBar: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
    flexDirection: 'row',
    gap: 2,
    backgroundColor: '#f1eff8',
  },
  stackedSeg: {
    height: '100%',
    borderRadius: 999,
  },
  statusGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 10,
    columnGap: 12,
  },
  statusCell: {
    width: '47%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  statusLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexShrink: 1,
  },
  statusLabel: {
    fontFamily: t.fonts.medium,
    fontSize: 12,
    color: t.colors.slate,
    flexShrink: 1,
  },
  statusVal: {
    fontFamily: t.fonts.bold,
    fontSize: 13,
    color: t.colors.slate,
  },
  statusValActive: {
    color: t.colors.navy,
  },
});
