import { useState, type FormEvent } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';

export interface ResetPasswordFormProps {
  onSuccess?: () => void;
  onBackToLogin?: () => void;
  className?: string;
}

export function ResetPasswordForm({ onSuccess, onBackToLogin, className }: ResetPasswordFormProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const newErrors: Record<string, string> = {};

    if (!password) {
      newErrors.password = 'Please enter a new password';
    } else if (password.length < 8) {
      newErrors.password = 'Password must be at least 8 characters';
    }

    if (password !== confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match';
    }

    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) return;

    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      setSubmitted(true);
      onSuccess?.();
    }, 600);
  };

  const hasLength = password.length >= 8;
  const hasNumber = /\d/.test(password);
  const hasMatch = password.length > 0 && password === confirmPassword;

  return (
    <div className={className}>
      <div className="text-center space-y-2 mb-6">
        <h3 className="font-heading text-2xl font-bold text-primary-900">Create new password</h3>
        <p className="text-sm text-ink/80 leading-relaxed max-w-sm mx-auto">
          Please enter and confirm your new secure password.
        </p>
      </div>

      {submitted ? (
        <div className="rounded-xl border border-success/30 bg-success-bg p-4 text-center space-y-3">
          <div className="flex items-center justify-center gap-2 text-success-text font-bold text-sm">
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            <span>Password updated successfully!</span>
          </div>
          <p className="text-xs text-muted">You can now sign in with your new password.</p>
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
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <Input
            label="New Password"
            type="password"
            placeholder="Min 8 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            {...(errors.password ? { error: errors.password } : {})}
            required
            autoComplete="new-password"
          />

          <Input
            label="Confirm New Password"
            type="password"
            placeholder="Repeat new password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            {...(errors.confirmPassword ? { error: errors.confirmPassword } : {})}
            required
            autoComplete="new-password"
          />

          {/* Password checklist */}
          <div className="rounded-xl bg-surface-muted p-3 text-xs space-y-1.5 text-muted">
            <p className="font-semibold text-ink">Password requirements:</p>
            <div className="flex items-center gap-2">
              <span className={hasLength ? 'text-success font-bold' : 'text-muted'}>
                {hasLength ? '✓' : '•'} At least 8 characters
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className={hasNumber ? 'text-success font-bold' : 'text-muted'}>
                {hasNumber ? '✓' : '•'} Contains at least one number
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
            loading={loading}
            className="w-full justify-center shadow-sm"
          >
            Update Password
          </Button>
        </form>
      )}
    </div>
  );
}
