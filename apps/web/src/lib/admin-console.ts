import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { getAdminOverview, type AdminEnvironment } from './admin-overview-api';
import { ApiError } from './api-client';
import type { Hue } from './console-colors';
import { useOptionalAuth } from './auth-store';
import { getEmailSummary, type EmailDeliverySummary } from './email-status-api';

export const ENVIRONMENTS: Record<AdminEnvironment, { label: string; tone: ConsoleTone }> = {
  development: { label: 'Local', tone: 'off' },
  staging: { label: 'Staging', tone: 'warn' },
  production: { label: 'Live', tone: 'ok' },
};

export type ConsoleTone = 'ok' | 'info' | 'warn' | 'error' | 'off';
export interface OutboxHealth {
  tone: ConsoleTone;
  label: string;
  detail: string;
}

/**
 * What the outbox itself shows. The API does not report whether the worker runs, or how often, so
 * this never says so: on staging the worker stops whenever the free service goes to sleep.
 */
export function outboxHealth(summary: EmailDeliverySummary | null | undefined): OutboxHealth {
  if (!summary)
    return { tone: 'off', label: 'Unknown', detail: 'The email status could not be read.' };
  const { counts, failed_24h: failed, stale_queued: stale } = summary;
  const waiting = counts.queued + counts.sending;
  if (failed > 0)
    return {
      tone: 'error',
      label: `${failed} failed`,
      detail: `${failed} failed in the last 24 hours.`,
    };
  if (stale > 0)
    return { tone: 'warn', label: `${stale} delayed`, detail: 'Waiting for more than 30 minutes.' };
  if (waiting > 0)
    return { tone: 'info', label: `${waiting} queued`, detail: 'Waiting to be sent.' };
  return {
    tone: 'ok',
    label: 'Healthy',
    detail: 'Nothing is waiting, and nothing failed in the last 24 hours.',
  };
}

/** Failed emails outrank everything else, however old they are. */
export function outboxHue(summary: EmailDeliverySummary | null | undefined): Hue {
  if (!summary) return 'slate';
  if (summary.counts.failed > 0) return 'rose';
  return summary.stale_queued > 0 ? 'amber' : 'emerald';
}

/** Asks for the session again when the server refuses an Admin request. */
export function useSessionCheck(error: Error | null) {
  const refreshSession = useOptionalAuth()?.refreshSession;
  useEffect(() => {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403))
      void refreshSession?.();
  }, [error, refreshSession]);
}

/** The dashboard uses the same key, so both always show the same counts. */
export function useAdminOverview() {
  const adminId = useOptionalAuth()?.user?.id;
  const overview = useQuery({
    queryKey: ['admin', adminId, 'overview'],
    queryFn: ({ signal }) => getAdminOverview(signal),
    enabled: Boolean(adminId),
  });
  useSessionCheck(overview.error);
  return overview;
}

export function useEmailSummary() {
  const adminId = useOptionalAuth()?.user?.id;
  const summary = useQuery({
    queryKey: ['admin', adminId, 'email-summary'],
    queryFn: ({ signal }) => getEmailSummary(signal),
    enabled: Boolean(adminId),
  });
  useSessionCheck(summary.error);
  return summary;
}
