import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, ArrowLeft, AlertCircle } from 'lucide-react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import {
  forgotPasswordApi,
  forgotPasswordSchema,
  formatAuthError,
  type ForgotPasswordFormValues,
} from '../../lib/auth-api';

export interface ForgotPasswordFormProps {
  submitRequest?: typeof forgotPasswordApi;
  onSubmitSuccess?: (email: string) => void;
  onBackToLogin?: () => void;
  hideHeading?: boolean;
  className?: string;
}

export function ForgotPasswordForm({
  submitRequest = forgotPasswordApi,
  onSubmitSuccess,
  onBackToLogin,
  hideHeading = false,
  className,
}: ForgotPasswordFormProps) {
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordFormValues>({
    resolver: zodResolver(forgotPasswordSchema),
    mode: 'onTouched',
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: ForgotPasswordFormValues) => {
    setServerError(null);
    const normalized = values.email.trim();
    try {
      await submitRequest(normalized);
      setSubmittedEmail(normalized);
      onSubmitSuccess?.(normalized);
    } catch (error: unknown) {
      setServerError(formatAuthError(error));
    }
  };

  return (
    <div className={className}>
      {!hideHeading && (
        <div className="text-center space-y-3 mb-6">
          <h3 className="font-heading text-2xl font-bold text-primary-900">Reset password</h3>
          <p className="text-sm text-ink/80 leading-relaxed max-w-sm mx-auto">
            Enter your registered email address and we will send you secure password reset
            instructions.
          </p>
        </div>
      )}

      {submittedEmail ? (
        <div
          role="status"
          className="rounded-xl border border-success/30 bg-success-bg p-4 text-center space-y-3"
        >
          <div className="flex items-center justify-center gap-2 text-success-text font-bold text-sm">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            <span>Reset instructions requested</span>
          </div>
          <p className="text-xs text-ink/80">
            If an account exists for <strong className="font-semibold">{submittedEmail}</strong>,
            check your inbox for password reset instructions.
          </p>
          <Button
            variant="ghost"
            size="small"
            onClick={onBackToLogin}
            className="w-full justify-center text-xs font-semibold text-primary-600"
          >
            Return to sign in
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
            label="Account Email"
            type="email"
            placeholder="student@icfai.edu.in"
            required
            autoComplete="email"
            {...register('email')}
            {...(errors.email?.message ? { error: errors.email.message } : {})}
          />

          <Button
            type="submit"
            variant="primary"
            size="default"
            loading={isSubmitting}
            disabled={isSubmitting}
            className="w-full justify-center shadow-sm"
          >
            Send Reset Instructions
          </Button>

          <div className="text-center pt-2">
            <button
              type="button"
              onClick={onBackToLogin}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-600 hover:text-primary-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 rounded"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to sign in</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
