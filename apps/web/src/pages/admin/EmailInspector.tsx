import { Check, Clock, Lock, Send, TriangleAlert, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { EMAIL_CATEGORIES, type EmailStatusItem } from '../../lib/email-status-api';
import { errorText, isSimulated, timeline, type TimelineStep } from '../../lib/email-status-format';
import { cn } from '../../lib/utils';
import { RecipientAvatar } from './email-status-parts';
import { CATEGORY_PILL, EMAIL } from './email-status-styles';
import { StatePill } from './host-parts';
import { Person } from './person-parts';

const ROLES = { tenant: 'Tenant', owner: 'Owner', admin: 'Admin' } as const;

type Kind = TimelineStep['kind'];
const NODES: Record<Kind, { icon: LucideIcon; look: string }> = {
  added: { icon: Clock, look: 'bg-[#F59E0B] ring-[#FEF3C7]' },
  accepted: { icon: Send, look: 'bg-[#6D3DF5] ring-[#EDE9FE]' },
  delivered: { icon: Check, look: 'bg-[#10B981] ring-[#D1FAE5]' },
  failed: { icon: TriangleAlert, look: 'bg-[#E11D48] ring-[#FFE4E6]' },
};
const FROM: Record<Kind, string> = {
  added: 'from-[#F59E0B]',
  accepted: 'from-[#6D3DF5]',
  delivered: 'from-[#10B981]',
  failed: 'from-[#E11D48]',
};
const TO: Record<Kind, string> = {
  added: 'to-[#F59E0B]',
  accepted: 'to-[#6D3DF5]',
  delivered: 'to-[#10B981]',
  failed: 'to-[#E11D48]',
};
const RESULT = 'ml-auto shrink-0 rounded-full border px-2 text-[11px] leading-5 font-semibold';

function Step({
  step,
  next,
  errorCode,
}: {
  step: TimelineStep;
  next: TimelineStep | undefined;
  /** Shown on the step that it is about. */
  errorCode: string | null;
}) {
  const { icon: Icon, look } = NODES[step.kind];
  return (
    <li className="relative flex gap-3 pb-5 last:pb-0">
      {next && (
        <span
          aria-hidden="true"
          data-line={next.done ? `${step.kind}-${next.kind}` : 'waiting'}
          className={cn(
            'absolute top-7 bottom-0 left-[10.5px]',
            next.done
              ? cn('w-[3px] rounded-full bg-linear-to-b', FROM[step.kind], TO[next.kind])
              : 'border-l-[3px] border-dashed border-slate-300',
          )}
        />
      )}
      <span
        aria-hidden="true"
        className={cn(
          'relative inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
          step.done
            ? cn('text-white ring-4', look)
            : 'border-2 border-dashed border-slate-400 bg-white',
        )}
      >
        {step.done && <Icon className="h-3.5 w-3.5" strokeWidth={2.5} />}
      </span>
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'text-[13px] leading-5 font-medium',
            step.done ? 'text-console-ink' : 'text-console-muted',
          )}
        >
          {step.label}
        </p>
        <p className="text-xs leading-4 text-console-muted tabular-nums">{step.detail}</p>
        {errorCode && (
          <p className="mt-1 text-xs leading-4 text-rose-800">
            {step.kind !== 'failed' && 'Last attempt: '}
            {errorText(errorCode)}{' '}
            <code className="text-[11px] wrap-anywhere text-console-muted">{errorCode}</code>
          </p>
        )}
      </div>
      {step.done && step.kind === 'delivered' && (
        <span
          className={cn(
            RESULT,
            'inline-flex h-[22px] items-center gap-1 border-emerald-200 bg-emerald-100 text-emerald-800',
          )}
        >
          Confirmed
          <Check aria-hidden="true" className="h-3 w-3" />
        </span>
      )}
      {step.kind === 'failed' && (
        <span className={cn(RESULT, 'h-[22px] border-rose-200 bg-rose-100 text-rose-800')}>
          Failed
        </span>
      )}
    </li>
  );
}

/** Read-only. It shows only what the list already holds. */
export function EmailInspector({ item, now }: { item: EmailStatusItem; now: number }) {
  const { recipient } = item;
  const steps = timeline(item, now);
  const code = isSimulated(item) ? null : item.error_code;
  // An error belongs to the failure, or to the attempt that comes before the next one.
  const about = steps.findIndex((step) => step.kind === 'failed' || !step.done);
  return (
    <div className="space-y-4 pt-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <StatePill state={EMAIL[item.status]} srPrefix="Status: " />
        <span className={cn(CATEGORY_PILL, 'py-0.5 text-xs')}>
          {EMAIL_CATEGORIES[item.category]}
        </span>
      </div>

      <section
        aria-label="Recipient"
        className="flex items-start gap-3 rounded-xl border border-console-line bg-console-canvas px-3 py-3"
      >
        <RecipientAvatar recipient={recipient} large />
        <div className="min-w-0 flex-1 text-sm leading-5">
          <Person name={recipient.full_name} email={recipient.email} />
          <span className="mt-1 inline-block rounded-full border border-console-line bg-surface px-2 text-[11px] leading-5 font-medium text-console-ink">
            {recipient.role ? ROLES[recipient.role] : 'No account'}
          </span>
        </div>
      </section>

      <ol aria-label="Delivery timeline" className="list-none p-0 pl-1!">
        {steps.map((step, i) => (
          <Step
            key={step.kind}
            step={step}
            next={steps[i + 1]}
            errorCode={i === about ? code : null}
          />
        ))}
      </ol>

      <dl className="grid grid-cols-2 gap-2">
        {[
          ['Attempts', `${item.attempts} of ${item.max_attempts}`],
          ['Category', EMAIL_CATEGORIES[item.category]],
        ].map(([label, value]) => (
          <div
            key={label}
            className="rounded-[10px] border border-console-line bg-console-canvas px-3 py-2"
          >
            <dt className="text-[11px] leading-4 text-console-muted">{label}</dt>
            <dd className="text-[13px] leading-5 font-medium text-console-ink tabular-nums">
              {value}
            </dd>
          </div>
        ))}
      </dl>

      <p className="flex max-w-none! items-center gap-2 rounded-[10px] bg-slate-100 px-3 py-2 text-xs leading-4 text-slate-700">
        <Lock aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        Bodies, links, and raw provider errors stay excluded.
      </p>
      {/* The outbox writes no audit entries, so this must not promise any. */}
      <p className="flex max-w-none! flex-wrap items-center justify-between gap-x-3 border-t border-console-line pt-3 text-[11px] leading-4 text-console-muted">
        Admin actions are audit-logged, email deliveries are not.
        <Link to="/admin/audit" className="font-medium text-console-accent-strong">
          Audit Log
        </Link>
      </p>
    </div>
  );
}
