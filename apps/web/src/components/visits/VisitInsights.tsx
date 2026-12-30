import { useId, useMemo, useState } from 'react';
import { BarChart3, X } from 'lucide-react';
import type { Visit } from '../../../../visits';
import { smoothPath } from '../../lib/chart';
import { cn } from '../../lib/utils';
import type { VisitCounts, VisitFilterTab } from './VisitSummary';

const MONTH_FMT = new Intl.DateTimeFormat('en-IN', {
  month: 'short',
  year: '2-digit',
  timeZone: 'Asia/Kolkata',
});

const MONTH_KEY_FMT = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  timeZone: 'Asia/Kolkata',
});

interface MonthPoint {
  key: string;
  label: string;
  pending: number;
  accepted: number;
}

function buildMonthSeries(visits: Visit[]): MonthPoint[] {
  const map = new Map<string, MonthPoint>();
  for (const visit of visits) {
    const ms = Date.parse(visit.effective_scheduled_datetime);
    if (Number.isNaN(ms)) continue;
    const key = MONTH_KEY_FMT.format(new Date(ms));
    const entry = map.get(key) ?? {
      key,
      label: MONTH_FMT.format(new Date(ms)),
      pending: 0,
      accepted: 0,
    };
    if (visit.status === 'pending') entry.pending += 1;
    if (visit.status === 'accepted' || visit.status === 'confirmed') entry.accepted += 1;
    map.set(key, entry);
  }
  const points = [...map.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(-6);
  if (points.length === 1) {
    return [{ key: 'start', label: 'Start', pending: 0, accepted: 0 }, points[0]!];
  }
  return points;
}

function shortPropertyName(name: string): string {
  const trimmed = name.trim();
  return trimmed.length > 26 ? `${trimmed.slice(0, 24)}…` : trimmed;
}

export function VisitInsights({
  visits,
  counts,
  pendingExact = true,
  restExact = true,
  activeTab,
  onSelectTab,
  selectedPropertyId,
  onSelectProperty,
}: {
  visits: Visit[];
  counts: VisitCounts;
  pendingExact?: boolean;
  restExact?: boolean;
  activeTab: VisitFilterTab;
  onSelectTab: (tab: VisitFilterTab) => void;
  selectedPropertyId: string | null;
  onSelectProperty: (propertyId: string | null) => void;
}) {
  const gradId = useId();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hoveredSlice, setHoveredSlice] = useState<VisitFilterTab | null>(null);

  const points = useMemo(() => buildMonthSeries(visits), [visits]);

  const byProperty = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number; pending: number }>();
    for (const v of visits) {
      const existing = map.get(v.property_id);
      if (existing) {
        existing.count += 1;
        if (v.status === 'pending') existing.pending += 1;
      } else {
        map.set(v.property_id, {
          id: v.property_id,
          name: v.property_name ?? 'Property listing',
          count: 1,
          pending: v.status === 'pending' ? 1 : 0,
        });
      }
    }
    return [...map.values()].sort((a, b) => b.count - a.count).slice(0, 4);
  }, [visits]);

  const pendingTotal = counts.pending;
  const acceptedTotal = counts.accepted + counts.confirmed;
  const closedTotal = counts.completed + counts.rejected + counts.cancelled + counts.no_show;
  const grandTotal = pendingTotal + acceptedTotal + closedTotal;
  const sliceDenom = Math.max(1, grandTotal);

  const W = 420;
  const H = 150;
  const L = 30;
  const R = 14;
  const T = 14;
  const B = 124;
  const plotW = W - L - R;
  const plotH = B - T;
  const maxY = Math.max(1, ...points.map((p) => Math.max(p.pending, p.accepted)));
  const xAt = (i: number) =>
    points.length > 1 ? L + (i / (points.length - 1)) * plotW : L + plotW / 2;
  const yAt = (val: number) => B - (val / maxY) * plotH;

  const pendPts = points.map((p, i) => ({ x: xAt(i), y: yAt(p.pending) }));
  const accPts = points.map((p, i) => ({ x: xAt(i), y: yAt(p.accepted) }));
  const pendLine = smoothPath(pendPts);
  const accLine = smoothPath(accPts);
  const area = (line: string, pts: { x: number; y: number }[]) =>
    pts.length > 0
      ? `${line} L${pts[pts.length - 1]!.x.toFixed(1)},${B} L${pts[0]!.x.toFixed(1)},${B} Z`
      : '';

  const waiting = counts.reschedule_requested;
  const segments: {
    id: VisitFilterTab;
    label: string;
    count: number;
    exact: boolean;
    hint: string;
    color: string;
    pillClass: string;
  }[] = [
    {
      id: 'pending',
      label: 'Pending',
      count: pendingTotal,
      exact: pendingExact,
      hint: pendingTotal > 0 ? 'Awaiting your reply' : 'All answered',
      color: '#F59E0B',
      pillClass: 'bg-[#FEF3C7] text-[#92400E]',
    },
    {
      id: 'upcoming',
      label: 'Accepted',
      count: acceptedTotal,
      exact: restExact,
      hint: waiting > 0 ? `+${waiting} awaiting student` : 'Agreed visits',
      color: '#10B981',
      pillClass: 'bg-[#DCFCE7] text-[#047857]',
    },
    {
      id: 'closed',
      label: 'Closed / No-show',
      count: closedTotal,
      exact: restExact,
      hint: `${counts.no_show} ${counts.no_show === 1 ? 'no-show' : 'no-shows'}`,
      color: '#6366F1',
      pillClass: 'bg-[#EDE9FE] text-[#4338CA]',
    },
  ];

  const donutR = 38;
  const donutC = 2 * Math.PI * donutR;
  const activeSeg = hoveredSlice ? (segments.find((s) => s.id === hoveredSlice) ?? null) : null;
  const activePoint = hoveredIdx !== null ? (points[hoveredIdx] ?? null) : null;
  const maxPropCount = Math.max(1, ...byProperty.map((p) => p.count));

  return (
    <section
      aria-label="Visits analytics"
      className="relative overflow-hidden rounded-2xl border border-[#E3DFEF] bg-white p-3.5 pt-4 shadow-[0_1px_3px_rgba(35,30,92,0.05),0_14px_34px_-18px_rgba(35,30,92,0.14)] sm:p-5 sm:pt-5"
    >
      <span
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#F59E0B] via-[#10B981] to-[#6366F1]"
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#5B3FF6] to-[#7C3AED] text-white shadow-sm">
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-heading text-base! font-semibold! leading-5! text-[#231E5C]">
              Visits overview
            </h2>
            <p className="text-xs text-[#64748B]">
              Click any status or property bar below to filter your requests.
            </p>
          </div>
        </div>

        {selectedPropertyId ? (
          <button
            type="button"
            onClick={() => onSelectProperty(null)}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-[#C4B5FD] bg-[#EFEAFE] px-3 text-[11px] font-semibold text-[#4338CA] hover:bg-[#E4DDFA]"
          >
            Property filter active
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {/* Dual-wave timeline */}
        <div className="relative flex min-w-0 flex-col rounded-xl border border-[#ECE9F6] bg-[#FAF9FD]/60 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-sans! text-xs! font-semibold! text-[#231E5C]">
              Scheduled visits by month
            </h3>
            <div className="flex items-center gap-3 text-[11px] font-medium text-[#475569]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#F59E0B]" aria-hidden="true" />
                Pending
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-hidden="true" />
                Accepted
              </span>
            </div>
          </div>

          {points.length === 0 ? (
            <div className="mt-3 flex h-[150px] items-center justify-center rounded-lg border border-dashed border-[#DDD8EB] bg-white px-4 text-center text-xs text-[#64748B]">
              No scheduled visits to plot yet.
            </div>
          ) : (
            <div className="relative mt-2 flex flex-1 items-center">
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="h-auto w-full overflow-visible sm:h-[150px]"
                role="img"
                aria-label="Scheduled pending and accepted visits by month"
                onPointerLeave={() => setHoveredIdx(null)}
              >
                <defs>
                  <linearGradient id={`${gradId}-pend`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.24" />
                    <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.01" />
                  </linearGradient>
                  <linearGradient id={`${gradId}-acc`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10B981" stopOpacity="0.24" />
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

                <path d={area(pendLine, pendPts)} fill={`url(#${gradId}-pend)`} />
                <path d={area(accLine, accPts)} fill={`url(#${gradId}-acc)`} />
                <path
                  d={pendLine}
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <path
                  d={accLine}
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />

                {hoveredIdx !== null && pendPts[hoveredIdx] ? (
                  <line
                    x1={pendPts[hoveredIdx]!.x}
                    x2={pendPts[hoveredIdx]!.x}
                    y1={T}
                    y2={B}
                    stroke="#C4B5FD"
                    strokeDasharray="3 3"
                  />
                ) : null}

                {points.map((pt, idx) => {
                  const p = pendPts[idx]!;
                  const a = accPts[idx]!;
                  const active = hoveredIdx === idx;
                  return (
                    <g key={pt.key}>
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={active ? 4.8 : 3.2}
                        fill="#F59E0B"
                        stroke="#fff"
                        strokeWidth="1.5"
                      />
                      <circle
                        cx={a.x}
                        cy={a.y}
                        r={active ? 4.8 : 3.2}
                        fill="#10B981"
                        stroke="#fff"
                        strokeWidth="1.5"
                      />
                      <text x={p.x} y={H - 8} textAnchor="middle" fontSize="10" fill="#64748B">
                        {pt.label}
                      </text>
                      <rect
                        x={p.x - Math.max(16, plotW / Math.max(2, points.length) / 2)}
                        y={0}
                        width={Math.max(32, plotW / Math.max(2, points.length))}
                        height={H}
                        fill="transparent"
                        tabIndex={0}
                        aria-label={`${pt.label}: ${pt.pending} pending, ${pt.accepted} accepted`}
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
                    <span className="h-2 w-2 rounded-full bg-[#F59E0B]" aria-hidden="true" />
                    Pending:{' '}
                    <strong className="tabular-nums text-[#231E5C]">{activePoint.pending}</strong>
                  </p>
                  <p className="flex items-center gap-1.5 text-[#475569]">
                    <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-hidden="true" />
                    Accepted:{' '}
                    <strong className="tabular-nums text-[#231E5C]">{activePoint.accepted}</strong>
                  </p>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Status donut + interactive property bars */}
        <div className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-[#ECE9F6] bg-[#FAF9FD]/60 p-3.5">
          <h3 className="font-sans! text-xs! font-semibold! text-[#231E5C]">
            Status &amp; property split
          </h3>

          <div className="flex flex-col items-center gap-3 sm:flex-row">
            <div className="relative h-24 w-24 shrink-0">
              <svg viewBox="0 0 100 100" className="h-24 w-24 -rotate-90" aria-hidden="true">
                <circle cx="50" cy="50" r={donutR} fill="none" stroke="#EAE7F2" strokeWidth="12" />
                {grandTotal > 0
                  ? (() => {
                      let offset = 0;
                      return segments.map((seg) => {
                        const len = (seg.count / sliceDenom) * donutC;
                        const cur = offset;
                        offset += len;
                        if (seg.count === 0) return null;
                        const hi = hoveredSlice === seg.id || activeTab === seg.id;
                        return (
                          <circle
                            key={seg.id}
                            cx="50"
                            cy="50"
                            r={donutR}
                            fill="none"
                            stroke={seg.color}
                            strokeWidth={hi ? 14 : 12}
                            strokeDasharray={`${len} ${donutC}`}
                            strokeDashoffset={-cur}
                            className="cursor-pointer transition-all duration-200"
                            onPointerEnter={() => setHoveredSlice(seg.id)}
                            onPointerLeave={() => setHoveredSlice(null)}
                            onClick={() => onSelectTab(activeTab === seg.id ? 'all' : seg.id)}
                          />
                        );
                      });
                    })()
                  : null}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-sans text-lg font-bold leading-none tabular-nums text-[#231E5C]">
                  {activeSeg ? activeSeg.count : grandTotal}
                </span>
                <span className="mt-0.5 text-[9.5px] font-medium text-[#64748B]">
                  {activeSeg ? activeSeg.label : 'total'}
                </span>
              </div>
            </div>

            <div
              role="group"
              aria-label="Visit summary"
              className="w-full min-w-0 flex-1 space-y-1.5"
            >
              {segments.map((seg) => {
                const selected = activeTab === seg.id;
                return (
                  <button
                    key={seg.id}
                    type="button"
                    aria-label={`Show ${seg.label.toLowerCase()} visits (${seg.count}${seg.exact ? '' : '+'})`}
                    aria-pressed={selected}
                    onPointerEnter={() => setHoveredSlice(seg.id)}
                    onPointerLeave={() => setHoveredSlice(null)}
                    onClick={() => onSelectTab(selected ? 'all' : seg.id)}
                    className={cn(
                      'flex min-h-[42px] w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors sm:min-h-0 sm:py-1.5',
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
                      <span className="min-w-0">
                        <span className="flex items-baseline gap-1.5">
                          <span className="truncate font-semibold text-[#231E5C]">{seg.label}</span>
                          <span className="sr-only">
                            {seg.count}
                            {seg.exact ? '' : '+'}
                          </span>
                        </span>
                        <span className="block truncate text-[10.5px] font-normal text-[#64748B]">
                          {seg.hint}
                        </span>
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums',
                        seg.pillClass,
                      )}
                    >
                      {seg.count}
                      {seg.exact ? '' : '+'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {byProperty.length > 0 ? (
            <div className="space-y-1.5 border-t border-[#ECE9F6] pt-2.5">
              {byProperty.map((prop) => {
                const selected = selectedPropertyId === prop.id;
                return (
                  <button
                    key={prop.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onSelectProperty(selected ? null : prop.id)}
                    className={cn(
                      'block min-h-[40px] w-full rounded-lg border px-2 py-1.5 text-left text-[11px] transition-colors sm:min-h-0',
                      selected
                        ? 'border-[#5B3FF6] bg-white shadow-xs'
                        : 'border-transparent hover:bg-white/80',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 text-[#334155]">
                      <span className="truncate font-medium">{shortPropertyName(prop.name)}</span>
                      <span className="shrink-0 font-semibold tabular-nums text-[#231E5C]">
                        {prop.count}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#ECEAF5]">
                      <div
                        className={cn(
                          'h-full rounded-full transition-all duration-300',
                          selected
                            ? 'bg-gradient-to-r from-[#5B3FF6] to-[#7C3AED]'
                            : 'bg-gradient-to-r from-[#3B82F6] to-[#6366F1]',
                        )}
                        style={{ width: `${(prop.count / maxPropCount) * 100}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
