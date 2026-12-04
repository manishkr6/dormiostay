import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { Link } from 'react-router';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import {
  formatAuthError,
  resetPasswordApi,
  resetPasswordSchema,
  type ResetPasswordFormValues,
} from '../../lib/auth-api';

export interface ResetPasswordFormProps {
  token?: string | null;
  onSuccess?: () => void;
  onBackToLogin?: () => void;
  hideHeading?: boolean;
  className?: string;
}

export function ResetPasswordForm({
  token,
  onSuccess,
  onBackToLogin,
  hideHeading = false,
  className,
}: ResetPasswordFormProps) {
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    mode: 'onTouched',
    defaultValues: { password: '', confirmPassword: '' },
  });

  const password = useWatch({ control, name: 'password' }) ?? '';
  const confirmPassword = useWatch({ control, name: 'confirmPassword' }) ?? '';

  const onSubmit = async (values: ResetPasswordFormValues) => {
    if (!token) {
      setServerError('Password reset token is missing or invalid.');
      return;
    }
    setServerError(null);
    try {
      await resetPasswordApi(token, values.password);
      setSubmitted(true);
      onSuccess?.();
    } catch (error: unknown) {
      setServerError(formatAuthError(error));
    }
  };

  const hasLength = password.length >= 10;
  const hasMatch = password.length > 0 && password === confirmPassword;

  return (
    <div className={className}>
      {!hideHeading && (
        <div className="text-center space-y-2 mb-6">
          <h3 className="font-heading text-2xl font-bold text-primary-900">Create new password</h3>
          <p className="text-sm text-ink/80 leading-relaxed max-w-sm mx-auto">
            Please enter and confirm your new secure password.
          </p>
        </div>
      )}

      {!token && !submitted ? (
        <div
          role="alert"
          className="rounded-xl border border-error/30 bg-error-bg p-4 text-center space-y-3"
        >
          <div className="flex items-center justify-center gap-2 text-error-text font-bold text-sm">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
            <span>Reset link is missing or invalid</span>
          </div>
          <p className="text-xs text-ink/80">
            Open the full reset link from your email or request a new password reset link.
          </p>
          <Link
            to="/forgot-password"
            className="inline-block text-xs font-semibold text-primary-600 hover:underline"
          >
            Request a new reset link →
          </Link>
        </div>
      ) : submitted ? (
        <div
          role="status"
          className="rounded-xl border border-success/30 bg-success-bg p-4 text-center space-y-3"
        >
          <div className="flex items-center justify-center gap-2 text-success-text font-bold text-sm">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            <span>Password updated successfully!</span>
          </div>
          <p className="text-xs text-muted">
            Previous sessions for the account whose password you reset have been signed out. You can
            now sign in with your new password.
          </p>
          <Button
            variant="primary"
            size="default"
            onClick={onBackToLogin}
            className="w-full justify-center"
          >
            Sign in now
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          {serverError && (
            <div
              role="alert"
              className="rounded-xl border border-error/30 bg-error-bg p-3 text-xs font-medium text-error-text flex items-center gap-2"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{serverError}</span>
            </div>
          )}

          <Input
            label="New Password"
            type="password"
            placeholder="At least 10 characters"
            required
            autoComplete="new-password"
            {...register('password')}
            {...(errors.password?.message ? { error: errors.password.message } : {})}
          />

          <Input
            label="Confirm New Password"
            type="password"
            placeholder="Repeat new password"
            required
            autoComplete="new-password"
            {...register('confirmPassword')}
            {...(errors.confirmPassword?.message ? { error: errors.confirmPassword.message } : {})}
          />

          <div className="rounded-xl bg-surface-muted p-3 text-xs space-y-1.5 text-muted">
            <p className="font-semibold text-ink">Password requirements:</p>
            <div className="flex items-center gap-2">
              <span className={hasLength ? 'text-success font-bold' : 'text-muted'}>
                {hasLength ? '✓' : '•'} At least 10 characters
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className={hasMatch ? 'text-success font-bold' : 'text-muted'}>
                {hasMatch ? '✓' : '•'} Passwords match
              </span>
            </div>
          </div>

          <Button
            type="submit"
            variant="primary"
            size="default"
            loading={isSubmitting}
            disabled={isSubmitting}
            className="w-full justify-center shadow-sm"
          >
            Update Password
          </Button>
        </form>
      )}
    </div>
  );
}
