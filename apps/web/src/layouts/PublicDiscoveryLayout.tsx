import { Outlet } from 'react-router';
import { PublicDiscoveryHeader } from '../components/navigation/PublicDiscoveryHeader';
import { PublicFooter } from '../components/navigation/PublicFooter';

export function PublicDiscoveryLayout() {
  const showOffers = import.meta.env.VITE_DIAGNOSTIC_PREVIEW === 'true';
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <PublicDiscoveryHeader showOffersLink={showOffers} />
      <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
        <Outlet />
      </main>
      <PublicFooter />
    </div>
  );
}
