import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { Lock, LogOut, RefreshCw, Search } from 'lucide-react';
import { useCallback, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useLocation } from 'react-router';
import type { AdminOverview } from '../../lib/admin-overview-api';
import type { OutboxHealth } from '../../lib/admin-console';
import { initials } from '../../lib/audit-format';
import { roleTint } from '../../lib/console-colors';
import { cn } from '../../lib/utils';
import { AttentionBell } from './AttentionBell';
import { adminPage, TONE_DOTS, TONE_PILLS } from './nav';
import { QuickSearch } from './QuickSearch';

const ICON_BUTTON =
  'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-console-ink transition-colors hover:bg-console-tint pointer-coarse:h-11 pointer-coarse:w-11';

export function AdminNavbar({
  menu,
  overview,
  health,
  email,
  role,
  onSignOut,
}: {
  /** The button that opens the navigation on a small screen. */
  menu: ReactNode;
  overview: AdminOverview | undefined;
  health: OutboxHealth;
  email: string | undefined;
  role: string | undefined;
  onSignOut: () => void;
}) {
  const client = useQueryClient();
  const loading = useIsFetching({ queryKey: ['admin'] }) > 0;
  const { pathname } = useLocation();
  const page = adminPage(pathname);
  const [searching, setSearching] = useState(false);
  // The field must be on screen before the shortcut can focus it.
  const showSearch = useCallback(() => flushSync(() => setSearching(true)), []);
  const hideSearch = useCallback(() => setSearching(false), []);

  return (
    <header className="sticky top-0 z-20 border-b border-console-line bg-white/85 backdrop-blur-md">
      <div className="flex min-h-16 flex-wrap items-center gap-x-1 px-4 sm:gap-x-2 sm:px-6 lg:h-[76px] lg:flex-nowrap">
        <div className="lg:hidden">{menu}</div>
        <div className="min-w-0 flex-1">
          <nav aria-label="Breadcrumb">
            <ol className="m-0 flex list-none items-center gap-2 p-0 text-[15px] leading-5 whitespace-nowrap">
              <li className="hidden sm:block">
                <Link
                  to="/admin"
                  className="text-console-muted no-underline hover:text-console-accent-strong"
                >
                  Admin console
                </Link>
              </li>
              {page && (
                <li className="flex min-w-0 items-center gap-2">
                  <span aria-hidden="true" className="hidden text-console-muted sm:inline">
                    /
                  </span>
                  <span aria-current="page" className="truncate font-medium text-console-ink">
                    {page.label}
                  </span>
                </li>
              )}
            </ol>
          </nav>
          {page?.to === '/admin/audit' && (
            <p className="m-0 mt-1 inline-flex items-center gap-1 rounded-full bg-[#eeedf5] px-2 text-[11px] leading-5 text-console-muted">
              <Lock aria-hidden="true" className="h-3 w-3" />
              Append-only
            </p>
          )}
        </div>

        <QuickSearch
          onShortcut={showSearch}
          onDone={hideSearch}
          className={cn(
            'order-last mb-3 w-full lg:order-none lg:mb-0 lg:block lg:w-60 xl:w-72',
            !searching && 'hidden',
          )}
        />
        <button
          type="button"
          aria-label="Search"
          aria-expanded={searching}
          onClick={() => (searching ? hideSearch() : showSearch())}
          className={cn(ICON_BUTTON, 'lg:hidden')}
        >
          <Search aria-hidden="true" className="h-[18px] w-[18px]" />
        </button>

        <Link
          to="/admin/email-status"
          title={health.detail}
          className={cn(
            'inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs leading-4 font-medium whitespace-nowrap no-underline transition-shadow hover:shadow-card pointer-coarse:min-h-11',
            TONE_PILLS[health.tone],
          )}
        >
          <span
            aria-hidden="true"
            className={cn('h-1.5 w-1.5 rounded-full', TONE_DOTS[health.tone])}
          />
          <span className="sr-only sm:not-sr-only">Outbox</span>
          <span aria-hidden="true" className="hidden sm:inline">
            ·
          </span>
          <span className="sr-only min-[400px]:not-sr-only">{health.label}</span>
        </Link>
        {overview?.counts && <AttentionBell counts={overview.counts} />}
        <button
          type="button"
          aria-label="Refresh data"
          title="Refresh data"
          aria-busy={loading}
          onClick={() => void client.refetchQueries({ queryKey: ['admin'], type: 'active' })}
          className={ICON_BUTTON}
        >
          <RefreshCw aria-hidden="true" className={cn('h-[18px] w-[18px]', loading && 'spin')} />
        </button>

        <span aria-hidden="true" className="mx-1 hidden h-6 w-px bg-console-line lg:block" />
        {email && (
          <div className="hidden min-w-0 items-center gap-2.5 lg:flex" title={email}>
            <span
              aria-hidden="true"
              className={cn(
                'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold',
                roleTint(role ?? ''),
              )}
            >
              {initials(email)}
            </span>
            <span className="hidden min-w-0 min-[1280px]:block">
              <span className="block max-w-44 truncate text-[13px] leading-4 font-medium text-console-ink">
                {email}
              </span>
              <span className="block text-xs leading-4 text-console-muted">Admin</span>
            </span>
          </div>
        )}
        <button
          type="button"
          onClick={onSignOut}
          className="ml-1 hidden min-h-10 shrink-0 items-center gap-2 rounded-[10px] border border-console-line bg-surface px-3.5 text-[13px] leading-5 font-medium whitespace-nowrap text-console-ink transition-colors hover:border-[#cdc8e3] hover:bg-console-canvas lg:inline-flex"
        >
          <LogOut aria-hidden="true" className="h-4 w-4" />
          Sign out
        </button>
      </div>
    </header>
  );
}
