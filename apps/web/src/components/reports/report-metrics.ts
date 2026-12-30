import type { OwnReport, ReportStatus } from '../../lib/reports-api';

export type ReportFilter = 'all' | 'under_review' | 'resolved' | 'archived';

export function isUnderReviewStatus(status: ReportStatus): boolean {
  return status === 'pending' || status === 'under_investigation' || status === 'action_required';
}

export function matchesReportFilter(report: OwnReport, filter: ReportFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'under_review':
      return isUnderReviewStatus(report.status);
    case 'resolved':
      return report.status === 'resolved';
    case 'archived':
      return report.status === 'dismissed';
  }
}

export function matchesReportQuery(report: OwnReport, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const haystacks = [
    report.id,
    report.target_label,
    report.property_name ?? '',
    report.reason.replace(/_/g, ' '),
    report.created_at,
  ];
  return haystacks.some((field) => field.toLowerCase().includes(q));
}

export function formatShortCaseRef(id: string): string {
  const clean = id
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(-8)
    .toUpperCase();
  return clean ? `#${clean}` : '—';
}

export function reportCategoryLabel(targetType: OwnReport['target_type']): string {
  if (targetType === 'review') return 'Review';
  return targetType === 'user' ? 'Guest conduct' : 'Listing detail';
}

export function formatReportDateOnly(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

export interface ReportSummaryMetrics {
  total: number;
  underReview: number;
  resolved: number;
  archived: number;
  avgTurnaroundLabel: string;
  closedWithDurationCount: number;
  statusBars: [number, number, number, number];
  sparklineHeights: number[];
}

export function computeReportMetrics(
  items: OwnReport[],
  serverTotal: number,
): ReportSummaryMetrics {
  let underReview = 0;
  let resolved = 0;
  let archived = 0;
  let pending = 0;
  let investigating = 0;
  let durationSumMs = 0;
  let durationCount = 0;

  const dayCounts = new Map<string, number>();

  for (const report of items) {
    if (report.status === 'pending') pending += 1;
    if (report.status === 'under_investigation' || report.status === 'action_required') {
      investigating += 1;
    }
    if (isUnderReviewStatus(report.status)) underReview += 1;
    if (report.status === 'resolved') resolved += 1;
    if (report.status === 'dismissed') archived += 1;

    if (report.status === 'resolved' || report.status === 'dismissed') {
      const start = Date.parse(report.created_at);
      const end = Date.parse(report.updated_at);
      if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start) {
        durationSumMs += end - start;
        durationCount += 1;
      }
    }

    const dayKey = report.created_at.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) {
      dayCounts.set(dayKey, (dayCounts.get(dayKey) ?? 0) + 1);
    }
  }

  let avgTurnaroundLabel = '—';
  if (durationCount > 0) {
    const avgHours = durationSumMs / durationCount / 3_600_000;
    if (avgHours < 1) {
      avgTurnaroundLabel = '<1h';
    } else if (avgHours < 48) {
      avgTurnaroundLabel = `~${Math.round(avgHours)}h`;
    } else {
      avgTurnaroundLabel = `~${Math.round(avgHours / 24)}d`;
    }
  }

  const sortedDays = [...dayCounts.entries()].sort(([a], [b]) => a.localeCompare(b));
  // Cumulative sparkline so multiple reports on distinct days always show growth, never a flat line.
  let running = 0;
  const cumulative = sortedDays.slice(-6).map(([, count]) => {
    running += count;
    return running;
  });
  const sparklineHeights =
    cumulative.length >= 2 ? [0, ...cumulative] : items.length > 0 ? [0, items.length] : [0, 0];

  return {
    total: Math.max(serverTotal, items.length),
    underReview,
    resolved,
    archived,
    avgTurnaroundLabel,
    closedWithDurationCount: durationCount,
    statusBars: [pending, investigating, archived, resolved],
    sparklineHeights,
  };
}

export type ReportChartRange = '30d' | '90d' | 'all';

export interface ReportTimelinePoint {
  dateKey: string;
  label: string;
  submitted: number;
  resolved: number;
  cumulativeSubmitted: number;
  cumulativeResolved: number;
}

const shortDayFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Kolkata',
});

export function buildReportTimeline(
  items: OwnReport[],
  range: ReportChartRange,
  nowMs: number,
): ReportTimelinePoint[] {
  const cutoffMs =
    range === '30d'
      ? nowMs - 30 * 86_400_000
      : range === '90d'
        ? nowMs - 90 * 86_400_000
        : -Infinity;

  const filtered = items.filter((r) => {
    const t = Date.parse(r.created_at);
    return !Number.isNaN(t) && t >= cutoffMs;
  });

  if (filtered.length === 0) return [];

  const buckets = new Map<string, { submitted: number; resolved: number }>();
  for (const r of filtered) {
    const createdKey = r.created_at.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(createdKey)) {
      const b = buckets.get(createdKey) ?? { submitted: 0, resolved: 0 };
      b.submitted += 1;
      buckets.set(createdKey, b);
    }
    if (r.status === 'resolved' || r.status === 'dismissed') {
      const updatedKey = r.updated_at.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(updatedKey)) {
        const b = buckets.get(updatedKey) ?? { submitted: 0, resolved: 0 };
        b.resolved += 1;
        buckets.set(updatedKey, b);
      }
    }
  }

  const keys = [...buckets.keys()].sort((a, b) => a.localeCompare(b));
  let cumSub = 0;
  let cumRes = 0;
  const points: ReportTimelinePoint[] = keys.map((key) => {
    const entry = buckets.get(key)!;
    cumSub += entry.submitted;
    cumRes += entry.resolved;
    const ms = Date.parse(`${key}T00:00:00Z`);
    return {
      dateKey: key,
      label: Number.isNaN(ms) ? key : shortDayFmt.format(new Date(ms)),
      submitted: entry.submitted,
      resolved: entry.resolved,
      cumulativeSubmitted: cumSub,
      cumulativeResolved: cumRes,
    };
  });

  // Ensure smooth curves have at least a baseline start point when only 1 date exists
  if (points.length === 1) {
    const first = points[0]!;
    return [
      {
        dateKey: 'start',
        label: 'Start',
        submitted: 0,
        resolved: 0,
        cumulativeSubmitted: 0,
        cumulativeResolved: 0,
      },
      first,
    ];
  }
  return points;
}

export function buildCategoryCounts(items: OwnReport[]): {
  user: number;
  listing: number;
  review: number;
} {
  let user = 0;
  let review = 0;
  let listing = 0;
  for (const r of items) {
    if (r.target_type === 'user') user += 1;
    else if (r.target_type === 'review') review += 1;
    else listing += 1;
  }
  return { user, listing, review };
}
