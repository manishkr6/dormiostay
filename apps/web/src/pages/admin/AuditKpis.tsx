import { Activity, KeyRound, Mail, ShieldCheck, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { AuditSummary } from '../../lib/admin-overview-api';
import { outboxHealth, outboxHue, type ConsoleTone } from '../../lib/admin-console';
import type { Hue } from '../../lib/console-colors';
import { bucketTotal } from '../../lib/audit-range';
import { share } from '../../lib/chart';
import type { EmailDeliverySummary } from '../../lib/email-status-api';
import { cn } from '../../lib/utils';
import { TONE_PILLS } from '../../layouts/admin/nav';
import { BentoCard, IconTile } from './console-parts';
import { Sparkline } from './Sparkline';

const count = (value: number) => value.toLocaleString('en-IN');

function Card({
  hue,
  icon,
  lifted = false,
  label,
  pill,
  tone,
  value,
  note,
  children,
}: {
  hue: Hue;
  icon: LucideIcon;
  lifted?: boolean;
  label: string;
  pill?: string | undefined;
  tone: ConsoleTone | 'brand';
  value: string;
  note: string;
  children?: ReactNode;
}) {
  return (
    <BentoCard hue={hue} lifted={lifted}>
      <div className="flex items-center gap-2">
        <IconTile hue={hue} icon={icon} />
        <h2 className="min-w-0 flex-1 font-sans text-[13px]! leading-4! font-semibold text-console-ink">
          {label}
        </h2>
        {pill && (
          <span
            className={cn(
              'shrink-0 rounded-full px-2 text-[11px] leading-5 font-semibold whitespace-nowrap tabular-nums',
              tone === 'brand' ? 'bg-violet-100 text-violet-900' : TONE_PILLS[tone],
            )}
          >
            {pill}
          </span>
        )}
      </div>
      <div className="mt-2 flex items-end justify-between gap-3">
        <p className="m-0 text-[28px] leading-9 font-bold tracking-tight whitespace-nowrap text-console-ink tabular-nums">
          {value}
        </p>
        {children}
      </div>
      <p className="m-0 mt-1 text-xs leading-4 text-console-muted">{note}</p>
    </BentoCard>
  );
}

function change(total: number, previous: number): string {
  if (previous === 0) return 'No prior';
  const percent = Math.round(((total - previous) / previous) * 100);
  return `${percent > 0 ? '+' : percent < 0 ? '−' : ''}${count(Math.abs(percent))}%`;
}

export function AuditKpis({
  summary,
  email,
  period,
  stale,
}: {
  summary: AuditSummary | undefined;
  email: EmailDeliverySummary | null | undefined;
  period: string;
  /** The numbers still belong to the period chosen before. */
  stale: boolean;
}) {
  const health = outboxHealth(email);
  const waiting = email ? email.counts.queued + email.counts.sending : 0;
  const none = { value: '—', note: 'Not available' };
  return (
    <ul
      aria-label="Audit summary"
      aria-busy={stale}
      className={cn(
        'm-0 grid list-none grid-cols-1 gap-3 p-0 transition-opacity min-[480px]:grid-cols-2 sm:gap-4 min-[1200px]:grid-cols-4',
        stale && 'opacity-60',
      )}
    >
      {summary ? (
        <>
          <Card
            hue="violet"
            icon={Activity}
            label={`Events (${period})`}
            pill={change(summary.total, summary.previous_total)}
            tone={summary.previous_total === 0 ? 'off' : 'brand'}
            value={count(summary.total)}
            note={`${summary.previous_total === 0 ? 'None' : count(summary.previous_total)} in the period before`}
          >
            <Sparkline values={summary.buckets.map(bucketTotal)} color="var(--chart-security)" />
          </Card>
          <Card
            hue="blue"
            icon={ShieldCheck}
            label="Security & MFA"
            pill={summary.total > 0 ? share(summary.categories.security, summary.total) : undefined}
            tone="brand"
            value={count(summary.categories.security)}
            note="Admin sign-in and document access"
          >
            <Sparkline
              kind="bars"
              values={summary.buckets.map((bucket) => bucket.security)}
              color="var(--chart-owner)"
            />
          </Card>
          <Card
            hue={summary.recovery_used > 0 ? 'amber' : 'slate'}
            icon={KeyRound}
            lifted={summary.recovery_used > 0}
            label="Recovery Used"
            pill={summary.recovery_used > 0 ? 'Review' : 'None'}
            tone={summary.recovery_used > 0 ? 'warn' : 'off'}
            value={count(summary.recovery_used)}
            note="Sign-ins with a recovery code"
          >
            <Sparkline
              kind="dots"
              values={summary.buckets.map((bucket) => bucket.recovery_used)}
              color={summary.recovery_used > 0 ? 'var(--console-warn)' : 'var(--console-muted)'}
            />
          </Card>
        </>
      ) : (
        (
          [
            [`Events (${period})`, Activity],
            ['Security & MFA', ShieldCheck],
            ['Recovery Used', KeyRound],
          ] as const
        ).map(([label, icon]) => (
          <Card key={label} hue="slate" icon={icon} label={label} tone="off" {...none} />
        ))
      )}
      {email ? (
        <Card
          hue={outboxHue(email)}
          icon={Mail}
          lifted={email.counts.failed > 0}
          label="Email Outbox"
          pill={health.label}
          tone={health.tone}
          value={`${count(email.counts.failed)} failed`}
          note={`${count(waiting)} waiting · sends (24h)`}
        >
          <Sparkline values={email.hourly_sends} color="var(--console-ok)" />
        </Card>
      ) : (
        <Card hue="slate" icon={Mail} label="Email Outbox" tone="off" {...none} />
      )}
    </ul>
  );
}
