import { useId, useMemo, useState } from 'react';
import { formatRupees } from '../../lib/properties-api';
import { cn } from '../../lib/utils';

const DEFAULT_MIN = 2000;
const DEFAULT_MAX = 15000;
const STEP = 500;
const BIN_COUNT = 26;

const THUMB_CLASSES = [
  'pointer-events-none absolute inset-x-0 top-0 h-8 w-full appearance-none bg-transparent focus:outline-none',
  // WebKit thumb
  '[&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:h-7 [&::-webkit-slider-thumb]:w-7',
  '[&::-webkit-slider-thumb]:cursor-grab [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full',
  '[&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-[#D8D2EC] [&::-webkit-slider-thumb]:bg-white',
  '[&::-webkit-slider-thumb]:shadow-[0_2px_8px_rgba(35,30,92,0.18)] [&::-webkit-slider-thumb]:transition',
  '[&::-webkit-slider-thumb]:hover:scale-105 [&::-webkit-slider-thumb]:hover:border-[#5B3FF6]',
  '[&::-webkit-slider-thumb]:active:cursor-grabbing [&::-webkit-slider-thumb]:active:border-[#5B3FF6]',
  '[&:focus-visible::-webkit-slider-thumb]:ring-2 [&:focus-visible::-webkit-slider-thumb]:ring-[#5B3FF6] [&:focus-visible::-webkit-slider-thumb]:ring-offset-2',
  // Firefox thumb
  '[&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-7 [&::-moz-range-thumb]:w-7',
  '[&::-moz-range-thumb]:cursor-grab [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-[#D8D2EC]',
  '[&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:shadow-[0_2px_8px_rgba(35,30,92,0.18)]',
  '[&::-moz-range-thumb]:transition [&::-moz-range-thumb]:hover:scale-105 [&::-moz-range-thumb]:hover:border-[#5B3FF6]',
  '[&:focus-visible::-moz-range-thumb]:ring-2 [&:focus-visible::-moz-range-thumb]:ring-[#5B3FF6] [&:focus-visible::-moz-range-thumb]:ring-offset-2',
  '[&::-webkit-slider-runnable-track]:bg-transparent [&::-moz-range-track]:bg-transparent',
].join(' ');

const BUDGET_PRESETS: Array<{ max: number | null; label: string }> = [
  { max: null, label: 'Any' },
  { max: 3000, label: '₹3k' },
  { max: 6000, label: '₹6k' },
  { max: 8000, label: '₹8k' },
  { max: 12000, label: '₹12k' },
];

function shortRupee(amount: number): string {
  if (amount >= 1000 && amount % 1000 === 0) return `₹${amount / 1000}k`;
  if (amount >= 1000) return `₹${(amount / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `₹${amount}`;
}

export interface PriceRangeHistogramProps {
  minRent: number | null;
  maxRent: number | null;
  minInput: string;
  maxInput: string;
  /** Real monthly rents collected from loaded listings (no synthetic bars). */
  priceSamples?: readonly number[];
  onMinInputChange: (next: string) => void;
  onMaxInputChange: (next: string) => void;
  onCommitRange: (nextMin: number | null, nextMax: number | null) => void;
  onLiveSliderDrag?: (nextMin: number | null, nextMax: number | null) => void;
  mode?: 'live' | 'draft';
  rentError?: string | null;
}

export function PriceRangeHistogram({
  minRent,
  maxRent,
  minInput,
  maxInput,
  priceSamples = [],
  onMinInputChange,
  onMaxInputChange,
  onCommitRange,
  onLiveSliderDrag,
  mode = 'live',
  rentError,
}: PriceRangeHistogramProps) {
  const idPrefix = useId();
  const [hoveredBin, setHoveredBin] = useState<number | null>(null);

  const { boundMin, boundMax, bins, maxCount, ticks } = useMemo(() => {
    const valid = priceSamples.filter((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0);
    const sampleMin = valid.length > 0 ? Math.min(...valid) : DEFAULT_MIN;
    const sampleMax = valid.length > 0 ? Math.max(...valid) : DEFAULT_MAX;

    const minB = Math.max(
      0,
      Math.min(DEFAULT_MIN, Math.floor(Math.min(sampleMin, minRent ?? DEFAULT_MIN) / 1000) * 1000),
    );
    const maxB = Math.max(DEFAULT_MAX, Math.ceil(Math.max(sampleMax, maxRent ?? 0) / 1000) * 1000);
    const safeSpan = Math.max(STEP * 2, maxB - minB);
    const binWidth = safeSpan / BIN_COUNT;

    const counts = Array.from({ length: BIN_COUNT }, () => 0);
    for (const rent of valid) {
      const idx = Math.min(BIN_COUNT - 1, Math.max(0, Math.floor((rent - minB) / binWidth)));
      counts[idx] = (counts[idx] ?? 0) + 1;
    }

    const built = counts.map((count, i) => ({
      count,
      from: Math.round((minB + i * binWidth) / STEP) * STEP,
      to: Math.round((minB + (i + 1) * binWidth) / STEP) * STEP,
    }));

    const tickCount = 5;
    const tickValues = Array.from({ length: tickCount }, (_, i) => {
      const raw = minB + (safeSpan * i) / (tickCount - 1);
      return Math.round(raw / 500) * 500;
    });

    return {
      boundMin: minB,
      boundMax: maxB,
      bins: built,
      maxCount: Math.max(1, ...counts),
      ticks: tickValues,
    };
  }, [priceSamples, minRent, maxRent]);

  const span = Math.max(STEP, boundMax - boundMin);
  const currentMin =
    minRent !== null && Number.isFinite(minRent)
      ? Math.max(boundMin, Math.min(boundMax - STEP, minRent))
      : boundMin;
  const currentMax =
    maxRent !== null && Number.isFinite(maxRent)
      ? Math.min(boundMax, Math.max(boundMin + STEP, maxRent))
      : boundMax;

  const leftPct = ((currentMin - boundMin) / span) * 100;
  const rightPct = ((currentMax - boundMin) / span) * 100;
  const hasRealHistogram = priceSamples.length > 0;
  const atCeiling = maxRent === null || maxRent >= boundMax;
  const activeHoverBin = hoveredBin !== null ? bins[hoveredBin] : null;

  const handleMinThumb = (next: number) => {
    const clamped = Math.min(next, currentMax - STEP);
    const finalMin = clamped <= boundMin ? null : clamped;
    onMinInputChange(finalMin !== null ? String(finalMin) : '');
    if (mode === 'draft') {
      onCommitRange(finalMin, maxRent);
    } else {
      onLiveSliderDrag?.(finalMin, maxRent);
    }
  };

  const handleMaxThumb = (next: number) => {
    const clamped = Math.max(next, currentMin + STEP);
    const finalMax = clamped >= boundMax ? null : clamped;
    onMaxInputChange(finalMax !== null ? String(finalMax) : '');
    if (mode === 'draft') {
      onCommitRange(minRent, finalMax);
    } else {
      onLiveSliderDrag?.(minRent, finalMax);
    }
  };

  const selectBinRange = (from: number, to: number) => {
    // From an open default range, clicking a bar sets Maximum only (never squishes both thumbs together).
    if (minRent === null && maxRent === null) {
      const nextMax = Math.max(boundMin + STEP, to);
      onMaxInputChange(String(nextMax));
      onCommitRange(null, nextMax);
      return;
    }

    const mid = (from + to) / 2;
    const distToMin = Math.abs(mid - currentMin);
    const distToMax = Math.abs(mid - currentMax);

    if (distToMin < distToMax) {
      const nextMin = Math.max(boundMin, Math.min(currentMax - STEP, from));
      const finalMin = nextMin <= boundMin ? null : nextMin;
      onMinInputChange(finalMin !== null ? String(finalMin) : '');
      onCommitRange(finalMin, maxRent);
    } else {
      const nextMax = Math.min(boundMax, Math.max(currentMin + STEP, to));
      const finalMax = nextMax >= boundMax ? null : nextMax;
      onMaxInputChange(finalMax !== null ? String(finalMax) : '');
      onCommitRange(minRent, finalMax);
    }
  };

  const commitIfLive = (nextMin: number | null, nextMax: number | null) => {
    if (mode === 'live') onCommitRange(nextMin, nextMax);
  };

  return (
    <div className="rounded-2xl border border-[#EAE7F2] bg-white p-4 shadow-[0_1px_2px_rgba(35,30,92,0.03)] sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-sans! text-[15px]! font-bold! leading-snug! text-[#231E5C]">
            Price range
          </h3>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Hover bars to inspect · click a bar to adjust limit
          </p>
        </div>
        {(minRent !== null || maxRent !== null) && (
          <span className="shrink-0 rounded-full bg-[#EFEBFD] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#5B3FF6]">
            {minRent !== null && maxRent !== null
              ? `${formatRupees(minRent)} – ${formatRupees(maxRent)}`
              : maxRent !== null
                ? `Up to ${formatRupees(maxRent)}`
                : `From ${formatRupees(minRent!)}`}
          </span>
        )}
      </div>

      {/* Real-data interactive histogram + dual-thumb slider */}
      <div className="relative mt-9 px-1">
        {/* Live hover/focus tooltip above histogram */}
        {hasRealHistogram && activeHoverBin && hoveredBin !== null && (
          <div
            role="status"
            style={{
              left: `${Math.min(72, Math.max(28, ((hoveredBin + 0.5) / BIN_COUNT) * 100))}%`,
            }}
            className="pointer-events-none absolute -top-8 z-40 max-w-full -translate-x-1/2 truncate whitespace-nowrap rounded-lg bg-[#231E5C] px-2.5 py-1 text-[11px] font-semibold text-white shadow-md"
          >
            <span className="tabular-nums">
              {formatRupees(activeHoverBin.from)} – {formatRupees(activeHoverBin.to)}
            </span>
            <span className="ml-1.5 font-normal text-[#C4B5FD]">
              {activeHoverBin.count > 0
                ? `· ${activeHoverBin.count} ${activeHoverBin.count === 1 ? 'room' : 'rooms'}`
                : '· No rooms'}
            </span>
          </div>
        )}

        {hasRealHistogram && (
          <div
            className="relative -mb-[14px] flex h-16 items-end gap-[3px] px-2"
            data-testid="price-histogram"
            onMouseLeave={() => setHoveredBin(null)}
          >
            {bins.map((bin, idx) => {
              const inRange = bin.to >= currentMin && bin.from <= currentMax;
              const isHovered = hoveredBin === idx;
              const pct =
                bin.count > 0 ? Math.max(22, Math.round((bin.count / maxCount) * 100)) : 0;
              return (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Set price range ${formatRupees(bin.from)} to ${formatRupees(bin.to)}${bin.count > 0 ? `, ${bin.count} ${bin.count === 1 ? 'room' : 'rooms'}` : ''}`}
                  onMouseEnter={() => setHoveredBin(idx)}
                  onFocus={() => setHoveredBin(idx)}
                  onBlur={() => setHoveredBin((prev) => (prev === idx ? null : prev))}
                  onClick={() => selectBinRange(bin.from, bin.to)}
                  className="group/bar flex h-full flex-1 cursor-pointer items-end focus:outline-none"
                >
                  {bin.count > 0 ? (
                    <span
                      style={{ height: `${pct}%` }}
                      className={cn(
                        'w-full rounded-t-[4px] transition-all duration-150',
                        isHovered
                          ? 'bg-[#4323E0] ring-2 ring-[#5B3FF6]/30'
                          : inRange
                            ? 'bg-gradient-to-t from-[#5B3FF6] to-[#7C3AED]'
                            : 'bg-[#D6D0E8] group-hover/bar:bg-[#A78BFA]',
                      )}
                    />
                  ) : (
                    <span
                      className={cn(
                        'w-full rounded-t-[3px] transition-all duration-150',
                        isHovered
                          ? 'h-4 bg-[#A78BFA]'
                          : inRange
                            ? 'h-[6px] bg-[#C4B5FD]/80'
                            : 'h-[5px] bg-[#E3DFEF] group-hover/bar:h-3 group-hover/bar:bg-[#C4B5FD]',
                      )}
                    />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Dual-thumb range track */}
        <div className="relative h-8">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-[#E5E1F2]"
          />
          <div
            aria-hidden="true"
            style={{ left: `${leftPct}%`, width: `${Math.max(0, rightPct - leftPct)}%` }}
            className="pointer-events-none absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-[#5B3FF6]"
          />

          <input
            id={`${idPrefix}-min-thumb`}
            type="range"
            min={boundMin}
            max={boundMax}
            step={STEP}
            value={currentMin}
            aria-label="Minimum monthly rent"
            aria-valuetext={formatRupees(currentMin)}
            onChange={(e) => handleMinThumb(Number(e.target.value))}
            onMouseUp={() => commitIfLive(currentMin <= boundMin ? null : currentMin, maxRent)}
            onTouchEnd={() => commitIfLive(currentMin <= boundMin ? null : currentMin, maxRent)}
            onKeyUp={() => commitIfLive(currentMin <= boundMin ? null : currentMin, maxRent)}
            className={cn(THUMB_CLASSES, currentMin > boundMax - STEP * 2 ? 'z-30' : 'z-20')}
          />

          <input
            id={`${idPrefix}-max-thumb`}
            type="range"
            min={boundMin}
            max={boundMax}
            step={STEP}
            value={currentMax}
            aria-label="Maximum monthly rent"
            aria-valuetext={atCeiling ? `${formatRupees(boundMax)}+` : formatRupees(currentMax)}
            onChange={(e) => handleMaxThumb(Number(e.target.value))}
            onMouseUp={() => commitIfLive(minRent, currentMax >= boundMax ? null : currentMax)}
            onTouchEnd={() => commitIfLive(minRent, currentMax >= boundMax ? null : currentMax)}
            onKeyUp={() => commitIfLive(minRent, currentMax >= boundMax ? null : currentMax)}
            className={cn(THUMB_CLASSES, 'z-20')}
          />
        </div>

        {/* Clickable price scale ticks */}
        <div className="mt-0.5 flex items-center justify-between px-0.5 text-[10.5px] font-medium tabular-nums text-[#64748B]">
          {ticks.map((tick, idx) => (
            <button
              key={tick}
              type="button"
              onClick={() => {
                if (idx === ticks.length - 1) {
                  onMaxInputChange('');
                  onCommitRange(minRent, null);
                } else {
                  onMaxInputChange(String(tick));
                  onCommitRange(minRent !== null && minRent >= tick ? null : minRent, tick);
                }
              }}
              className="rounded px-1 py-0.5 transition hover:bg-[#EFEBFD] hover:text-[#5B3FF6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]"
            >
              {idx === ticks.length - 1 ? `${shortRupee(tick)}+` : shortRupee(tick)}
            </button>
          ))}
        </div>
      </div>

      {/* Rounded-full Minimum / Maximum inputs */}
      <div className="mt-3 flex items-start justify-between gap-3 sm:gap-4">
        <div className="flex min-w-0 max-w-[144px] flex-1 flex-col items-center">
          <label
            htmlFor={`${idPrefix}-min-input`}
            className="mb-1.5 text-[11px] font-medium text-[#64748B]"
          >
            Minimum
          </label>
          <div className="relative w-full">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-sm font-medium text-[#231E5C]"
            >
              ₹
            </span>
            <input
              id={`${idPrefix}-min-input`}
              type="number"
              min={0}
              step={STEP}
              placeholder={String(boundMin)}
              value={minInput}
              onChange={(e) => {
                onMinInputChange(e.target.value);
                if (mode === 'draft') {
                  const n = e.target.value.trim() === '' ? null : Number(e.target.value);
                  if (n === null || (Number.isFinite(n) && n >= 0)) onCommitRange(n, maxRent);
                }
              }}
              onBlur={() => {
                if (mode === 'live') {
                  const n = minInput.trim() === '' ? null : Number(minInput);
                  onCommitRange(n !== null && Number.isFinite(n) ? n : null, maxRent);
                }
              }}
              className="h-11 w-full rounded-full border border-[#D8D2EC] bg-white pr-4 pl-8 text-center text-sm font-semibold tabular-nums text-[#231E5C] transition hover:border-[#5B3FF6]/60 focus-visible:border-[#5B3FF6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]/25"
            />
          </div>
        </div>

        <div className="flex min-w-0 max-w-[144px] flex-1 flex-col items-center">
          <label
            htmlFor={`${idPrefix}-max-input`}
            className="mb-1.5 text-[11px] font-medium text-[#64748B]"
          >
            Maximum
          </label>
          <div className="relative w-full">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-sm font-medium text-[#231E5C]"
            >
              ₹
            </span>
            <input
              id={`${idPrefix}-max-input`}
              type="number"
              min={0}
              step={STEP}
              placeholder={`${boundMax}+`}
              value={maxInput}
              onChange={(e) => {
                onMaxInputChange(e.target.value);
                if (mode === 'draft') {
                  const n = e.target.value.trim() === '' ? null : Number(e.target.value);
                  if (n === null || (Number.isFinite(n) && n >= 0)) onCommitRange(minRent, n);
                }
              }}
              onBlur={() => {
                if (mode === 'live') {
                  const n = maxInput.trim() === '' ? null : Number(maxInput);
                  onCommitRange(minRent, n !== null && Number.isFinite(n) ? n : null);
                }
              }}
              className="h-11 w-full rounded-full border border-[#D8D2EC] bg-white pr-4 pl-8 text-center text-sm font-semibold tabular-nums text-[#231E5C] transition hover:border-[#5B3FF6]/60 focus-visible:border-[#5B3FF6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]/25"
            />
          </div>
        </div>
      </div>

      {rentError && (
        <p role="alert" className="mt-2.5 text-center text-xs font-medium text-error-text">
          {rentError}
        </p>
      )}

      {/* Quick budget presets including ≤ ₹3k */}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 border-t border-[#F1EFF7] pt-3.5">
        {BUDGET_PRESETS.map((preset) => {
          const active =
            (maxRent ?? null) === preset.max && (preset.max !== null || minRent === null);
          return (
            <button
              key={preset.label}
              type="button"
              aria-pressed={active}
              onClick={() => {
                if (preset.max === null) {
                  onMinInputChange('');
                  onMaxInputChange('');
                  onCommitRange(null, null);
                } else {
                  onMaxInputChange(String(preset.max));
                  onCommitRange(
                    minRent !== null && minRent >= preset.max ? null : minRent,
                    preset.max,
                  );
                }
              }}
              className={cn(
                'rounded-full border px-3 py-1 text-[11px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                active
                  ? 'border-[#5B3FF6] bg-[#EFEBFD] text-[#5B3FF6]'
                  : 'border-[#EAE7F2] bg-white text-[#64748B] hover:border-[#C4B5FD] hover:text-[#231E5C]',
              )}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
