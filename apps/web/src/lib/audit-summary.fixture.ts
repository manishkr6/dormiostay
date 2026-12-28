import type { AuditSummary } from './admin-overview-api';

/** A summary for tests: seven IST days that end on Sunday 27 December 2026. */
export function auditSummary(changes: Partial<AuditSummary> = {}): AuditSummary {
  const security = [2, 0, 1, 4, 0, 6, 3];
  const system = [1, 0, 0, 2, 0, 0, 1];
  return {
    range_start: '2026-12-20T18:30:00Z',
    range_end: '2026-12-27T14:10:00Z',
    bucket: 'day',
    total: 25,
    previous_total: 20,
    categories: { security: 16, moderation: 5, system: 4 },
    recovery_used: 1,
    actors: { admin: 16, system: 4, owner: 5, tenant: 0 },
    buckets: security.map((count, i) => ({
      start: new Date(Date.parse('2026-12-20T18:30:00Z') + i * 86_400_000).toISOString(),
      security: count,
      moderation: i === 5 ? 5 : 0,
      system: system[i]!,
      recovery_used: i === 5 ? 1 : 0,
    })),
    ...changes,
  };
}
