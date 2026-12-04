import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, AlertCircle, Lock, Mail, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { ApiError } from '../../lib/api-client';
import {
  formatAuthError,
  loginApi,
  loginSchema,
  type LoginFormValues,
  type UserResponse,
} from '../../lib/auth-api';

export interface LoginFormProps {
  submitRequest?: typeof loginApi;
  onSuccess?: (user: UserResponse) => void;
  onForgotPassword?: () => void;
  onSwitchToSignup?: () => void;
  sessionExpiredMessage?: string | null;
  className?: string;
}

export function LoginForm({
  submitRequest = loginApi,
  onSuccess,
  onForgotPassword,
  onSwitchToSignup,
  sessionExpiredMessage,
  className,
}: LoginFormProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [showAdminPortalLink, setShowAdminPortalLink] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    mode: 'onTouched',
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    setShowAdminPortalLink(false);
    try {
      const res = await submitRequest({
        email: values.email.trim(),
        password: values.password,
      });
      onSuccess?.(res.user);
    } catch (error: unknown) {
      if (error instanceof ApiError && error.code === 'ADMIN_PORTAL_REQUIRED') {
        setShowAdminPortalLink(true);
      }
      setServerError(formatAuthError(error));
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className={className} noValidate>
      <div className="space-y-4">
        {sessionExpiredMessage && !serverError && (
          <div
            role="status"
            className="rounded-xl border border-warning-text/30 bg-warning-bg p-3 text-xs font-medium text-warning-text flex items-center gap-2"
          >
            <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{sessionExpiredMessage}</span>
          </div>
        )}

        {serverError && (
          <div
            role="alert"
            className="rounded-xl border border-error/30 bg-error-bg p-3 text-xs font-medium text-error-text space-y-1.5"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{serverError}</span>
            </div>
            {showAdminPortalLink && (
              <div>
                <Link
                  to="/admin/mfa"
                  className="font-semibold text-primary-900 underline hover:text-primary-700"
                >
                  Go to Administrator MFA Sign-In →
                </Link>
              </div>
            )}
          </div>
        )}

        <Input
          label="Email address"
          type="email"
          placeholder="you@example.com"
          autoComplete="email"
          leftIcon={<Mail className="h-4 w-4" />}
          className="h-[54px] rounded-xl bg-surface"
          required
          {...register('email')}
          {...(errors.email?.message ? { error: errors.email.message } : {})}
        />

        <div>
          <Input
            label="Password"
            type="password"
            placeholder="Enter your password"
            autoComplete="current-password"
            leftIcon={<Lock className="h-4 w-4" />}
            className="h-[54px] rounded-xl bg-surface"
            required
            {...register('password')}
            {...(errors.password?.message ? { error: errors.password.message } : {})}
          />
          <div className="mt-2 flex items-center justify-end text-xs">
            <button
              type="button"
              onClick={onForgotPassword}
              className="font-medium text-primary-600 hover:text-primary-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 rounded"
            >
              Forgot password?
            </button>
          </div>
        </div>

        <Button
          type="submit"
          variant="primary"
          size="default"
          loading={isSubmitting}
          disabled={isSubmitting}
          className="h-[56px] w-full justify-center rounded-xl shadow-sm text-base font-semibold"
        >
          <span>Sign in to DormioStay</span>
          <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
        </Button>

        <p className="text-center text-sm text-muted pt-4">
          New to DormioStay?{' '}
          <button
            type="button"
            onClick={onSwitchToSignup}
            className="font-semibold text-primary-600 hover:text-primary-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 rounded"
          >
            Create an account
          </button>
        </p>
      </div>
    </form>
  );
}
