import { Clock, MailCheck, Send, ShieldAlert, ShieldCheck } from 'lucide-react';
import { HUES } from '../../lib/console-colors';
import { EMAIL_STATUSES, type EmailDeliverySummary } from '../../lib/email-status-api';
import { istClock } from '../../lib/email-status-format';
import { EMAIL, type StatusTab } from './email-status-styles';
import { bars, columns, flat, ring, stackedBar } from './kpi-graphs';
import { KpiCard, KpiGrid } from './KpiCard';

const HOUR = 3_600_000;
const number = (value: number) => value.toLocaleString('en-IN');

/** The API counts the hours back from the moment that it answered, not from the full hour. */
function hourly(sends: number[], generatedAt: string) {
  const end = new Date(generatedAt).getTime();
  const whole = sends.reduce((sum, count) => sum + count, 0);
  const clock = (time: number) => istClock(new Date(time).toISOString());
  return bars(
    sends.map((count, i) => {
      const until = end - (sends.length - 1 - i) * HOUR;
      return {
        label: `Accepted ${clock(until - HOUR)} – ${clock(until)}`,
        count,
        whole,
        dot: 'bg-violet-500',
      };
    }),
    sends.length - 1,
  );
}

/** The cards cover the whole outbox, whatever the list is filtered by. */
export function EmailKpis({
  summary,
  generatedAt,
  busy,
  status,
  onSelect,
}: {
  summary: EmailDeliverySummary | undefined;
  generatedAt: string;
  busy: boolean;
  /** Undefined while the list has another filter too. */
  status: StatusTab | undefined;
  onSelect: (status: StatusTab) => void;
}) {
  const counts = summary?.counts;
  const total = counts ? EMAIL_STATUSES.reduce((sum, key) => sum + counts[key], 0) : 0;
  const stale = summary?.stale_queued ?? 0;
  const failed = summary?.failed_24h ?? 0;
  const failedEver = counts?.failed ?? 0;
  const card = (target: StatusTab) => ({
    pressed: status === target,
    onSelect: () => onSelect(target),
  });
  return (
    <KpiGrid label="Email summary" busy={busy}>
      <KpiCard
        {...card('queued')}
        hue="blue"
        icon={Clock}
        label="Queued"
        value={counts?.queued}
        action="Show queued emails"
        pill={stale > 0 ? `${number(stale)} delayed` : undefined}
        note={`${number(counts?.queued ?? 0)} queued · ${number(counts?.sending ?? 0)} sending · ${number(total)} total`}
        graph={
          counts &&
          stackedBar(
            EMAIL_STATUSES.map((key) => ({
              label: EMAIL[key].label,
              count: counts[key],
              whole: total,
              dot: HUES[EMAIL[key].hue].dot,
            })),
            'No emails',
          )
        }
      />
      <KpiCard
        {...card('accepted_by_provider')}
        hue="violet"
        icon={Send}
        label="Accepted"
        value={counts?.accepted_by_provider}
        action="Show accepted emails"
        lifted={(counts?.accepted_by_provider ?? 0) > 0}
        note="Handed off to provider"
        graph={summary && hourly(summary.hourly_sends, generatedAt)}
      />
      <KpiCard
        {...card('delivered')}
        hue="emerald"
        icon={MailCheck}
        label="Delivered (24h)"
        value={summary?.delivered_24h}
        action="Show delivered emails"
        // The ring covers every email, because the API does not say how many of one day arrived.
        note={`${number(counts?.delivered ?? 0)} of ${number(total)} confirmed overall`}
        graph={
          counts &&
          ring([
            {
              label: 'Delivered overall',
              count: counts.delivered,
              whole: total,
              dot: 'bg-emerald-600',
            },
            {
              label: 'Not confirmed',
              count: total - counts.delivered,
              whole: total,
              dot: 'bg-[#a7d8c5]',
            },
          ])
        }
      />
      <KpiCard
        {...card('failed')}
        hue={failed > 0 ? 'rose' : 'emerald'}
        icon={failed > 0 ? ShieldAlert : ShieldCheck}
        label="Failed (24h)"
        value={summary?.failed_24h}
        action="Show failed emails"
        lifted={failed > 0}
        // The bar at the top of the console is not healthy while emails wait for too long.
        pill={failed > 0 ? 'Needs attention' : summary && stale === 0 ? 'Healthy' : undefined}
        note={`${number(failedEver)} failed overall`}
        graph={
          summary &&
          (failedEver > 0
            ? columns([
                {
                  label: 'Failed earlier',
                  count: failedEver - failed,
                  whole: failedEver,
                  dot: 'bg-rose-300',
                },
                {
                  label: 'Failed in the last 24 hours',
                  count: failed,
                  whole: failedEver,
                  dot: 'bg-rose-500',
                },
              ])
            : flat({ label: 'Failed', count: 0, whole: total, dot: 'bg-emerald-500' }))
        }
      />
    </KpiGrid>
  );
}
