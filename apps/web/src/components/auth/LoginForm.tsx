import { useState, type FormEvent } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';

export interface LoginFormProps {
  onSuccess?: (email: string) => void;
  onForgotPassword?: () => void;
  onSwitchToSignup?: () => void;
  className?: string;
}

export function LoginForm({
  onSuccess,
  onForgotPassword,
  onSwitchToSignup,
  className,
}: LoginFormProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);
  const [generalFeedback, setGeneralFeedback] = useState<string | undefined>();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setEmailError(undefined);
    setPasswordError(undefined);
    setGeneralFeedback(undefined);

    let hasError = false;
    if (!email.trim()) {
      setEmailError('Please enter your email address');
      hasError = true;
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setEmailError('Please enter a valid email address');
      hasError = true;
    }

    if (!password) {
      setPasswordError('Please enter your password');
      hasError = true;
    } else if (password.length < 6) {
      setPasswordError('Password must be at least 6 characters');
      hasError = true;
    }

    if (hasError) return;

    // Simulate prototype submission without calling backend (preserves auth_endpoints_enabled=False)
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      setGeneralFeedback('Prototype login verified! Welcome back to DormioStay.');
      onSuccess?.(email.trim());
    }, 600);
  };

  return (
    <form onSubmit={handleSubmit} className={className} noValidate>
      <div className="space-y-4">
        {generalFeedback && (
          <div className="rounded-xl border border-success/30 bg-success-bg p-3 text-xs font-medium text-success-text flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{generalFeedback}</span>
          </div>
        )}

        {/* Email Field */}
        <Input
          label="Email address"
          type="email"
          placeholder="student@icfai.edu.in"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          {...(emailError ? { error: emailError } : {})}
          autoComplete="email"
          required
        />

        {/* Password Field */}
        <div>
          <Input
            label="Password"
            type="password"
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            {...(passwordError ? { error: passwordError } : {})}
            autoComplete="current-password"
            required
          />
          <div className="mt-2 flex items-center justify-end text-xs">
            <button
              type="button"
              onClick={onForgotPassword}
              className="font-medium text-primary-600 hover:text-primary-800 hover:underline"
            >
              Forgot password?
            </button>
          </div>
        </div>

        {/* Submit Button */}
        <Button
          type="submit"
          variant="primary"
          size="default"
          loading={loading}
          className="w-full justify-center shadow-sm"
        >
          <span>Sign in to DormioStay</span>
          <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
        </Button>

        {/* Switch to Signup */}
        <p className="text-center text-xs text-muted pt-2">
          New to DormioStay?{' '}
          <button
            type="button"
            onClick={onSwitchToSignup}
            className="font-semibold text-primary-600 hover:text-primary-800 hover:underline"
          >
            Create an account
          </button>
        </p>

        {/* Prototype Safety Notice */}
        <p className="text-center text-[11px] text-muted/80 pt-2 border-t border-border/60">
          UI-SPEC-01 Prototype preview mode • Auth endpoints remain safely locked
        </p>
      </div>
    </form>
  );
}
