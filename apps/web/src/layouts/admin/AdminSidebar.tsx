import { Building2, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useId, type MouseEvent } from 'react';
import { Link, NavLink } from 'react-router';
import { BrandWordmark } from '../../components/brand/BrandWordmark';
import type { AdminOverview } from '../../lib/admin-overview-api';
import { ENVIRONMENTS, type OutboxHealth } from '../../lib/admin-console';
import { cn } from '../../lib/utils';
import { ADMIN_GROUPS, TONE_DOTS } from './nav';

export type NavClick = (event: MouseEvent<HTMLAnchorElement>, to: string) => void;

export function AdminNavigation({
  overview,
  health,
  compact = false,
  onNavigate,
}: {
  overview: AdminOverview | undefined;
  health: OutboxHealth;
  compact?: boolean;
  onNavigate?: NavClick;
}) {
  const id = useId();
  return (
    <nav aria-label="Admin management" className="space-y-5">
      {ADMIN_GROUPS.map((group) => (
        <div key={group.title}>
          <p
            className={cn(
              'mb-1.5 px-3 text-[11px] leading-4 font-medium tracking-[0.08em] text-console-muted uppercase',
              compact && 'sr-only',
            )}
          >
            {group.title}
          </p>
          <ul className="m-0 list-none space-y-0.5 p-0">
            {group.links.map(({ to, label, icon: Icon, iconColor, count, badge }) => {
              const pending = count ? (overview?.counts?.[count] ?? 0) : 0;
              const email = to === '/admin/email-status';
              const described = pending > 0 || email;
              const describedBy = `${id}${to.replaceAll('/', '-')}`;
              return (
                <li key={to} className="relative">
                  <NavLink
                    to={to}
                    end={to === '/admin'}
                    {...(compact ? { title: label } : {})}
                    {...(described ? { 'aria-describedby': describedBy } : {})}
                    onClick={(event) => onNavigate?.(event, to)}
                    className={({ isActive }) =>
                      cn(
                        'group relative flex min-h-10 items-center gap-2 rounded-xl px-2 text-sm leading-5 font-medium text-console-ink no-underline transition-colors hover:bg-console-canvas pointer-coarse:min-h-11',
                        compact && 'justify-center px-0',
                        isActive &&
                          'bg-linear-to-r from-violet-100 to-blue-50 font-semibold text-indigo-900 before:absolute before:inset-y-0 before:-left-3 before:w-1 before:rounded-r-full before:bg-console-accent',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span
                          aria-hidden="true"
                          className={cn(
                            'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                            iconColor,
                            isActive && 'bg-white shadow-sm',
                          )}
                        >
                          <Icon className="h-[18px] w-[18px]" />
                        </span>
                        <span className={compact ? 'sr-only' : undefined}>{label}</span>
                      </>
                    )}
                  </NavLink>
                  {/* Beside the link, so that its name stays the name of the page. */}
                  {pending > 0 && (
                    <span
                      id={describedBy}
                      className={cn(
                        'pointer-events-none absolute rounded-full text-center text-[11px] font-semibold tabular-nums',
                        badge,
                        compact
                          ? 'top-0.5 right-1 min-w-4 px-1 leading-4'
                          : 'top-1/2 right-3 min-w-6 -translate-y-1/2 px-1.5 leading-5',
                      )}
                    >
                      {pending.toLocaleString('en-IN')} <span className="sr-only">waiting</span>
                    </span>
                  )}
                  {email && (
                    <span
                      id={describedBy}
                      title={`${health.label}. ${health.detail}`}
                      className={cn(
                        'pointer-events-none absolute h-2 w-2 rounded-full',
                        compact ? 'top-1.5 right-2.5' : 'top-1/2 right-5 -translate-y-1/2',
                        TONE_DOTS[health.tone],
                      )}
                    >
                      <span className="sr-only">Outbox: {health.label}</span>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function EnvironmentCard({
  overview,
  compact = false,
}: {
  overview: AdminOverview | undefined;
  compact?: boolean;
}) {
  const environment = overview?.environment ? ENVIRONMENTS[overview.environment] : undefined;
  const label = environment ? `${environment.label} · IST` : 'IST';
  return (
    <div
      {...(compact ? { title: `Sikkim Operations · ${label}` } : {})}
      className={cn(
        'flex items-center gap-3 rounded-xl border border-console-line bg-console-canvas p-2.5',
        compact && 'justify-center p-1.5',
      )}
    >
      <span
        aria-hidden="true"
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-console-line bg-surface text-console-muted"
      >
        <Building2 className="h-[18px] w-[18px]" />
      </span>
      <span className={compact ? 'sr-only' : 'min-w-0'}>
        <span className="block truncate text-[13px] leading-5 font-semibold text-console-ink">
          Sikkim Operations
        </span>
        <span className="flex items-center gap-1.5 text-xs leading-4 text-console-muted">
          {environment && (
            <span
              aria-hidden="true"
              className={cn('h-1.5 w-1.5 rounded-full', TONE_DOTS[environment.tone])}
            />
          )}
          {label}
        </span>
      </span>
    </div>
  );
}

export function AdminSidebar({
  overview,
  health,
  collapsed,
  onToggle,
}: {
  overview: AdminOverview | undefined;
  health: OutboxHealth;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const Toggle = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <aside className="admin-sidebar sticky top-0 z-30 hidden h-dvh flex-col border-r border-console-line bg-surface lg:flex">
      <div
        className={cn(
          'flex h-[76px] shrink-0 items-center border-b border-console-line px-4',
          collapsed && 'justify-center px-0',
        )}
      >
        <Link
          to="/"
          aria-label="DormioStay home"
          className="flex items-center gap-2.5 rounded-lg no-underline"
        >
          <img
            src="/assets/dormiostay-logo.png"
            alt=""
            width={40}
            height={40}
            className="h-10 w-10 shrink-0 rounded-full"
          />
          {!collapsed && (
            <span className="flex flex-col items-start gap-1">
              <BrandWordmark size="sm" showPeriod />
              <span className="rounded-full bg-console-tint px-2 text-[10px] leading-4 font-semibold tracking-[0.06em] text-console-accent-strong uppercase">
                Admin console
              </span>
            </span>
          )}
        </Link>
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-x-hidden overflow-y-auto px-3 py-4">
        <EnvironmentCard overview={overview} compact={collapsed} />
        <AdminNavigation overview={overview} health={health} compact={collapsed} />
      </div>
      <div className="shrink-0 border-t border-console-line px-3 py-2">
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          {...(collapsed ? { title: 'Expand sidebar' } : {})}
          onClick={onToggle}
          className={cn(
            'flex min-h-10 w-full items-center gap-3 rounded-[10px] px-3 text-sm leading-5 text-console-ink transition-colors hover:bg-console-canvas',
            collapsed && 'justify-center px-0',
          )}
        >
          <Toggle aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
          {!collapsed && 'Collapse sidebar'}
        </button>
      </div>
      <p
        className={cn(
          'm-0 shrink-0 border-t border-console-line px-6 py-3 text-xs leading-4 text-console-muted',
          collapsed && 'px-0 text-center',
        )}
      >
        {collapsed ? 'IST' : 'Web-only · IST'}
      </p>
    </aside>
  );
}
