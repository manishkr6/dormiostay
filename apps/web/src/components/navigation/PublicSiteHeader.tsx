import { useState } from 'react';
import { Link } from 'react-router';
import {
  Menu,
  Home,
  MapPin,
  Compass,
  Building2,
  User,
  Sparkles,
  LayoutGrid,
  ChevronDown,
  LogOut,
  Shield,
} from 'lucide-react';
import { Button } from '../ui/button';
import { Drawer } from '../ui/drawer';
import { BrandWordmark } from '../brand/BrandWordmark';
import { useOptionalAuth } from '../../lib/auth-store';
import { roleHomePath } from '../../lib/auth-api';
import { cn } from '../../lib/utils';

export interface PublicSiteHeaderProps {
  onOpenAuth?: (mode: 'login' | 'signup') => void;
  onNavigateSection?: (sectionId: string) => void;
  className?: string;
  activeSection?: string;
}

export function PublicSiteHeader({
  onOpenAuth,
  onNavigateSection,
  className,
  activeSection = 'explore',
}: PublicSiteHeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const auth = useOptionalAuth();
  const status = auth?.status ?? 'guest';
  const user = auth?.user ?? null;
  const adminMfaVerified = auth?.adminMfaVerified ?? false;

  const handleOpenAuth = (mode: 'login' | 'signup') => {
    if (onOpenAuth) {
      onOpenAuth(mode);
    } else if (typeof window !== 'undefined') {
      window.location.assign(mode === 'signup' ? '/signup' : '/login');
    }
  };

  const handleLogout = async () => {
    setMobileMenuOpen(false);
    if (auth) {
      await auth.logout();
    }
    if (typeof window !== 'undefined' && !auth) {
      window.location.assign('/login');
    }
  };

  const navItems = [
    { id: 'explore', label: 'Explore PGs', icon: Compass, href: '#explore-listings' },
    { id: 'categories', label: 'Categories', icon: LayoutGrid, href: '#stay-categories' },
    { id: 'locations', label: 'Locations', icon: MapPin, href: '#popular-locations' },
    { id: 'how-it-works', label: 'How it works', icon: Sparkles, href: '#how-it-works' },
    { id: 'owners', label: 'For Owners', icon: Building2, href: '#for-owners' },
  ];

  const handleLinkClick = (id: string, href: string) => {
    setMobileMenuOpen(false);
    if (onNavigateSection) {
      onNavigateSection(id);
    } else {
      const el = document.querySelector(href);
      el?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <header
      role="banner"
      className={cn(
        'sticky top-0 z-40 w-full border-b border-border bg-surface/95 backdrop-blur-md transition-colors',
        className,
      )}
    >
      <div className="mx-auto flex h-20 max-w-[1240px] items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Brand Logo & Tagline */}
        <div className="flex items-center gap-6 lg:gap-8">
          <a
            href="/"
            className="flex items-center gap-3 transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2 rounded-md"
            aria-label="DormioStay Homepage"
          >
            {/* Stylized Purple House Logo Icon */}
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F3F0FF] p-1.5 ring-1 ring-[#7C3AED]/20">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                <path
                  d="M3 10.5L12 3L21 10.5V20C21 20.5523 20.5523 21 20 21H4C3.44772 21 3 20.5523 3 20V10.5Z"
                  stroke="#7C3AED"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M9 21V12H15V21"
                  stroke="#7C3AED"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <div className="flex flex-col">
              <BrandWordmark variant="light" size="md" />
              <span className="text-[11px] font-medium text-[#64748B] mt-0.5 tracking-wide">
                PGs • Hostels • Co-living
              </span>
            </div>
          </a>

          {/* Desktop Navigation */}
          <nav aria-label="Main navigation" className="hidden items-center gap-1 lg:flex">
            {navItems.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <a
                  key={item.id}
                  href={item.href}
                  onClick={(e) => {
                    e.preventDefault();
                    handleLinkClick(item.id, item.href);
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-[#F3F0FF] text-[#7C3AED] font-semibold'
                      : 'text-ink/80 hover:bg-surface-muted hover:text-ink',
                  )}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <item.icon className="h-4 w-4 text-muted" aria-hidden="true" />
                  {item.label}
                </a>
              );
            })}
          </nav>
        </div>

        {/* Desktop Actions & Location Selector */}
        <div className="hidden items-center gap-3 md:flex">
          {/* Location Selector Pill */}
          <button
            type="button"
            className="hidden items-center gap-1.5 rounded-full border border-border bg-[#F8FAFC] px-3.5 py-1.5 text-xs font-semibold text-[#1E293B] hover:bg-[#F1F5F9] transition-colors xl:inline-flex"
            aria-label="Current marketplace location: Gangtok, Sikkim"
          >
            <MapPin className="h-3.5 w-3.5 text-[#7C3AED]" aria-hidden="true" />
            <span>Gangtok, Sikkim</span>
            <ChevronDown className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
          </button>

          {status === 'authenticated' && user ? (
            <div className="flex items-center gap-2">
              <Link
                to={roleHomePath(user.role, adminMfaVerified)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F3F0FF] px-3 py-1.5 text-xs font-semibold text-[#312E81] hover:bg-[#EDE9FE] transition-colors"
              >
                {user.role === 'admin' ? (
                  <Shield className="h-3.5 w-3.5 text-[#7C3AED]" aria-hidden="true" />
                ) : (
                  <User className="h-3.5 w-3.5 text-[#7C3AED]" aria-hidden="true" />
                )}
                <span>
                  {user.role === 'admin'
                    ? adminMfaVerified
                      ? 'Admin Workspace'
                      : 'Complete Admin MFA'
                    : user.role === 'owner'
                      ? 'Owner Portal'
                      : 'Student Dashboard'}
                </span>
              </Link>
              <Button
                variant="ghost"
                size="small"
                onClick={() => void handleLogout()}
                className="text-ink font-medium hover:text-error"
                aria-label="Sign out of DormioStay"
              >
                <LogOut className="mr-1.5 h-4 w-4 text-muted" aria-hidden="true" />
                Log out
              </Button>
            </div>
          ) : (
            <>
              <Button
                variant="ghost"
                size="small"
                onClick={() => handleOpenAuth('login')}
                className="text-ink font-medium hover:text-primary-900"
                aria-label="Log in to DormioStay account"
              >
                <User className="mr-1.5 h-4 w-4 text-muted" aria-hidden="true" />
                Log in
              </Button>

              <Button
                variant="primary"
                size="small"
                onClick={() => handleOpenAuth('signup')}
                className="shadow-sm bg-[#7C3AED] hover:bg-[#6D28D9] text-white"
                aria-label="Sign up for DormioStay or list your PG property"
              >
                <Home className="mr-1.5 h-4 w-4" aria-hidden="true" />
                List your stay
              </Button>
            </>
          )}
        </div>

        {/* Mobile Hamburger Drawer */}
        <div className="flex items-center gap-2 md:hidden">
          {status === 'authenticated' && user ? (
            <Button
              variant="ghost"
              size="small"
              onClick={() => void handleLogout()}
              className="px-2 text-xs font-semibold text-primary-900"
            >
              Log out
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="small"
              onClick={() => handleOpenAuth('login')}
              className="px-2 text-xs font-semibold text-primary-900"
            >
              Log in
            </Button>
          )}

          <Drawer
            open={mobileMenuOpen}
            onOpenChange={setMobileMenuOpen}
            title="DormioStay Navigation"
            description="Explore verified student PGs and campus living in Sikkim."
            trigger={
              <Button
                variant="icon"
                aria-label="Open mobile navigation menu"
                className="h-11 w-11 rounded-lg"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </Button>
            }
          >
            <div className="flex flex-col gap-6 py-2">
              <nav aria-label="Mobile navigation links" className="flex flex-col gap-1">
                {navItems.map((item) => (
                  <a
                    key={item.id}
                    href={item.href}
                    onClick={(e) => {
                      e.preventDefault();
                      handleLinkClick(item.id, item.href);
                    }}
                    className="flex items-center gap-3 rounded-xl px-4 py-3 text-base font-medium text-ink hover:bg-primary-100/50 hover:text-primary-900 transition-colors"
                  >
                    <item.icon className="h-5 w-5 text-primary-600" aria-hidden="true" />
                    <span>{item.label}</span>
                  </a>
                ))}
              </nav>

              <hr className="border-border" />

              <div className="flex flex-col gap-3">
                {status === 'authenticated' && user ? (
                  <>
                    <Link
                      to={roleHomePath(user.role, adminMfaVerified)}
                      onClick={() => setMobileMenuOpen(false)}
                      className="inline-flex items-center justify-center rounded-xl bg-[#7C3AED] px-4 py-2.5 text-sm font-semibold text-white"
                    >
                      Go to{' '}
                      {user.role === 'owner'
                        ? 'Owner Portal'
                        : user.role === 'admin'
                          ? 'Admin'
                          : 'Dashboard'}
                    </Link>
                    <Button
                      variant="secondary"
                      className="w-full justify-center"
                      onClick={() => void handleLogout()}
                    >
                      <LogOut className="mr-2 h-4 w-4" aria-hidden="true" />
                      Log out
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      variant="primary"
                      className="w-full justify-center"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        handleOpenAuth('signup');
                      }}
                    >
                      <Home className="mr-2 h-4 w-4" aria-hidden="true" />
                      List your property
                    </Button>
                    <Button
                      variant="secondary"
                      className="w-full justify-center"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        handleOpenAuth('login');
                      }}
                    >
                      <User className="mr-2 h-4 w-4" aria-hidden="true" />
                      Student & Host Login
                    </Button>
                  </>
                )}
              </div>

              <div className="rounded-xl bg-surface-muted p-4 text-xs text-muted">
                <p className="font-semibold text-ink">ICFAI Student Support</p>
                <p className="mt-1">
                  Need help finding accommodation near Tadong or Majhitar? Contact our campus
                  student coordinator.
                </p>
              </div>
            </div>
          </Drawer>
        </div>
      </div>
    </header>
  );
}
