import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { BrandWordmark } from '../components/brand/BrandWordmark';
import { LegalLinks } from '../components/navigation/LegalLinks';
import { Button } from '../components/ui/button';
import { useOptionalAuth } from '../lib/auth-store';
import { OWNER_APPLICATION_PATH } from '../lib/owner-lock';

/** The page frame of an owner who is not approved yet: no navigation, only a way to sign out. */
export function OwnerLockedShell({ children }: { children: ReactNode }) {
  const auth = useOptionalAuth();
  return (
    <div className="layout layout-owner">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="site-header">
        <div className="header-inner justify-between">
          <Link
            className="brand"
            to={OWNER_APPLICATION_PATH}
            aria-label="DormioStay host application"
          >
            <span className="brand-icon">
              <img src="/logo-icon.png" alt="" width={36} height={36} className="brand-icon-img" />
            </span>
            <BrandWordmark variant="light" size="sm" showPeriod />
          </Link>
          <Button size="small" onClick={() => void auth?.logout()}>
            Sign out
          </Button>
        </div>
      </header>
      {auth?.errorMessage && <p role="alert">{auth.errorMessage}</p>}
      <main id="main-content" tabIndex={-1} className="page-container">
        {children}
      </main>
      <footer className="site-footer">
        <div className="footer-inner">
          <LegalLinks className="flex flex-wrap gap-x-5" />
          <a href="mailto:dormiostay@gmail.com">dormiostay@gmail.com</a>
        </div>
      </footer>
    </div>
  );
}
