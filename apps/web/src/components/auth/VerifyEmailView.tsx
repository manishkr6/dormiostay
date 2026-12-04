import { useState } from 'react';
import { Mail, CheckCircle2, RotateCcw, ArrowLeft, AlertCircle } from 'lucide-react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { formatAuthError, resendVerificationApi, verifyEmailApi } from '../../lib/auth-api';

export interface VerifyEmailViewProps {
  submitRequest?: typeof resendVerificationApi;
  email?: string;
  token?: string | null;
  onVerified?: () => void;
  onBackToLogin?: () => void;
  hideHeading?: boolean;
  className?: string;
}

export function VerifyEmailView({
  submitRequest = resendVerificationApi,
  email = '',
  token = null,
  onVerified,
  onBackToLogin,
  hideHeading = false,
  className,
}: VerifyEmailViewProps) {
  const [resendEmail, setResendEmail] = useState(email);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleConfirmVerify = async () => {
    if (!token || loading) return;
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await verifyEmailApi(token);
      setSuccessMessage(res.message || 'Email verified successfully!');
      onVerified?.();
    } catch (error: unknown) {
      setErrorMessage(formatAuthError(error));
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    const targetEmail = (resendEmail || email).trim();
    if (!targetEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(targetEmail)) {
      setErrorMessage('Please enter a valid email address to resend verification.');
      return;
    }
    if (resending) return;
    setResending(true);
    setErrorMessage(null);
    setResendStatus(null);
    try {
      const res = await submitRequest(targetEmail);
      setResendStatus(
        res.message || 'If the account is eligible, a verification link has been sent.',
      );
    } catch (error: unknown) {
      setErrorMessage(formatAuthError(error));
    } finally {
      setResending(false);
    }
  };

  return (
    <div className={className}>
      <div className="text-center space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-100 text-primary-600 shadow-sm ring-1 ring-primary-600/20">
          <Mail className="h-7 w-7" aria-hidden="true" />
        </div>

        {!hideHeading && (
          <h3 className="font-heading text-2xl font-bold text-primary-900">
            {token ? 'Confirm your email' : 'Check your email'}
          </h3>
        )}

        {!token && (
          <p className="text-sm text-ink/80 max-w-sm mx-auto leading-relaxed">
            {email ? (
              <>
                Check the inbox for <strong className="text-ink font-semibold">{email}</strong>.
                Follow the verification link when it arrives.
              </>
            ) : (
              'Open the verification link from your inbox, or enter your email below to request a new link.'
            )}
          </p>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-error/30 bg-error-bg p-3 text-xs font-medium text-error-text flex items-center gap-2 text-left"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        {resendStatus && (
          <div
            role="status"
            className="rounded-xl border border-info/30 bg-info-bg p-3 text-xs font-medium text-info-text"
          >
            {resendStatus}
          </div>
        )}

        {successMessage ? (
          <div
            role="status"
            className="rounded-xl border border-success/30 bg-success-bg p-4 text-center space-y-3"
          >
            <div className="flex items-center justify-center gap-2 text-success-text font-bold text-sm">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              <span>{successMessage}</span>
            </div>
            <Button
              variant="primary"
              size="default"
              onClick={onBackToLogin}
              className="w-full justify-center"
            >
              Continue to Sign In
            </Button>
          </div>
        ) : (
          <div className="space-y-4 pt-2">
            {token && (
              <Button
                type="button"
                variant="primary"
                size="default"
                loading={loading}
                disabled={loading}
                onClick={handleConfirmVerify}
                className="w-full justify-center shadow-sm"
              >
                <CheckCircle2 className="mr-2 h-4 w-4" aria-hidden="true" />
                <span>Verify Email Address</span>
              </Button>
            )}

            {!email && (
              <Input
                label="Email address"
                type="email"
                placeholder="student@icfai.edu.in"
                value={resendEmail}
                onChange={(e) => setResendEmail(e.target.value)}
                autoComplete="email"
              />
            )}

            <div className="flex items-center justify-between text-xs text-muted pt-2">
              <button
                type="button"
                disabled={resending}
                onClick={handleResend}
                className="inline-flex items-center gap-1 font-semibold text-primary-600 hover:text-primary-800 hover:underline disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{resending ? 'Sending…' : 'Resend verification email'}</span>
              </button>

              <button
                type="button"
                onClick={onBackToLogin}
                className="inline-flex items-center gap-1 font-medium text-ink/70 hover:text-ink hover:underline"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Back to login</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
