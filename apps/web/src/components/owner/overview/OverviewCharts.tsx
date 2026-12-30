import { BarChart3, Download } from 'lucide-react';
import {
  useId,
  useMemo,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { useElementWidth } from '../../../hooks/use-element-width';
import { downloadCsv } from '../../../lib/audit-csv';
import { axisTicks, share, smoothPath } from '../../../lib/chart';
import type {
  OwnerAnalyticsRange,
  OwnerAnalyticsResponse,
  OwnerDashboardPropertyItem,
} from '../../../lib/owner-dashboard-api';
import { cn } from '../../../lib/utils';
import {
  minRent,
  overviewCsv,
  RANGE_OPTIONS,
  seriesPoints,
  shortNames,
  type SeriesPoint,
} from './overview-data';
import { CardHeading } from './overview-parts';
import { CARD } from './overview-styles';

// Vibrant violet and teal matching the Admin dashboard dual-wave charts.
const VIOLET = '#6D4AFF';
const TEAL = '#10B981';
const VIEWS = VIOLET;
const VISITS = TEAL;
const OCCUPIED = VIOLET;
const OPEN = TEAL;
const HEIGHT = 168;
const TOP = 8;
const BOTTOM = HEIGHT - 22;
const RIGHT = 10;
const GRID = '#E8E6F0';
const INK = '#64748B';
const MAX_BARS = 6;

const count = (value: number) => value.toLocaleString('en-IN');
const beds = (value: number) => `${count(value)} ${value === 1 ? 'bed' : 'beds'}`;

function Panel({
  title,
  legend,
  children,
}: {
  title: string;
  legend?: [string, string][];
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-[#EAE7F2] p-3.5">
      <h3 className="font-sans! text-[13px]! font-semibold! leading-5! text-[#1E1B4B]">{title}</h3>
      <div className="mt-2">{children}</div>
      {legend && (
        <ul className="mt-1.5 flex max-w-full flex-wrap justify-center gap-x-3 gap-y-1 overflow-x-auto px-1 text-[11px] text-[#475569] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {legend.map(([label, color]) => (
            <li key={label} className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ background: color }}
              />
              {label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PanelNote({ children }: { children: ReactNode }) {
  return (
    <div
      className="flex items-center justify-center rounded-lg border border-dashed border-[#DDD8EB] bg-[#FAF9FD] px-4 text-center text-xs text-[#64748B]"
      style={{ height: HEIGHT }}
    >
      {children}
    </div>
  );
}

function Tooltip({
  at,
  width,
  title,
  rows,
  note,
}: {
  at: number;
  width: number;
  title: string;
  rows: [string, string, string][];
  note?: string | null;
}) {
  const size = Math.min(176, Math.max(120, width - 8));
  const left = at + 10 + size <= width ? at + 10 : at - 10 - size;
  return (
    <div
      data-testid="overview-tooltip"
      className="pointer-events-none absolute top-0 z-10 max-w-[calc(100%-8px)] rounded-lg border border-[#DCD8EB] bg-white px-2.5 py-2 text-[11px] leading-[18px] text-[#475569] shadow-md"
      style={{ width: size, left: Math.max(4, Math.min(Math.max(4, width - size - 4), left)) }}
    >
      <p className="font-semibold text-[#1E1B4B]">{title}</p>
      {rows.map(([label, value, color]) => (
        <p key={label} className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: color }} />
          <span className="flex-1">{label}</span>
          <span className="font-semibold tabular-nums text-[#1E1B4B]">{value}</span>
        </p>
      ))}
      {note && <p className="mt-1 border-t border-[#EFECF6] pt-1">{note}</p>}
    </div>
  );
}

function Axis({ ticks, left, width }: { ticks: number[]; left: number; width: number }) {
  const top = ticks.at(-1)!;
  return ticks.map((tick) => {
    const y = BOTTOM - (tick / top) * (BOTTOM - TOP);
    return (
      <g key={tick}>
        <line
          x1={left}
          x2={width - RIGHT}
          y1={y}
          y2={y}
          stroke={GRID}
          strokeDasharray={tick === 0 ? undefined : '3 3'}
        />
        <text x={left - 6} y={y + 3.5} textAnchor="end" fontSize={10} fill={INK}>
          {count(tick)}
        </text>
      </g>
    );
  });
}

/** Active index of a chart that is read by pointer, touch or the arrow keys. */
function useReading(total: number, indexAt: (x: number) => number) {
  const [active, setActive] = useState<number | null>(null);
  const last = total - 1;
  const point = (event: PointerEvent<HTMLDivElement>) => {
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setActive(Math.max(0, Math.min(last, indexAt(x))));
  };
  return {
    active: active === null || last < 0 ? null : Math.min(active, last),
    handlers: {
      tabIndex: 0,
      onPointerMove: point,
      onPointerDown: point,
      onPointerLeave: (event: PointerEvent) => {
        if (event.pointerType === 'mouse') setActive(null);
      },
      onBlur: () => setActive(null),
      onKeyDown: (event: KeyboardEvent) => {
        const next = {
          ArrowLeft: Math.max(0, (active ?? total) - 1),
          ArrowRight: Math.min(last, (active ?? -1) + 1),
          Home: 0,
          End: last,
        }[event.key];
        if (next !== undefined) {
          event.preventDefault();
          setActive(next);
        } else if (event.key === 'Escape') setActive(null);
      },
    },
  };
}

const PLOT =
  'relative rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]';

function ViewsPlot({ points, labelWidth }: { points: SeriesPoint[]; labelWidth: number }) {
  const id = useId();
  const [ref, width] = useElementWidth<HTMLDivElement>(300);
  const ticks = axisTicks(Math.max(...points.flatMap((p) => [p.views, p.visits])));
  const top = ticks.at(-1)!;
  const left = 10 + count(top).length * 6;
  const plot = Math.max(1, width - left - RIGHT);
  const last = points.length - 1;
  const x = (i: number) => (last === 0 ? left + plot / 2 : left + (i * plot) / last);
  const y = (value: number) => BOTTOM - (value / top) * (BOTTOM - TOP);
  const { active, handlers } = useReading(points.length, (at) =>
    Math.round(((at - left) / plot) * last),
  );
  const shown = active === null ? null : points[active]!;
  // As many labels as fit, counted from the newest one.
  const every = Math.max(1, Math.ceil((points.length * labelWidth) / plot));
  const views = points.map((p, i) => ({ x: x(i), y: y(p.views) }));
  const visits = points.map((p, i) => ({ x: x(i), y: y(p.visits) }));

  return (
    <div
      ref={ref}
      role="group"
      aria-label="Listing views and visit requests chart. Use the left and right arrow keys to read each point."
      className={PLOT}
      style={{ height: HEIGHT }}
      {...handlers}
    >
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${width} ${HEIGHT}`}
        className="absolute inset-0 h-full w-full"
      >
        <defs>
          {[VIEWS, VISITS].map((color) => (
            <linearGradient key={color} id={`${id}${color.slice(1)}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity={0.14} />
              <stop offset="1" stopColor={color} stopOpacity={0.01} />
            </linearGradient>
          ))}
        </defs>
        <Axis ticks={ticks} left={left} width={width} />
        {points.map(
          (p, i) =>
            (last - i) % every === 0 && (
              <text
                key={p.key}
                x={x(i)}
                y={HEIGHT - 6}
                textAnchor={
                  i === last && last > 0 ? 'end' : i === 0 && last > 0 ? 'start' : 'middle'
                }
                fontSize={10}
                fill={INK}
              >
                {p.tick}
              </text>
            ),
        )}
        {active !== null && (
          <line x1={x(active)} x2={x(active)} y1={TOP} y2={BOTTOM} stroke="#A9A4C4" />
        )}
        {[
          { line: smoothPath(views), dots: views, color: VIEWS },
          { line: smoothPath(visits), dots: visits, color: VISITS },
        ].map(({ line, dots, color }) => (
          <g key={color}>
            <path
              d={`${line}L${x(last)},${BOTTOM}L${x(0)},${BOTTOM}Z`}
              fill={`url(#${id}${color.slice(1)})`}
            />
            <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" />
            {dots.map(
              (dot, i) =>
                (points.length <= 6 || i === active) && (
                  <circle
                    key={i}
                    cx={dot.x}
                    cy={dot.y}
                    r={i === active ? 4.5 : 3.5}
                    fill={color}
                    stroke="#fff"
                    strokeWidth={1.5}
                  />
                ),
            )}
          </g>
        ))}
      </svg>
      <div aria-live="polite">
        {shown && active !== null && (
          <Tooltip
            at={x(active)}
            width={width}
            title={shown.title}
            rows={[
              ['Listing views', count(shown.views), VIEWS],
              ['Visit requests', count(shown.visits), VISITS],
            ]}
            note={
              // More requests than views only happens for days before views were recorded.
              shown.views > 0 && shown.visits <= shown.views
                ? `${share(shown.visits, shown.views)} view-to-visit rate`
                : null
            }
          />
        )}
      </div>
    </div>
  );
}

function BedsPlot({ properties }: { properties: OwnerDashboardPropertyItem[] }) {
  const [ref, width] = useElementWidth<HTMLDivElement>(300);
  const items = properties.map((prop) => {
    const total = Math.max(0, prop.total_beds);
    const open = Math.min(total, Math.max(0, prop.available_beds));
    return { id: prop.id, name: prop.name, open, occupied: total - open, rent: minRent(prop) };
  });
  const ticks = axisTicks(Math.max(...items.flatMap((item) => [item.open, item.occupied])));
  const top = ticks.at(-1)!;
  const left = 10 + count(top).length * 6;
  const slot = Math.max(1, width - left - RIGHT) / items.length;
  const bar = Math.min(20, slot * 0.3);
  const labels = shortNames(
    items.map((item) => item.name),
    Math.max(3, Math.floor(slot / 6)),
  );
  const { active, handlers } = useReading(items.length, (at) => Math.floor((at - left) / slot));
  const shown = active === null ? null : items[active]!;
  const barPath = (x: number, value: number) => {
    const height = (value / top) * (BOTTOM - TOP);
    const r = Math.min(4, bar / 2, height);
    return `M${x},${BOTTOM}v${r - height}q0,${-r} ${r},${-r}h${bar - 2 * r}q${r},0 ${r},${r}v${height - r}Z`;
  };

  return (
    <div
      ref={ref}
      role="group"
      aria-label="Occupied and open beds by property chart. Use the left and right arrow keys to read each property."
      className={PLOT}
      style={{ height: HEIGHT }}
      {...handlers}
    >
      <svg
        aria-hidden="true"
        viewBox={`0 0 ${width} ${HEIGHT}`}
        className="absolute inset-0 h-full w-full"
      >
        <Axis ticks={ticks} left={left} width={width} />
        {items.map((item, i) => {
          const middle = left + slot * (i + 0.5);
          return (
            <g key={item.id}>
              {i === active && (
                <rect
                  x={middle - slot / 2 + 2}
                  y={TOP}
                  width={slot - 4}
                  height={BOTTOM - TOP}
                  rx={6}
                  fill="#F1F1F8"
                />
              )}
              {item.occupied > 0 && (
                <path d={barPath(middle - bar - 1, item.occupied)} fill={OCCUPIED} />
              )}
              {item.open > 0 && <path d={barPath(middle + 1, item.open)} fill={OPEN} />}
              <text x={middle} y={HEIGHT - 6} textAnchor="middle" fontSize={10} fill={INK}>
                {labels[i]}
              </text>
            </g>
          );
        })}
      </svg>
      <div aria-live="polite">
        {shown && active !== null && (
          <Tooltip
            at={left + slot * (active + 0.5)}
            width={width}
            title={shown.name}
            rows={[
              ['Occupied', beds(shown.occupied), OCCUPIED],
              ['Open', beds(shown.open), OPEN],
            ]}
            note={shown.rent === null ? null : `From ₹${count(shown.rent)}/mo`}
          />
        )}
      </div>
    </div>
  );
}

function OccupancyDonut({ total, open }: { total: number; open: number }) {
  const [hover, setHover] = useState<'Occupied' | 'Available' | null>(null);
  const occupied = total - open;
  const radius = 38;
  const round = 2 * Math.PI * radius;
  // A thin gap separates the parts, but only when there are two.
  const gap = occupied > 0 && open > 0 ? 2 : 0;
  const slices = [
    { label: 'Occupied' as const, value: occupied, color: OCCUPIED, from: 0 },
    { label: 'Available' as const, value: open, color: OPEN, from: occupied },
  ];
  const centre = slices.find((slice) => slice.label === hover) ?? slices[0]!;
  // Rounded once, so that the two shares always add up to 100%.
  const occupiedShare = total === 0 ? 0 : Math.round((occupied / total) * 100);
  const percent = (label: string) => (label === 'Occupied' ? occupiedShare : 100 - occupiedShare);

  return (
    <div
      className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2"
      style={{ minHeight: HEIGHT }}
    >
      <div className="relative h-32 w-32 shrink-0">
        <svg
          role="img"
          aria-label={
            total === 0
              ? 'No beds added yet'
              : `${percent('Occupied')}% occupied, ${percent('Available')}% available`
          }
          viewBox="0 0 100 100"
          className="h-full w-full -rotate-90"
        >
          <circle cx="50" cy="50" r={radius} fill="none" stroke="#ECEBF3" strokeWidth="13" />
          {total > 0 &&
            slices.map(
              ({ label, value, color, from }) =>
                value > 0 && (
                  <circle
                    key={label}
                    cx="50"
                    cy="50"
                    r={radius}
                    fill="none"
                    stroke={color}
                    strokeWidth={hover === label ? 16 : 13}
                    strokeDasharray={`${Math.max(0.5, (value / total) * round - gap)} ${round}`}
                    strokeDashoffset={-(from / total) * round}
                    onPointerEnter={() => setHover(label)}
                    onPointerLeave={() => setHover(null)}
                    className="transition-[stroke-width] duration-200"
                  />
                ),
            )}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-heading text-xl font-bold leading-none text-[#1E1B4B]">
            {total === 0 ? '0' : `${percent(centre.label)}%`}
          </span>
          <span className="mt-1 text-[10px] font-medium text-[#64748B]">
            {total === 0 ? 'beds' : centre.label}
          </span>
        </div>
      </div>
      {total === 0 ? (
        <p className="text-xs text-[#64748B]">Add rooms to track occupancy</p>
      ) : (
        <ul className="space-y-3 text-xs">
          {slices.map(({ label, value, color }) => (
            <li
              key={label}
              onPointerEnter={() => setHover(label)}
              onPointerLeave={() => setHover(null)}
              className="flex items-start gap-2"
            >
              <span
                aria-hidden="true"
                className="mt-1 h-2 w-2 shrink-0 rounded-full"
                style={{ background: color }}
              />
              <span>
                <span className="block font-semibold text-[#1E1B4B]">
                  {percent(label)}% {label}
                </span>
                <span className="block text-[#64748B]">{beds(value)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export interface OverviewChartsProps {
  properties: OwnerDashboardPropertyItem[];
  /** Loads every listing for the export, when the page holds only some of them. */
  loadAllProperties: () => Promise<OwnerDashboardPropertyItem[]>;
  range: OwnerAnalyticsRange;
  onRangeChange: (range: OwnerAnalyticsRange) => void;
  analytics: OwnerAnalyticsResponse | undefined;
  analyticsFailed: boolean;
  onRetry: () => void;
  totalBeds: number;
  openBeds: number;
}

export function OverviewCharts({
  properties,
  loadAllProperties,
  range,
  onRangeChange,
  analytics,
  analyticsFailed,
  onRetry,
  totalBeds,
  openBeds,
}: OverviewChartsProps) {
  const [exporting, setExporting] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const points = useMemo(() => (analytics ? seriesPoints(analytics) : []), [analytics]);
  // While another range loads, the previous one stays visible but cannot be exported as the new one.
  const current = analytics?.range === range ? analytics : undefined;
  const withBeds = properties.filter((prop) => prop.total_beds > 0);
  const bars = [...withBeds].sort((a, b) => b.total_beds - a.total_beds).slice(0, MAX_BARS);

  const exportCsv = async () => {
    if (!current) return;
    setExporting(true);
    setExportFailed(false);
    try {
      downloadCsv(
        `dormiostay-owner-overview-${range}-${current.period_end}.csv`,
        overviewCsv(await loadAllProperties(), current),
      );
    } catch {
      setExportFailed(true);
    } finally {
      setExporting(false);
    }
  };

  return (
    <section
      id="performance-analytics"
      aria-labelledby="overview-analytics-heading"
      className={CARD}
    >
      <CardHeading
        id="overview-analytics-heading"
        icon={BarChart3}
        tone="indigo"
        title="Performance & Analytics"
        action={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <div
              role="group"
              aria-label="Chart timeframe"
              className="inline-flex rounded-xl border border-[#E3DFEF] bg-[#F7F6FC] p-0.5"
            >
              {RANGE_OPTIONS.map(({ key, name }) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={range === key}
                  aria-label={name}
                  title={name}
                  onClick={() => onRangeChange(key)}
                  className={cn(
                    'min-h-[38px] rounded-[10px] px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] sm:min-h-8 pointer-coarse:min-h-11',
                    range === key
                      ? 'bg-white text-[#231E5C] shadow-xs'
                      : 'text-[#64748B] hover:text-[#231E5C]',
                  )}
                >
                  {key}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={!current || exporting}
              onClick={() => void exportCsv()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCD8EB] bg-white px-3 text-xs font-semibold text-[#231E5C] transition-colors hover:border-[#C4B5FD] hover:bg-[#FAF9FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-9 pointer-coarse:min-h-11"
            >
              <Download aria-hidden="true" className="h-3.5 w-3.5 text-[#5B3FF6]" />
              {exporting ? 'Exporting…' : 'Export CSV'}
            </button>
          </div>
        }
      />
      {exportFailed && (
        <p role="alert" className="mt-2 text-xs font-medium text-error-text">
          Couldn’t load every listing for the export. Please try again.
        </p>
      )}

      <div className="mt-3.5 grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:[&>:first-child]:col-span-2 lg:grid-cols-3 lg:[&>:first-child]:col-span-1">
        <Panel
          title="Listing Views & Visits"
          legend={[
            [`Listing views${current ? ` · ${count(current.views_total)}` : ''}`, VIEWS],
            [`Visit requests${current ? ` · ${count(current.visits_total)}` : ''}`, VISITS],
          ]}
        >
          {analyticsFailed ? (
            <PanelNote>
              <span role="alert">
                Couldn’t load views and visits.{' '}
                <button
                  type="button"
                  onClick={onRetry}
                  className="min-h-8 font-semibold text-[#5B3FF6] underline"
                >
                  Try again
                </button>
              </span>
            </PanelNote>
          ) : !analytics ? (
            <PanelNote>Loading views and visits…</PanelNote>
          ) : analytics.views_total + analytics.visits_total === 0 ? (
            <PanelNote>No listing views or visit requests in this range yet</PanelNote>
          ) : (
            <div className={cn('transition-opacity', !current && 'opacity-50')}>
              <ViewsPlot points={points} labelWidth={analytics.bucket === 'month' ? 34 : 46} />
            </div>
          )}
        </Panel>

        <Panel
          title="Property & Room Snapshot"
          legend={[
            [
              withBeds.length > bars.length
                ? `Occupied (largest ${bars.length} of ${withBeds.length})`
                : 'Occupied beds',
              OCCUPIED,
            ],
            ['Open beds', OPEN],
          ]}
        >
          {bars.length === 0 ? (
            <PanelNote>Add rooms to a property to compare beds</PanelNote>
          ) : (
            <BedsPlot properties={bars} />
          )}
        </Panel>

        <Panel title="Bed Occupancy & Utilization">
          <OccupancyDonut total={totalBeds} open={openBeds} />
        </Panel>
      </div>
    </section>
  );
}
