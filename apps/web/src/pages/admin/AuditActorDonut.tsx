import { useState } from 'react';
import { auditLabel, type AuditRole, type AuditSummary } from '../../lib/admin-overview-api';
import { share } from '../../lib/chart';
import { cn } from '../../lib/utils';

const ROLES: { role: AuditRole; color: string }[] = [
  { role: 'admin', color: 'var(--chart-security)' },
  { role: 'system', color: 'var(--chart-automated)' },
  { role: 'owner', color: 'var(--chart-owner)' },
  { role: 'tenant', color: 'var(--chart-tenant)' },
];
const RADIUS = 54;
const LENGTH = 2 * Math.PI * RADIUS;
const GAP = 2;

/** Who acted. A segment or a row filters the list below, and a second press stops that. */
export function AuditActorDonut({
  summary,
  period,
  selected,
  onSelect,
}: {
  summary: AuditSummary;
  period: string;
  selected: string;
  onSelect: (role: AuditRole | '') => void;
}) {
  const [hovered, setHovered] = useState<AuditRole | null>(null);
  const { actors, total } = summary;
  const present = ROLES.filter(({ role }) => actors[role] > 0);
  const focus = hovered ?? (selected || null);
  const toggle = (role: AuditRole) => onSelect(selected === role ? '' : role);
  return (
    <section
      aria-labelledby="audit-actors"
      className="@container flex min-w-0 flex-col rounded-2xl border border-console-line bg-surface p-4 shadow-card sm:p-5"
    >
      <h2
        id="audit-actors"
        className="font-sans text-base! leading-6! font-semibold text-console-ink"
      >
        Actor Scope Breakdown
      </h2>
      <p className="m-0 text-xs leading-4 text-console-muted">
        Events by role · {period}. Choose one to filter the list.
      </p>
      <div className="mt-5 flex flex-1 flex-col items-center gap-5 @xs:flex-row">
        <div className="relative h-36 w-36 shrink-0">
          <svg
            aria-hidden="true"
            viewBox="0 0 144 144"
            className="h-full! w-full! -rotate-90"
            onPointerLeave={() => setHovered(null)}
          >
            {total === 0 && (
              <circle
                cx={72}
                cy={72}
                r={RADIUS}
                fill="none"
                stroke="var(--console-line)"
                strokeWidth={20}
              />
            )}
            {present.map(({ role, color }, i) => {
              const before = present.slice(0, i).reduce((sum, item) => sum + actors[item.role], 0);
              const arc = (actors[role] / total) * LENGTH;
              // One role alone is a closed ring.
              const drawn = present.length === 1 ? LENGTH : Math.max(1.5, arc - GAP);
              return (
                <circle
                  key={role}
                  data-role={role}
                  cx={72}
                  cy={72}
                  r={RADIUS}
                  fill="none"
                  stroke={color}
                  strokeWidth={focus === role ? 24 : 20}
                  strokeDasharray={`${drawn} ${LENGTH - drawn}`}
                  strokeDashoffset={-(before / total) * LENGTH}
                  opacity={focus && focus !== role ? 0.35 : 1}
                  onPointerEnter={() => setHovered(role)}
                  onClick={() => toggle(role)}
                  className="cursor-pointer transition-[opacity,stroke-width] duration-150"
                />
              );
            })}
          </svg>
          <p className="pointer-events-none absolute inset-0 m-0 flex flex-col items-center justify-center">
            <span className="text-2xl leading-7 font-semibold text-console-ink tabular-nums">
              {total.toLocaleString('en-IN')}
            </span>
            <span className="text-xs leading-4 text-console-muted">
              {total === 1 ? 'event' : 'events'}
            </span>
          </p>
        </div>
        <ul
          aria-label="Events by role"
          className="m-0 w-full min-w-0 flex-1 list-none divide-y divide-console-line p-0"
        >
          {ROLES.map(({ role, color }) => (
            <li key={role}>
              <button
                type="button"
                aria-pressed={selected === role}
                onClick={() => toggle(role)}
                onPointerEnter={() => setHovered(role)}
                onPointerLeave={() => setHovered(null)}
                className={cn(
                  'flex min-h-9 w-full items-center gap-2.5 rounded-md px-1.5 text-[13px] leading-5 text-console-ink tabular-nums transition-colors hover:bg-console-canvas pointer-coarse:min-h-11',
                  selected === role && 'bg-console-tint hover:bg-console-tint',
                )}
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-3.5 rounded-full"
                  style={{ background: color }}
                />
                <span className="flex-1 text-left">{auditLabel(role)}</span>
                <span className="font-semibold">{actors[role].toLocaleString('en-IN')}</span>
                <span className="w-11 text-right text-console-muted">
                  {share(actors[role], total)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
