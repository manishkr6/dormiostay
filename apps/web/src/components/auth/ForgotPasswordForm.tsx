import { useState, type FormEvent } from 'react';
import { CheckCircle2, ArrowLeft } from 'lucide-react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';

export interface ForgotPasswordFormProps {
  onSubmitSuccess?: (email: string) => void;
  onBackToLogin?: () => void;
  className?: string;
}

export function ForgotPasswordForm({
  onSubmitSuccess,
  onBackToLogin,
  className,
}: ForgotPasswordFormProps) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);

    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid registered email address');
      return;
    }

    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      setSubmitted(true);
      onSubmitSuccess?.(email.trim());
    }, 600);
  };

  return (
    <div className={className}>
      <div className="text-center space-y-3 mb-6">
        <h3 className="font-heading text-2xl font-bold text-primary-900">Reset password</h3>
        <p className="text-sm text-ink/80 leading-relaxed max-w-sm mx-auto">
          Enter your registered email address and we will send you secure password reset
          instructions.
        </p>
      </div>

      {submitted ? (
        <div className="rounded-xl border border-success/30 bg-success-bg p-4 text-center space-y-3">
          <div className="flex items-center justify-center gap-2 text-success-text font-bold text-sm">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            <span>Reset instructions sent</span>
          </div>
          <p className="text-xs text-ink/80">
            If an account exists for <strong className="font-semibold">{email}</strong>, you will
            receive an email shortly with a reset link.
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
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <Input
            label="Account Email"
            type="email"
            placeholder="student@icfai.edu.in"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            {...(error ? { error } : {})}
            required
            autoComplete="email"
          />

          <Button
            type="submit"
            variant="primary"
            size="default"
            loading={loading}
            className="w-full justify-center shadow-sm"
          >
            Send Reset Instructions
          </Button>

          <div className="text-center pt-2">
            <button
              type="button"
              onClick={onBackToLogin}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-600 hover:text-primary-800 hover:underline"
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
