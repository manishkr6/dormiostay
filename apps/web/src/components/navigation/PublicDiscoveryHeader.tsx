import { useEffect, useId, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import {
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Heart,
  Home,
  Info,
  LogOut,
  Plus,
  Shield,
  User,
} from 'lucide-react';
import { LEGAL_DOCUMENTS } from '../../../../legal-content';
import { BrandWordmark } from '../brand/BrandWordmark';
import { MobileMenu } from './MobileMenu';
import { NotificationBell } from './NotificationBell';
import { Button } from '../ui/button';
import { useOptionalAuth } from '../../lib/auth-store';
import { useSavedProperties } from '../../lib/saved-properties-store';
import { ownerEntryPath, roleHomePath, type UserResponse } from '../../lib/auth-api';
import { cn } from '../../lib/utils';

export interface PublicDiscoveryHeaderProps {
  showOffersLink?: boolean;
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5B3FF6] focus-visible:ring-offset-2';
const NAV_PILL_BASE = cn(
  'inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-medium transition-colors duration-200 xl:px-4',
  FOCUS_RING,
);
const NAV_PILL_ACTIVE =
  'border-[#DDD6FE] bg-[#EFEBFD] font-semibold text-[#5B3FF6] shadow-[0_1px_2px_rgba(91,63,246,0.12)] [&_svg]:text-[#5B3FF6]';
const NAV_PILL_INACTIVE =
  'border-transparent text-[#475569] hover:bg-white/80 hover:text-[#231E5C]';
const ACCOUNT_PILL = cn(
  'inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#EAE7F2] bg-white px-3 text-[13px] font-semibold text-[#231E5C] transition-colors hover:bg-[#F7F6FB] lg:max-[1279px]:[&_svg]:hidden xl:px-3.5',
  FOCUS_RING,
);

const NAV_LINKS = [
  { to: '/', label: 'Home', hint: 'Featured stays & campus search', icon: Home },
  {
    to: LEGAL_DOCUMENTS.about.path,
    label: 'About Us',
    hint: 'How DormioStay works in Sikkim',
    icon: Info,
  },
  { to: '/search', label: 'Explore Stays', hint: 'Browse PGs, hostels & co-living', icon: Compass },
  {
    to: '/for-owners',
    label: 'For Owners',
    hint: 'Benefits, login & verification',
    icon: Building2,
  },
] as const;

const TENANT_MENU_ITEMS = [
  {
    to: '/tenant/saved',
    label: 'Saved',
    icon: Heart,
    iconBg: 'bg-[#FDF2F8] text-[#DB2777]',
    activeIconBg: 'bg-[#DB2777] text-white',
    hoverRow: 'hover:bg-[#FDF2F8]/70',
  },
  {
    to: '/tenant/visits',
    label: 'Visits',
    icon: CalendarClock,
    iconBg: 'bg-[#FFFBEB] text-[#D97706]',
    activeIconBg: 'bg-[#D97706] text-white',
    hoverRow: 'hover:bg-[#FFFBEB]/80',
  },
  {
    to: '/tenant/profile',
    label: 'My profile',
    icon: User,
    iconBg: 'bg-[#EFEBFD] text-[#5B3FF6]',
    activeIconBg: 'bg-[#5B3FF6] text-white',
    hoverRow: 'hover:bg-[#F5F2FF]',
  },
] as const;

function getInitials(fullName: string | null | undefined, email: string): string {
  const cleaned = fullName?.trim();
  if (cleaned) {
    const parts = cleaned.split(/\s+/).filter(Boolean);
    const first = parts[0]?.[0] ?? '';
    const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
    const letters = `${first}${last}`.toUpperCase();
    if (letters) return letters;
  }
  return email.trim().charAt(0).toUpperCase() || '';
}

function TenantAccountMenu({
  user,
  fullName,
  onSignOut,
}: {
  user: UserResponse;
  fullName: string | null;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const savedCtx = useSavedProperties();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const { pathname } = useLocation();
  const initials = getInitials(fullName, user.email);
  const displayName = fullName?.trim() || user.email;
  const savedCount =
    savedCtx?.list.status === 'success' ? (savedCtx.list.data?.items.length ?? 0) : 0;

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const items = Array.from(
          menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
        );
        if (items.length === 0) return;
        event.preventDefault();
        const activeIndex = items.indexOf(document.activeElement as HTMLElement);
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const nextIndex =
          activeIndex === -1
            ? delta === 1
              ? 0
              : items.length - 1
            : (activeIndex + delta + items.length) % items.length;
        items[nextIndex]?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Account menu for ${displayName}`}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[#E6E2F0] bg-white pl-1 pr-2.5 text-[#231E5C] shadow-[0_1px_2px_rgba(35,30,92,0.05)] transition-all hover:border-[#CFC8E8] hover:bg-[#FAF9FE]',
          open && 'border-[#C4B5FD] bg-[#F7F5FF] ring-2 ring-[#EFEBFD]',
          FOCUS_RING,
        )}
      >
        <span className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#5B3FF6] to-[#34258F] text-xs font-bold tracking-tight text-white shadow-xs">
          <span aria-hidden="true">{initials || <User className="h-4 w-4" />}</span>
          {user.email_verified && (
            <span
              aria-hidden="true"
              className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-[#10B981] ring-2 ring-white"
            />
          )}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'h-3.5 w-3.5 text-[#64748B] transition-transform duration-200',
            open && 'rotate-180 text-[#5B3FF6]',
          )}
        />
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Account menu"
          className="absolute right-0 top-[calc(100%+12px)] z-50 w-72 rounded-2xl border border-[#E5E1F2] bg-white p-2 shadow-[0_22px_50px_-14px_rgba(35,30,92,0.28),0_4px_14px_-4px_rgba(35,30,92,0.08)]"
        >
          {/* Identity Card Header */}
          <div className="mb-2 flex items-center gap-3 rounded-xl border border-[#EBE6FA] bg-gradient-to-br from-[#F5F2FF] via-[#FAF9FF] to-white p-3">
            <span className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#5B3FF6] to-[#34258F] text-sm font-bold text-white shadow-xs">
              <span aria-hidden="true">{initials || <User className="h-4 w-4" />}</span>
              {user.email_verified && (
                <span
                  aria-hidden="true"
                  className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#10B981] text-white ring-2 ring-white"
                >
                  <Check className="h-2.5 w-2.5 stroke-[3]" />
                </span>
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-[13.5px] font-semibold text-[#1E1B4B]">
                  {fullName?.trim() || 'Student account'}
                </p>
                <span className="shrink-0 rounded-full bg-[#EFEBFD] px-2 py-0.5 text-[10px] font-semibold text-[#5B3FF6]">
                  Student
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11.5px] text-[#64748B]">{user.email}</p>
            </div>
          </div>

          {/* Navigation Items */}
          <div className="space-y-1">
            {TENANT_MENU_ITEMS.map(({ to, label, icon: Icon, iconBg, activeIconBg, hoverRow }) => {
              const isCurrent = pathname === to;
              return (
                <Link
                  key={to}
                  to={to}
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className={cn(
                    'group flex items-center justify-between gap-2.5 rounded-xl border px-2.5 py-2 text-[13px] transition-colors',
                    FOCUS_RING,
                    isCurrent
                      ? 'border-[#E2DCFB] bg-[#F5F2FF] font-semibold text-[#231E5C]'
                      : cn('border-transparent font-medium text-[#231E5C]', hoverRow),
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-transform duration-150 group-hover:scale-105',
                        isCurrent ? activeIconBg : iconBg,
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="truncate">{label}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {to === '/tenant/saved' && savedCount > 0 && (
                      <span
                        aria-hidden="true"
                        className="rounded-full bg-[#FCE7F3] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#BE185D]"
                      >
                        {savedCount}
                      </span>
                    )}
                    <ChevronRight
                      aria-hidden="true"
                      className={cn(
                        'h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5',
                        isCurrent ? 'text-[#5B3FF6]' : 'text-[#94A3B8]',
                      )}
                    />
                  </span>
                </Link>
              );
            })}
          </div>

          <div role="separator" className="my-2 h-px bg-[#EFEBF7]" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onSignOut();
            }}
            className={cn(
              'group flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium text-[#475569] transition-colors hover:bg-[#FEF2F2] hover:text-[#B91C1C]',
              FOCUS_RING,
            )}
          >
            <span
              aria-hidden="true"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FEF2F2] text-[#DC2626] transition-transform duration-150 group-hover:scale-105"
            >
              <LogOut className="h-4 w-4" />
            </span>
            <span>Sign out</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function PublicDiscoveryHeader({ showOffersLink = false }: PublicDiscoveryHeaderProps) {
  const auth = useOptionalAuth();
  const status = auth?.status ?? 'guest';
  const user = auth?.user ?? null;
  const adminMfaVerified = auth?.adminMfaVerified ?? false;

  // Owner-only routes: no owner link for signed-in tenants or admins (see ownerEntryPath).
  const ownerLink = ownerEntryPath(user?.role);

  const isTenant = status === 'authenticated' && user?.role === 'tenant';
  const accountPath = isTenant ? '/tenant/profile' : roleHomePath(user?.role, adminMfaVerified);
  const accountLabel = isTenant ? 'My profile' : 'My workspace';
  const visibleNavLinks = isTenant
    ? NAV_LINKS.filter((item) => item.to !== '/for-owners')
    : NAV_LINKS;

  return (
    <header
      role="banner"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 px-3 pt-3 text-[#231E5C] sm:px-5 md:pt-4 lg:px-6"
    >
      <div className="pointer-events-auto mx-auto flex h-[60px] max-w-[1320px] items-center justify-between gap-3 rounded-2xl border border-[#EAE7F2] bg-white/95 px-2.5 shadow-[0_8px_28px_rgba(35,30,92,0.08)] backdrop-blur-md sm:px-4 md:h-16 md:rounded-full">
        <Link
          to="/"
          className={cn(
            'flex min-w-0 shrink-0 items-center gap-2.5 rounded-full sm:gap-3',
            FOCUS_RING,
          )}
          aria-label="DormioStay home"
        >
          <img
            src="/assets/dormiostay-logo.png"
            alt=""
            width={40}
            height={40}
            fetchPriority="low"
            decoding="async"
            className="h-10 w-10 shrink-0 rounded-full object-cover ring-1 ring-[#EAE7F2]"
          />
          <span className="flex flex-col leading-none">
            <BrandWordmark
              variant="light"
              size="sm"
              showPeriod
              className="sm:text-xl sm:leading-none"
            />
            <span
              className={cn(
                'mt-1 hidden whitespace-nowrap text-[9.5px] font-medium uppercase tracking-[0.14em] text-[#64748B] sm:block',
                // Keep comfortable breathing room on compact laptops for owner/admin controls.
                user && !isTenant && 'lg:max-[1279px]:hidden',
              )}
            >
              PGS · HOSTELS · CO-LIVING
            </span>
          </span>
        </Link>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-1 rounded-full border border-[#EAE7F2] bg-[#F7F6FB] p-1 lg:flex"
        >
          {visibleNavLinks.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                cn(
                  NAV_PILL_BASE,
                  isActive ? NAV_PILL_ACTIVE : NAV_PILL_INACTIVE,
                  user && !isTenant
                    ? 'lg:max-[1279px]:[&_svg]:hidden'
                    : 'lg:max-[1099px]:[&_svg]:hidden',
                )
              }
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
          {showOffersLink && (
            <a href="/#offers" className={cn(NAV_PILL_BASE, NAV_PILL_INACTIVE)}>
              Offers
            </a>
          )}
        </nav>

        <div className="hidden shrink-0 items-center gap-2 lg:flex">
          {status === 'authenticated' && user ? (
            isTenant ? (
              <>
                <NotificationBell />
                <TenantAccountMenu
                  user={user}
                  fullName={auth?.profile?.full_name ?? null}
                  onSignOut={() => void auth?.logout()}
                />
              </>
            ) : (
              <>
                <NotificationBell />
                <Link to={accountPath} className={ACCOUNT_PILL}>
                  {user.role === 'admin' ? (
                    <Shield className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
                  ) : (
                    <User className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
                  )}
                  <span>{accountLabel}</span>
                </Link>
                <Button
                  variant="ghost"
                  onClick={() => void auth?.logout()}
                  className="h-9 min-h-0 whitespace-nowrap rounded-full px-3 text-[13px] text-[#334155] hover:bg-[#F7F6FB] hover:text-[#231E5C] lg:max-[1279px]:[&_svg]:hidden"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign out
                </Button>
              </>
            )
          ) : (
            <>
              <Link
                to="/login"
                className={cn(
                  'inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold text-[#231E5C] transition-colors hover:bg-[#F7F6FB]',
                  FOCUS_RING,
                )}
              >
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign In</span>
              </Link>
              <Link
                to={ownerLink ?? '/login'}
                className={cn(
                  'inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#5B3FF6] px-5 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-[#4B31E0]',
                  FOCUS_RING,
                )}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>List Your Property</span>
              </Link>
            </>
          )}
        </div>

        <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2 lg:hidden">
          <NotificationBell />
          <Link to="/search" className={cn(ACCOUNT_PILL, 'max-sm:hidden')}>
            <Compass className="h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
            <span>Explore</span>
          </Link>
          <MobileMenu
            links={visibleNavLinks}
            user={status === 'authenticated' ? user : null}
            fullName={auth?.profile?.full_name ?? null}
            accountPath={accountPath}
            accountLabel={isTenant ? 'My Profile' : 'My Workspace'}
            listPropertyPath={ownerLink ?? '/login'}
            onSignOut={() => void auth?.logout()}
          />
        </div>
      </div>
    </header>
  );
}
