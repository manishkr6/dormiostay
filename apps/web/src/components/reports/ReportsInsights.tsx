import { useId, useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { smoothPath } from '../../lib/chart';
import type { OwnReport } from '../../lib/reports-api';
import { cn } from '../../lib/utils';
import {
  buildCategoryCounts,
  buildReportTimeline,
  type ReportChartRange,
  type ReportFilter,
  type ReportSummaryMetrics,
} from './report-metrics';

const RANGES: { id: ReportChartRange; label: string }[] = [
  { id: '30d', label: '30d' },
  { id: '90d', label: '90d' },
  { id: 'all', label: 'All' },
];

export function ReportsInsights({
  items,
  metrics,
  activeFilter,
  onSelectFilter,
  nowMs,
}: {
  items: OwnReport[];
  metrics: ReportSummaryMetrics;
  activeFilter: ReportFilter;
  onSelectFilter: (filter: ReportFilter) => void;
  nowMs: number;
}) {
  const gradId = useId();
  const [range, setRange] = useState<ReportChartRange>('all');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hoveredSlice, setHoveredSlice] = useState<ReportFilter | null>(null);

  const points = useMemo(() => buildReportTimeline(items, range, nowMs), [items, range, nowMs]);
  const categories = useMemo(() => buildCategoryCounts(items), [items]);

  const W = 420;
  const H = 154;
  const L = 32;
  const R = 14;
  const T = 14;
  const B = 128;

  const maxY = Math.max(
    1,
    ...points.map((p) => Math.max(p.cumulativeSubmitted, p.cumulativeResolved)),
  );
  const plotW = W - L - R;
  const plotH = B - T;

  const xAt = (idx: number) =>
    points.length > 1 ? L + (idx / (points.length - 1)) * plotW : L + plotW / 2;
  const yAt = (val: number) => B - (val / maxY) * plotH;

  const subPts = points.map((p, i) => ({ x: xAt(i), y: yAt(p.cumulativeSubmitted) }));
  const resPts = points.map((p, i) => ({ x: xAt(i), y: yAt(p.cumulativeResolved) }));
  const subPath = smoothPath(subPts);
  const resPath = smoothPath(resPts);

  const areaFrom = (line: string, pts: { x: number; y: number }[]) =>
    pts.length > 0
      ? `${line} L${pts[pts.length - 1]!.x.toFixed(1)},${B} L${pts[0]!.x.toFixed(1)},${B} Z`
      : '';

  const totalSlice = Math.max(1, metrics.underReview + metrics.resolved + metrics.archived);
  const donutSegments: {
    id: ReportFilter;
    label: string;
    count: number;
    color: string;
    pillClass: string;
  }[] = [
    {
      id: 'under_review',
      label: 'Under review',
      count: metrics.underReview,
      color: '#F59E0B',
      pillClass: 'bg-[#FEF3C7] text-[#92400E]',
    },
    {
      id: 'resolved',
      label: 'Resolved',
      count: metrics.resolved,
      color: '#10B981',
      pillClass: 'bg-[#DCFCE7] text-[#047857]',
    },
    {
      id: 'archived',
      label: 'Archived',
      count: metrics.archived,
      color: '#94A3B8',
      pillClass: 'bg-[#F1F5F9] text-[#475569]',
    },
  ];

  const donutRadius = 38;
  const donutCirc = 2 * Math.PI * donutRadius;
  const hoveredSeg = hoveredSlice
    ? (donutSegments.find((s) => s.id === hoveredSlice) ?? null)
    : null;
  const activePoint = hoveredIdx !== null ? (points[hoveredIdx] ?? null) : null;

  const catTotal = Math.max(1, categories.user + categories.listing + categories.review);

  return (
    <section
      aria-label="Reports analytics"
      className="rounded-2xl border border-[#E3DFEF] bg-white p-4 shadow-[0_1px_3px_rgba(35,30,92,0.05),0_14px_34px_-18px_rgba(35,30,92,0.14)] sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#5B3FF6] to-[#7C3AED] text-white shadow-sm">
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-heading text-base! font-semibold! leading-5! text-[#231E5C]">
              Reports overview
            </h2>
            <p className="text-xs text-[#64748B]">
              Cumulative case activity and status breakdown (IST).
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Chart time range"
          className="inline-flex shrink-0 items-center rounded-xl border border-[#E3DFEF] bg-[#FAF9FE] p-1"
        >
          {RANGES.map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={range === opt.id}
              onClick={() => {
                setRange(opt.id);
                setHoveredIdx(null);
              }}
              className={cn(
                'min-h-[30px] rounded-lg px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                range === opt.id
                  ? 'bg-gradient-to-r from-[#5B3FF6] to-[#7C3AED] text-white shadow-sm'
                  : 'text-[#64748B] hover:text-[#231E5C]',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        {/* Left: Cumulative Area Wave Chart */}
        <div className="relative min-w-0 rounded-xl border border-[#ECE9F6] bg-[#FAF9FD]/60 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-sans! text-xs! font-semibold! text-[#231E5C]">
              Cumulative submitted vs. resolved
            </h3>
            <div className="flex items-center gap-3 text-[11px] font-medium text-[#475569]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#6D4AFF]" aria-hidden="true" />
                Submitted
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-hidden="true" />
                Resolved
              </span>
            </div>
          </div>

          {points.length === 0 ? (
            <div className="mt-3 flex h-[154px] items-center justify-center rounded-lg border border-dashed border-[#DDD8EB] bg-white px-4 text-center text-xs text-[#64748B]">
              No report activity in this time range.
            </div>
          ) : (
            <div className="relative mt-2">
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="h-auto w-full overflow-visible sm:h-[154px]"
                role="img"
                aria-label="Cumulative submitted and resolved reports over time"
                onPointerLeave={() => setHoveredIdx(null)}
              >
                <defs>
                  <linearGradient id={`${gradId}-sub`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#6D4AFF" stopOpacity="0.24" />
                    <stop offset="100%" stopColor="#6D4AFF" stopOpacity="0.01" />
                  </linearGradient>
                  <linearGradient id={`${gradId}-res`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10B981" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="#10B981" stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {[0, Math.ceil(maxY / 2), maxY]
                  .filter((v, i, arr) => arr.indexOf(v) === i)
                  .map((tick) => {
                    const y = yAt(tick);
                    return (
                      <g key={tick}>
                        <line
                          x1={L}
                          x2={W - R}
                          y1={y}
                          y2={y}
                          stroke="#E5E1F2"
                          strokeDasharray={tick === 0 ? undefined : '3 3'}
                        />
                        <text x={L - 8} y={y + 3.5} textAnchor="end" fontSize="10" fill="#64748B">
                          {tick}
                        </text>
                      </g>
                    );
                  })}

                <path d={areaFrom(subPath, subPts)} fill={`url(#${gradId}-sub)`} />
                <path d={areaFrom(resPath, resPts)} fill={`url(#${gradId}-res)`} />
                <path
                  d={subPath}
                  fill="none"
                  stroke="#6D4AFF"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <path
                  d={resPath}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />

                {hoveredIdx !== null && subPts[hoveredIdx] ? (
                  <line
                    x1={subPts[hoveredIdx]!.x}
                    x2={subPts[hoveredIdx]!.x}
                    y1={T}
                    y2={B}
                    stroke="#C4B5FD"
                    strokeDasharray="3 3"
                  />
                ) : null}

                {points.map((pt, idx) => {
                  const s = subPts[idx]!;
                  const r = resPts[idx]!;
                  const active = hoveredIdx === idx;
                  return (
                    <g key={pt.dateKey}>
                      <circle
                        cx={s.x}
                        cy={s.y}
                        r={active ? 4.8 : 3.2}
                        fill="#6D4AFF"
                        stroke="#fff"
                        strokeWidth="1.5"
                      />
                      <circle
                        cx={r.x}
                        cy={r.y}
                        r={active ? 4.8 : 3.2}
                        fill="#10B981"
                        stroke="#fff"
                        strokeWidth="1.5"
                      />
                      <text x={s.x} y={H - 8} textAnchor="middle" fontSize="10" fill="#64748B">
                        {pt.label}
                      </text>
                      <rect
                        x={s.x - Math.max(18, plotW / Math.max(2, points.length) / 2)}
                        y={0}
                        width={Math.max(36, plotW / Math.max(2, points.length))}
                        height={H}
                        fill="transparent"
                        tabIndex={0}
                        aria-label={`${pt.label}: ${pt.cumulativeSubmitted} submitted, ${pt.cumulativeResolved} resolved`}
                        onPointerEnter={() => setHoveredIdx(idx)}
                        onFocus={() => setHoveredIdx(idx)}
                        onBlur={() => setHoveredIdx(null)}
                      />
                    </g>
                  );
                })}
              </svg>

              {activePoint ? (
                <div
                  role="status"
                  className="pointer-events-none absolute right-2 top-0 rounded-xl border border-[#DDD6FE] bg-white px-2.5 py-2 text-[11px] leading-4 shadow-md"
                >
                  <p className="font-semibold text-[#231E5C]">{activePoint.label}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[#475569]">
                    <span className="h-2 w-2 rounded-full bg-[#6D4AFF]" aria-hidden="true" />
                    Submitted:{' '}
                    <strong className="tabular-nums text-[#231E5C]">
                      {activePoint.cumulativeSubmitted}
                    </strong>
                  </p>
                  <p className="flex items-center gap-1.5 text-[#475569]">
                    <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-hidden="true" />
                    Resolved:{' '}
                    <strong className="tabular-nums text-[#231E5C]">
                      {activePoint.cumulativeResolved}
                    </strong>
                  </p>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Right: Interactive Status Donut + Category Bars */}
        <div className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-[#ECE9F6] bg-[#FAF9FD]/60 p-3.5">
          <h3 className="font-sans! text-xs! font-semibold! text-[#231E5C]">
            Status &amp; category split
          </h3>

          <div className="flex flex-col items-center gap-3 sm:flex-row">
            <div className="relative h-24 w-24 shrink-0">
              <svg viewBox="0 0 100 100" className="h-24 w-24 -rotate-90" aria-hidden="true">
                <circle
                  cx="50"
                  cy="50"
                  r={donutRadius}
                  fill="none"
                  stroke="#EAE7F2"
                  strokeWidth="12"
                />
                {metrics.underReview + metrics.resolved + metrics.archived > 0
                  ? (() => {
                      let offset = 0;
                      return donutSegments.map((seg) => {
                        const segLen = (seg.count / totalSlice) * donutCirc;
                        const currentOffset = offset;
                        offset += segLen;
                        if (seg.count === 0) return null;
                        const highlighted = hoveredSlice === seg.id || activeFilter === seg.id;
                        return (
                          <circle
                            key={seg.id}
                            cx="50"
                            cy="50"
                            r={donutRadius}
                            fill="none"
                            stroke={seg.color}
                            strokeWidth={highlighted ? 14 : 12}
                            strokeDasharray={`${segLen} ${donutCirc}`}
                            strokeDashoffset={-currentOffset}
                            className="cursor-pointer transition-all duration-200"
                            onPointerEnter={() => setHoveredSlice(seg.id)}
                            onPointerLeave={() => setHoveredSlice(null)}
                            onClick={() => onSelectFilter(activeFilter === seg.id ? 'all' : seg.id)}
                          />
                        );
                      });
                    })()
                  : null}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-heading text-lg font-bold leading-none tabular-nums text-[#231E5C]">
                  {hoveredSeg ? hoveredSeg.count : metrics.total}
                </span>
                <span className="mt-0.5 text-[9.5px] font-medium text-[#64748B]">
                  {hoveredSeg ? hoveredSeg.label : 'total'}
                </span>
              </div>
            </div>

            <div className="w-full min-w-0 flex-1 space-y-1.5">
              {donutSegments.map((seg) => {
                const selected = activeFilter === seg.id;
                return (
                  <button
                    key={seg.id}
                    type="button"
                    aria-pressed={selected}
                    onPointerEnter={() => setHoveredSlice(seg.id)}
                    onPointerLeave={() => setHoveredSlice(null)}
                    onClick={() => onSelectFilter(selected ? 'all' : seg.id)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors',
                      selected
                        ? 'border-[#5B3FF6] bg-white shadow-sm'
                        : 'border-transparent bg-white/70 hover:border-[#DDD6FE] hover:bg-white',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: seg.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium text-[#231E5C]">{seg.label}</span>
                    </span>
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums',
                        seg.pillClass,
                      )}
                    >
                      {seg.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 border-t border-[#ECE9F6] pt-2.5 text-[11px]">
            <div>
              <div className="flex items-center justify-between text-[#475569]">
                <span className="font-medium">Guest conduct</span>
                <span className="font-semibold tabular-nums text-[#231E5C]">{categories.user}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#ECEAF5]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#F59E0B] to-[#FB923C]"
                  style={{ width: `${(categories.user / catTotal) * 100}%` }}
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between text-[#475569]">
                <span className="font-medium">Listing detail</span>
                <span className="font-semibold tabular-nums text-[#231E5C]">
                  {categories.listing}
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#ECEAF5]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#5B3FF6] to-[#8B5CF6]"
                  style={{ width: `${(categories.listing / catTotal) * 100}%` }}
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between text-[#475569]">
                <span className="font-medium">Review</span>
                <span className="font-semibold tabular-nums text-[#231E5C]">
                  {categories.review}
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#ECEAF5]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#5B3FF6] to-[#8B5CF6]"
                  style={{ width: `${(categories.review / catTotal) * 100}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
