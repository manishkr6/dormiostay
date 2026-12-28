export interface Point {
  x: number;
  y: number;
}
const round = (value: number) => Math.round(value * 100) / 100;

/**
 * A smooth line through every point (monotone cubic). Between two points it never leaves their
 * range, so the curve cannot show a value below zero or a peak that is not in the data.
 */
export function smoothPath(points: Point[]): string {
  const [first] = points;
  if (!first) return '';
  const slopes = points
    .slice(1)
    .map((point, i) => (point.y - points[i]!.y) / (point.x - points[i]!.x));
  const tangents = points.map((_, i) => {
    const before = slopes[i - 1];
    const after = slopes[i];
    if (before === undefined || after === undefined) return before ?? after ?? 0;
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  return points.slice(1).reduce(
    (path, point, i) => {
      const from = points[i]!;
      const third = (point.x - from.x) / 3;
      const values = [
        from.x + third,
        from.y + tangents[i]! * third,
        point.x - third,
        point.y - tangents[i + 1]! * third,
        point.x,
        point.y,
      ];
      return `${path}C${values.map(round).join(',')}`;
    },
    `M${round(first.x)},${round(first.y)}`,
  );
}

/** Whole-number axis steps from 0 to at least `max`. Events cannot be counted in halves. */
export function axisTicks(max: number, steps = 4): number[] {
  const raw = Math.max(1, max / steps);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = Math.ceil([1, 2, 5, 10].map((n) => n * power).find((n) => n >= raw) ?? raw);
  return Array.from({ length: Math.max(1, Math.ceil(max / step)) + 1 }, (_, i) => i * step);
}

/** `58%`, and `<1%` for a share that would otherwise read as nothing. */
export function share(count: number, total: number): string {
  if (count === 0 || total === 0) return '0%';
  const percent = Math.round((count / total) * 100);
  return percent === 0 ? '<1%' : `${percent}%`;
}
