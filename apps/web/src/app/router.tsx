import { Suspense, lazy, useEffect, useRef } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { PublicLayout } from '../layouts/PublicLayout';
import { TenantLayout } from '../layouts/TenantLayout';
import { OwnerLayout } from '../layouts/OwnerLayout';
import { AdminLayout } from '../layouts/AdminLayout';
import { PublicDiscoveryLayout } from '../layouts/PublicDiscoveryLayout';
import { Showcase } from '../pages/public/Showcase';
import { NotFound } from '../pages/NotFound';
import { AuthContext } from '../lib/auth-store';
import { OwnerOnboardingGate } from '../components/auth/OwnerOnboardingGate';
import { GuestOnly, RequireAuth } from '../components/auth/RouteGuards';
import { Button } from '../components/ui/button';
import { initialRoutes } from './route-preload';
import { SavedPropertiesProvider } from '../lib/saved-properties-context';
import { NotificationsProvider } from '../lib/notifications-context';
import { LEGAL_DOCUMENTS } from '../../../legal-content';
import { VisitsSessionGuard } from '../components/visits/VisitsSessionGuard';
const LoginPage = lazy(() =>
  import('../pages/auth/AuthPages').then((m) => ({ default: m.LoginPage })),
);
const SignupPage = lazy(() =>
  import('../pages/auth/AuthPages').then((m) => ({ default: m.SignupPage })),
);
const VerifyEmailPage = lazy(() =>
  import('../pages/auth/AuthPages').then((m) => ({ default: m.VerifyEmailPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('../pages/auth/AuthPages').then((m) => ({ default: m.ForgotPasswordPage })),
);
const ResetPasswordPage = lazy(() =>
  import('../pages/auth/AuthPages').then((m) => ({ default: m.ResetPasswordPage })),
);

const AdminMfaPage = lazy(() => import('../pages/auth/AdminMfaPage'));
const AdminMasterDataPage = lazy(() =>
  import('../pages/admin/AdminMasterDataPage').then((m) => ({ default: m.AdminMasterDataPage })),
);
const AdminDashboardPage = lazy(() =>
  import('../pages/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })),
);
const AdminAuditPage = lazy(() =>
  import('../pages/admin/AdminAuditPage').then((m) => ({ default: m.AdminAuditPage })),
);
const AdminHostsPage = lazy(() =>
  import('../pages/admin/AdminHostsPage').then((m) => ({ default: m.AdminHostsPage })),
);
const AdminPropertiesPage = lazy(() =>
  import('../pages/admin/AdminPropertiesPage').then((m) => ({ default: m.AdminPropertiesPage })),
);
const AdminEmailStatusPage = lazy(() =>
  import('../pages/admin/AdminEmailStatusPage').then((m) => ({
    default: m.AdminEmailStatusPage,
  })),
);
const AdminReportsPage = lazy(() =>
  import('../pages/admin/AdminReportsPage').then((m) => ({ default: m.AdminReportsPage })),
);
const AdminHomeHeroPage = lazy(() =>
  import('../pages/admin/AdminHomeHeroPage').then((m) => ({ default: m.AdminHomeHeroPage })),
);
const ReportsPage = lazy(() =>
  import('../pages/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const NotificationsPage = lazy(() =>
  import('../pages/notifications/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  })),
);
// Development only: production builds drop this page and the component library from the bundle.
const PrototypeShowcase = import.meta.env.DEV
  ? lazy(() =>
      import('../pages/public/PrototypeShowcase').then((m) => ({ default: m.PrototypeShowcase })),
    )
  : null;
const LegalPage = lazy(() =>
  import('../pages/legal/LegalPage').then((m) => ({ default: m.LegalPage })),
);
const AboutPage = lazy(() =>
  import('../pages/public/AboutPage').then((m) => ({ default: m.AboutPage })),
);
const ForOwnersPage = lazy(() =>
  import('../pages/public/ForOwnersPage').then((m) => ({ default: m.ForOwnersPage })),
);
const Welcome = lazy(() => import('../pages/public/Welcome').then((m) => ({ default: m.Welcome })));
const { HomePage, SearchResultsPage } = initialRoutes;
const PropertyDetailPage = lazy(() =>
  import('../pages/public/PropertyDetailPage').then((m) => ({ default: m.PropertyDetailPage })),
);
const LegacyPropertyRedirect = lazy(() =>
  import('../pages/public/PropertyDetailPage').then((m) => ({
    default: m.LegacyPropertyRedirect,
  })),
);
const TenantProfilePage = lazy(() =>
  import('../pages/profile/ProfilePages').then((m) => ({ default: m.TenantProfilePage })),
);
const SavedPropertiesPage = lazy(() =>
  import('../pages/tenant/SavedPropertiesPage').then((m) => ({ default: m.SavedPropertiesPage })),
);
const TenantVisitsPage = lazy(() =>
  import('../pages/tenant/TenantVisitsPage').then((m) => ({ default: m.TenantVisitsPage })),
);
const OwnerVisitsPage = lazy(() =>
  import('../pages/owner/OwnerVisitsPage').then((m) => ({ default: m.OwnerVisitsPage })),
);
const OwnerAccountPage = lazy(() =>
  import('../pages/profile/ProfilePages').then((m) => ({ default: m.OwnerAccountPage })),
);
const HostApplicationPage = lazy(() =>
  import('../pages/owner/HostApplicationPage').then((m) => ({ default: m.HostApplicationPage })),
);
const OwnerDashboardPage = lazy(() =>
  import('../pages/owner/OwnerDashboardPage').then((m) => ({ default: m.OwnerDashboardPage })),
);
const OwnerPropertiesPage = lazy(() =>
  import('../pages/owner/OwnerPropertiesPage').then((m) => ({ default: m.OwnerPropertiesPage })),
);
const OwnerPropertyWizardPage = lazy(() =>
  import('../pages/owner/OwnerPropertyWizardPage').then((m) => ({
    default: m.OwnerPropertyWizardPage,
  })),
);

function RouteFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="min-h-screen bg-canvas flex items-center justify-center px-4 text-sm text-muted"
    >
      Loading DormioStay…
    </div>
  );
}

/** The console calls this page Listings, so its likely address leads there too. */
function AdminListingsRedirect() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: '/admin/properties', search }} replace />;
}

/** Route error screen, e.g. when a route chunk cannot be fetched after a deploy or outage. */
export function RouteLoadError({
  reload = () => window.location.reload(),
}: {
  reload?: () => void;
}) {
  return (
    <div
      role="alert"
      className="min-h-screen bg-canvas flex flex-col items-center justify-center gap-4 px-4 text-center"
    >
      <h1 className="text-lg font-semibold text-ink">This page couldn’t load</h1>
      <p className="max-w-md text-sm text-muted">
        Check your connection, then reload to fetch the latest version of DormioStay.
      </p>
      <Button type="button" onClick={reload}>
        Reload page
      </Button>
    </div>
  );
}

export function AppRoutes() {
  const { pathname, key } = useLocation();
  const lastPath = useRef(pathname);
  // Keep route focus above the layouts, which remount when their route changes.
  // Leave initial page focus and in-page anchor navigation to the browser.
  useEffect(() => {
    if (lastPath.current !== pathname) {
      document.getElementById('main-content')?.focus();
      lastPath.current = pathname;
    }
  }, [pathname]);
  return (
    <NotificationsProvider>
      <SavedPropertiesProvider>
        <VisitsSessionGuard />
        <Suspense fallback={<RouteFallback />}>
          <OwnerOnboardingGate>
            <Routes>
              <Route path="welcome" element={<Welcome />} />
              {import.meta.env.DEV && PrototypeShowcase && (
                <Route
                  path="prototype"
                  element={
                    <AuthContext.Provider value={null}>
                      <PrototypeShowcase />
                    </AuthContext.Provider>
                  }
                />
              )}
              <Route
                path="login"
                element={
                  <GuestOnly>
                    <LoginPage />
                  </GuestOnly>
                }
              />
              <Route
                path="signup"
                element={
                  <GuestOnly>
                    <SignupPage />
                  </GuestOnly>
                }
              />
              <Route path="verify-email" element={<VerifyEmailPage key={key} />} />
              <Route
                path="forgot-password"
                element={
                  <GuestOnly>
                    <ForgotPasswordPage />
                  </GuestOnly>
                }
              />
              <Route path="reset-password" element={<ResetPasswordPage key={key} />} />
              <Route path="admin/mfa" element={<AdminMfaPage />} />

              <Route element={<PublicDiscoveryLayout />}>
                <Route index element={<HomePage />} />
                <Route path="search" element={<SearchResultsPage />} />
                <Route path="property/:slug" element={<PropertyDetailPage />} />
                <Route path="properties/:slug" element={<LegacyPropertyRedirect />} />
                <Route path="for-owners" element={<ForOwnersPage />} />
                {/* The shared "about" text stays for Native Mobile. The Web has its own page. */}
                {Object.values(LEGAL_DOCUMENTS).map(({ id, path }) => (
                  <Route
                    key={id}
                    path={path}
                    element={id === 'about' ? <AboutPage /> : <LegalPage id={id} />}
                  />
                ))}
              </Route>
              <Route element={<PublicLayout />}>
                {import.meta.env.DEV && <Route path="showcase" element={<Showcase />} />}
                <Route path="*" element={<NotFound />} />
              </Route>
              {/* Any active tenant may open every tenant page, verified or not: the API asks for a
            verified email only to request a visit. The layout's banner says what is missing. */}
              <Route
                path="tenant"
                element={
                  <RequireAuth allowedRoles={['tenant']}>
                    <TenantLayout />
                  </RequireAuth>
                }
              >
                {/* Students have no dashboard: after the role check, they land on their profile. */}
                <Route index element={<Navigate to="/tenant/profile" replace />} />
                <Route path="profile" element={<TenantProfilePage />} />
                <Route path="saved" element={<SavedPropertiesPage />} />
                <Route path="visits" element={<TenantVisitsPage />} />
                <Route path="reports" element={<ReportsPage />} />
                <Route path="notifications" element={<NotificationsPage />} />
              </Route>
              <Route
                path="owner/reports"
                element={
                  <RequireAuth allowedRoles={['owner']}>
                    <OwnerLayout />
                  </RequireAuth>
                }
              >
                <Route index element={<ReportsPage />} />
              </Route>
              <Route
                path="owner"
                element={
                  <RequireAuth allowedRoles={['owner']} requireVerified>
                    <OwnerLayout />
                  </RequireAuth>
                }
              >
                <Route index element={<OwnerDashboardPage />} />
                <Route
                  path="availability"
                  element={<OwnerDashboardPage initialFocus="availability" />}
                />
                <Route path="account" element={<OwnerAccountPage />} />
                <Route path="application" element={<HostApplicationPage />} />
                <Route path="properties" element={<OwnerPropertiesPage />} />
                <Route path="visits" element={<OwnerVisitsPage />} />
                <Route path="notifications" element={<NotificationsPage />} />
              </Route>
              <Route
                path="owner/properties/new"
                element={
                  <RequireAuth allowedRoles={['owner']} requireVerified>
                    <OwnerPropertyWizardPage />
                  </RequireAuth>
                }
              />
              <Route
                path="owner/properties/:propertyId/edit"
                element={
                  <RequireAuth allowedRoles={['owner']} requireVerified>
                    <OwnerPropertyWizardPage />
                  </RequireAuth>
                }
              />
              <Route
                path="admin"
                element={
                  <RequireAuth allowedRoles={['admin']} requireAdminMfa>
                    <AdminLayout />
                  </RequireAuth>
                }
              >
                <Route index element={<AdminDashboardPage />} />
                <Route path="audit" element={<AdminAuditPage />} />
                <Route path="hosts" element={<AdminHostsPage />} />
                <Route path="properties" element={<AdminPropertiesPage />} />
                <Route path="listings" element={<AdminListingsRedirect />} />
                <Route path="locations" element={<AdminMasterDataPage />} />
                <Route path="home-hero" element={<AdminHomeHeroPage />} />
                <Route path="reports" element={<AdminReportsPage />} />
                <Route path="email-status" element={<AdminEmailStatusPage />} />
              </Route>
            </Routes>
          </OwnerOnboardingGate>
        </Suspense>
      </SavedPropertiesProvider>
    </NotificationsProvider>
  );
}
