import { useState, type FormEvent } from 'react';
import { User, Building, ArrowRight, ShieldCheck } from 'lucide-react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { cn } from '../../lib/utils';

export type UserRoleChoice = 'tenant' | 'owner';

export interface SignupFormProps {
  onSuccess?: (role: UserRoleChoice, email: string) => void;
  onSwitchToLogin?: () => void;
  initialRole?: UserRoleChoice;
  className?: string;
}

export function SignupForm({
  onSuccess,
  onSwitchToLogin,
  initialRole = 'tenant',
  className,
}: SignupFormProps) {
  const [role, setRole] = useState<UserRoleChoice>(initialRole);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [generalFeedback, setGeneralFeedback] = useState<string | undefined>();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const newErrors: Record<string, string> = {};

    if (!fullName.trim()) newErrors.fullName = 'Please enter your full name';
    if (!email.trim()) {
      newErrors.email = 'Please enter your email address';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      newErrors.email = 'Please enter a valid email address';
    }
    if (!phone.trim()) {
      newErrors.phone = 'Please enter your 10-digit mobile number';
    } else if (!/^[6-9]\d{9}$/.test(phone.replace(/\D/g, ''))) {
      newErrors.phone = 'Enter a valid 10-digit Indian phone number';
    }
    if (!password) {
      newErrors.password = 'Please create a password';
    } else if (password.length < 8) {
      newErrors.password = 'Password must be at least 8 characters';
    }
    if (password !== confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match';
    }
    if (!termsAccepted) {
      newErrors.terms = 'You must agree to the Terms of Service';
    }

    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) return;

    // Simulate prototype signup
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      setGeneralFeedback('Registration prototype validated! Verification code sent.');
      onSuccess?.(role, email.trim());
    }, 600);
  };

  return (
    <form onSubmit={handleSubmit} className={className} noValidate>
      <div className="space-y-4">
        {/* Role Toggle Switcher */}
        <div>
          <label className="text-xs font-bold uppercase tracking-wider text-muted block mb-2">
            I am joining DormioStay as a:
          </label>
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-surface-muted p-1 border border-border">
            <button
              type="button"
              onClick={() => setRole('tenant')}
              className={cn(
                'flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-semibold transition-all',
                role === 'tenant'
                  ? 'bg-surface text-primary-900 shadow-sm border border-border/80'
                  : 'text-muted hover:text-ink',
              )}
            >
              <User className="h-4 w-4 text-primary-600" aria-hidden="true" />
              <span>Student / Guest</span>
            </button>

            <button
              type="button"
              onClick={() => setRole('owner')}
              className={cn(
                'flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-semibold transition-all',
                role === 'owner'
                  ? 'bg-surface text-primary-900 shadow-sm border border-border/80'
                  : 'text-muted hover:text-ink',
              )}
            >
              <Building className="h-4 w-4 text-accent" aria-hidden="true" />
              <span>Property Owner</span>
            </button>
          </div>
        </div>

        {generalFeedback && (
          <div className="rounded-xl border border-success/30 bg-success-bg p-3 text-xs font-medium text-success-text flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{generalFeedback}</span>
          </div>
        )}

        {/* Full Name */}
        <Input
          label="Full Name"
          placeholder={role === 'tenant' ? 'Aarav Sharma' : 'Property Host Name'}
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          {...(errors.fullName ? { error: errors.fullName } : {})}
          autoComplete="name"
          required
        />

        {/* Email */}
        <Input
          label="Email address"
          type="email"
          placeholder={role === 'tenant' ? 'aarav@icfai.edu.in' : 'host@dormiostay.com'}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          {...(errors.email ? { error: errors.email } : {})}
          {...(role === 'tenant'
            ? { helper: 'Use college email for ICFAI student discount badge' }
            : {})}
          autoComplete="email"
          required
        />

        {/* Phone */}
        <Input
          label="Mobile Phone"
          type="tel"
          prefix="+91"
          placeholder="98765 43210"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          {...(errors.phone ? { error: errors.phone } : {})}
          autoComplete="tel"
          required
        />

        {/* Passwords */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Password"
            type="password"
            placeholder="Min 8 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            {...(errors.password ? { error: errors.password } : {})}
            autoComplete="new-password"
            required
          />
          <Input
            label="Confirm Password"
            type="password"
            placeholder="Repeat password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            {...(errors.confirmPassword ? { error: errors.confirmPassword } : {})}
            autoComplete="new-password"
            required
          />
        </div>

        {/* Terms Agreement */}
        <div>
          <Checkbox
            label="I agree to DormioStay Terms of Service, Student Safety Guidelines, and Privacy Policy"
            checked={termsAccepted}
            onChange={(e) => setTermsAccepted(e.target.checked)}
          />
          {errors.terms && <p className="mt-1 text-xs text-error">{errors.terms}</p>}
        </div>

        {/* Submit Button */}
        <Button
          type="submit"
          variant="primary"
          size="default"
          loading={loading}
          className="w-full justify-center shadow-sm"
        >
          <span>{role === 'owner' ? 'Create Owner Account' : 'Create Student Account'}</span>
          <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
        </Button>

        {/* Switch to Login */}
        <p className="text-center text-xs text-muted pt-2">
          Already have an account?{' '}
          <button
            type="button"
            onClick={onSwitchToLogin}
            className="font-semibold text-primary-600 hover:text-primary-800 hover:underline"
          >
            Sign in
          </button>
        </p>
      </div>
    </form>
  );
}
