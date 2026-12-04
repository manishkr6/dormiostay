import { useLayoutEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { AuthSplitLayout } from '../../components/auth/AuthSplitLayout';
import { LoginForm } from '../../components/auth/LoginForm';
import { SignupForm, type UserRoleChoice } from '../../components/auth/SignupForm';
import { VerifyEmailView } from '../../components/auth/VerifyEmailView';
import { ForgotPasswordForm } from '../../components/auth/ForgotPasswordForm';
import { ResetPasswordForm } from '../../components/auth/ResetPasswordForm';
import { useAuth } from '../../lib/auth-store';
import { extractAndScrubFragmentToken } from '../../lib/auth-api';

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

export function VerifyEmailPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const fragmentToken = useFragmentToken();
  const stateEmail =
    typeof (location.state as { email?: unknown } | null)?.email === 'string'
      ? (location.state as { email: string }).email
      : '';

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
        email={stateEmail}
        token={fragmentToken}
        onBackToLogin={() => navigate('/login')}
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
