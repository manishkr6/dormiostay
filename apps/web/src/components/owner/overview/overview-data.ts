import { csvCell } from '../../../lib/audit-csv';
import type {
  OwnerAnalyticsRange,
  OwnerAnalyticsResponse,
  OwnerDashboardPropertyItem,
} from '../../../lib/owner-dashboard-api';

export const RANGE_OPTIONS: { key: OwnerAnalyticsRange; name: string }[] = [
  { key: '30d', name: 'Last 30 days' },
  { key: '90d', name: 'Last 90 days' },
  { key: '6m', name: 'Last 6 months' },
];

export interface SeriesPoint {
  key: string;
  /** Short axis label. */
  tick: string;
  /** Exact period, for the tooltip. */
  title: string;
  views: number;
  visits: number;
}

const DAYS_PER_POINT = 6;

// The API sends calendar days, so they are formatted without any time-zone shift.
const format = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...options }).format(
    new Date(`${day}T00:00:00Z`),
  );
const dayLabel = (day: string) => format(day, { day: 'numeric', month: 'short' });

/** One point per day or month; 90 days are summed into 15 equal points so the line stays legible. */
export function seriesPoints(data: OwnerAnalyticsResponse): SeriesPoint[] {
  const { views_series: series } = data;
  if (data.bucket === 'month')
    return series.map((bucket, i) => ({
      key: bucket.period_start,
      tick: format(bucket.period_start, { month: 'short' }),
      title: `${format(bucket.period_start, { month: 'long', year: 'numeric' })}${
        i === series.length - 1 ? ' so far' : ''
      }`,
      views: bucket.views,
      visits: bucket.visits,
    }));
  const size = series.length > 31 ? DAYS_PER_POINT : 1;
  const points: SeriesPoint[] = [];
  for (let i = 0; i < series.length; i += size) {
    const group = series.slice(i, i + size);
    const first = group[0]!.period_start;
    const last = group.at(-1)!.period_start;
    points.push({
      key: first,
      tick: dayLabel(last),
      title: first === last ? dayLabel(first) : `${dayLabel(first)} – ${dayLabel(last)}`,
      views: group.reduce((sum, bucket) => sum + bucket.views, 0),
      visits: group.reduce((sum, bucket) => sum + bucket.visits, 0),
    });
  }
  return points;
}

/**
 * Percentage change of the last 30 days against the 30 days before, from the 90-day series.
 * Null when there is nothing earlier to compare with.
 */
export function monthlyChange(
  data: OwnerAnalyticsResponse | undefined,
  field: 'views' | 'visits',
): number | null {
  if (!data || data.bucket !== 'day' || data.views_series.length < 60) return null;
  const sum = (from: number, to?: number) =>
    data.views_series.slice(from, to).reduce((total, day) => total + day[field], 0);
  const before = sum(-60, -30);
  return before > 0 ? Math.round(((sum(-30) - before) / before) * 100) : null;
}

/** Labels of at most `max` characters: the first word if it fits, otherwise the initials. */
export function shortNames(names: string[], max: number): string[] {
  const initials = (name: string) => {
    const words = name.split(/[\s-]+/).filter((word) => /^[\p{L}\p{N}]/u.test(word));
    return words.length > 1
      ? words
          .slice(0, 4)
          .map((word) => word[0]!.toUpperCase())
          .join('')
      : name.slice(0, Math.min(4, max));
  };
  const first = names.map((name) => {
    const word = name.trim().split(/\s+/)[0] ?? '';
    return word && word.length <= max ? word : initials(name);
  });
  const unique = (labels: string[]) => new Set(labels).size === labels.length;
  if (unique(first)) return first;
  const letters = names.map(initials);
  // Listings that still look alike are told apart by their position in the chart.
  return unique(letters) ? letters : letters.map((label, i) => `${label.slice(0, 3)} ${i + 1}`);
}

export function minRent(prop: OwnerDashboardPropertyItem): number | null {
  const rents = (prop.rooms ?? []).filter((r) => r.is_active).map((r) => r.monthly_rent);
  return rents.length === 0 ? null : Math.min(...rents);
}

/** One row per listing. Students' names and contact details stay out of the file. */
export function overviewCsv(
  properties: OwnerDashboardPropertyItem[],
  analytics: OwnerAnalyticsResponse,
): string {
  const byId = new Map(analytics.properties.map((item) => [item.property_id, item]));
  const period = `${analytics.period_start} to ${analytics.period_end}`;
  const rows: (string | number)[][] = [
    [
      'Property',
      'Status',
      'Locality',
      'Period',
      'Listing views',
      'Visit requests',
      'Pending visits now',
      'Open beds',
      'Total beds',
      'Rent from (INR/month)',
    ],
    ...properties.map((prop) => [
      prop.name,
      prop.status,
      prop.public_address_text ?? '',
      period,
      byId.get(prop.id)?.view_count ?? 0,
      byId.get(prop.id)?.visit_count ?? 0,
      prop.pending_visit_count,
      prop.available_beds,
      prop.total_beds,
      minRent(prop) ?? '',
    ]),
  ];
  return `\ufeff${rows.map((row) => row.map((cell) => csvCell(String(cell))).join(',')).join('\r\n')}\r\n`;
}
