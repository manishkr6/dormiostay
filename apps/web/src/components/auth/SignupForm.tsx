import { useEffect, useId, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { User, Building, ArrowRight, AlertCircle } from 'lucide-react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { cn } from '../../lib/utils';
import { ApiError } from '../../lib/api-client';
import { LEGAL_DOCUMENTS, PRIVACY_VERSION, TERMS_VERSION } from '../../../../legal-content';
import {
  formatAuthError,
  signupApi,
  signupSchema,
  type PublicSignupRole,
  type SignupFormValues,
  type UserResponse,
} from '../../lib/auth-api';

const CONSENTS = [
  { name: 'termsAccepted', doc: LEGAL_DOCUMENTS.terms },
  { name: 'privacyAccepted', doc: LEGAL_DOCUMENTS.privacy },
] as const;

export type UserRoleChoice = PublicSignupRole;

export interface SignupFormProps {
  submitRequest?: typeof signupApi;
  onSuccess?: (user: UserResponse) => void;
  onSwitchToLogin?: () => void;
  initialRole?: UserRoleChoice;
  className?: string;
}

export function SignupForm({
  submitRequest = signupApi,
  onSuccess,
  onSwitchToLogin,
  initialRole = 'tenant',
  className,
}: SignupFormProps) {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const consentErrorId = useId();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    control,
    setValue,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupFormValues>({
    resolver: zodResolver(signupSchema),
    mode: 'onTouched',
    defaultValues: {
      role: initialRole,
      fullName: '',
      email: '',
      phone: '',
      password: '',
      confirmPassword: '',
      termsAccepted: false,
      privacyAccepted: false,
    },
  });

  const role = useWatch({ control, name: 'role' });

  const onSubmit = async (values: SignupFormValues) => {
    setServerError(null);
    try {
      const user = await submitRequest({
        role: values.role,
        full_name: values.fullName.trim(),
        email: values.email.trim(),
        ...(values.phone?.trim() ? { phone: values.phone.trim() } : {}),
        password: values.password,
        // Validation lets a submit through only when both boxes are ticked. These are the
        // versions that the linked pages show.
        terms_version: TERMS_VERSION,
        privacy_version: PRIVACY_VERSION,
      });
      if (mounted.current) onSuccess?.(user);
    } catch (error: unknown) {
      setServerError(formatAuthError(error));
      if (error instanceof ApiError && error.code === 'POLICY_VERSION_OUTDATED') {
        // The ticks were for the old text.
        setValue('termsAccepted', false);
        setValue('privacyAccepted', false);
      }
    }
  };

  return (
    <form onSubmit={(event) => void handleSubmit(onSubmit)(event)} className={className} noValidate>
      <div className="space-y-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-muted block mb-2">
            I am joining DormioStay as a:
          </span>
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-surface-muted p-1 border border-border">
            <button
              type="button"
              onClick={() => setValue('role', 'tenant', { shouldValidate: true })}
              aria-pressed={role === 'tenant'}
              className={cn(
                'flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600',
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
              onClick={() => setValue('role', 'owner', { shouldValidate: true })}
              aria-pressed={role === 'owner'}
              className={cn(
                'flex items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600',
                role === 'owner'
                  ? 'bg-surface text-primary-900 shadow-sm border border-border/80'
                  : 'text-muted hover:text-ink',
              )}
            >
              <Building className="h-4 w-4 text-accent" aria-hidden="true" />
              <span>Property Owner</span>
            </button>
          </div>
          <p className="mt-2 text-xs text-muted">
            {role === 'owner'
              ? 'List verified PGs or hostels and manage student enquiries directly.'
              : 'Discover verified student stays, PGs, and co-living spaces near your campus.'}
          </p>
        </div>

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
          label="Full name"
          type="text"
          placeholder="Aarav Sharma"
          autoComplete="name"
          required
          {...register('fullName')}
          {...(errors.fullName?.message ? { error: errors.fullName.message } : {})}
        />

        <Input
          label="Email address"
          type="email"
          placeholder="student@icfai.edu.in"
          autoComplete="email"
          required
          {...register('email')}
          {...(errors.email?.message ? { error: errors.email.message } : {})}
        />

        <Input
          label="Phone number (optional)"
          type="tel"
          placeholder="+91 98320 12345"
          autoComplete="tel"
          {...register('phone')}
          {...(errors.phone?.message ? { error: errors.phone.message } : {})}
        />

        <Input
          label="Password"
          type="password"
          placeholder="At least 10 characters"
          autoComplete="new-password"
          required
          {...register('password')}
          {...(errors.password?.message ? { error: errors.password.message } : {})}
        />

        <Input
          label="Confirm password"
          type="password"
          placeholder="Repeat your password"
          autoComplete="new-password"
          required
          {...register('confirmPassword')}
          {...(errors.confirmPassword?.message ? { error: errors.confirmPassword.message } : {})}
        />

        {CONSENTS.map(({ name, doc }) => {
          const message = errors[name]?.message;
          const errorId = `${consentErrorId}-${name}`;
          return (
            <Controller
              key={name}
              name={name}
              control={control}
              render={({ field }) => (
                <div>
                  <Checkbox
                    label={
                      <>
                        I agree to the{' '}
                        <a
                          href={doc.path}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-semibold text-primary-600 underline underline-offset-4"
                        >
                          {doc.title} <span className="sr-only">(opens in a new tab)</span>
                        </a>
                      </>
                    }
                    checked={field.value}
                    name={field.name}
                    ref={field.ref}
                    required
                    onBlur={field.onBlur}
                    aria-describedby={message ? errorId : undefined}
                    onChange={(e) => field.onChange(e.target.checked)}
                    aria-invalid={message ? 'true' : undefined}
                  />
                  {message && (
                    <p id={errorId} role="alert" className="field-error mt-1 text-xs">
                      {message}
                    </p>
                  )}
                </div>
              )}
            />
          );
        })}

        <Button
          type="submit"
          variant="primary"
          size="default"
          loading={isSubmitting}
          disabled={isSubmitting}
          className="w-full justify-center shadow-sm"
        >
          <span>Create account</span>
          <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
        </Button>

        <p className="text-center text-xs text-muted pt-2">
          Already have an account?{' '}
          <button
            type="button"
            onClick={onSwitchToLogin}
            className="font-semibold text-primary-600 hover:text-primary-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 rounded"
          >
            Sign in
          </button>
        </p>
      </div>
    </form>
  );
}
