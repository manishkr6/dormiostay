import { useMemo, useState } from 'react';
import { BarChart3, X } from 'lucide-react';
import { formatRupees, type OwnerPropertyDetail } from '../../../lib/properties-api';
import { getPropertyMetrics, summarizeRoomTypes } from './property-stats';

function shortLabel(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0]!.slice(0, 10);
  const first = words[0]!;
  return first.length <= 10 ? first : first.slice(0, 9) + '…';
}

export function PortfolioInsights({
  properties,
  selectedPropertyId,
  onSelectProperty,
}: {
  properties: OwnerPropertyDetail[];
  selectedPropertyId: string | null;
  onSelectProperty: (id: string | null) => void;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hoveredSlice, setHoveredSlice] = useState<'occupied' | 'open' | null>(null);

  const bars = useMemo(
    () =>
      properties.slice(0, 6).map((prop) => {
        const m = getPropertyMetrics(prop);
        return {
          id: prop.id,
          name: prop.name,
          short: shortLabel(prop.name),
          occupied: m.occupiedBeds,
          open: m.openBeds,
          total: m.totalBeds,
          minRent: m.minRent,
        };
      }),
    [properties],
  );

  const roomTypes = useMemo(() => summarizeRoomTypes(properties), [properties]);
  const totalOccupied = bars.reduce((s, b) => s + b.occupied, 0);
  const totalOpen = bars.reduce((s, b) => s + b.open, 0);
  const totalBeds = totalOccupied + totalOpen;
  const maxBar = Math.max(1, ...bars.map((b) => Math.max(b.occupied, b.open)));
  const maxRent = Math.max(1, ...roomTypes.map((r) => r.maxRent));

  const W = 420;
  const H = 158;
  const L = 28;
  const R = 12;
  const T = 16;
  const B = 130;
  const plotW = W - L - R;
  const plotH = B - T;
  const groupW = bars.length > 0 ? plotW / bars.length : plotW;
  const barW = Math.min(20, Math.max(10, groupW * 0.28));

  const yAt = (val: number) => B - (val / maxBar) * plotH;
  const activeBar = hoveredIdx !== null ? (bars[hoveredIdx] ?? null) : null;

  const donutR = 38;
  const donutC = 2 * Math.PI * donutR;
  const occLen = totalBeds > 0 ? (totalOccupied / totalBeds) * donutC : 0;
  const openLen = totalBeds > 0 ? (totalOpen / totalBeds) * donutC : 0;
  const occPct = totalBeds > 0 ? Math.round((totalOccupied / totalBeds) * 100) : 0;

  return (
    <section
      aria-label="Portfolio analytics"
      className="relative overflow-hidden rounded-2xl border border-[#E3DFEF] bg-white p-4 pt-5 shadow-[0_1px_3px_rgba(35,30,92,0.05),0_14px_34px_-18px_rgba(35,30,92,0.14)] sm:p-5"
    >
      <span
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#3B82F6] via-[#6D4AFF] to-[#10B981]"
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#5B3FF6] to-[#7C3AED] text-white shadow-sm">
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-heading text-base! font-semibold! leading-5! text-[#231E5C]">
              Portfolio overview
            </h2>
            <p className="text-xs text-[#64748B]">
              Hover any bar for rent &amp; bed details, or click to focus that property.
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
        {/* Dual-Bar Beds Chart */}
        <div className="relative flex min-w-0 flex-col rounded-xl border border-[#ECE9F6] bg-[#FAF9FD]/60 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-sans! text-xs! font-semibold! text-[#231E5C]">
              Beds &amp; occupancy by property
            </h3>
            <div className="flex items-center gap-3 text-[11px] font-medium text-[#475569]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#6D4AFF]" aria-hidden="true" />
                Occupied
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-hidden="true" />
                Open
              </span>
            </div>
          </div>

          {bars.length === 0 ? (
            <div className="mt-3 flex h-[158px] items-center justify-center rounded-lg border border-dashed border-[#DDD8EB] bg-white px-4 text-center text-xs text-[#64748B]">
              Add properties and rooms to see occupancy comparisons.
            </div>
          ) : (
            <div className="relative mt-2 flex flex-1 items-center">
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="h-[158px] w-full overflow-visible"
                role="img"
                aria-label="Occupied and open beds by property"
                onPointerLeave={() => setHoveredIdx(null)}
              >
                {[0, Math.ceil(maxBar / 2), maxBar]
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
                        <text x={L - 7} y={y + 3.5} textAnchor="end" fontSize="10" fill="#64748B">
                          {tick}
                        </text>
                      </g>
                    );
                  })}

                {bars.map((bar, idx) => {
                  const mid = L + groupW * idx + groupW / 2;
                  const occY = yAt(bar.occupied);
                  const openY = yAt(bar.open);
                  const isActive = hoveredIdx === idx || selectedPropertyId === bar.id;
                  return (
                    <g
                      key={bar.id}
                      className="cursor-pointer"
                      onPointerEnter={() => setHoveredIdx(idx)}
                      onClick={() =>
                        onSelectProperty(selectedPropertyId === bar.id ? null : bar.id)
                      }
                    >
                      {isActive ? (
                        <rect
                          x={L + groupW * idx + 4}
                          y={T - 4}
                          width={groupW - 8}
                          height={B - T + 8}
                          rx="8"
                          fill="#EFEAFE"
                          opacity="0.7"
                        />
                      ) : null}
                      <rect
                        x={mid - barW - 2}
                        y={occY}
                        width={barW}
                        height={Math.max(bar.occupied > 0 ? 4 : 0, B - occY)}
                        rx="4"
                        fill={isActive ? '#5B3FF6' : '#6D4AFF'}
                        className="transition-all duration-200"
                      />
                      <rect
                        x={mid + 2}
                        y={openY}
                        width={barW}
                        height={Math.max(bar.open > 0 ? 4 : 0, B - openY)}
                        rx="4"
                        fill={isActive ? '#059669' : '#10B981'}
                        className="transition-all duration-200"
                      />
                      <text
                        x={mid}
                        y={H - 10}
                        textAnchor="middle"
                        fontSize="10"
                        fill={isActive ? '#231E5C' : '#64748B'}
                        fontWeight={isActive ? '700' : '500'}
                      >
                        {bar.short}
                      </text>
                      <rect
                        x={L + groupW * idx}
                        y={0}
                        width={groupW}
                        height={H}
                        fill="transparent"
                        tabIndex={0}
                        aria-label={`${bar.name}: ${bar.occupied} occupied, ${bar.open} open`}
                        onFocus={() => setHoveredIdx(idx)}
                        onBlur={() => setHoveredIdx(null)}
                      />
                    </g>
                  );
                })}
              </svg>

              {activeBar ? (
                <div
                  role="status"
                  className="pointer-events-none absolute right-2 top-0 rounded-xl border border-[#DDD6FE] bg-white px-2.5 py-2 text-[11px] leading-4 shadow-md"
                >
                  <p className="font-semibold text-[#231E5C]">{activeBar.name}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-[#475569]">
                    <span className="h-2 w-2 rounded-full bg-[#6D4AFF]" aria-hidden="true" />
                    Occupied:{' '}
                    <strong className="tabular-nums text-[#231E5C]">{activeBar.occupied}</strong>
                  </p>
                  <p className="flex items-center gap-1.5 text-[#475569]">
                    <span className="h-2 w-2 rounded-full bg-[#10B981]" aria-hidden="true" />
                    Open: <strong className="tabular-nums text-[#231E5C]">{activeBar.open}</strong>
                  </p>
                  {activeBar.minRent !== null ? (
                    <p className="mt-1 border-t border-[#F1EEF8] pt-1 text-[#475569]">
                      From{' '}
                      <strong className="text-[#047857]">
                        {formatRupees(activeBar.minRent)}/mo
                      </strong>
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Occupancy Donut + Sharing Rent Bars */}
        <div className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-[#ECE9F6] bg-[#FAF9FD]/60 p-3.5">
          <h3 className="font-sans! text-xs! font-semibold! text-[#231E5C]">
            Occupancy &amp; rent snapshot
          </h3>

          <div className="flex flex-col items-center gap-3 sm:flex-row">
            <div className="relative h-24 w-24 shrink-0">
              <svg viewBox="0 0 100 100" className="h-24 w-24 -rotate-90" aria-hidden="true">
                <circle cx="50" cy="50" r={donutR} fill="none" stroke="#EAE7F2" strokeWidth="12" />
                {totalBeds > 0 ? (
                  <>
                    <circle
                      cx="50"
                      cy="50"
                      r={donutR}
                      fill="none"
                      stroke="#6D4AFF"
                      strokeWidth={hoveredSlice === 'occupied' ? 14 : 12}
                      strokeDasharray={`${occLen} ${donutC}`}
                      strokeDashoffset={0}
                      className="cursor-pointer transition-all duration-200"
                      onPointerEnter={() => setHoveredSlice('occupied')}
                      onPointerLeave={() => setHoveredSlice(null)}
                    />
                    <circle
                      cx="50"
                      cy="50"
                      r={donutR}
                      fill="none"
                      stroke="#10B981"
                      strokeWidth={hoveredSlice === 'open' ? 14 : 12}
                      strokeDasharray={`${openLen} ${donutC}`}
                      strokeDashoffset={-occLen}
                      className="cursor-pointer transition-all duration-200"
                      onPointerEnter={() => setHoveredSlice('open')}
                      onPointerLeave={() => setHoveredSlice(null)}
                    />
                  </>
                ) : null}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-sans text-lg font-bold leading-none tabular-nums text-[#231E5C]">
                  {hoveredSlice === 'occupied'
                    ? totalOccupied
                    : hoveredSlice === 'open'
                      ? totalOpen
                      : `${occPct}%`}
                </span>
                <span className="mt-0.5 text-[9.5px] font-medium text-[#64748B]">
                  {hoveredSlice === 'occupied'
                    ? 'occupied'
                    : hoveredSlice === 'open'
                      ? 'open'
                      : 'full'}
                </span>
              </div>
            </div>

            <div className="w-full min-w-0 flex-1 space-y-2 text-xs">
              <div
                onPointerEnter={() => setHoveredSlice('occupied')}
                onPointerLeave={() => setHoveredSlice(null)}
                className="flex items-center justify-between rounded-lg bg-white/80 px-2.5 py-1.5"
              >
                <span className="inline-flex items-center gap-2 font-medium text-[#231E5C]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#6D4AFF]" aria-hidden="true" />
                  Occupied
                </span>
                <span className="rounded-full bg-[#EFEAFE] px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#5B21B6]">
                  {totalOccupied} beds
                </span>
              </div>
              <div
                onPointerEnter={() => setHoveredSlice('open')}
                onPointerLeave={() => setHoveredSlice(null)}
                className="flex items-center justify-between rounded-lg bg-white/80 px-2.5 py-1.5"
              >
                <span className="inline-flex items-center gap-2 font-medium text-[#231E5C]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#10B981]" aria-hidden="true" />
                  Open
                </span>
                <span className="rounded-full bg-[#DCFCE7] px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#047857]">
                  {totalOpen} beds
                </span>
              </div>
            </div>
          </div>

          {roomTypes.length > 0 ? (
            <div className="space-y-1.5 border-t border-[#ECE9F6] pt-2.5 text-[11px]">
              {roomTypes.map((rt) => (
                <div key={rt.sharingType}>
                  <div className="flex items-center justify-between gap-2 text-[#475569]">
                    <span className="font-medium text-[#231E5C]">{rt.label} sharing</span>
                    <span className="font-semibold tabular-nums text-[#047857]">
                      {rt.minRent === rt.maxRent
                        ? `${formatRupees(rt.minRent)}/mo`
                        : `${formatRupees(rt.minRent)} – ${formatRupees(rt.maxRent)}/mo`}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#ECEAF5]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#3B82F6] via-[#6D4AFF] to-[#10B981]"
                      style={{ width: `${Math.max(12, (rt.maxRent / maxRent) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
