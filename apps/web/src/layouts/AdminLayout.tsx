import { LogOut, Menu } from 'lucide-react';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { Outlet, useLocation } from 'react-router';
import { LegalLinks } from '../components/navigation/LegalLinks';
import { Button } from '../components/ui/button';
import { Drawer } from '../components/ui/drawer';
import { outboxHealth, useAdminOverview, useEmailSummary } from '../lib/admin-console';
import { useOptionalAuth } from '../lib/auth-store';
import { cn } from '../lib/utils';
import { AdminNavbar } from './admin/AdminNavbar';
import { AdminNavigation, AdminSidebar, EnvironmentCard } from './admin/AdminSidebar';

// Only the width of the sidebar is remembered. Storage can be blocked, which is no error here.
const COLLAPSED = 'dormiostay-admin-sidebar-collapsed';
const readCollapsed = () => {
  try {
    return window.localStorage.getItem(COLLAPSED) === '1';
  } catch {
    return false;
  }
};

export function AdminLayout() {
  const auth = useOptionalAuth();
  const { pathname } = useLocation();
  const overview = useAdminOverview();
  const email = useEmailSummary();
  const health = outboxHealth(email.isError ? null : email.data);
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const navigating = useRef(false);

  // The badges follow the work: they are read again on the way from one page to the next.
  const { refetch: refetchOverview } = overview;
  const { refetch: refetchEmail } = email;
  const previousPath = useRef(pathname);
  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    void refetchOverview({ cancelRefetch: false });
    void refetchEmail({ cancelRefetch: false });
  }, [pathname, refetchOverview, refetchEmail]);

  const toggleSidebar = () => {
    setCollapsed(!collapsed);
    try {
      window.localStorage.setItem(COLLAPSED, collapsed ? '0' : '1');
    } catch {
      // The choice then lasts until the page is reloaded.
    }
  };
  const signOut = () => {
    setMenuOpen(false);
    void auth?.logout();
  };
  const onDrawerLink = (event: MouseEvent<HTMLAnchorElement>, to: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    navigating.current = to !== pathname;
    setMenuOpen(false);
  };

  const menu = (
    <Drawer
      title="Admin console"
      description="Go to a queue, the dashboard or the audit log."
      open={menuOpen}
      onOpenChange={setMenuOpen}
      onCloseAutoFocus={(event) => {
        // A route change focuses the destination main. Escape and ordinary dismissal still
        // return focus to the navigation trigger.
        if (navigating.current) event.preventDefault();
        navigating.current = false;
      }}
      trigger={
        <Button variant="icon" aria-label="Open navigation" className="-ml-3">
          <Menu aria-hidden="true" />
        </Button>
      }
    >
      <div className="space-y-5 px-3">
        <EnvironmentCard overview={overview.data} />
        <AdminNavigation overview={overview.data} health={health} onNavigate={onDrawerLink} />
        <div className="flex flex-col items-start gap-3 border-t border-console-line pt-4">
          <p className="m-0 text-sm leading-5 wrap-anywhere text-console-muted">
            {auth?.user?.email}
          </p>
          <Button variant="secondary" onClick={signOut}>
            <LogOut aria-hidden="true" />
            Sign out
          </Button>
        </div>
      </div>
    </Drawer>
  );

  return (
    <div
      className={cn(
        'layout layout-admin min-h-dvh bg-console-canvas lg:grid lg:transition-[grid-template-columns] lg:duration-200',
        collapsed ? 'lg:grid-cols-[76px_minmax(0,1fr)]' : 'lg:grid-cols-[234px_minmax(0,1fr)]',
      )}
    >
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <AdminSidebar
        overview={overview.data}
        health={health}
        collapsed={collapsed}
        onToggle={toggleSidebar}
      />
      <div className="flex min-h-dvh min-w-0 flex-col">
        <AdminNavbar
          menu={menu}
          overview={overview.isError ? undefined : overview.data}
          health={health}
          email={auth?.user?.email}
          role={auth?.user?.role}
          onSignOut={signOut}
        />
        {auth?.errorMessage && (
          <p
            role="alert"
            className="m-0 max-w-none! bg-error-bg px-6 py-2 text-sm text-(--color-error-text)"
          >
            {auth.errorMessage}
          </p>
        )}
        <main
          id="main-content"
          tabIndex={-1}
          className="w-full min-w-0 flex-1 px-4 pb-8 outline-none sm:px-6 lg:px-8"
        >
          <Outlet />
        </main>
        <footer className="border-t border-console-line px-4 py-3 sm:px-6 lg:px-8">
          <LegalLinks
            className="flex flex-wrap gap-x-5 text-xs"
            linkClassName="inline-flex min-h-8 items-center text-console-muted no-underline hover:text-console-accent-strong hover:underline pointer-coarse:min-h-11"
          />
        </footer>
      </div>
    </div>
  );
}
