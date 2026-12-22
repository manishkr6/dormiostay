import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { onlineManager } from '@tanstack/react-query';
import { useScreenFocus } from '../../hooks/use-screen-focus';
import {
  describeListFailure,
  formatReportTime,
  listOwnReportsApi,
  REPORT_REASON_LABELS,
  reportAccessDenial,
  REPORT_STATUS_LABELS,
  REPORTS_MAX_OFFSET,
  REPORTS_OFFLINE,
  REPORTS_PAGE_SIZE,
  REPORTS_SESSION_CHECK,
  type OwnReport,
  type ReporterRole,
  type ReportStatus,
} from '../../lib/reports-api';
import { canonicalId } from '../../lib/response-validation';
import { useAuth } from '../../providers/auth-context';
import { tokens as t } from '../../theme';
import { Screen } from '../screen';
import { Badge, Body, Button, Card, EmptyState, ErrorState, Skeleton, type Tone } from '../ui';

const STATUS_TONES: Record<ReportStatus, Tone> = {
  pending: 'info',
  under_investigation: 'info',
  action_required: 'warning',
  resolved: 'success',
  dismissed: 'info',
};

/** `refresh` replaces the list with its first page; `more` adds the page after the last one read. */
type Read = 'refresh' | 'more';

interface ReportsState {
  scopeKey: string;
  items: OwnReport[];
  total: number;
  /** Rows read so far, including repeats: where the next page starts. Null before a first read. */
  nextOffset: number | null;
  reading: Read | null;
  failure: { read: Read; message: string } | null;
}

const emptyState = (scopeKey: string): ReportsState => ({
  scopeKey,
  items: [],
  total: 0,
  nextOffset: null,
  reading: null,
  failure: null,
});

function useOwnReports(role: ReporterRole) {
  const { user, status, sessionGeneration, credentialForUser } = useAuth();
  const userId = user?.role === role ? user.id : null;
  const ready = userId !== null && status === 'authenticated';
  const scopeKey = userId ? `${userId}:${role}:${sessionGeneration}` : 'none';

  const [stored, setStored] = useState(() => emptyState(scopeKey));
  // Never expose another account's state, not even for one render.
  const state = stored.scopeKey === scopeKey ? stored : emptyState(scopeKey);
  // The one request whose answer still counts. A newer read, a scope change or unmount replaces it.
  const current = useRef<AbortController | null>(null);

  const load = useCallback(
    async (read: Read, offset: number) => {
      if (!ready || userId === null) return;
      current.current?.abort();
      const controller = new AbortController();
      current.current = controller;
      const apply = (update: (previous: ReportsState) => ReportsState) => {
        if (current.current !== controller) return;
        setStored((previous) =>
          update(previous.scopeKey === scopeKey ? previous : emptyState(scopeKey)),
        );
      };
      const fail = (message: string) =>
        apply((previous) => ({ ...previous, reading: null, failure: { read, message } }));

      if (!onlineManager.isOnline()) return fail(REPORTS_OFFLINE);
      let bearer: string;
      try {
        bearer = credentialForUser(userId);
      } catch {
        return fail(REPORTS_SESSION_CHECK);
      }
      apply((previous) => ({ ...previous, reading: read, failure: null }));
      try {
        const page = await listOwnReportsApi(
          bearer,
          { limit: REPORTS_PAGE_SIZE, offset },
          controller.signal,
        );
        apply((previous) => {
          // A report filed since the last page moves older ones down, so a page can repeat them.
          const fresh = new Map(page.items.map((report) => [canonicalId(report.id), report]));
          const kept = read === 'more' ? previous.items : [];
          const known = new Set(kept.map((report) => canonicalId(report.id)));
          return {
            scopeKey,
            items: [
              ...kept.map((report) => fresh.get(canonicalId(report.id)) ?? report),
              ...page.items.filter((report) => !known.has(canonicalId(report.id))),
            ],
            total: page.total,
            nextOffset: offset + page.items.length,
            reading: null,
            failure: null,
          };
        });
      } catch (error) {
        const denial = reportAccessDenial(error);
        if (denial)
          apply(() => ({
            ...emptyState(scopeKey),
            failure: { read: 'refresh', message: denial },
          }));
        else fail(describeListFailure(error));
      }
    },
    [credentialForUser, ready, scopeKey, userId],
  );

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void load('refresh', 0);
    });
    return () => {
      cancelled = true;
      current.current?.abort();
      current.current = null;
    };
  }, [load, ready]);

  const refresh = useCallback(() => load('refresh', 0), [load]);
  const { nextOffset, reading, total } = state;
  const hasMore = nextOffset !== null && nextOffset < total && nextOffset <= REPORTS_MAX_OFFSET;
  const loadMore = () => {
    if (hasMore && reading === null) void load('more', nextOffset);
  };
  return { state, hasMore, refresh, loadMore };
}

/** The caller's own reports and their status (T-32M), shared by Tenants and Owners. */
export function OwnReports({ role }: { role: ReporterRole }) {
  const { state, hasMore, refresh, loadMore } = useOwnReports(role);
  const { items, failure, reading } = state;
  const loaded = state.nextOffset !== null;
  const [pulled, setPulled] = useState(false);

  // The first focus arrives while the first read is already running.
  useScreenFocus(() => {
    if (reading !== 'refresh') void refresh();
  });

  const refreshFailure = failure?.read === 'refresh' ? failure.message : null;
  return (
    <Screen
      title="My reports"
      subtitle="We review every report. For privacy, we don’t share what action was taken."
      safeBottom={false}
      refreshing={pulled && reading === 'refresh'}
      onRefresh={() => {
        setPulled(true);
        void refresh().finally(() => setPulled(false));
      }}
    >
      {!loaded ? (
        refreshFailure && reading === null ? (
          <ErrorState message={refreshFailure} onRetry={() => void refresh()} />
        ) : (
          <Skeleton />
        )
      ) : (
        <>
          {refreshFailure ? (
            <>
              <Badge label={`${refreshFailure} Showing the last loaded reports.`} tone="warning" />
              <Button label="Try again" variant="secondary" onPress={() => void refresh()} />
            </>
          ) : null}
          {items.length === 0 ? (
            <EmptyState
              title="No reports yet"
              message="You can report a listing from its page, or a person from one of your visits."
            />
          ) : (
            items.map((report) => (
              <Card key={report.id}>
                <Text accessibilityRole="header" style={styles.target}>
                  {report.target_label}
                </Text>
                <Badge
                  label={REPORT_STATUS_LABELS[report.status]}
                  tone={STATUS_TONES[report.status]}
                />
                <Body>{REPORT_REASON_LABELS[report.reason]}</Body>
                <Body muted>
                  Sent {formatReportTime(report.created_at)} · Updated{' '}
                  {formatReportTime(report.updated_at)}
                </Body>
              </Card>
            ))
          )}
          {failure?.read === 'more' ? <Badge label={failure.message} tone="warning" /> : null}
          {hasMore ? (
            <Button
              label={reading === 'more' ? 'Loading more…' : 'Load more'}
              variant="secondary"
              loading={reading === 'more'}
              disabled={reading !== null}
              onPress={loadMore}
            />
          ) : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  target: { fontFamily: t.fonts.bold, fontSize: 18, lineHeight: 26, color: t.colors.indigo },
});
