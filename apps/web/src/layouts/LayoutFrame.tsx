import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Building2,
  CalendarClock,
  Check,
  Clock,
  FileCheck2,
  Flag,
  LayoutDashboard,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { VerifyEmailBanner } from '../components/auth/VerifyEmailBanner';
import { PublicDiscoveryHeader } from '../components/navigation/PublicDiscoveryHeader';
import { PublicFooter } from '../components/navigation/PublicFooter';
import { useOptionalAuth } from '../lib/auth-store';
import { useOptionalNotifications } from '../lib/notifications-context';
import type { OwnProfileResponse } from '../lib/profile-api';
import { useMediaQuery } from '../lib/use-media-query';
import { cn } from '../lib/utils';
import { ownerProfileQueryKey } from '../lib/visits-session';

type OwnerNavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end: boolean;
  iconColor: string;
  activeBar: string;
  activeBg: string;
};

const OWNER_NAV_GROUPS: ReadonlyArray<{ heading: string; items: readonly OwnerNavItem[] }> = [
  {
    heading: 'Overview',
    items: [
      {
        to: '/owner',
        label: 'Overview',
        icon: LayoutDashboard,
        end: true,
        iconColor: 'text-[#2563EB]',
        activeBar: 'border-l-[#3B82F6]',
        activeBg: 'bg-gradient-to-r from-[#EFF6FF] to-[#EFEAFE]',
      },
    ],
  },
  {
    heading: 'Operations',
    items: [
      {
        to: '/owner/properties',
        label: 'Properties',
        icon: Building2,
        end: false,
        iconColor: 'text-[#6D4AFF]',
        activeBar: 'border-l-[#6D4AFF]',
        activeBg: 'bg-gradient-to-r from-[#F3F1FE] to-[#EFEAFE]',
      },
      {
        to: '/owner/visits',
        label: 'Visits',
        icon: CalendarClock,
        end: false,
        iconColor: 'text-[#D97706]',
        activeBar: 'border-l-[#F59E0B]',
        activeBg: 'bg-gradient-to-r from-[#FFFBEB] to-[#FEF3C7]/60',
      },
      {
        to: '/owner/notifications',
        label: 'Notifications',
        icon: Bell,
        end: false,
        iconColor: 'text-[#DB2777]',
        activeBar: 'border-l-[#EC4899]',
        activeBg: 'bg-gradient-to-r from-[#FDF2F8] to-[#FCE7F3]/60',
      },
      {
        to: '/owner/reports',
        label: 'My reports',
        icon: Flag,
        end: false,
        iconColor: 'text-[#E11D48]',
        activeBar: 'border-l-[#F43F5E]',
        activeBg: 'bg-gradient-to-r from-[#FFF1F2] to-[#FFE4E6]/60',
      },
      {
        to: '/owner/availability',
        label: 'Availability',
        icon: Clock,
        end: false,
        iconColor: 'text-[#0D9488]',
        activeBar: 'border-l-[#14B8A6]',
        activeBg: 'bg-gradient-to-r from-[#F0FDFA] to-[#CCFBF1]/60',
      },
    ],
  },
  {
    heading: 'Account',
    items: [
      {
        to: '/owner/application',
        label: 'Host application',
        icon: FileCheck2,
        end: false,
        iconColor: 'text-[#059669]',
        activeBar: 'border-l-[#10B981]',
        activeBg: 'bg-gradient-to-r from-[#ECFDF5] to-[#D1FAE5]/60',
      },
      {
        to: '/owner/account',
        label: 'Account',
        icon: Settings,
        end: false,
        iconColor: 'text-[#4F46E5]',
        activeBar: 'border-l-[#6366F1]',
        activeBg: 'bg-gradient-to-r from-[#EEF2FF] to-[#E0E7FF]/60',
      },
    ],
  },
];

const OWNER_NAV_ITEMS: OwnerNavItem[] = OWNER_NAV_GROUPS.flatMap((group) => group.items);

export function LayoutFrame({ kind }: { kind: 'Public' | 'Tenant' | 'Owner' }) {
  const auth = useOptionalAuth();
  const queryClient = useQueryClient();
  const unreadCount = useOptionalNotifications()?.unreadCount ?? 0;
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const { pathname } = useLocation();
  const mobileNavRef = useRef<HTMLElement | null>(null);
  const dashboard = kind === 'Owner';

  useEffect(() => {
    if (!dashboard || isDesktop) return;
    const active = mobileNavRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    active?.scrollIntoView?.({ inline: 'center', block: 'nearest' });
  }, [dashboard, isDesktop, pathname]);

  const cachedProfile =
    dashboard && auth?.user?.id
      ? queryClient.getQueryData<OwnProfileResponse>(ownerProfileQueryKey(auth.user.id))
      : undefined;
  const appStatus = cachedProfile?.account?.owner_application_status;
  const isApprovedOwner = appStatus === 'approved';

  return (
    <div
      className={cn(
        `layout layout-${kind.toLowerCase()} flex min-h-screen flex-col text-ink`,
        dashboard
          ? 'bg-[#F5F6FC] bg-[radial-gradient(950px_520px_at_12%_4%,rgba(109,74,255,0.08),transparent),radial-gradient(900px_520px_at_88%_12%,rgba(16,185,129,0.08),transparent),radial-gradient(750px_420px_at_70%_88%,rgba(59,130,246,0.05),transparent)]'
          : kind === 'Tenant'
            ? 'bg-[#F7F6FB]'
            : 'bg-canvas',
      )}
    >
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <PublicDiscoveryHeader />

      <div className="flex flex-1 flex-col pt-[var(--nav-offset)]">
        <VerifyEmailBanner />
        {auth?.errorMessage && (
          <p
            role="alert"
            className="max-w-none! bg-error-bg px-4 py-3 text-center text-sm font-medium text-error-text"
          >
            {auth.errorMessage}
          </p>
        )}

        <div
          className={cn(
            'flex-1',
            dashboard &&
              'mx-auto flex w-full max-w-[1360px] flex-col lg:grid lg:grid-cols-[204px_minmax(0,1fr)] lg:items-start lg:gap-5 lg:px-5 lg:py-6 xl:grid-cols-[232px_minmax(0,1fr)] xl:gap-7 xl:px-8',
          )}
        >
          {dashboard && !isDesktop && (
            /* Mobile/tablet sticky workspace quick-switcher with fade masks */
            <div className="sticky top-[var(--nav-offset)] z-30 border-b border-[#EAE7F2] bg-white/95 backdrop-blur-sm">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 z-10 w-4 bg-gradient-to-r from-white to-transparent"
              />
              <nav
                ref={mobileNavRef}
                aria-label="Owner workspace navigation"
                className="flex snap-x snap-mandatory scroll-px-4 items-center gap-1.5 overflow-x-auto px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {OWNER_NAV_ITEMS.map(({ to, label, icon: Icon, end, iconColor }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={end}
                    className={({ isActive }) =>
                      cn(
                        'inline-flex min-h-[38px] shrink-0 snap-center items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                        isActive
                          ? 'border-[#DDD6FE] bg-[#EFEAFE] font-semibold text-[#231E5C]'
                          : 'border-[#E7E5F0] bg-white text-[#475569] hover:bg-[#F7F6FA]',
                      )
                    }
                  >
                    <Icon className={cn('h-3.5 w-3.5 shrink-0', iconColor)} aria-hidden="true" />
                    <span>{label}</span>
                    {to === '/owner/notifications' && unreadCount > 0 && (
                      <span className="rounded-full bg-[#EC4899] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
                        {unreadCount}
                      </span>
                    )}
                  </NavLink>
                ))}
              </nav>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 z-10 w-6 bg-gradient-to-l from-white to-transparent"
              />
            </div>
          )}

          {dashboard && isDesktop && (
            /* Floating sticky rounded white sidebar card */
            <aside className="self-start rounded-2xl border border-[#EAE7F2] bg-white p-3 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_32px_-18px_rgba(35,30,92,0.12)] lg:sticky lg:top-[calc(var(--nav-offset)+16px)]">
              <nav aria-label="Owner management" className="flex flex-col gap-3">
                {OWNER_NAV_GROUPS.map((group) => (
                  <div key={group.heading} className="space-y-0.5">
                    <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#94A3B8]">
                      {group.heading}
                    </p>
                    {group.items.map(
                      ({ to, label, icon: Icon, end, iconColor, activeBar, activeBg }) => (
                        <NavLink
                          key={to}
                          to={to}
                          end={end}
                          className={({ isActive }) =>
                            cn(
                              'group flex min-h-9.5 items-center justify-between rounded-xl border-l-[3px] px-3 py-2 text-[13.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6]',
                              isActive
                                ? cn(activeBar, activeBg, 'font-semibold text-[#231E5C]')
                                : 'border-l-transparent text-[#475569] hover:bg-[#F4F3F8] hover:text-[#231E5C]',
                            )
                          }
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Icon
                              className={cn(
                                'h-4 w-4 shrink-0 transition-transform duration-150 motion-safe:group-hover:scale-110',
                                iconColor,
                              )}
                              aria-hidden="true"
                            />
                            <span className="truncate">{label}</span>
                          </span>
                          {to === '/owner/notifications' && unreadCount > 0 ? (
                            <span className="ml-1.5 rounded-full bg-[#FCE7F3] px-1.5 py-0.5 text-[10.5px] font-semibold leading-none tabular-nums text-[#BE185D]">
                              {unreadCount}
                            </span>
                          ) : null}
                        </NavLink>
                      ),
                    )}
                  </div>
                ))}
              </nav>

              <div className="mt-3 border-t border-[#EAE7F2] pt-3">
                <div
                  className={cn(
                    'flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold',
                    isApprovedOwner
                      ? 'border-[#A7F3D0] bg-[#ECFDF5]/70 text-[#047857]'
                      : 'border-[#EAE7F2] bg-[#FAF9FC] text-[#475569]',
                  )}
                >
                  {isApprovedOwner ? (
                    <span
                      aria-hidden="true"
                      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#059669] text-white"
                    >
                      <Check className="h-2.5 w-2.5 stroke-[3]" />
                    </span>
                  ) : (
                    <span
                      aria-hidden="true"
                      className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#EFEAFE] text-[#5B3FF6]"
                    >
                      <ShieldCheck className="h-2.5 w-2.5" />
                    </span>
                  )}
                  <span className="truncate">
                    {isApprovedOwner ? 'Verified Host · Sikkim' : 'Owner Workspace'}
                  </span>
                </div>
              </div>
            </aside>
          )}

          <main
            id="main-content"
            tabIndex={-1}
            className={cn(
              'min-w-0 flex-1 focus:outline-none',
              dashboard
                ? 'px-3.5 py-5 sm:px-6 lg:px-0 lg:py-0'
                : 'mx-auto w-full max-w-[1280px] px-3.5 py-6 sm:px-6 lg:px-8',
            )}
          >
            <Outlet />
          </main>
        </div>
      </div>

      <PublicFooter />
    </div>
  );
}
