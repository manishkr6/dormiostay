import type { EmailStatus, EmailStatusItem } from './email-status-api';

const formatter = (timeZone: string, options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-IN', { timeZone, ...options });
  return (iso: string) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? 'Unknown time' : format.format(date);
  };
};
/** `27 Dec, 8:14 pm` */
export const istTime = formatter('Asia/Kolkata', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});
export const istClock = formatter('Asia/Kolkata', { timeStyle: 'short' });
export const utcTime = formatter('UTC', { dateStyle: 'medium', timeStyle: 'short' });

/** `now`, `34m`, `5h` or `3d`. */
export function age(iso: string, now: number): string {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (Number.isNaN(minutes)) return '–';
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / (24 * 60))}d`;
}

export function initials(name: string): string {
  const words = name.includes('@') ? [name] : name.trim().split(/\s+/);
  const ends = words.length > 1 ? [words[0], words.at(-1)] : words;
  return ends
    .map((word) => Array.from(word ?? '')[0] ?? '')
    .join('')
    .toUpperCase();
}

/** The same address always gets the same tint. */
export function tintOf(email: string, tints: number): number {
  let hash = 0;
  for (const char of email.toLowerCase()) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % tints;
}

export const STATUS_LABELS: Record<EmailStatus, string> = {
  queued: 'Queued',
  sending: 'Sending',
  accepted_by_provider: 'Accepted',
  delivered: 'Delivered',
  failed: 'Failed',
};

/** Without an email key or sender, the worker only marks a row as accepted. */
export const isSimulated = (item: EmailStatusItem) => item.error_code === 'SIMULATED_NOT_SENT';

export interface TimelineStep {
  label: string;
  detail: string;
  state: 'done' | 'current' | 'failed' | 'pending';
}

const timeOf = (iso: string | null) => (iso ? `${istTime(iso)} IST` : 'Time not recorded');

/** Only what the row records. A step without a stored time never gets an invented one. */
export function timeline(item: EmailStatusItem, now: number): TimelineStep[] {
  const { status, attempts, max_attempts: max } = item;
  const steps: TimelineStep[] = [
    { label: 'Added to the outbox', detail: timeOf(item.created_at), state: 'done' },
  ];
  if (status === 'queued') {
    const later = new Date(item.send_after).getTime() > now;
    steps.push({
      label: attempts > 0 ? 'Waiting to retry' : 'Waiting for the email worker',
      detail: later
        ? `Next attempt after ${istTime(item.send_after)} IST`
        : attempts > 0
          ? `${attempts} of ${max} attempts used`
          : 'No attempt yet',
      state: 'current',
    });
  }
  if (status === 'sending')
    steps.push({ label: 'Sending', detail: 'Claimed by the email worker', state: 'current' });

  const accepted = status === 'accepted_by_provider' || status === 'delivered';
  if (isSimulated(item))
    steps.push({
      label: 'Simulated',
      detail: `${timeOf(item.sent_at)} · no real email was sent`,
      state: 'done',
    });
  else if (accepted || item.sent_at)
    steps.push({ label: 'Accepted by provider', detail: timeOf(item.sent_at), state: 'done' });
  else if (status !== 'failed')
    steps.push({ label: 'Accepted by provider', detail: 'Not yet', state: 'pending' });

  if (status === 'failed')
    steps.push({ label: 'Failed', detail: timeOf(item.failed_at), state: 'failed' });
  else if (status === 'delivered')
    steps.push({ label: 'Delivered', detail: timeOf(item.delivered_at), state: 'done' });
  else if (!isSimulated(item))
    steps.push({ label: 'Delivered', detail: 'Not confirmed yet', state: 'pending' });
  return steps;
}
