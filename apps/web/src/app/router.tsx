import { Suspense, lazy, useEffect, useRef } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { PublicLayout } from '../layouts/PublicLayout';
import { AuthLayout } from '../layouts/AuthLayout';
import { TenantLayout } from '../layouts/TenantLayout';
import { OwnerLayout } from '../layouts/OwnerLayout';
import { AdminLayout } from '../layouts/AdminLayout';
import { Showcase } from '../pages/public/Showcase';
import { LayoutPreview } from '../pages/LayoutPreview';
import { NotFound } from '../pages/NotFound';
import { AuthContext } from '../lib/auth-store';
import { GuestOnly, RequireAuth } from '../components/auth/RouteGuards';
import {
  ForgotPasswordPage,
  LoginPage,
  ResetPasswordPage,
  SignupPage,
  VerifyEmailPage,
} from '../pages/auth/AuthPages';

const AdminMfaPage = lazy(() => import('../pages/auth/AdminMfaPage'));
const AdminMasterDataPage = lazy(() =>
  import('../pages/admin/AdminMasterDataPage').then((m) => ({ default: m.AdminMasterDataPage })),
);
const AdminHostsPage = lazy(() =>
  import('../pages/admin/AdminHostsPage').then((m) => ({ default: m.AdminHostsPage })),
);
const AdminPropertiesPage = lazy(() =>
  import('../pages/admin/AdminPropertiesPage').then((m) => ({ default: m.AdminPropertiesPage })),
);
const PrototypeShowcase = lazy(() =>
  import('../pages/public/PrototypeShowcase').then((m) => ({ default: m.PrototypeShowcase })),
);
const Welcome = lazy(() => import('../pages/public/Welcome').then((m) => ({ default: m.Welcome })));
const TenantProfilePage = lazy(() =>
  import('../pages/profile/ProfilePages').then((m) => ({ default: m.TenantProfilePage })),
);
const OwnerAccountPage = lazy(() =>
  import('../pages/profile/ProfilePages').then((m) => ({ default: m.OwnerAccountPage })),
);
const HostApplicationPage = lazy(() =>
  import('../pages/owner/HostApplicationPage').then((m) => ({ default: m.HostApplicationPage })),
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
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route path="welcome" element={<Welcome />} />
        <Route
          path="prototype"
          element={
            <AuthContext.Provider value={null}>
              <PrototypeShowcase />
            </AuthContext.Provider>
          }
        />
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

        <Route element={<PublicLayout />}>
          <Route index element={<Showcase />} />
          <Route path="showcase" element={<Showcase />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route path="auth" element={<AuthLayout />}>
          <Route index element={<LayoutPreview name="Auth" />} />
        </Route>
        <Route
          path="tenant"
          element={
            <RequireAuth allowedRoles={['tenant']} requireVerified>
              <TenantLayout />
            </RequireAuth>
          }
        >
          <Route index element={<LayoutPreview name="Tenant" />} />
          <Route path="profile" element={<TenantProfilePage />} />
        </Route>
        <Route
          path="owner"
          element={
            <RequireAuth allowedRoles={['owner']} requireVerified>
              <OwnerLayout />
            </RequireAuth>
          }
        >
          <Route index element={<LayoutPreview name="Owner" />} />
          <Route path="account" element={<OwnerAccountPage />} />
          <Route path="application" element={<HostApplicationPage />} />
          <Route path="properties" element={<OwnerPropertiesPage />} />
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
          <Route index element={<LayoutPreview name="Admin" />} />
          <Route path="hosts" element={<AdminHostsPage />} />
          <Route path="properties" element={<AdminPropertiesPage />} />
          <Route path="locations" element={<AdminMasterDataPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
