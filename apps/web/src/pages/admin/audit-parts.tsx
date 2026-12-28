import {
  ArrowRight,
  Ban,
  Check,
  Clock,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  Flag,
  Pencil,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ButtonHTMLAttributes } from 'react';
import type { AuditAccount, AuditLogItem } from '../../lib/admin-overview-api';
import {
  auditCategory,
  initials,
  isTransition,
  maskPhone,
  shortId,
  tintOf,
  type AuditCategory,
  type AuditChange,
  type AuditTone,
} from '../../lib/audit-format';
import { cn } from '../../lib/utils';

const CATEGORIES: Record<
  AuditCategory,
  { label: string; icon: LucideIcon; tone: string; dot: string }
> = {
  system: { label: 'System', icon: Cpu, tone: 'tone-neutral', dot: 'bg-muted' },
  security: { label: 'Security', icon: ShieldCheck, tone: 'tone-brand', dot: 'bg-primary-600' },
  report: { label: 'Report', icon: Flag, tone: 'tone-error', dot: 'bg-error' },
  approval: { label: 'Approval', icon: Check, tone: 'tone-success', dot: 'bg-success' },
  pending: { label: 'Pending', icon: Clock, tone: 'tone-warning', dot: 'bg-highlight' },
  restriction: { label: 'Restriction', icon: Ban, tone: 'tone-error', dot: 'bg-error' },
  update: { label: 'Update', icon: Pencil, tone: 'tone-neutral', dot: 'bg-muted' },
};
const DOTS: Record<AuditTone, string> = {
  success: 'bg-success',
  warning: 'bg-highlight',
  error: 'bg-error',
  neutral: 'bg-muted',
};
const TINTS = [
  'bg-primary-100 text-primary-900',
  'bg-info-bg text-(--color-info-text)',
  'bg-success-bg text-(--color-success-text)',
  'bg-warning-bg text-warning-text',
  'bg-(--color-pastel-pink) text-pink-900',
  'bg-(--color-pastel-blue) text-sky-900',
];

/** A small control for dense rows. It grows to 44px where the main pointer is a finger. */
export function QuietButton({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'inline-flex min-h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs leading-4 font-medium text-muted transition-colors hover:bg-primary-100 hover:text-primary-800 disabled:opacity-50 pointer-coarse:-my-2 pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center',
        className,
      )}
    />
  );
}

export function CategoryIcon({ entry }: { entry: AuditLogItem }) {
  const { icon: Icon, tone } = CATEGORIES[auditCategory(entry)];
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl', tone)}
    >
      <Icon className="h-4 w-4" />
    </span>
  );
}

const Dot = ({ className }: { className: string }) => (
  <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0 rounded-full', className)} />
);

export function CategoryLabel({ entry }: { entry: AuditLogItem }) {
  const { label, dot } = CATEGORIES[auditCategory(entry)];
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs leading-4 text-muted">
      <Dot className={dot} />
      {label}
    </span>
  );
}

export function Avatar({ account, large = false }: { account: AuditAccount; large?: boolean }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const shape = cn('shrink-0 rounded-full', large ? 'h-12 w-12 text-base' : 'h-7 w-7 text-[11px]');
  const url = account.avatar_url;
  return url && url !== failedUrl ? (
    <img
      src={url}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(url)}
      className={cn(shape, 'object-cover')}
    />
  ) : (
    <span
      aria-hidden="true"
      className={cn(
        shape,
        'inline-flex items-center justify-center leading-none font-semibold',
        TINTS[tintOf(account.id)],
      )}
    >
      {initials(account.display_name)}
    </span>
  );
}

export function PhoneNumber({ phone, name }: { phone: string; name: string }) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  const action = shown ? 'Hide' : 'Reveal';
  return (
    <span className="inline-flex min-w-0 items-center text-xs leading-4 text-ink">
      <span className="break-all tabular-nums">{shown ? phone : maskPhone(phone)}</span>
      <QuietButton
        title={action}
        aria-label={`${action} phone number of ${name}`}
        aria-pressed={shown}
        onClick={() => setShown(!shown)}
      >
        <Icon aria-hidden="true" className="h-3.5 w-3.5" />
      </QuietButton>
    </span>
  );
}

/** `what` tells the event ID and the target ID apart for screen readers. */
export function CopyId({
  id,
  what = 'ID',
  full = false,
}: {
  id: string;
  what?: string;
  full?: boolean;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state !== 'copied') return;
    const timer = window.setTimeout(() => setState('idle'), 2000);
    return () => window.clearTimeout(timer);
  }, [state]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id);
      setState('copied');
    } catch {
      setState('failed');
    }
  };
  const copied = state === 'copied';
  const Icon = copied ? Check : Copy;
  return (
    <span className="inline-flex min-w-0 items-center">
      {/* Without clipboard access, the whole ID is shown so that it can be selected. */}
      <code
        title={id}
        className={cn(
          'min-w-0 font-mono leading-4 break-all text-muted',
          full ? 'text-[11px]' : 'text-xs',
        )}
      >
        {full || state === 'failed' ? id : shortId(id)}
      </code>
      <QuietButton
        aria-label={`${copied ? 'Copied' : 'Copy'} ${what} ${id}`}
        onClick={() => void copy()}
      >
        <Icon aria-hidden="true" className="h-3.5 w-3.5" />
        {copied ? 'Copied' : 'Copy ID'}
      </QuietButton>
      <span aria-live="polite" className="sr-only">
        {copied ? 'ID copied.' : state === 'failed' ? 'Could not copy. The full ID is shown.' : ''}
      </span>
    </span>
  );
}

/** The value of one field: `Pending review → Approved`, or one value with a status dot. */
export function ChangeValue({ change }: { change: AuditChange }) {
  const { from, to, tone, isId } = change;
  const chip = cn(
    'inline-flex min-w-0 items-center gap-1.5 rounded-md border border-border bg-background px-1.5 py-0.5 text-xs leading-4 break-all',
    isId && 'font-mono',
  );
  const dot = tone !== 'neutral' && <Dot className={DOTS[tone]} />;
  if (isTransition(change))
    return (
      <span className="inline-flex min-w-0 flex-wrap items-center gap-1">
        <span className={cn(chip, 'text-muted')}>{from}</span>
        <ArrowRight aria-hidden="true" className="h-3 w-3 text-muted" />
        <span className="sr-only"> changed to </span>
        <span className={cn(chip, 'font-medium text-ink')}>
          {dot}
          {to}
        </span>
      </span>
    );
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-1.5">
      <span className={cn(chip, 'text-ink')}>
        {dot}
        {to ?? from}
      </span>
      {/* A snapshot can leave a field out, which is not the same as a change to nothing. */}
      {to === null && <span className="text-xs text-muted">before only</span>}
    </span>
  );
}
