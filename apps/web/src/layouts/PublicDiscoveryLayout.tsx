import { useEffect } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router';
import { VerifyEmailBanner } from '../components/auth/VerifyEmailBanner';
import { PublicDiscoveryHeader } from '../components/navigation/PublicDiscoveryHeader';
import { PublicFooter } from '../components/navigation/PublicFooter';
import { useOptionalAuth } from '../lib/auth-store';
import { useOwnerLock } from '../lib/owner-lock';
import { cn } from '../lib/utils';
import { OwnerLockedShell } from './OwnerLockedShell';

export function PublicDiscoveryLayout() {
  const auth = useOptionalAuth();
  const { pathname, hash } = useLocation();
  const navigation = useNavigationType();
  // A link opens the next page at its top. Back, Forward, reload and #anchors keep their position.
  useEffect(() => {
    if (navigation !== 'POP' && !hash) window.scrollTo({ top: 0, behavior: 'instant' });
    // Only a new page counts, not a changed filter or anchor on the same one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  const showOffers = import.meta.env.VITE_DIAGNOSTIC_PREVIEW === 'true';
  // Only policy pages get here: the gate redirects every other public page.
  if (useOwnerLock().state !== 'open')
    return (
      <OwnerLockedShell>
        <Outlet />
      </OwnerLockedShell>
    );
  // For example a failed sign-out. Guests can browse without a session, so they see nothing.
  const errorMessage = auth?.user ? auth.errorMessage : null;
  // The header floats over the page. Pages start below it, and those with a full-width photo pull
  // it up behind the header. A message above the page, when shown, takes that room instead.
  return (
    <div
      className={cn(
        'flex min-h-screen flex-col bg-canvas text-ink',
        errorMessage
          ? '[--page-inset:0px]'
          : '[--page-inset:var(--nav-offset)] has-[>[data-verify-email]]:[--page-inset:0px]',
      )}
    >
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <PublicDiscoveryHeader showOffersLink={showOffers} />
      {errorMessage && (
        <p
          role="alert"
          className="sticky top-[var(--nav-offset)] z-30 mt-[var(--nav-offset)] max-w-none! bg-error-bg px-4 py-3 text-center text-sm font-medium text-error-text"
        >
          {errorMessage}
        </p>
      )}
      <VerifyEmailBanner className={errorMessage ? undefined : 'mt-[var(--nav-offset)]'} />
      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 pt-[var(--page-inset)] focus:outline-none"
      >
        <Outlet />
      </main>
      <PublicFooter />
    </div>
  );
}
