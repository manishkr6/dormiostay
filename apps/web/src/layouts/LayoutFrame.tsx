import { useRef, useState, type MouseEvent } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useOptionalAuth } from '../lib/auth-store';
import { roleHomePath } from '../lib/auth-api';
import { Menu, ArrowUpRight } from 'lucide-react';
import { Drawer } from '../components/ui/drawer';
import { Button } from '../components/ui/button';
import { BrandWordmark } from '../components/brand/BrandWordmark';
import { NotificationBell } from '../components/navigation/NotificationBell';

const previews = [
  { to: '/showcase', label: 'UI kit' },
  { to: '/auth', label: 'Auth' },
  { to: '/tenant', label: 'Tenant' },
  { to: '/owner', label: 'Owner' },
  { to: '/admin', label: 'Admin' },
];
export function LayoutFrame({ kind }: { kind: 'Public' | 'Auth' | 'Tenant' | 'Owner' | 'Admin' }) {
  const auth = useOptionalAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const navigating = useRef(false);
  const dashboard = kind === 'Owner' || kind === 'Admin';
  const handleDrawerLinkClick = (event: MouseEvent<HTMLAnchorElement>, targetPath: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    navigating.current = menuOpen && targetPath !== pathname;
    setMenuOpen(false);
  };

  const navigation = (
    <nav aria-label="Foundation previews" className="preview-nav">
      {previews.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          onClick={(event) => handleDrawerLinkClick(event, item.to)}
        >
          {item.label}
        </NavLink>
      ))}
    </nav>
  );

  const accountActions = auth?.user ? (
    <div className="flex items-center gap-3 whitespace-nowrap">
      <NotificationBell />
      <Link
        to={roleHomePath(auth.user.role, auth.adminMfaVerified)}
        className="text-sm font-medium text-[#312E81] hover:text-[#6D4AFF]"
        onClick={(event) =>
          handleDrawerLinkClick(event, roleHomePath(auth.user!.role, auth.adminMfaVerified))
        }
      >
        My workspace
      </Link>
      {auth.user.role === 'tenant' && (
        <>
          <Link
            to="/tenant/saved"
            className="text-sm font-medium text-[#312E81] hover:text-[#6D4AFF]"
            onClick={(event) => handleDrawerLinkClick(event, '/tenant/saved')}
          >
            Saved
          </Link>
          <Link
            to="/tenant/visits"
            className="text-sm font-medium text-[#312E81] hover:text-[#6D4AFF]"
            onClick={(event) => handleDrawerLinkClick(event, '/tenant/visits')}
          >
            Visits
          </Link>
          <Link
            to="/tenant/reports"
            className="text-sm font-medium text-[#312E81] hover:text-[#6D4AFF]"
            onClick={(event) => handleDrawerLinkClick(event, '/tenant/reports')}
          >
            Reports
          </Link>
          <Link
            to="/tenant/profile"
            className="text-sm font-medium text-[#312E81] hover:text-[#6D4AFF]"
            onClick={(event) => handleDrawerLinkClick(event, '/tenant/profile')}
          >
            Profile
          </Link>
        </>
      )}
      {auth.user.role === 'owner' && kind !== 'Owner' && (
        <Link
          to="/owner/properties"
          className="text-sm font-medium text-[#312E81] hover:text-[#6D4AFF]"
          onClick={(event) => handleDrawerLinkClick(event, '/owner/properties')}
        >
          Properties
        </Link>
      )}
      <Button
        size="small"
        onClick={() => {
          setMenuOpen(false);
          void auth.logout();
        }}
      >
        Sign out
      </Button>
    </div>
  ) : (
    <Link
      to="/login"
      className="text-sm font-semibold text-[#312E81] hover:text-[#6D4AFF] whitespace-nowrap"
      onClick={(event) => handleDrawerLinkClick(event, '/login')}
    >
      Sign in
    </Link>
  );

  return (
    <div className={`layout layout-${kind.toLowerCase()}`}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="site-header">
        <div className="header-inner">
          <Link className="brand" to="/" aria-label="DormioStay home">
            <span className="brand-icon">
              <img src="/logo-icon.png" alt="" width={36} height={36} className="brand-icon-img" />
            </span>
            <BrandWordmark variant="light" size="sm" showPeriod />
          </Link>
          <div className="desktop-nav">
            <div className="flex items-center gap-5">
              {navigation}
              {accountActions}
            </div>
          </div>
          <div className="mobile-menu">
            <Drawer
              title="Layout previews"
              description="Explore the DormioStay frontend foundation."
              open={menuOpen}
              onOpenChange={setMenuOpen}
              onCloseAutoFocus={(event) => {
                // A route change focuses the destination main. Escape and ordinary
                // dismissal still return focus to the navigation trigger.
                if (navigating.current) event.preventDefault();
                navigating.current = false;
              }}
              trigger={
                <Button variant="icon" aria-label="Open navigation">
                  <Menu aria-hidden="true" />
                </Button>
              }
            >
              {navigation}
              <div className="mt-4 border-t border-[#E5E2DA] pt-4">
                {auth?.user ? (
                  <nav aria-label="Workspace navigation" className="preview-nav flex-col">
                    <NavLink
                      to={roleHomePath(auth.user.role, auth.adminMfaVerified)}
                      onClick={(event) =>
                        handleDrawerLinkClick(
                          event,
                          roleHomePath(auth.user!.role, auth.adminMfaVerified),
                        )
                      }
                    >
                      My workspace
                    </NavLink>
                    {auth.user.role === 'tenant' && (
                      <>
                        <NavLink
                          to="/tenant/saved"
                          onClick={(event) => handleDrawerLinkClick(event, '/tenant/saved')}
                        >
                          Saved
                        </NavLink>
                        <NavLink
                          to="/tenant/visits"
                          onClick={(event) => handleDrawerLinkClick(event, '/tenant/visits')}
                        >
                          Visits
                        </NavLink>
                        <NavLink
                          to="/tenant/notifications"
                          onClick={(event) => handleDrawerLinkClick(event, '/tenant/notifications')}
                        >
                          Notifications
                        </NavLink>
                        <NavLink
                          to="/tenant/reports"
                          onClick={(event) => handleDrawerLinkClick(event, '/tenant/reports')}
                        >
                          My reports
                        </NavLink>
                        <NavLink
                          to="/tenant/profile"
                          onClick={(event) => handleDrawerLinkClick(event, '/tenant/profile')}
                        >
                          Profile
                        </NavLink>
                      </>
                    )}
                    {auth.user.role === 'owner' && (
                      <>
                        <NavLink
                          to="/owner"
                          end
                          onClick={(event) => handleDrawerLinkClick(event, '/owner')}
                        >
                          Overview
                        </NavLink>
                        <NavLink
                          to="/owner/properties"
                          onClick={(event) => handleDrawerLinkClick(event, '/owner/properties')}
                        >
                          Properties
                        </NavLink>
                        <NavLink
                          to="/owner/visits"
                          onClick={(event) => handleDrawerLinkClick(event, '/owner/visits')}
                        >
                          Visits
                        </NavLink>
                        <NavLink
                          to="/owner/notifications"
                          onClick={(event) => handleDrawerLinkClick(event, '/owner/notifications')}
                        >
                          Notifications
                        </NavLink>
                        <NavLink
                          to="/owner/reports"
                          onClick={(event) => handleDrawerLinkClick(event, '/owner/reports')}
                        >
                          My reports
                        </NavLink>
                        <NavLink
                          to="/owner/availability"
                          onClick={(event) => handleDrawerLinkClick(event, '/owner/availability')}
                        >
                          Availability
                        </NavLink>
                        <NavLink
                          to="/owner/application"
                          onClick={(event) => handleDrawerLinkClick(event, '/owner/application')}
                        >
                          Host application
                        </NavLink>
                        <NavLink
                          to="/owner/account"
                          onClick={(event) => handleDrawerLinkClick(event, '/owner/account')}
                        >
                          Account
                        </NavLink>
                      </>
                    )}
                    {auth.user.role === 'admin' && (
                      <>
                        <NavLink
                          to="/admin/hosts"
                          onClick={(event) => handleDrawerLinkClick(event, '/admin/hosts')}
                        >
                          Host applications
                        </NavLink>
                        <NavLink
                          to="/admin/properties"
                          onClick={(event) => handleDrawerLinkClick(event, '/admin/properties')}
                        >
                          Property moderation
                        </NavLink>
                        <NavLink
                          to="/admin/reports"
                          onClick={(event) => handleDrawerLinkClick(event, '/admin/reports')}
                        >
                          Reports
                        </NavLink>
                        <NavLink
                          to="/admin/locations"
                          onClick={(event) => handleDrawerLinkClick(event, '/admin/locations')}
                        >
                          Master data
                        </NavLink>
                        <NavLink
                          to="/admin/email-status"
                          onClick={(event) => handleDrawerLinkClick(event, '/admin/email-status')}
                        >
                          Email status
                        </NavLink>
                      </>
                    )}
                    <div className="pt-2">
                      <Button
                        onClick={() => {
                          setMenuOpen(false);
                          void auth.logout();
                        }}
                      >
                        Sign out
                      </Button>
                    </div>
                  </nav>
                ) : (
                  <nav aria-label="Account navigation" className="preview-nav flex-col">
                    <NavLink
                      to="/login"
                      onClick={(event) => handleDrawerLinkClick(event, '/login')}
                    >
                      Sign in
                    </NavLink>
                  </nav>
                )}
              </div>
            </Drawer>
          </div>
        </div>
      </header>
      {auth?.errorMessage && <p role="alert">{auth.errorMessage}</p>}
      <div className={dashboard ? 'dashboard-frame' : undefined}>
        {dashboard && (
          <aside className="sidebar">
            <p className="eyebrow">{kind} workspace</p>
            <h2>
              A place for
              <br />
              everything.
            </h2>
            <p>Shared layout preview</p>
            {navigation}
            {kind === 'Owner' && (
              <nav aria-label="Owner management" className="preview-nav">
                <NavLink to="/owner" end>
                  Overview
                </NavLink>
                <NavLink to="/owner/properties">Properties</NavLink>
                <NavLink to="/owner/visits">Visits</NavLink>
                <NavLink to="/owner/notifications">Notifications</NavLink>
                <NavLink to="/owner/reports">My reports</NavLink>
                <NavLink to="/owner/availability">Availability</NavLink>
                <NavLink to="/owner/application">Host application</NavLink>
                <NavLink to="/owner/account">Account</NavLink>
              </nav>
            )}
            {kind === 'Admin' && (
              <nav aria-label="Admin management" className="preview-nav">
                <NavLink to="/admin/hosts">Host applications</NavLink>
                <NavLink to="/admin/properties">Property moderation</NavLink>
                <NavLink to="/admin/reports">Reports</NavLink>
                <NavLink to="/admin/locations">Master data</NavLink>
                <NavLink to="/admin/email-status">Email status</NavLink>
              </nav>
            )}
            <span className="sidebar-note">
              DormioStay foundation
              <ArrowUpRight aria-hidden="true" />
            </span>
          </aside>
        )}
        <main
          id="main-content"
          tabIndex={-1}
          className={`page-container ${kind === 'Auth' ? 'auth-container' : ''}`}
        >
          <Outlet />
        </main>
      </div>
      <footer className="site-footer">
        <div className="footer-inner">
          <div>
            <div className="footer-brand-row">
              <img
                src="/logo-icon.png"
                alt=""
                width={28}
                height={28}
                className="footer-logo-icon"
              />
              <BrandWordmark variant="dark" size="sm" className="footer-brand" />
            </div>
            <p>Find your stay. Live with confidence.</p>
          </div>
          <a href="mailto:dormiostay@gmail.com">dormiostay@gmail.com</a>
          <span>Frontend foundation</span>
        </div>
      </footer>
    </div>
  );
}
