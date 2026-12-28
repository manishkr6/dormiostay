import { useState } from 'react';
import { Link } from 'react-router';
import { MailWarning } from 'lucide-react';
import { formatAuthError, resendVerificationApi, type UserResponse } from '../../lib/auth-api';
import { useOptionalAuth } from '../../lib/auth-store';
import { cn } from '../../lib/utils';

const ACTION =
  'inline-flex min-h-8 items-center rounded-md font-semibold text-primary-800 underline underline-offset-2 hover:text-primary-950 disabled:opacity-60 pointer-coarse:min-h-11';

/** Tells a signed-in tenant or owner that some actions wait for a verified email address. */
export function VerifyEmailBanner({ className }: { className?: string | undefined }) {
  const auth = useOptionalAuth();
  // The session check on window focus briefly has no user. Keep the banner, so that the page does
  // not jump and the result of a resend stays readable.
  const [user, setUser] = useState<UserResponse | null>(auth?.user ?? null);
  const current = auth?.user ?? null;
  if (auth?.status !== 'loading' && user !== current) setUser(current);

  if (!user || user.email_verified || user.role === 'admin') return null;
  return <Banner key={user.id} email={user.email} className={className} />;
}

function Banner({ email, className }: { email: string; className?: string | undefined }) {
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const resend = async () => {
    setSending(true);
    setResult(null);
    try {
      await resendVerificationApi(email);
      setResult('Check your inbox for a new link.');
    } catch (error: unknown) {
      setResult(formatAuthError(error));
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Email verification"
      data-verify-email=""
      className={cn(
        'flex flex-wrap items-center justify-center gap-x-4 border-b border-border bg-warning-bg px-4 py-1 text-[13px] leading-5 text-ink',
        className,
      )}
    >
      <p className="inline-flex items-center gap-2 py-1">
        <MailWarning className="h-4 w-4 shrink-0 text-warning-text" aria-hidden="true" />
        Verify your email to unlock all features.
      </p>
      <span className="inline-flex items-center gap-4">
        <Link to="/verify-email" className={ACTION}>
          Verify email
        </Link>
        <button type="button" disabled={sending} onClick={() => void resend()} className={ACTION}>
          {sending ? 'Sending…' : 'Resend email'}
        </button>
      </span>
      <span role="status" className="font-medium">
        {result}
      </span>
    </section>
  );
}
