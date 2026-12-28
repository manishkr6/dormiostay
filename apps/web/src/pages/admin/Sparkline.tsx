import { smoothPath } from '../../lib/chart';

const WIDTH = 96;
const HEIGHT = 36;

/** The shape of the numbers behind one card. A period without events is a flat line. */
export function Sparkline({
  values,
  color,
  kind = 'line',
}: {
  values: number[];
  color: string;
  kind?: 'line' | 'bars' | 'dots';
}) {
  const peak = Math.max(1, ...values);
  const step = WIDTH / Math.max(1, values.length);
  const points = values.map((value, i) => ({
    x: values.length === 1 ? WIDTH / 2 : 4 + (i * (WIDTH - 8)) / (values.length - 1),
    y: HEIGHT - 4 - (value / peak) * (HEIGHT - 8),
  }));
  const line = smoothPath(points);
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-9! w-24! shrink-0 overflow-visible"
    >
      {kind === 'bars' ? (
        values.map((value, i) => {
          const height = value === 0 ? 1.5 : Math.max(3, (value / peak) * (HEIGHT - 2));
          return (
            <rect
              key={i}
              x={i * step + step * 0.15}
              y={HEIGHT - height}
              width={step * 0.7}
              height={height}
              rx={Math.min(1.5, step * 0.35)}
              fill={color}
              opacity={value === 0 ? 0.3 : 0.7}
            />
          );
        })
      ) : (
        <>
          <path
            d={`${line}L${points.at(-1)?.x ?? 0},${HEIGHT}L${points[0]?.x ?? 0},${HEIGHT}Z`}
            fill={color}
            opacity={0.1}
          />
          <path d={line} fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" />
          {points.map(({ x, y }, i) =>
            // Dots where something happened, as long as they can be told apart.
            kind === 'dots' && values[i]! > 0 ? (
              <circle key={i} cx={x} cy={y} r={2.5} fill={color} />
            ) : null,
          )}
        </>
      )}
    </svg>
  );
}
