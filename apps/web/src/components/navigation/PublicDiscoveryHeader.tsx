import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import {
  CalendarClock,
  Building2,
  Compass,
  Heart,
  LogOut,
  Menu,
  Plus,
  Shield,
  User,
} from 'lucide-react';
import { BrandWordmark } from '../brand/BrandWordmark';
import { NotificationBell } from './NotificationBell';
import { Button } from '../ui/button';
import { Drawer } from '../ui/drawer';
import { useOptionalAuth } from '../../lib/auth-store';
import { ownerEntryPath, roleHomePath } from '../../lib/auth-api';
import { cn } from '../../lib/utils';

export interface PublicDiscoveryHeaderProps {
  showOffersLink?: boolean;
}

export function PublicDiscoveryHeader({ showOffersLink = false }: PublicDiscoveryHeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const navigating = useRef(false);
  const { pathname } = useLocation();
  const auth = useOptionalAuth();
  const status = auth?.status ?? 'guest';
  const user = auth?.user ?? null;
  const adminMfaVerified = auth?.adminMfaVerified ?? false;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleLogout = async () => {
    setMobileMenuOpen(false);
    if (auth) {
      await auth.logout();
    }
  };

  // Owner-only routes: no owner link for signed-in tenants or admins (see ownerEntryPath).
  const ownerLink = ownerEntryPath(user?.role);

  // Students have no workspace page: `/tenant` opens Search, which this header already links to.
  const isTenant = user?.role === 'tenant';
  const accountPath = isTenant ? '/tenant/profile' : roleHomePath(user?.role, adminMfaVerified);
  const accountLabel = isTenant ? 'My profile' : 'My workspace';

  const isHomeOverlay = pathname === '/';

  return (
    <header
      role="banner"
      className={cn(
        'z-40 w-full text-white transition-all duration-200',
        isHomeOverlay ? 'fixed top-0 inset-x-0' : 'sticky top-0',
        isHomeOverlay && !scrolled
          ? 'border-b-0 bg-transparent shadow-none'
          : 'border-b border-white/10 bg-[#18133A]/95 backdrop-blur-md',
        scrolled && 'shadow-lg shadow-black/25',
      )}
    >
      <div className="mx-auto flex min-h-[76px] max-w-[1280px] flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2 sm:px-6 lg:px-8">
        <Link
          to="/"
          className="flex min-w-0 max-w-full flex-wrap items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
          aria-label="DormioStay home"
        >
          <img
            src="/assets/dormiostay-logo.png"
            alt=""
            width={36}
            height={36}
            fetchPriority="low"
            decoding="async"
            className="h-9 w-9 rounded-xl bg-white/10 object-contain p-0.5"
          />
          <span className="flex flex-col leading-none">
            <BrandWordmark variant="dark" size="sm" showPeriod />
            <span className="mt-0.5 hidden text-[10px] font-medium tracking-wide text-[#C4B5FD]/85 sm:block">
              PGs · Hostels · Co-living
            </span>
          </span>
        </Link>

        <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-6">
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              cn(
                'py-2 text-sm font-medium transition-colors border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]',
                isActive
                  ? 'border-[#C4B5FD] text-white'
                  : 'border-transparent text-white/80 hover:text-white',
              )
            }
          >
            Home
          </NavLink>
          <NavLink
            to="/search"
            className={({ isActive }) =>
              cn(
                'py-2 text-sm font-medium transition-colors border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]',
                isActive
                  ? 'border-[#C4B5FD] text-white'
                  : 'border-transparent text-white/85 hover:text-white',
              )
            }
          >
            Explore Stays
          </NavLink>
          {showOffersLink && (
            <a
              href="/#offers"
              className="py-2 text-sm font-medium text-white/85 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
            >
              Offers
            </a>
          )}
          <a
            href="/#how-it-works"
            className="py-2 text-sm font-medium text-white/85 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
          >
            How It Works
          </a>
          {ownerLink && (
            <Link
              to={ownerLink}
              className="py-2 text-sm font-medium text-white/85 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
            >
              For Owners
            </Link>
          )}
        </nav>

        <div className="hidden lg:flex items-center gap-2.5">
          {status === 'authenticated' && user ? (
            <>
              {user.role === 'tenant' && (
                <Link
                  to="/tenant/saved"
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
                >
                  <Heart className="h-3.5 w-3.5 text-[#C4B5FD]" aria-hidden="true" />
                  <span>Saved</span>
                </Link>
              )}
              {user.role === 'tenant' && (
                <Link
                  to="/tenant/visits"
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
                >
                  <CalendarClock className="h-3.5 w-3.5 text-[#C4B5FD]" aria-hidden="true" />
                  <span>Visits</span>
                </Link>
              )}
              <Link
                to={accountPath}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
              >
                {user.role === 'admin' ? (
                  <Shield className="h-3.5 w-3.5 text-[#C4B5FD]" aria-hidden="true" />
                ) : (
                  <User className="h-3.5 w-3.5 text-[#C4B5FD]" aria-hidden="true" />
                )}
                <span>{accountLabel}</span>
              </Link>
              <Button
                variant="ghost"
                onClick={() => void handleLogout()}
                className="text-white/85 hover:bg-white/10 hover:text-white"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign out
              </Button>
              <NotificationBell variant="dark" />
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="rounded-full border border-white/30 bg-white/5 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
              >
                Sign In
              </Link>
              <Link
                to={ownerLink ?? '/login'}
                className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#7C5CFC] to-[#6D4AFF] px-5 py-2 text-xs font-semibold text-white shadow-md shadow-[#6D4AFF]/30 transition-all hover:from-[#6D4AFF] hover:to-[#5B38F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>List Your Property</span>
              </Link>
            </>
          )}
        </div>

        <div className="flex min-w-0 max-w-full flex-wrap lg:hidden items-center gap-2">
          <NotificationBell variant="dark" />
          <Link
            to="/search"
            className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
          >
            <Compass className="h-3.5 w-3.5 text-[#C4B5FD]" aria-hidden="true" />
            Explore
          </Link>
          <Drawer
            title="DormioStay menu"
            description="Navigate public stays, owner onboarding, and your account."
            open={mobileMenuOpen}
            onOpenChange={setMobileMenuOpen}
            onCloseAutoFocus={(event) => {
              if (navigating.current) event.preventDefault();
              navigating.current = false;
            }}
            trigger={
              <Button
                variant="icon"
                aria-label="Open navigation menu"
                className="border-white/20 bg-white/10 text-white hover:bg-white/20"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </Button>
            }
          >
            <div className="flex flex-col gap-4 py-2">
              <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
                {[
                  { to: '/', label: 'Home' },
                  { to: '/search', label: 'Explore stays' },
                  ...(ownerLink ? [{ to: ownerLink, label: 'For owners' }] : []),
                ].map((item) => (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => {
                      navigating.current = item.to !== pathname;
                      setMobileMenuOpen(false);
                    }}
                    className={cn(
                      'rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors',
                      pathname === item.to
                        ? 'bg-primary-100 text-primary-900'
                        : 'text-ink hover:bg-surface-muted',
                    )}
                  >
                    {item.label}
                  </Link>
                ))}
              </nav>

              <div className="border-t border-border pt-4 flex flex-col gap-2">
                {status === 'authenticated' && user ? (
                  <>
                    {user.role === 'tenant' && (
                      <Link
                        to="/tenant/saved"
                        onClick={() => {
                          navigating.current = true;
                          setMobileMenuOpen(false);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border px-4 py-2.5 text-center text-sm font-semibold text-ink"
                      >
                        <Heart className="h-4 w-4" aria-hidden="true" />
                        <span>Saved properties</span>
                      </Link>
                    )}
                    {user.role === 'tenant' && (
                      <Link
                        to="/tenant/visits"
                        onClick={() => {
                          navigating.current = true;
                          setMobileMenuOpen(false);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-border px-4 py-2.5 text-center text-sm font-semibold text-ink"
                      >
                        <CalendarClock className="h-4 w-4" aria-hidden="true" />
                        <span>My visits</span>
                      </Link>
                    )}
                    <Link
                      to={accountPath}
                      onClick={() => {
                        navigating.current = true;
                        setMobileMenuOpen(false);
                      }}
                      className="rounded-xl bg-primary-600 px-4 py-2.5 text-center text-sm font-semibold text-white"
                    >
                      {accountLabel}
                    </Link>
                    <Button variant="secondary" onClick={() => void handleLogout()}>
                      Sign out
                    </Button>
                  </>
                ) : (
                  <>
                    <Link
                      to="/login"
                      onClick={() => {
                        navigating.current = true;
                        setMobileMenuOpen(false);
                      }}
                      className="rounded-xl border border-border px-4 py-2.5 text-center text-sm font-semibold text-ink"
                    >
                      Sign in
                    </Link>
                    <Link
                      to={ownerLink ?? '/login'}
                      onClick={() => {
                        navigating.current = true;
                        setMobileMenuOpen(false);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white"
                    >
                      <Building2 className="h-4 w-4" aria-hidden="true" />
                      <span>List your property</span>
                    </Link>
                  </>
                )}
              </div>
            </div>
          </Drawer>
        </div>
      </div>
    </header>
  );
}
