import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { BrandWordmark } from '../components/brand/BrandWordmark';
import { PublicFooter } from '../components/navigation/PublicFooter';
import { useOptionalAuth } from '../lib/auth-store';
import { OWNER_APPLICATION_PATH } from '../lib/owner-lock';

/** The page frame of an owner who is not approved yet: locked to /owner/application with Sign out only. */
export function OwnerLockedShell({ children }: { children: ReactNode }) {
  const auth = useOptionalAuth();
  return (
    <div className="layout layout-owner host-theme host-canvas flex min-h-dvh flex-col">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header
        role="banner"
        className="pointer-events-none fixed inset-x-0 top-0 z-50 px-3 pt-3 text-[#1E1B4B] sm:px-5 md:pt-4 lg:px-6"
      >
        <div className="pointer-events-auto mx-auto flex h-[60px] max-w-[1320px] items-center justify-between gap-3 rounded-2xl border border-[#EAE7F5] bg-white/95 px-2.5 shadow-[0_8px_28px_rgba(15,23,42,0.08)] backdrop-blur-md sm:px-4 md:h-16 md:rounded-full">
          {/* Leads to the page the owner is locked to, so it never navigates away from it. */}
          <Link
            className="flex min-w-0 shrink-0 items-center gap-2.5 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2 sm:gap-3"
            to={OWNER_APPLICATION_PATH}
            aria-label="DormioStay host application"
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
              <span className="mt-1 hidden whitespace-nowrap text-[9.5px] font-medium uppercase tracking-[0.14em] text-[#64748B] sm:block">
                PGS · HOSTELS · CO-LIVING
              </span>
            </span>
          </Link>
          <button
            type="button"
            className="inline-flex h-9 items-center whitespace-nowrap rounded-full border border-[#E7E5F0] bg-white px-4 text-[13px] font-semibold text-[#1E1B4B] transition-colors hover:bg-[#F4F3F8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2"
            onClick={() => void auth?.logout()}
          >
            Sign out
          </button>
        </div>
      </header>

      <div className="flex flex-1 flex-col pt-[var(--nav-offset)]">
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
          className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 focus:outline-none sm:px-6 lg:py-10"
        >
          {children}
        </main>
      </div>

      <PublicFooter />
    </div>
  );
}
