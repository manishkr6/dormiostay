import { GraduationCap, MapPin, SlidersHorizontal, Tags } from 'lucide-react';
import { HUES } from '../../lib/console-colors';
import { columns, line, ring, stackedBar, type Mark } from './kpi-graphs';
import { KpiCard, KpiGrid } from './KpiCard';
import { LEVEL, LEVELS, type MasterItem, type MasterTab } from './master-data';

const activeNote = (items: MasterItem[]) => {
  const active = items.filter((item) => item.is_active).length;
  return `${active} active · ${items.length - active} inactive`;
};

/** How many institutions each location has: the largest three, and the rest together. */
function byLocation(items: MasterItem[], nameOf: (id: string) => string): Mark[] {
  const counts = new Map<string, number>();
  for (const { location_id: id = '' } of items) counts.set(id, (counts.get(id) ?? 0) + 1);
  const groups = [...counts].sort((a, b) => b[1] - a[1]);
  const rest = groups.slice(3).reduce((sum, [, count]) => sum + count, 0);
  const whole = items.length;
  const dots = ['bg-blue-600', 'bg-blue-500', 'bg-sky-500'];
  return [
    ...groups
      .slice(0, 3)
      .map(([id, count], i) => ({ label: nameOf(id), count, whole, dot: dots[i]! })),
    ...(rest > 0 ? [{ label: 'Other locations', count: rest, whole, dot: 'bg-slate-400' }] : []),
  ];
}

const MONTH = new Intl.DateTimeFormat('en-IN', {
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});
/** How many were added in each of the last six months in IST. */
function addedByMonth(items: MasterItem[], now: number): Mark[] {
  const [year, month] = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    timeZone: 'Asia/Kolkata',
  })
    .format(now)
    .split('-')
    .map(Number) as [number, number];
  return [5, 4, 3, 2, 1, 0].map((back) => {
    // The middle of the month is in that month in every time zone.
    const label = MONTH.format(Date.UTC(year, month - 1 - back, 15));
    return {
      label: `Added in ${label}`,
      count: items.filter((item) => MONTH.format(new Date(item.created_at)) === label).length,
      whole: items.length,
      dot: 'bg-[var(--chart-owner)]',
    };
  });
}

export function MasterDataKpis({
  lists,
  busy,
  tab,
  now,
  locationName,
  onSelect,
}: {
  /** A list is undefined while it is not known. */
  lists: Record<MasterTab, MasterItem[] | undefined>;
  busy: boolean;
  tab: MasterTab;
  now: number;
  locationName: (id: string) => string;
  onSelect: (tab: MasterTab) => void;
}) {
  const { locations, institutions, amenities, categories } = lists;
  const card = (key: MasterTab) => ({
    value: lists[key]?.length,
    pressed: tab === key,
    lifted: tab === key,
    ringed: false,
    onSelect: () => onSelect(key),
  });
  const levels = LEVELS.map((type) => ({
    label: LEVEL[type].label,
    count: locations?.filter((item) => item.type === type).length ?? 0,
    whole: locations?.length ?? 0,
    dot: HUES[LEVEL[type].hue].dot,
  }));
  const used = levels.filter((level) => level.count > 0).length;
  const placed = new Set(institutions?.map((item) => item.location_id)).size;
  const active = categories?.filter((item) => item.is_active).length ?? 0;
  const whole = categories?.length ?? 0;
  return (
    <KpiGrid label="Master data summary" busy={busy}>
      <KpiCard
        {...card('locations')}
        hue="emerald"
        icon={MapPin}
        label="Locations"
        action="Show locations"
        note={`${locations?.filter((item) => item.is_active).length ?? 0} active · ${used} ${used === 1 ? 'level' : 'levels'}`}
        graph={locations && stackedBar(levels, 'No locations')}
      />
      <KpiCard
        {...card('institutions')}
        hue="blue"
        icon={GraduationCap}
        label="Institutions"
        action="Show institutions"
        note={`${institutions?.filter((item) => item.is_active).length ?? 0} active · ${placed} ${placed === 1 ? 'location' : 'locations'}`}
        graph={
          institutions &&
          locations &&
          columns(
            institutions.length > 0
              ? byLocation(institutions, locationName)
              : [{ label: 'No institutions', count: 0, whole: 0, dot: 'bg-slate-400' }],
          )
        }
      />
      <KpiCard
        {...card('amenities')}
        hue="amber"
        icon={SlidersHorizontal}
        label="Amenities"
        action="Show amenities"
        note={activeNote(amenities ?? [])}
        graph={amenities && line(addedByMonth(amenities, now), 5)}
      />
      <KpiCard
        {...card('categories')}
        hue="violet"
        icon={Tags}
        label="Property Categories"
        action="Show property categories"
        note={activeNote(categories ?? [])}
        graph={
          categories &&
          ring(
            [
              { label: 'Active', count: active, whole, dot: 'bg-violet-600' },
              { label: 'Inactive', count: whole - active, whole, dot: 'bg-[#cbbcf5]' },
            ],
            'violet',
          )
        }
      />
    </KpiGrid>
  );
}
