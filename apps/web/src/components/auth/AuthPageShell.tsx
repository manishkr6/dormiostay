import { useState } from 'react';
import { X } from 'lucide-react';
import { LoginForm } from './LoginForm';
import { SignupForm, type UserRoleChoice } from './SignupForm';
import { VerifyEmailView } from './VerifyEmailView';
import { ForgotPasswordForm } from './ForgotPasswordForm';
import { ResetPasswordForm } from './ResetPasswordForm';
import { BrandWordmark } from '../brand/BrandWordmark';
import { cn } from '../../lib/utils';

export type AuthScreenMode =
  'login' | 'signup' | 'verify-email' | 'forgot-password' | 'reset-password';

export interface AuthPageShellProps {
  initialScreen?: AuthScreenMode;
  initialRole?: UserRoleChoice;
  onClose?: () => void;
  className?: string;
  isModal?: boolean;
}

const previewUser = {
  id: 'preview',
  status: 'active',
  email_verified: false,
  created_at: '',
};

export function AuthPageShell({
  initialScreen = 'login',
  initialRole = 'tenant',
  onClose,
  className,
  isModal = false,
}: AuthPageShellProps) {
  const [currentScreen, setCurrentScreen] = useState<AuthScreenMode>(initialScreen);
  const [userEmail, setUserEmail] = useState('student@icfai.edu.in');
  const [selectedRole, setSelectedRole] = useState<UserRoleChoice>(initialRole);

  const tabs: Array<{ id: AuthScreenMode; label: string }> = [
    { id: 'login', label: 'Sign In' },
    { id: 'signup', label: 'Sign Up' },
    { id: 'verify-email', label: 'Verify Code' },
    { id: 'forgot-password', label: 'Forgot' },
    { id: 'reset-password', label: 'Reset' },
  ];

  return (
    <div
      className={cn(
        'mx-auto w-full max-w-[480px] rounded-2xl border border-border bg-surface p-6 sm:p-8 shadow-card relative',
        className,
      )}
    >
      {/* Close button if inside modal */}
      {isModal && onClose && (
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 rounded-full p-2 text-muted hover:bg-surface-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
          aria-label="Close authentication preview"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      )}

      {/* Brand Header */}
      <div className="text-center mb-6">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-100/80 p-2 text-primary-600 shadow-sm ring-1 ring-primary-600/20 mb-3">
          <img
            src="/logo-icon.png"
            alt=""
            width={32}
            height={32}
            className="h-8 w-8 object-contain"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        </div>

        <h2 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight">
          <BrandWordmark variant="light" size="lg" showPeriod />
        </h2>
        <p className="mt-1 text-xs text-muted">
          Verified Student Accommodations & PG Marketplace in Sikkim
        </p>

        {/* Prototype Switcher Pills */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-1 rounded-xl bg-surface-muted p-1 border border-border/80">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCurrentScreen(tab.id)}
              className={cn(
                'rounded-lg px-2.5 py-1 text-xs font-semibold transition-all',
                currentScreen === tab.id
                  ? 'bg-surface text-primary-900 shadow-xs'
                  : 'text-muted hover:text-ink',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Screen Body */}
      <div className="mt-4">
        {currentScreen === 'login' && (
          <LoginForm
            submitRequest={async ({ email }) => ({
              user: { ...previewUser, email, role: selectedRole, status: 'active' },
            })}
            onSuccess={(user) => {
              setUserEmail(user.email);
            }}
            onForgotPassword={() => setCurrentScreen('forgot-password')}
            onSwitchToSignup={() => setCurrentScreen('signup')}
          />
        )}

        {currentScreen === 'signup' && (
          <SignupForm
            submitRequest={async ({ email, role }) => ({
              ...previewUser,
              email,
              role,
              status: 'active',
            })}
            initialRole={selectedRole}
            onSuccess={(user) => {
              setSelectedRole(user.role === 'owner' ? 'owner' : 'tenant');
              setUserEmail(user.email);
              setCurrentScreen('verify-email');
            }}
            onSwitchToLogin={() => setCurrentScreen('login')}
          />
        )}

        {currentScreen === 'verify-email' && (
          <VerifyEmailView
            submitRequest={async () => ({
              status: 'ok',
              message: 'Preview only. No email was sent.',
            })}
            email={userEmail}
            onVerified={() => setCurrentScreen('login')}
            onBackToLogin={() => setCurrentScreen('login')}
          />
        )}

        {currentScreen === 'forgot-password' && (
          <ForgotPasswordForm
            submitRequest={async () => ({ status: 'ok', message: 'Preview only.' })}
            onSubmitSuccess={(email) => {
              setUserEmail(email);
            }}
            onBackToLogin={() => setCurrentScreen('login')}
          />
        )}

        {currentScreen === 'reset-password' && (
          <ResetPasswordForm
            onSuccess={() => setCurrentScreen('login')}
            onBackToLogin={() => setCurrentScreen('login')}
          />
        )}
      </div>
    </div>
  );
}
