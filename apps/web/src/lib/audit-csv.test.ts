import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditLogItem } from './admin-overview-api';
import { auditCsv, collectAuditEntries, csvCell } from './audit-csv';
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

const api = vi.hoisted(() => vi.fn<(path: string) => Promise<unknown>>());
vi.mock('./api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api-client')>()),
  apiClient: (path: string) => api(path),
}));

const item = (id: string, changes: Partial<AuditLogItem> = {}): AuditLogItem => ({
  ...{ id, created_at: '2026-12-22T06:30:00Z', target_type: 'property', target_id: 't' },
  actor: {
    ...{ id: 'a', role: 'admin', display_name: 'A', email: null, phone: null },
    avatar_url: null,
  },
  ...{ action: 'property.approve', reason: null, before: null, after: null, target_user: null },
  ...changes,
});

describe('exported entries', () => {
  afterEach(() => void api.mockReset());

  /** Serves `count` entries; `arrivals` new ones are written after the first page was read. */
  const serve = (count: number, arrivals = 0) => {
    let log = Array.from({ length: count }, (_, i) => item(`e${i}`));
    api.mockImplementation(async (path) => {
      const query = new URLSearchParams(path.split('?')[1]);
      const [offset, limit] = [Number(query.get('offset')), Number(query.get('limit'))];
      const page = { items: log.slice(offset, offset + limit), total: log.length };
      if (offset === 0)
        log = [...Array.from({ length: arrivals }, (_, i) => item(`new${i}`)), ...log];
      return page;
    });
  };

  it.each([
    // log, written meanwhile, rows in the file, cut at the limit
    [60, 0, 60, false],
    [60, 1, 60, false],
    [999, 0, 999, false],
    [1000, 0, 1000, false],
    [1001, 0, 1000, true],
    [1200, 3, 1000, true],
  ])(
    'of %i with %i more meanwhile: saves %i, cut: %s',
    async (count, arrivals, rows, truncated) => {
      serve(count, arrivals);
      const result = await collectAuditEntries({});
      expect(result.entries).toHaveLength(rows);
      expect(new Set(result.entries.map(({ id }) => id)).size).toBe(rows);
      expect(result.truncated).toBe(truncated);
    },
  );

  it('names the category as the page does, and keeps the action code', () => {
    const user = { target_type: 'user' };
    const room = { available_beds: 2 };
    const lines = auditCsv([
      item('1'),
      item('2', { ...user, action: 'owner.reactivated' }),
      item('3', { ...user, action: 'admin_mfa_verified' }),
      item('4', { action: 'verification_document.confirmed' }),
      item('5', { action: 'room.availability_updated', before: room, after: room }),
    ])
      .trim()
      .split('\r\n')
      .slice(1)
      .map((line) => line.split(',').slice(-7, -4).join());
    expect(lines).toEqual([
      '"Property approved","property.approve","Approval"',
      '"Owner reactivated","owner.reactivated","Reinstated"',
      '"Admin signed in with MFA","admin_mfa_verified","Security"',
      '"Verification document uploaded","verification_document.confirmed","Update"',
      '"Room availability confirmed","room.availability_updated","Update"',
    ]);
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
