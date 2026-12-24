import { Outlet } from 'react-router';
import { PublicDiscoveryHeader } from '../components/navigation/PublicDiscoveryHeader';
import { PublicFooter } from '../components/navigation/PublicFooter';
import { useOptionalAuth } from '../lib/auth-store';

export function PublicDiscoveryLayout() {
  const auth = useOptionalAuth();
  const showOffers = import.meta.env.VITE_DIAGNOSTIC_PREVIEW === 'true';
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <PublicDiscoveryHeader showOffersLink={showOffers} />
      {/* For example a failed sign-out. Guests can browse without a session, so they see nothing. */}
      {auth?.user && auth.errorMessage && (
        <p
          role="alert"
          className="sticky top-[76px] z-30 bg-error-bg px-4 py-3 text-center text-sm font-medium text-error-text"
        >
          {auth.errorMessage}
        </p>
      )}
      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        <Outlet />
      </main>
      <PublicFooter />
    </div>
  );
}
