import { useLayoutEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { AuthSplitLayout } from '../../components/auth/AuthSplitLayout';
import { LoginForm } from '../../components/auth/LoginForm';
import { SignupForm, type UserRoleChoice } from '../../components/auth/SignupForm';
import { VerifyEmailView, type VerifiedNextStep } from '../../components/auth/VerifyEmailView';
import { ForgotPasswordForm } from '../../components/auth/ForgotPasswordForm';
import { ResetPasswordForm } from '../../components/auth/ResetPasswordForm';
import { useAuth, type AuthStatus } from '../../lib/auth-store';
import { extractAndScrubFragmentToken, type UserResponse } from '../../lib/auth-api';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { sessionExpired, errorMessage } = useAuth();
  const state = location.state as { from?: unknown; sessionExpired?: boolean } | null;
  const showExpired = Boolean(state?.sessionExpired || sessionExpired);

  return (
    <AuthSplitLayout
      pageTitle="Sign in"
      heading="Welcome to "
      headingHighlight="DormioStay."
      subheading="Sign in to your account"
    >
      <LoginForm
        onForgotPassword={() => navigate('/forgot-password')}
        onSwitchToSignup={() => navigate('/signup')}
        sessionExpiredMessage={
          showExpired ? 'Your session has expired. Please sign in again.' : errorMessage
        }
      />
    </AuthSplitLayout>
  );
}

export function SignupPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialRole: UserRoleChoice = searchParams.get('role') === 'owner' ? 'owner' : 'tenant';

  return (
    <AuthSplitLayout
      pageTitle="Create account"
      heading="Join "
      headingHighlight="DormioStay."
      subheading="Create your student or property owner account."
    >
      <SignupForm
        initialRole={initialRole}
        onSuccess={(user) =>
          navigate('/verify-email', { state: { email: user.email }, replace: true })
        }
        onSwitchToLogin={() => navigate('/login')}
      />
    </AuthSplitLayout>
  );
}

function useFragmentToken() {
  const [token] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get('token')?.trim() || null,
  );
  useLayoutEffect(() => {
    extractAndScrubFragmentToken();
  }, []);
  return token;
}

/** The last settled answer about who is signed in; `null` until the first one arrives. */
interface SettledSession {
  status: AuthStatus;
  user: UserResponse | null;
}

/** True only when the same account was unverified before the link and is verified after it. */
function becameVerified(before: SettledSession | null, user: UserResponse): boolean {
  return before?.user?.id === user.id && !before.user.email_verified && user.email_verified;
}

export function VerifyEmailPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { status, user, errorMessage, logout } = useAuth();
  // Session checks briefly report `loading` without a user (on focus, and while verifying), so
  // keep the last settled answer. Every reload returns a new user object.
  const [settled, setSettled] = useState<SettledSession | null>(null);
  if (status !== 'loading' && (settled?.status !== status || settled.user !== user))
    setSettled({ status, user });
  const [before, setBefore] = useState<SettledSession | null>(null);
  const [leaving, setLeaving] = useState(false);

  let nextStep: VerifiedNextStep;
  if (settled !== null && settled === before && status === 'loading') {
    nextStep = { kind: 'checking' };
  } else if (!settled?.user) {
    nextStep = { kind: 'sign-in' };
  } else if (becameVerified(before, settled.user) && settled.user.role !== 'admin') {
    const owner = settled.user.role === 'owner';
    nextStep = {
      kind: 'continue',
      label: owner ? 'Continue to host application' : 'Find a stay',
      onContinue: () => navigate(owner ? '/owner/application' : '/search'),
    };
  } else {
    nextStep = {
      kind: 'mismatch',
      email: settled.user.email,
      error: errorMessage,
      onSignOut: logout,
    };
  }

  const fragmentToken = useFragmentToken();
  const stateEmail =
    typeof (location.state as { email?: unknown } | null)?.email === 'string'
      ? (location.state as { email: string }).email
      : '';
  // The sign-in page sends signed-in accounts to their home, which for an owner is this page
  // again. So an unverified account signs out first, and moves on once that is confirmed.
  if (leaving && status !== 'loading' && !user) return <Navigate to="/login" replace />;
  const unverified = settled?.user && !settled.user.email_verified ? settled.user : null;

  return (
    <AuthSplitLayout
      pageTitle="Verify email"
      heading={fragmentToken ? 'Confirm your ' : 'Check your '}
      headingHighlight={fragmentToken ? 'email.' : 'inbox.'}
      subheading={
        fragmentToken
          ? 'Confirm below to activate your DormioStay account.'
          : 'Verify your email address to complete onboarding.'
      }
    >
      <VerifyEmailView
        hideHeading
        email={unverified?.email ?? stateEmail}
        token={fragmentToken}
        ready={settled !== null}
        onConfirm={() => setBefore(settled)}
        nextStep={nextStep}
        onBackToLogin={() => navigate('/login')}
        signOut={
          unverified
            ? {
                pending: leaving && status === 'loading',
                error: leaving && status !== 'loading' ? errorMessage : null,
                onSignOut: () => {
                  setLeaving(true);
                  void logout();
                },
              }
            : undefined
        }
      />
    </AuthSplitLayout>
  );
}

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  return (
    <AuthSplitLayout
      pageTitle="Forgot password"
      heading="Reset your "
      headingHighlight="password."
      subheading="Enter your registered email to receive reset instructions."
    >
      <ForgotPasswordForm hideHeading onBackToLogin={() => navigate('/login')} />
    </AuthSplitLayout>
  );
}

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const fragmentToken = useFragmentToken();

  return (
    <AuthSplitLayout
      pageTitle="Reset password"
      heading="Create a new "
      headingHighlight="password."
      subheading="Choose a strong password of at least 10 characters."
    >
      <ResetPasswordForm
        hideHeading
        token={fragmentToken}
        onBackToLogin={() => navigate('/login', { replace: true })}
      />
    </AuthSplitLayout>
  );
}
