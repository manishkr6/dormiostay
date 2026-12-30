import { useId, useState, type PointerEvent } from 'react';
import { smoothPath } from '../../../lib/chart';
import type { SeriesPoint } from './overview-data';

const W = 92;
const H = 40;

function Bubble({ children }: { children: string }) {
  return (
    <span
      data-testid="kpi-tooltip"
      className="pointer-events-none absolute bottom-full right-0 z-10 mb-1.5 whitespace-nowrap rounded-lg border border-[#DCD8EB] bg-white px-2 py-1 text-[11px] font-medium leading-4 text-[#1E1B4B] shadow-md"
    >
      {children}
    </span>
  );
}

const indexAt = (event: PointerEvent<HTMLElement>, total: number) => {
  const box = event.currentTarget.getBoundingClientRect();
  const position = (event.clientX - box.left) / Math.max(1, box.width);
  return Math.max(0, Math.min(total - 1, Math.floor(position * total)));
};

/** A small trend of recorded numbers. Hover reads one point; the card's text carries the total. */
export function Sparkline({
  points,
  field,
  noun,
  color,
}: {
  points: SeriesPoint[];
  field: 'views' | 'visits';
  noun: string;
  color: string;
}) {
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  if (points.length < 2 || points.every((point) => point[field] === 0)) return null;
  const top = Math.max(...points.map((point) => point[field]));
  const dots = points.map((point, i) => ({
    x: 4 + (i * (W - 8)) / (points.length - 1),
    y: H - 4 - (point[field] / top) * (H - 9),
  }));
  const line = smoothPath(dots);
  const at = Math.min(active ?? points.length - 1, points.length - 1);
  const shown = points[at]!;
  return (
    <span
      data-testid={`sparkline-${field}`}
      aria-hidden="true"
      className="relative block h-10 w-full max-w-23"
      onPointerMove={(event) => setActive(indexAt(event, points.length))}
      onPointerLeave={() => setActive(null)}
    >
      <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity={0.2} />
            <stop offset="1" stopColor={color} stopOpacity={0.01} />
          </linearGradient>
        </defs>
        <path d={`${line}L${W - 4},${H}L4,${H}Z`} fill={`url(#${id})`} />
        <path d={line} fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" />
        <circle
          cx={dots[at]!.x}
          cy={dots[at]!.y}
          r={3}
          fill={color}
          stroke="#fff"
          strokeWidth={1.25}
        />
      </svg>
      {active !== null && (
        <Bubble>{`${shown.title}: ${shown[field].toLocaleString('en-IN')} ${noun}`}</Bubble>
      )}
    </span>
  );
}

/** Open beds of each listing, inside a bar for all its beds. */
export function BedBars({
  items,
  color,
}: {
  items: { id: string; name: string; open: number; total: number }[];
  color: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  if (items.length === 0) return null;
  const top = Math.max(...items.map((item) => item.total));
  const shown = active === null ? undefined : items[active];
  return (
    <span
      data-testid="bed-bars"
      aria-hidden="true"
      className="relative flex h-10 w-full max-w-23 items-end justify-end"
      onPointerMove={(event) => setActive(indexAt(event, items.length))}
      onPointerLeave={() => setActive(null)}
    >
      {items.map((item, i) => (
        <span key={item.id} className="flex h-full max-w-5 flex-1 items-end justify-center">
          <span
            className="relative w-2.5 overflow-hidden rounded-t-[3px] transition-colors"
            style={{
              height: `${(item.total / top) * 100}%`,
              background: i === active ? '#C9E8E2' : '#E1F1EE',
            }}
          >
            <span
              className="absolute inset-x-0 bottom-0"
              style={{ height: `${(item.open / item.total) * 100}%`, background: color }}
            />
          </span>
        </span>
      ))}
      {shown && <Bubble>{`${shown.name}: ${shown.open} of ${shown.total} beds open`}</Bubble>}
    </span>
  );
}
