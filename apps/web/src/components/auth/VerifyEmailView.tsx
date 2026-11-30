import { useState } from 'react';
import { Mail, CheckCircle2, RotateCcw, ArrowLeft, ExternalLink } from 'lucide-react';
import { Button } from '../ui/button';

export interface VerifyEmailViewProps {
  email?: string;
  onVerified?: () => void;
  onBackToLogin?: () => void;
  className?: string;
}

export function VerifyEmailView({
  email = 'student@icfai.edu.in',
  onVerified,
  onBackToLogin,
  className,
}: VerifyEmailViewProps) {
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [resendStatus, setResendStatus] = useState<string | undefined>();

  const handleSimulateEmailClick = () => {
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      setSuccess(true);
      onVerified?.();
    }, 600);
  };

  const handleResend = () => {
    setResendStatus('A new verification link has been sent to your inbox.');
    setTimeout(() => setResendStatus(undefined), 4000);
  };

  return (
    <div className={className}>
      <div className="text-center space-y-4">
        {/* Envelope Icon */}
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-primary-100 text-primary-600 shadow-sm ring-1 ring-primary-600/20">
          <Mail className="h-8 w-8" aria-hidden="true" />
        </div>

        <h3 className="font-heading text-2xl font-bold text-primary-900">Check your email</h3>

        <p className="text-sm text-ink/80 max-w-sm mx-auto leading-relaxed">
          We sent a secure verification link to{' '}
          <strong className="text-ink font-semibold">{email}</strong>. Open your email inbox and tap
          the link to activate your account.
        </p>

        {resendStatus && (
          <div className="rounded-xl border border-info/30 bg-info-bg p-3 text-xs font-medium text-info-text">
            {resendStatus}
          </div>
        )}

        {success ? (
          <div className="rounded-xl border border-success/30 bg-success-bg p-4 text-center space-y-3">
            <div className="flex items-center justify-center gap-2 text-success-text font-bold text-sm">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              <span>Email verified successfully!</span>
            </div>
            <p className="text-xs text-muted">Your DormioStay session has been authenticated.</p>
            <Button
              variant="primary"
              size="default"
              onClick={onBackToLogin}
              className="w-full justify-center"
            >
              Proceed to Dashboard
            </Button>
          </div>
        ) : (
          <div className="space-y-4 pt-2">
            <div className="rounded-xl bg-surface-muted p-4 border border-border/80 text-xs text-muted text-left space-y-2">
              <p className="font-semibold text-ink flex items-center gap-1.5">
                <span>Backend Link Contract</span>
                <span className="rounded-full bg-primary-100 px-2 py-0.5 text-[10px] font-bold text-primary-900">
                  T-10 / T-11
                </span>
              </p>
              <p>
                In production, clicking the link in your email routes to{' '}
                <code className="rounded bg-border px-1 py-0.5 text-primary-900 font-mono text-[11px]">
                  /verify-email?token=...
                </code>
                . For this prototype evaluation, click below to simulate tapping the email link:
              </p>
            </div>

            <Button
              type="button"
              variant="primary"
              size="default"
              loading={loading}
              onClick={handleSimulateEmailClick}
              className="w-full justify-center shadow-sm"
              aria-label="Simulate clicking verification link"
            >
              <ExternalLink className="mr-2 h-4 w-4" aria-hidden="true" />
              <span>Simulate clicking verification link</span>
            </Button>

            <div className="flex items-center justify-between text-xs text-muted pt-2">
              <button
                type="button"
                onClick={handleResend}
                className="inline-flex items-center gap-1 font-semibold text-primary-600 hover:text-primary-800 hover:underline"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Resend verification email
              </button>

              <button
                type="button"
                onClick={onBackToLogin}
                className="inline-flex items-center gap-1 font-medium text-ink/70 hover:text-ink hover:underline"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to sign in
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
