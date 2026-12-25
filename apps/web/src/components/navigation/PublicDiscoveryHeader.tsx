import { Link, NavLink } from 'react-router';
import {
  Building2,
  CalendarClock,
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
import { ownerEntryPath, roleHomePath } from '../../lib/auth-api';
import { cn } from '../../lib/utils';

export interface PublicDiscoveryHeaderProps {
  showOffersLink?: boolean;
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2';
const NAV_PILL_BASE = cn(
  'inline-flex items-center gap-1.5 h-9 whitespace-nowrap rounded-full border px-3 text-[13px] font-medium transition-colors duration-200 xl:px-4',
  FOCUS_RING,
);
const NAV_PILL_ACTIVE =
  'border-[#E5E2F2] bg-white font-semibold text-[#1E1B4B] shadow-sm [&_svg]:text-[#6D4AFF]';
const NAV_PILL_INACTIVE =
  'border-transparent text-[#334155] hover:bg-[#EAE7F5] hover:text-[#1E1B4B]';
const ACCOUNT_PILL = cn(
  'inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E7E5F0] bg-white px-3 text-[13px] font-semibold text-[#1E1B4B] transition-colors hover:bg-[#F4F3F8] lg:max-[1279px]:[&_svg]:hidden xl:px-3.5',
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

export function PublicDiscoveryHeader({ showOffersLink = false }: PublicDiscoveryHeaderProps) {
  const auth = useOptionalAuth();
  const status = auth?.status ?? 'guest';
  const user = auth?.user ?? null;
  const adminMfaVerified = auth?.adminMfaVerified ?? false;

  // Owner-only routes: no owner link for signed-in tenants or admins (see ownerEntryPath).
  const ownerLink = ownerEntryPath(user?.role);

  // Students have no workspace page: `/tenant` opens Search, which this header already links to.
  const isTenant = user?.role === 'tenant';
  const accountPath = isTenant ? '/tenant/profile' : roleHomePath(user?.role, adminMfaVerified);
  const accountLabel = isTenant ? 'My profile' : 'My workspace';

  return (
    <header
      role="banner"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 px-3 pt-3 text-[#1E1B4B] sm:px-5 md:pt-4 lg:px-6"
    >
      <div className="pointer-events-auto mx-auto flex h-[60px] max-w-[1320px] items-center justify-between gap-3 rounded-2xl border border-[#E7E5F0] bg-white px-2.5 shadow-[0_8px_28px_rgba(15,23,42,0.08)] sm:px-4 md:h-16 md:rounded-full">
        <Link
          to="/"
          className={cn(
            'flex min-w-0 shrink-0 items-center gap-2.5 rounded-full [--brand-wordmark-dormio-light:#1E1B4B] sm:gap-3',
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
            className="h-10 w-10 rounded-full object-cover ring-1 ring-[#E7E5F0]"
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
                // The signed-in links need this room on small laptops.
                user && 'lg:max-[1279px]:hidden',
              )}
            >
              PGS · HOSTELS · CO-LIVING
            </span>
          </span>
        </Link>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-1 rounded-full border border-[#E7E5F0] bg-[#F4F3F8] p-1.5 lg:flex"
        >
          {NAV_LINKS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                cn(
                  NAV_PILL_BASE,
                  isActive ? NAV_PILL_ACTIVE : NAV_PILL_INACTIVE,
                  user ? 'lg:max-[1279px]:[&_svg]:hidden' : 'lg:max-[1099px]:[&_svg]:hidden',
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

        <div className="hidden lg:flex shrink-0 items-center gap-2">
          {status === 'authenticated' && user ? (
            <>
              {user.role === 'tenant' && (
                <Link to="/tenant/saved" className={ACCOUNT_PILL}>
                  <Heart className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
                  <span>Saved</span>
                </Link>
              )}
              {user.role === 'tenant' && (
                <Link to="/tenant/visits" className={ACCOUNT_PILL}>
                  <CalendarClock className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
                  <span>Visits</span>
                </Link>
              )}
              <Link to={accountPath} className={ACCOUNT_PILL}>
                {user.role === 'admin' ? (
                  <Shield className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
                ) : (
                  <User className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
                )}
                <span>{accountLabel}</span>
              </Link>
              <Button
                variant="ghost"
                onClick={() => void auth?.logout()}
                className="h-9 min-h-0 whitespace-nowrap rounded-full px-3 text-[13px] text-[#334155] lg:max-[1279px]:[&_svg]:hidden hover:bg-[#F4F3F8] hover:text-[#1E1B4B]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign out
              </Button>
              <NotificationBell />
            </>
          ) : (
            <>
              <Link
                to="/login"
                className={cn(
                  'inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] font-semibold text-[#1E1B4B] transition-colors hover:bg-[#F4F3F8]',
                  FOCUS_RING,
                )}
              >
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign In</span>
              </Link>
              <Link
                to={ownerLink ?? '/login'}
                className={cn(
                  'inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#6D4AFF] px-5 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-[#5B38F5]',
                  FOCUS_RING,
                )}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>List Your Property</span>
              </Link>
            </>
          )}
        </div>

        <div className="flex min-w-0 shrink-0 lg:hidden items-center gap-1.5 sm:gap-2">
          <NotificationBell />
          <Link to="/search" className={cn(ACCOUNT_PILL, 'max-sm:hidden')}>
            <Compass className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
            <span>Explore</span>
          </Link>
          <MobileMenu
            links={NAV_LINKS}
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
