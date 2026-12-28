import { describe, expect, it } from 'vitest';
import { csvCell } from './audit-csv';
import { axisTicks, share, smoothPath } from './chart';
import { bucketTick, bucketTitle, lastYear, rangeProblem } from './audit-range';

describe('csvCell', () => {
  it.each(['=1+1', '+91', '-2', '@SUM(A1)', ' =1+1', '\t=1', '\r\n@x', '\ufeff=1', '\uff1d1'])(
    'makes %j plain text',
    (value) => expect(csvCell(value)).toBe(`"'${value}"`),
  );
  it('quotes separators and doubles quotes', () => {
    expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
    expect(csvCell('22 Dec 2026 - ok')).toBe('"22 Dec 2026 - ok"');
    expect(csvCell(null)).toBe('""');
  });
});

describe('chart numbers', () => {
  it('uses whole steps that reach the largest value', () => {
    expect(axisTicks(0)).toEqual([0, 1]);
    expect(axisTicks(3)).toEqual([0, 1, 2, 3]);
    expect(axisTicks(11)).toEqual([0, 5, 10, 15]);
    expect(axisTicks(1234).at(-1)).toBeGreaterThanOrEqual(1234);
  });
  it('never draws the curve outside the values around it', () => {
    const ys = [100, 100, 0, 80, 80, 20];
    const path = smoothPath(ys.map((y, i) => ({ x: i * 10, y })));
    const curves = path
      .split('C')
      .slice(1)
      .map((part) => part.split(',').map(Number));
    curves.forEach(([, c1, , c2], i) => {
      const [low, high] = [Math.min(ys[i]!, ys[i + 1]!), Math.max(ys[i]!, ys[i + 1]!)];
      for (const y of [c1!, c2!]) {
        expect(y).toBeGreaterThanOrEqual(low);
        expect(y).toBeLessThanOrEqual(high);
      }
    });
    expect(smoothPath([])).toBe('');
    expect(smoothPath([{ x: 1, y: 2 }])).toBe('M1,2');
  });
  it('does not round a small share down to nothing', () => {
    expect(share(1, 1000)).toBe('<1%');
    expect(share(0, 0)).toBe('0%');
    expect(share(2, 3)).toBe('67%');
  });
});

describe('periods in IST', () => {
  it('names the IST day and hour of a bucket', () => {
    expect(bucketTitle('2026-12-24T18:30:00Z', 'day')).toBe('Fri, 25 Dec 2026');
    expect(bucketTick('2026-12-24T18:30:00Z', 'day', false)).toBe('Fri 25');
    expect(bucketTick('2026-12-24T18:30:00Z', 'day', true)).toBe('25 Dec');
    expect(bucketTitle('2026-12-25T08:30:00Z', 'hour')).toMatch(/^Fri, 25 Dec 2026, 2.pm – 3.pm$/i);
  });
  it('never offers a period that the API refuses', () => {
    const range = lastYear(Date.parse('2026-12-27T20:00:00Z')); // already the 28th in IST
    expect(range).toEqual({ date_from: '2025-12-28', date_to: '2026-12-28' });
    expect(rangeProblem('2025-12-28', '2026-12-28')).toBeNull();
    expect(rangeProblem('2025-12-27', '2026-12-28')).toBe('Choose at most 366 days.');
    expect(rangeProblem('', '2026-12-28')).toBe('Choose the first and the last day.');
  });
});
