import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import QRCode from 'qrcode';
import { AlertCircle, CheckCircle2, KeyRound, Shield, ShieldCheck } from 'lucide-react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { ApiError } from '../../lib/api-client';
import { useAuth } from '../../lib/auth-store';
import {
  adminLoginApi,
  adminLoginSchema,
  adminMfaCodeSchema,
  adminMfaEnableApi,
  adminMfaSetupApi,
  adminMfaVerifyApi,
  adminRecoveryRegenerateApi,
  adminRecoveryRegenerateSchema,
  adminTotpOnlySchema,
  formatAuthError,
  type AdminLoginFormValues,
  type AdminMfaCodeFormValues,
  type AdminRecoveryRegenerateFormValues,
  type AdminTotpOnlyFormValues,
} from '../../lib/auth-api';

type Step = 'login' | 'enroll' | 'verify' | 'recovery-display' | 'active';

export interface AdminMfaFlowProps {
  onAuthenticated?: () => void;
  className?: string;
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

function AdminMfaSteps({ onAuthenticated, className }: AdminMfaFlowProps) {
  const { status, user, adminMfaVerified, logout, errorMessage } = useAuth();
  const [step, setStep] = useState<Step>('login');
  const [serverError, setServerError] = useState<string | null>(null);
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
        setServerError('Your challenge has expired. Sign in again.');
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

  const verifyForm = useForm<AdminMfaCodeFormValues>({
    resolver: zodResolver(adminMfaCodeSchema),
    mode: 'onTouched',
    shouldUnregister: true,
    defaultValues: { code: '' },
  });

  const regenForm = useForm<AdminRecoveryRegenerateFormValues>({
    resolver: zodResolver(adminRecoveryRegenerateSchema),
    mode: 'onTouched',
    shouldUnregister: true,
    defaultValues: { currentPassword: '' },
  });

  const handleAdminLogin = async (values: AdminLoginFormValues) => {
    setServerError(null);
    try {
      const res = await adminLoginApi({
        email: values.email.trim(),
        password: values.password,
      });
      if (!mounted.current) return;
      loginForm.reset();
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
      setServerError(formatAuthError(error));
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
      if (
        error instanceof ApiError &&
        (error.code === 'MFA_CHALLENGE_EXPIRED' ||
          error.code === 'MFA_CHALLENGE_INVALID' ||
          error.code === 'MFA_CHALLENGE_REQUIRED')
      ) {
        setManualSecret(null);
        setQrDataUrl(null);
        setStep('login');
      }
      setServerError(formatAuthError(error));
    }
  };

  const handleVerify = async (values: AdminMfaCodeFormValues) => {
    setServerError(null);
    try {
      await adminMfaVerifyApi(values.code.trim());
      if (!mounted.current) return;
      verifyForm.reset();
      setExpires(null);
      onAuthenticated?.();
    } catch (error: unknown) {
      if (
        error instanceof ApiError &&
        (error.code === 'MFA_CHALLENGE_EXPIRED' ||
          error.code === 'MFA_CHALLENGE_INVALID' ||
          error.code === 'MFA_CHALLENGE_REQUIRED')
      ) {
        setStep('login');
      }
      setServerError(formatAuthError(error));
    }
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
      setServerError(formatAuthError(error));
    }
  };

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
      <div className="text-center space-y-2 mb-6">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-100 text-primary-900 ring-1 ring-primary-600/20">
          <Shield className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="font-heading text-2xl font-bold text-primary-900">Administrator MFA</h1>
        <p className="text-xs text-muted">
          Web-only multi-factor authentication required for DormioStay Admin access.
        </p>
      </div>

      {serverError && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-error/30 bg-error-bg p-3 text-xs font-medium text-error-text flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{serverError}</span>
        </div>
      )}

      {effectiveStep === 'login' && (
        <form
          onSubmit={(event) => void loginForm.handleSubmit(handleAdminLogin)(event)}
          className="space-y-4"
          noValidate
        >
          <Input
            label="Admin Email"
            type="email"
            placeholder="admin@dormiostay.in"
            autoComplete="email"
            required
            {...loginForm.register('email')}
            {...(loginForm.formState.errors.email?.message
              ? { error: loginForm.formState.errors.email.message }
              : {})}
          />
          <Input
            label="Password"
            type="password"
            placeholder="Enter administrator password"
            autoComplete="current-password"
            required
            {...loginForm.register('password')}
            {...(loginForm.formState.errors.password?.message
              ? { error: loginForm.formState.errors.password.message }
              : {})}
          />
          <Button
            type="submit"
            variant="primary"
            loading={loginForm.formState.isSubmitting}
            disabled={loginForm.formState.isSubmitting}
            className="w-full justify-center"
          >
            Continue to MFA Step
          </Button>
        </form>
      )}

      {effectiveStep === 'enroll' && (
        <form
          onSubmit={(event) => void enrollForm.handleSubmit(handleEnable)(event)}
          className="space-y-4"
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
          <Input
            label="6-Digit Authenticator Code"
            type="text"
            inputMode="numeric"
            placeholder="123456"
            autoComplete="one-time-code"
            required
            {...enrollForm.register('code')}
            {...(enrollForm.formState.errors.code?.message
              ? { error: enrollForm.formState.errors.code.message }
              : {})}
          />
          <Button
            type="submit"
            variant="primary"
            loading={enrollForm.formState.isSubmitting}
            disabled={enrollForm.formState.isSubmitting}
            className="w-full justify-center"
          >
            Enable MFA & Generate Recovery Codes
          </Button>
        </form>
      )}

      {effectiveStep === 'verify' && (
        <form
          onSubmit={(event) => void verifyForm.handleSubmit(handleVerify)(event)}
          className="space-y-4"
          noValidate
        >
          <Input
            label="Authenticator or Recovery Code"
            type="text"
            placeholder="6-digit TOTP or XXXX-XXXX-XXXX-XXXX"
            autoComplete="one-time-code"
            required
            {...verifyForm.register('code')}
            {...(verifyForm.formState.errors.code?.message
              ? { error: verifyForm.formState.errors.code.message }
              : {})}
          />
          <Button
            type="submit"
            variant="primary"
            loading={verifyForm.formState.isSubmitting}
            disabled={verifyForm.formState.isSubmitting}
            className="w-full justify-center"
          >
            Verify & Open Admin Workspace
          </Button>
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
            type="button"
            variant="primary"
            onClick={() => {
              setRecoveryCodes([]);
              setCodeOwner(null);
              setStep('active');
              onAuthenticated?.();
            }}
            className="w-full justify-center"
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
