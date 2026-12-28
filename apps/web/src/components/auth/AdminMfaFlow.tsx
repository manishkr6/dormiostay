import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import QRCode from 'qrcode';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Info,
  KeyRound,
  LockKeyhole,
  Mail,
  Shield,
  ShieldCheck,
  Smartphone,
  type LucideIcon,
} from 'lucide-react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { ApiError, clearCsrfToken } from '../../lib/api-client';
import { useAuth } from '../../lib/auth-store';
import { cn } from '../../lib/utils';
import { CodeCountdown } from './CodeCountdown';
import { OtpInput } from './OtpInput';
import {
  adminLoginApi,
  adminLoginSchema,
  adminMfaEnableApi,
  adminMfaSetupApi,
  adminMfaVerifyApi,
  adminRecoveryCodeSchema,
  adminRecoveryRegenerateApi,
  adminRecoveryRegenerateSchema,
  adminTotpOnlySchema,
  describeAdminAuthError,
  logoutApi,
  type AdminLoginFormValues,
  type AdminRecoveryRegenerateFormValues,
  type AdminTotpOnlyFormValues,
} from '../../lib/auth-api';

type Step = 'login' | 'enroll' | 'verify' | 'recovery-display' | 'active';

export interface AdminMfaFlowProps {
  onAuthenticated?: () => void;
  /** Runs when the flow enters or leaves the second step. */
  onSecondStep?: (secondStep: boolean) => void;
  className?: string;
}

type Failure = ReturnType<typeof describeAdminAuthError>;
const EXPIRED: Failure = {
  message: 'Your challenge has expired. Sign in again.',
  code: 'MFA_CHALLENGE_EXPIRED',
};
const SESSION_ENDED: Failure = {
  message: "You've been signed out. Please sign in again.",
  code: null,
};
const endsChallenge = (error: unknown) =>
  error instanceof ApiError &&
  ['MFA_CHALLENGE_EXPIRED', 'MFA_CHALLENGE_INVALID', 'MFA_CHALLENGE_REQUIRED'].includes(error.code);

const SUBMIT =
  'w-full border-0 bg-linear-to-r from-[#5b2ee0] to-[#7a4dff] shadow-[0_8px_20px_-8px_rgba(109,61,245,0.6)] hover:brightness-110 disabled:shadow-none';
const FIELD =
  'rounded-xl focus:border-console-accent focus:shadow-[0_0_0_4px_rgba(109,61,245,0.16)] focus:outline-none!';
const TEXT_BUTTON =
  'inline-flex min-h-6 items-center gap-1.5 rounded-md font-medium text-console-accent-strong hover:underline disabled:opacity-50 pointer-coarse:min-h-11';

function Stepper({ step, done }: { step: 1 | 2; done: boolean }) {
  const steps = ['Credentials', 'MFA Verification'];
  return (
    <ol aria-label="Sign-in steps" className="mx-auto mt-0 mb-6 flex max-w-[320px] list-none p-0">
      {steps.map((name, i) => {
        const complete = i + 1 < step || done;
        const current = i + 1 === step && !done;
        return (
          <li
            key={name}
            aria-current={current ? 'step' : undefined}
            className="relative flex flex-1 flex-col items-center gap-1.5"
          >
            {i > 0 && (
              <span
                aria-hidden="true"
                className={cn(
                  'absolute top-[15px] right-[calc(50%+26px)] left-[calc(-50%+26px)] h-0.5 rounded-full',
                  step === 2 ? 'bg-console-accent' : 'bg-console-line',
                )}
              />
            )}
            <span
              aria-hidden="true"
              className={cn(
                'inline-flex h-8 w-8 items-center justify-center rounded-full text-sm leading-none font-semibold',
                complete || current
                  ? 'bg-console-accent text-white'
                  : 'bg-[#eeedf5] text-console-muted',
                current && 'shadow-[0_0_0_4px_rgba(109,61,245,0.16)]',
              )}
            >
              {complete ? <Check className="h-4 w-4" strokeWidth={3} /> : i + 1}
            </span>
            <span
              className={cn(
                'text-xs leading-4',
                current ? 'font-semibold text-console-accent-strong' : 'text-console-muted',
              )}
            >
              {name}
              {complete && <span className="sr-only"> (done)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Intro({
  icon: Icon,
  badge,
  title,
  children,
}: {
  icon: LucideIcon;
  /** A small second symbol inside or beside the first one. */
  badge?: 'lock' | 'shield';
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="mb-5">
      <span
        aria-hidden="true"
        className="relative inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-[#e0d6ff] bg-console-tint text-console-accent"
      >
        <Icon className="h-6 w-6" />
        {badge === 'lock' && <LockKeyhole className="absolute h-2.5 w-2.5" strokeWidth={3} />}
        {badge === 'shield' && (
          <ShieldCheck
            className="absolute right-2 bottom-2 h-4 w-4 fill-console-tint"
            strokeWidth={2.5}
          />
        )}
      </span>
      <h1 className="mt-4 font-heading text-[28px]! leading-9! font-bold text-console-ink">
        {title}
      </h1>
      <p className="m-0 mt-1 text-sm leading-6 text-console-muted">{children}</p>
    </div>
  );
}

export function AdminMfaFlow(props: AdminMfaFlowProps) {
  const { status, user } = useAuth();
  const [generation, setGeneration] = useState(0);
  const [previousAccount, setPreviousAccount] = useState(user?.id);
  if (status !== 'loading' && previousAccount !== user?.id) {
    setPreviousAccount(user?.id);
    if (previousAccount) setGeneration(generation + 1);
  }
  // Challenge cookies are shared across tabs. Discard local enrollment material
  // whenever another tab completes an identity or challenge transition.
  useEffect(() => {
    const reset = () => setGeneration((current) => current + 1);
    window.addEventListener('dormiostay-session-changed', reset);
    return () => window.removeEventListener('dormiostay-session-changed', reset);
  }, []);
  return <AdminMfaSteps key={generation} {...props} />;
}

function AdminMfaSteps({ onAuthenticated, onSecondStep, className }: AdminMfaFlowProps) {
  const { status, user, adminMfaVerified, sessionExpired, logout, errorMessage, refreshSession } =
    useAuth();
  const [step, setStep] = useState<Step>('login');
  const [serverError, setServerError] = useState<Failure | null>(null);
  const [recovering, setRecovering] = useState(false);
  // The address that the password step accepted, for the second step. It is never stored.
  const [account, setAccount] = useState('');
  const [method, setMethod] = useState<'app' | 'recovery'>('app');
  const codeId = useId();
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [manualSecret, setManualSecret] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  const [codeOwner, setCodeOwner] = useState<string | null>(null);
  const [expires, setExpires] = useState<number | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!expires) return;
    const timer = window.setTimeout(
      () => {
        setStep('login');
        setExpires(null);
        setManualSecret(null);
        setQrDataUrl(null);
        setServerError(EXPIRED);
      },
      Math.max(0, expires - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [expires]);

  const effectiveStep: Step =
    step === 'recovery-display'
      ? user?.id === codeOwner && adminMfaVerified
        ? step
        : 'login'
      : (step === 'login' || step === 'enroll' || step === 'verify') &&
          user?.role === 'admin' &&
          adminMfaVerified
        ? 'active'
        : step;

  const loginForm = useForm<AdminLoginFormValues>({
    resolver: zodResolver(adminLoginSchema),
    mode: 'onTouched',
    shouldUnregister: true,
    defaultValues: { email: '', password: '' },
  });

  const enrollForm = useForm<AdminTotpOnlyFormValues>({
    resolver: zodResolver(adminTotpOnlySchema),
    mode: 'onTouched',
    shouldUnregister: true,
    defaultValues: { code: '' },
  });

  const verifyForm = useForm<AdminTotpOnlyFormValues>({
    resolver: zodResolver(method === 'app' ? adminTotpOnlySchema : adminRecoveryCodeSchema),
    mode: 'onSubmit',
    shouldUnregister: true,
    defaultValues: { code: '' },
  });

  const regenForm = useForm<AdminRecoveryRegenerateFormValues>({
    resolver: zodResolver(adminRecoveryRegenerateSchema),
    mode: 'onTouched',
    shouldUnregister: true,
    defaultValues: { currentPassword: '' },
  });

  const showFailure = (error: unknown) => {
    // The CSRF token belongs to the session in the way, and is of no use once that has ended.
    if (error instanceof ApiError && error.code === 'AMBIGUOUS_CREDENTIALS') clearCsrfToken();
    setServerError(describeAdminAuthError(error));
  };

  const handleAdminLogin = async (values: AdminLoginFormValues) => {
    setServerError(null);
    try {
      const res = await adminLoginApi({
        email: values.email.trim(),
        password: values.password,
      });
      if (!mounted.current) return;
      loginForm.reset();
      setAccount(values.email.trim());
      setMethod('app');
      const deadline = Date.parse(res.challenge_expires_at);
      if (deadline <= Date.now())
        throw new ApiError(401, 'MFA_CHALLENGE_EXPIRED', 'Challenge expired.');
      setExpires(deadline);
      if (res.mfa_enrolled) {
        setStep('verify');
      } else {
        const setup = await adminMfaSetupApi();
        const url = await QRCode.toDataURL(setup.otpauth_uri, {
          errorCorrectionLevel: 'M',
          margin: 2,
          width: 200,
        }).catch(() => null);
        if (!mounted.current || Date.now() >= deadline) return;
        setQrDataUrl(url);
        setManualSecret(setup.secret);
        setStep('enroll');
      }
    } catch (error: unknown) {
      showFailure(error);
    }
  };

  const handleEnable = async (values: AdminTotpOnlyFormValues) => {
    setServerError(null);
    try {
      const res = await adminMfaEnableApi(values.code.trim());
      if (!mounted.current) return;
      enrollForm.reset();
      setExpires(null);
      setCodeOwner(res.user.id);
      setManualSecret(null);
      setQrDataUrl(null);
      setRecoveryCodes(res.recovery_codes);
      setStep('recovery-display');
    } catch (error: unknown) {
      if (endsChallenge(error)) {
        setManualSecret(null);
        setQrDataUrl(null);
        setStep('login');
      }
      showFailure(error);
    }
  };

  const handleVerify = async (values: AdminTotpOnlyFormValues) => {
    setServerError(null);
    try {
      await adminMfaVerifyApi(values.code.trim());
      if (!mounted.current) return;
      verifyForm.reset();
      setExpires(null);
      onAuthenticated?.();
    } catch (error: unknown) {
      if (endsChallenge(error)) {
        setStep('login');
      }
      // A refused code is of no further use, so the next one is typed into empty boxes.
      verifyForm.reset();
      document.getElementById(codeId)?.focus();
      showFailure(error);
    }
  };

  /** Back to the password, without anything that was typed for the previous account. */
  const startAgain = () => {
    setServerError(null);
    setExpires(null);
    setManualSecret(null);
    setQrDataUrl(null);
    setAccount('');
    setMethod('app');
    loginForm.reset();
    enrollForm.reset();
    verifyForm.reset();
    setStep('login');
  };
  const chooseMethod = (next: 'app' | 'recovery') => {
    if (next === method) return;
    setServerError(null);
    verifyForm.reset();
    setMethod(next);
  };

  const handleRegenerate = async (values: AdminRecoveryRegenerateFormValues) => {
    setServerError(null);
    try {
      const res = await adminRecoveryRegenerateApi(values.currentPassword);
      if (!mounted.current) return;
      setCodeOwner(user?.id ?? null);
      setRecoveryCodes(res.recovery_codes);
      regenForm.reset();
      setStep('recovery-display');
    } catch (error: unknown) {
      showFailure(error);
    }
  };

  /** Ends the session that blocks the sign-in. What is typed in the form stays there. */
  const signOutAndRetry = async () => {
    setRecovering(true);
    try {
      await logoutApi();
      setServerError(null);
    } catch {
      setServerError({
        message: 'Sign-out could not be confirmed. Please try again.',
        code: 'AMBIGUOUS_CREDENTIALS',
      });
    } finally {
      setRecovering(false);
    }
  };
  const checkSessionAgain = async () => {
    setRecovering(true);
    await refreshSession();
    setRecovering(false);
  };

  const secondStep = effectiveStep !== 'login';
  useEffect(() => onSecondStep?.(secondStep), [onSecondStep, secondStep]);
  const typedEmail = useWatch({ control: loginForm.control, name: 'email' });
  const emailLooksValid = adminLoginSchema.shape.email.safeParse(typedEmail).success;
  const verifying = verifyForm.formState.isSubmitting;
  const checkFailed = status === 'error' && effectiveStep === 'login';
  const notice: Failure | null =
    serverError ??
    (checkFailed && errorMessage
      ? { message: errorMessage, code: null }
      : sessionExpired && effectiveStep === 'login'
        ? SESSION_ENDED
        : null);
  const codeError = verifyForm.formState.errors.code?.message;

  if (status === 'loading') return <p role="status">Verifying your session…</p>;
  if (user && user.role !== 'admin')
    return (
      <>
        {errorMessage && <p role="alert">{errorMessage}</p>}
        <Button onClick={() => void logout()}>Sign out before administrator sign-in</Button>
      </>
    );
  return (
    <div className={className}>
      <Stepper
        step={secondStep ? 2 : 1}
        done={effectiveStep === 'active' || effectiveStep === 'recovery-display'}
      />

      {(effectiveStep === 'verify' || effectiveStep === 'enroll') && account && (
        <p className="mx-auto mt-0 mb-5 flex w-fit max-w-full! items-center gap-2 rounded-full border border-[#e0d6ff] bg-console-tint px-3.5 py-1 text-[13px] leading-5 text-console-ink">
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-console-accent" />
          <span className="min-w-0 truncate font-medium" title={account}>
            {account}
          </span>
          <button
            type="button"
            aria-label="Change account"
            disabled={verifying}
            onClick={startAgain}
            className={cn(TEXT_BUTTON, 'shrink-0')}
          >
            Change
          </button>
        </p>
      )}

      {effectiveStep === 'login' && (
        <Intro icon={Shield} badge="lock" title="Admin sign in">
          Authorized personnel only. Verify your credentials to continue.
        </Intro>
      )}
      {effectiveStep === 'verify' && (
        <Intro icon={Smartphone} badge="shield" title="Verify your identity">
          {method === 'app'
            ? 'Enter the 6-digit code from your authenticator app for '
            : 'Enter one of your single-use recovery codes for '}
          <strong className="font-semibold wrap-anywhere text-console-ink">{account}</strong>.
        </Intro>
      )}
      {effectiveStep === 'enroll' && (
        <Intro icon={Smartphone} badge="shield" title="Set up your authenticator">
          Administrator access needs a second step. Scan the code, then confirm it once.
        </Intro>
      )}
      {effectiveStep === 'recovery-display' && (
        <Intro icon={KeyRound} title="Keep your recovery codes">
          They are the only way in without your authenticator app.
        </Intro>
      )}
      {effectiveStep === 'active' && (
        <Intro icon={ShieldCheck} title="You are signed in">
          Open the console, or replace your recovery codes.
        </Intro>
      )}

      {notice && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-error/30 bg-error-bg p-3 text-[13px] leading-5 text-(--color-error-text)"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0">
            <span className="font-medium">{notice.message}</span>
            {notice.code && (
              <span className="mt-0.5 block font-mono text-[11px] leading-4 break-all">
                {notice.code}
              </span>
            )}
            {notice.code === 'AMBIGUOUS_CREDENTIALS' ? (
              <Button
                variant="secondary"
                size="small"
                className="mt-2"
                loading={recovering}
                onClick={() => void signOutAndRetry()}
              >
                Sign out and try again
              </Button>
            ) : (
              checkFailed &&
              !serverError && (
                <Button
                  variant="secondary"
                  size="small"
                  className="mt-2"
                  loading={recovering}
                  onClick={() => void checkSessionAgain()}
                >
                  Retry
                </Button>
              )
            )}
          </span>
        </div>
      )}

      {effectiveStep === 'login' && (
        <form
          onSubmit={(event) => void loginForm.handleSubmit(handleAdminLogin)(event)}
          className="flex flex-col gap-4"
          noValidate
        >
          <div className="relative">
            <Input
              label="Admin Email"
              type="email"
              placeholder="admin@dormiostay.in"
              autoComplete="email"
              required
              leftIcon={<Mail className="h-[18px] w-[18px]" />}
              className={cn(FIELD, 'pr-11')}
              {...loginForm.register('email')}
              {...(loginForm.formState.errors.email?.message
                ? { error: loginForm.formState.errors.email.message }
                : {})}
            />
            {/* Only says that this is written like an address. The server has not seen it yet. */}
            {emailLooksValid && (
              <span
                aria-hidden="true"
                title="Written like an email address"
                data-testid="email-format"
                className="absolute top-[50px] right-3.5 inline-flex h-5 w-5 items-center justify-center text-console-muted"
              >
                <Check className="h-4 w-4" />
              </span>
            )}
          </div>
          <Input
            label="Password"
            type="password"
            placeholder="Enter administrator password"
            autoComplete="current-password"
            required
            leftIcon={<LockKeyhole className="h-[18px] w-[18px]" />}
            className={FIELD}
            {...loginForm.register('password')}
            {...(loginForm.formState.errors.password?.message
              ? { error: loginForm.formState.errors.password.message }
              : {})}
          />
          <p className="m-0 flex items-center gap-2 text-[13px] leading-5 text-console-muted">
            <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
            Step 2 requires an authenticator app or recovery code
          </p>
          <Button type="submit" loading={loginForm.formState.isSubmitting} className={SUBMIT}>
            Continue to MFA Step
            <ArrowRight aria-hidden="true" />
          </Button>
          <p className="m-0 max-w-none! text-center text-xs leading-5 text-console-muted">
            Restricted workspace · Sessions expire automatically on sign-out
          </p>
        </form>
      )}

      {effectiveStep === 'enroll' && (
        <form
          onSubmit={(event) => void enrollForm.handleSubmit(handleEnable)(event)}
          className="flex flex-col gap-4"
          noValidate
        >
          <div className="rounded-xl border border-border bg-surface-muted p-4 text-center space-y-3">
            <p className="text-xs font-semibold text-ink">
              Scan this QR code with your authenticator app
            </p>
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt="Administrator TOTP QR code"
                width={200}
                height={200}
                className="mx-auto rounded-lg border border-border bg-white p-2"
              />
            )}
            {manualSecret && (
              <p className="text-[11px] text-muted break-all">
                Manual key:{' '}
                <code className="rounded bg-border px-1.5 py-0.5 font-mono text-ink">
                  {manualSecret}
                </code>
              </p>
            )}
          </div>
          <Controller
            control={enrollForm.control}
            name="code"
            render={({ field }) => (
              <OtpInput
                id={codeId}
                label="6-Digit Authenticator Code"
                value={field.value}
                onChange={field.onChange}
                error={enrollForm.formState.errors.code?.message}
              />
            )}
          />
          <CodeCountdown />
          <Button
            type="submit"
            variant="primary"
            loading={enrollForm.formState.isSubmitting}
            className={SUBMIT}
          >
            Enable MFA & Generate Recovery Codes
          </Button>
        </form>
      )}

      {effectiveStep === 'verify' && (
        <form
          onSubmit={(event) => void verifyForm.handleSubmit(handleVerify)(event)}
          className="flex flex-col gap-4"
          noValidate
        >
          <div
            role="group"
            aria-label="Verification method"
            className="flex rounded-xl bg-[#eeedf5] p-1"
          >
            {(['app', 'recovery'] as const).map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={method === name}
                disabled={verifying}
                onClick={() => chooseMethod(name)}
                className={cn(
                  'min-h-9 flex-1 rounded-lg px-2 text-[13px] leading-5 font-medium transition-colors pointer-coarse:min-h-11',
                  method === name
                    ? 'bg-surface text-console-ink shadow-sm'
                    : 'text-console-muted hover:text-console-accent-strong',
                )}
              >
                {name === 'app' ? 'Authenticator app' : 'Recovery code'}
              </button>
            ))}
          </div>
          {/* One field for both methods: two of the same name would unregister each other. */}
          <Controller
            control={verifyForm.control}
            name="code"
            render={({ field }) =>
              method === 'app' ? (
                <OtpInput
                  id={codeId}
                  label="6-Digit Authenticator Code"
                  value={field.value}
                  onChange={field.onChange}
                  error={codeError}
                  autoFocus
                />
              ) : (
                <Input
                  {...field}
                  id={codeId}
                  label="Single-use recovery code"
                  placeholder="XXXX-XXXX-XXXX-XXXX"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  autoFocus
                  required
                  leftIcon={<KeyRound className="h-[18px] w-[18px]" />}
                  className={cn(
                    FIELD,
                    'font-mono tracking-wider uppercase placeholder:normal-case',
                  )}
                  {...(codeError ? { error: codeError } : {})}
                />
              )
            }
          />
          {method === 'app' && <CodeCountdown />}
          <Button type="submit" loading={verifying} className={SUBMIT}>
            Verify & Open Admin Workspace
            <ArrowRight aria-hidden="true" />
          </Button>
          <div className="flex flex-col items-center gap-1 text-center text-[13px] leading-5 text-console-muted">
            <p className="m-0 max-w-none!">
              {method === 'app' ? 'Lost access?' : 'Have your phone?'}{' '}
              <button
                type="button"
                disabled={verifying}
                onClick={() => chooseMethod(method === 'app' ? 'recovery' : 'app')}
                className={TEXT_BUTTON}
              >
                {method === 'app'
                  ? 'Switch to Recovery code above'
                  : 'Switch to Authenticator app above'}
              </button>
            </p>
            <button type="button" disabled={verifying} onClick={startAgain} className={TEXT_BUTTON}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Back to sign in
            </button>
          </div>
        </form>
      )}

      {effectiveStep === 'recovery-display' && (
        <div className="space-y-4">
          <div
            role="status"
            className="rounded-xl border border-success/30 bg-success-bg p-4 space-y-2"
          >
            <div className="flex items-center gap-2 text-success-text font-bold text-sm">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              <span>Save your single-use recovery codes</span>
            </div>
            <p className="text-xs text-ink/80">
              Each code can be used once if you lose access to your authenticator app. Store them
              securely offline—they will not be shown again.
            </p>
            <ul className="grid grid-cols-2 gap-2 pt-2 font-mono text-xs text-ink">
              {recoveryCodes.map((rc) => (
                <li key={rc} className="rounded bg-surface px-2 py-1 border border-border">
                  {rc}
                </li>
              ))}
            </ul>
          </div>
          <Button
            className={SUBMIT}
            onClick={() => {
              setRecoveryCodes([]);
              setCodeOwner(null);
              setStep('active');
              onAuthenticated?.();
            }}
          >
            I have saved these codes — Continue to Admin
          </Button>
        </div>
      )}

      {effectiveStep === 'active' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-success/30 bg-success-bg p-3 text-xs font-medium text-success-text flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Your Administrator MFA session is verified.</span>
          </div>
          <Button className={SUBMIT} onClick={() => onAuthenticated?.()}>
            Open Admin console
            <ArrowRight aria-hidden="true" />
          </Button>
          <form
            onSubmit={(event) => void regenForm.handleSubmit(handleRegenerate)(event)}
            className="space-y-3"
            noValidate
          >
            <p className="text-xs font-semibold text-ink flex items-center gap-1.5">
              <KeyRound className="h-4 w-4 text-primary-600" aria-hidden="true" />
              <span>Regenerate Single-Use Recovery Codes</span>
            </p>
            <Input
              label="Current Password"
              type="password"
              autoComplete="current-password"
              required
              {...regenForm.register('currentPassword')}
              {...(regenForm.formState.errors.currentPassword?.message
                ? { error: regenForm.formState.errors.currentPassword.message }
                : {})}
            />
            <Button
              type="submit"
              variant="secondary"
              loading={regenForm.formState.isSubmitting}
              disabled={regenForm.formState.isSubmitting}
              className="w-full justify-center"
            >
              Regenerate 10 Recovery Codes
            </Button>
          </form>
        </div>
      )}
    </div>
  );
}
