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
    <div className="layout layout-owner host-theme host-canvas flex min-h-dvh flex-col">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="sticky top-0 z-20 border-b border-[#e7e2da]/90 bg-[#faf9f6]/88 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1140px] items-center justify-between gap-4 px-4 sm:px-6">
          {/* Leads to the page the owner is locked to, so it never navigates away from it. */}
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
          <Button
            variant="secondary"
            size="small"
            className="border-[#ddd7ce] bg-transparent text-muted hover:bg-surface hover:text-primary-900"
            onClick={() => void auth?.logout()}
          >
            Sign out
          </Button>
        </div>
      </header>
      {auth?.errorMessage && (
        <p
          role="alert"
          className="host-tone-error max-w-none border-b px-4 py-3 text-center text-sm font-medium"
        >
          {auth.errorMessage}
        </p>
      )}
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-[1140px] flex-1 px-4 py-8 focus:outline-none sm:px-6 lg:py-12"
      >
        {children}
      </main>
      <footer className="bg-[#261c63] text-surface">
        <div className="mx-auto flex max-w-[1140px] flex-col gap-4 px-4 py-8 text-sm sm:px-6 lg:text-[13px] min-[1280px]:flex-row min-[1280px]:items-center min-[1280px]:justify-between">
          <LegalLinks
            className="flex flex-wrap gap-x-5 lg:gap-x-3"
            linkClassName="inline-flex min-h-11 items-center text-[#ede9fe] underline-offset-4 hover:underline focus-visible:outline-surface"
          />
          <a
            href="mailto:dormiostay@gmail.com"
            className="inline-flex min-h-11 shrink-0 items-center font-semibold underline-offset-4 hover:underline focus-visible:outline-surface"
          >
            dormiostay@gmail.com
          </a>
        </div>
      </footer>
    </div>
  );
}
