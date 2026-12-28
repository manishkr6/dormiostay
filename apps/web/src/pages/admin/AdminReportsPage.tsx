import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { PageHead } from '../../components/seo/PageHead';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Drawer } from '../../components/ui/drawer';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { Modal } from '../../components/ui/modal';
import { Select } from '../../components/ui/select';
import { Skeleton } from '../../components/ui/skeleton';
import { Textarea } from '../../components/ui/textarea';
import { moderateAdminProperty } from '../../lib/admin-properties-api';
import { ApiError } from '../../lib/api-client';
import { useOptionalAuth } from '../../lib/auth-store';
import { useStatusFilter } from '../../hooks/use-status-filter';
import {
  decideAdminReport,
  formatReportTime,
  getAdminReport,
  isOpenReport,
  listAdminReports,
  REPORT_REASON_LABELS,
  REPORT_STATUS_TONES,
  updateAdminUserStatus,
  type AdminReportDetail,
  type AdminReportSummary,
  type ModerationHistoryItem,
  type ReportStatus,
  type ReportTargetType,
} from '../../lib/reports-api';

const PAGE_SIZE = 20;
const NOTE_MIN = 5;
const STATUS_NAMES: Record<ReportStatus, string> = {
  pending: 'Pending',
  under_investigation: 'Under investigation',
  action_required: 'Action required',
  resolved: 'Resolved',
  dismissed: 'Dismissed',
};
type ReportStatusFilter = ReportStatus | 'open' | 'all';
const STATUS_FILTERS: readonly ReportStatusFilter[] = [
  'all',
  'open',
  ...(Object.keys(STATUS_NAMES) as ReportStatus[]),
];
const HISTORY_LABELS: Record<ModerationHistoryItem['action'], string> = {
  investigate: 'Started investigation',
  require_action: 'Marked action required',
  resolve: 'Resolved',
  dismiss: 'Dismissed',
  hide_listing: 'Hid the listing',
  suspend_user: 'Suspended the account',
  restore_listing: 'Restored the listing to changes requested',
  reactivate_user: 'Reactivated the account',
};

type Action =
  | 'investigate'
  | 'require_action'
  | 'resolve'
  | 'dismiss'
  | 'hide_listing'
  | 'suspend_user'
  | 'suspend_only'
  | 'reactivate_user'
  | 'restore_listing';
// Delivery copy follows the API: listing notices in the app never contain the reason, account
// notices do, and the email is queued separately and may not be delivered.
const ACTIONS: Record<Action, { label: string; effect: string; sendsReason: boolean }> = {
  investigate: {
    label: 'Start investigation',
    effect: 'The report moves to “under investigation”.',
    sendsReason: false,
  },
  require_action: {
    label: 'Mark action required',
    effect: 'The report moves to “action required”.',
    sendsReason: false,
  },
  resolve: {
    label: 'Resolve',
    effect: 'The report is closed and the reporter is notified. No sanction is applied.',
    sendsReason: false,
  },
  dismiss: {
    label: 'Dismiss',
    effect: 'The report is closed and the reporter is notified.',
    sendsReason: false,
  },
  hide_listing: {
    label: 'Hide listing and resolve',
    effect:
      'The listing is hidden from search and this report is resolved. The owner gets a general in-app notice and sees the reason on their listing.',
    sendsReason: true,
  },
  suspend_user: {
    label: 'Suspend account and resolve',
    effect:
      'The user is signed out everywhere and this report is resolved. Their in-app notice includes the reason, but they can read it only after reactivation.',
    sendsReason: true,
  },
  suspend_only: {
    label: 'Suspend account',
    effect:
      'The user is signed out everywhere. Their in-app notice includes the reason, but they can read it only after reactivation. This report does not change.',
    sendsReason: true,
  },
  reactivate_user: {
    label: 'Reactivate account',
    effect:
      'The user can sign in again. Their in-app notice includes the reason. This report does not change.',
    sendsReason: true,
  },
  restore_listing: {
    label: 'Restore to changes requested',
    effect:
      'The owner can edit and resubmit the listing, which stays hidden until it is approved again. They get a general in-app notice and see the reason on their listing.',
    sendsReason: true,
  },
};

function availableActions(report: AdminReportDetail): Action[] {
  const open = isOpenReport(report.status);
  const actions: Action[] = [];
  if (report.status === 'pending') actions.push('investigate');
  if (report.status === 'pending' || report.status === 'under_investigation')
    actions.push('require_action');
  if (open) actions.push('resolve', 'dismiss');
  if (open && report.listing?.status === 'approved') actions.push('hide_listing');
  if (report.listing?.status === 'suspended') actions.push('restore_listing');
  if (report.user?.account_status === 'active')
    actions.push(open ? 'suspend_user' : 'suspend_only');
  if (report.user?.account_status === 'suspended') actions.push('reactivate_user');
  return actions;
}

async function applyAction(
  report: AdminReportDetail,
  action: Action,
  note: string,
  reason: string,
): Promise<void> {
  if (action === 'restore_listing') {
    await moderateAdminProperty(report.listing!.property_id, {
      action: 'restore',
      notes: reason,
      internal_note: note,
      expected_review_version: report.listing!.review_version,
    });
  } else if (action === 'reactivate_user' || action === 'suspend_only') {
    await updateAdminUserStatus(report.user!.user_id, {
      action: action === 'suspend_only' ? 'suspend' : 'reactivate',
      internal_note: note,
      user_facing_reason: reason,
    });
  } else {
    await decideAdminReport(report.id, {
      action,
      expected_version: report.review_version,
      internal_note: note,
      ...(ACTIONS[action].sendsReason ? { user_facing_reason: reason } : {}),
      ...(action === 'hide_listing'
        ? { expected_listing_version: report.listing!.review_version }
        : {}),
    });
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}

export function AdminReportsPage() {
  const adminId = useOptionalAuth()?.user?.id;
  return <ReportQueue key={adminId} adminId={adminId} />;
}

function ReportQueue({ adminId }: { adminId: string | undefined }) {
  const { status, setStatus, page, setPage } = useStatusFilter(STATUS_FILTERS, 'pending');
  const [targetType, setTargetType] = useState<ReportTargetType | ''>('');
  const [selected, setSelected] = useState<AdminReportSummary | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  const queue = useQuery({
    queryKey: ['admin', adminId, 'reports', status, targetType, page],
    queryFn: ({ signal }) =>
      listAdminReports(
        {
          status: status === 'all' ? '' : status,
          target_type: targetType,
          page,
          page_size: PAGE_SIZE,
        },
        signal,
      ),
    enabled: Boolean(adminId),
  });
  const pages = Math.max(1, Math.ceil((queue.data?.total ?? 0) / PAGE_SIZE));
  const filtered = status !== 'all' || targetType !== '';

  return (
    <div className="mx-auto max-w-[1200px] space-y-6 py-6">
      <PageHead title="Reports | DormioStay Admin" description="Review reports and moderate." />
      <div>
        <h1 className="font-heading text-2xl font-bold text-primary-900 sm:text-3xl">Reports</h1>
        <p className="mt-1 text-sm text-muted">
          Oldest first. A report never hides a listing or suspends anyone by itself.
        </p>
      </div>

      <div className="grid gap-3 sm:max-w-xl sm:grid-cols-2">
        <Select
          label="Status"
          value={status}
          onChange={(event) => setStatus(event.target.value as ReportStatusFilter)}
        >
          <option value="all">All statuses</option>
          <option value="open">All open</option>
          {Object.entries(STATUS_NAMES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <Select
          label="Target"
          value={targetType}
          onChange={(event) => {
            setTargetType(event.target.value as ReportTargetType | '');
            setPage(1);
          }}
        >
          <option value="">All targets</option>
          <option value="listing">Listings</option>
          <option value="user">Users</option>
        </Select>
      </div>

      {queue.isError ? (
        <ErrorState
          title="Could not load reports"
          description={messageOf(queue.error)}
          onRetry={() => void queue.refetch()}
        />
      ) : !queue.data ? (
        <Skeleton label="Loading reports" className="h-40 w-full rounded-xl" />
      ) : queue.data.items.length === 0 ? (
        <EmptyState
          title="No reports here"
          description={filtered ? 'No reports match these filters.' : 'No one has sent a report.'}
          action={
            filtered ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setStatus('all');
                  setTargetType('');
                }}
              >
                Show all reports
              </Button>
            ) : null
          }
        />
      ) : (
        <ul className="space-y-3">
          {queue.data.items.map((item) => (
            <li key={item.id}>
              <Card className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="min-w-0 font-heading text-base font-semibold break-words text-primary-900">
                      {item.target_label}
                    </h2>
                    <Badge tone="neutral">{item.target_type}</Badge>
                    <Badge tone={REPORT_STATUS_TONES[item.status]}>
                      {STATUS_NAMES[item.status]}
                    </Badge>
                  </div>
                  <p className="text-sm text-ink">{REPORT_REASON_LABELS[item.reason]}</p>
                  <p className="text-xs break-words text-muted">
                    From {item.reporter_email} ({item.reporter_role}) ·{' '}
                    {formatReportTime(item.created_at)}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  className="min-h-11 shrink-0"
                  aria-label={`Review report about ${item.target_label}`}
                  onClick={(event) => {
                    opener.current = event.currentTarget;
                    setSelected(item);
                  }}
                >
                  Review
                </Button>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between">
          <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span className="text-xs text-muted">
            Page {page} of {pages}
          </span>
          <Button variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      )}

      <Drawer
        trigger={<span hidden />}
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // A decided report can leave the filtered queue together with its button.
          const button = opener.current;
          (button?.isConnected ? button : document.getElementById('main-content'))?.focus();
        }}
        title={selected?.target_label ?? 'Report'}
        description="Report details, moderation history and actions."
      >
        {selected && <ReportPanel key={selected.id} adminId={adminId} reportId={selected.id} />}
      </Drawer>
    </div>
  );
}

function ReportPanel({ adminId, reportId }: { adminId: string | undefined; reportId: string }) {
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ['admin', adminId, 'report-detail', reportId],
    queryFn: ({ signal }) => getAdminReport(reportId, signal),
    enabled: Boolean(adminId),
  });
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  // The decision applies to the version that was on screen when it was chosen.
  const [pending, setPending] = useState<{ action: Action; report: AdminReportDetail } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const refresh = async () => {
    const [latest] = await Promise.all([
      detail.refetch(),
      queryClient.invalidateQueries({ queryKey: ['admin', adminId, 'reports'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', adminId, 'overview'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', adminId, 'properties'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', adminId, 'property-detail'] }),
    ]);
    // A failed refetch keeps the old data, so only a successful one ends the stale state.
    if (latest.isSuccess) setStale(false);
  };

  if (detail.isError && !detail.data)
    return (
      <ErrorState
        title="Could not load this report"
        description={messageOf(detail.error)}
        onRetry={() => void detail.refetch()}
      />
    );
  if (!detail.data) return <Skeleton label="Loading report" className="h-60 w-full rounded-xl" />;
  const report = detail.data;
  // After a conflict or a failed refresh, what is on screen may no longer be true.
  const outdated = stale || detail.isError;
  const actions = availableActions(report);
  const needsReason = actions.some((action) => ACTIONS[action].sendsReason);

  const choose = (action: Action) => {
    setDone(null);
    if (note.trim().length < NOTE_MIN) {
      setError(`Enter an internal note of at least ${NOTE_MIN} characters.`);
    } else if (ACTIONS[action].sendsReason && reason.trim().length < NOTE_MIN) {
      setError(`Enter a reason for the user of at least ${NOTE_MIN} characters.`);
    } else {
      setError(null);
      setPending({ action, report });
    }
  };

  const confirm = async () => {
    if (!pending || busy) return;
    setBusy(true);
    try {
      await applyAction(pending.report, pending.action, note.trim(), reason.trim());
      setNote('');
      setReason('');
      setDone(`Done: ${ACTIONS[pending.action].label.toLowerCase()}.`);
      await refresh();
    } catch (failure) {
      // Every 409 here means the report, listing or account changed since it was loaded.
      if (failure instanceof ApiError && failure.status === 409) setStale(true);
      else setError(messageOf(failure));
    } finally {
      setPending(null);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={REPORT_STATUS_TONES[report.status]}>{STATUS_NAMES[report.status]}</Badge>
        <span className="text-xs text-muted">Version {report.review_version}</span>
        {report.other_open_reports > 0 && (
          <span className="text-xs text-muted">
            {report.other_open_reports} other open report
            {report.other_open_reports === 1 ? '' : 's'} on this target
          </span>
        )}
      </div>

      {outdated && (
        <div
          role="alert"
          className="space-y-2 rounded-xl border border-amber-300 bg-warning-bg p-3 text-warning-text"
        >
          {stale && (
            <p>
              Something changed since you opened this report, so nothing was applied. Refresh and
              review the latest state. Your notes are kept.
            </p>
          )}
          {detail.isError && (
            <p>The latest state could not be loaded. Actions stay off until a refresh succeeds.</p>
          )}
          <Button variant="secondary" loading={detail.isFetching} onClick={() => void refresh()}>
            Refresh report
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-error-bg p-3 text-error-text">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="rounded-xl bg-success-bg p-3 text-success-text">
          {done}
        </p>
      )}

      <section className="space-y-1.5 rounded-xl border border-border bg-surface-muted p-3.5">
        <h3 className="font-heading font-semibold text-primary-900">Report</h3>
        <p>{REPORT_REASON_LABELS[report.reason]}</p>
        <p className="break-words whitespace-pre-wrap">{report.details}</p>
        <p className="text-xs break-words text-muted">
          From {report.reporter_email} ({report.reporter_role}) ·{' '}
          {formatReportTime(report.created_at)}
        </p>
      </section>

      <section className="space-y-1.5 rounded-xl border border-border bg-surface-muted p-3.5">
        <h3 className="font-heading font-semibold text-primary-900">Target</h3>
        {report.listing && (
          <>
            <p className="break-words">
              {report.listing.name} · {report.listing.status.replace(/_/g, ' ')}
            </p>
            <p className="break-words">
              Owner: {report.listing.owner_email} ({report.listing.owner_account_status})
            </p>
          </>
        )}
        {report.user && (
          <p className="break-words">
            {report.user.full_name ?? 'No name'} · {report.user.email} · {report.user.role} ·{' '}
            {report.user.account_status}
          </p>
        )}
        {!report.listing && !report.user && <p>This target is no longer available.</p>}
      </section>

      <section className="space-y-2">
        <h3 className="font-heading font-semibold text-primary-900">Moderation history</h3>
        {report.history.length === 0 ? (
          <p className="text-muted">No actions yet.</p>
        ) : (
          <ol aria-label="Moderation history" className="space-y-3 border-l-2 border-border pl-3">
            {report.history.map((item) => (
              <li key={item.id} className="break-words">
                <span className="font-medium">{HISTORY_LABELS[item.action]}</span>
                <span className="block text-xs text-muted">
                  {item.admin_email} · {formatReportTime(item.created_at)}
                  {item.report_id === null ? ' · outside this report' : ''}
                </span>
                {item.internal_note && (
                  <span className="block whitespace-pre-wrap">Internal: {item.internal_note}</span>
                )}
                {item.user_facing_reason && (
                  <span className="block whitespace-pre-wrap">
                    For the user: {item.user_facing_reason}
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
      </section>

      {actions.length > 0 && (
        <section className="space-y-3 rounded-xl border border-border p-3.5">
          <h3 className="font-heading font-semibold text-primary-900">Take action</h3>
          <Textarea
            label="Internal note"
            rows={3}
            maxLength={2000}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            helper="Admins only. Never sent to the reporter or the reported user."
          />
          {needsReason && (
            <Textarea
              label="Reason for the affected user"
              rows={3}
              maxLength={1000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              helper="Shown to the affected user when you hide, restore, suspend or reactivate. An email with this reason is also attempted, but delivery isn’t guaranteed. Don’t identify the reporter or mention that there was a report."
            />
          )}
          <div className="flex flex-wrap gap-2">
            {actions.map((action) => (
              <Button
                key={action}
                variant="secondary"
                className="min-h-11"
                disabled={busy || outdated}
                onClick={() => choose(action)}
              >
                {ACTIONS[action].label}
              </Button>
            ))}
          </div>
        </section>
      )}

      <Modal
        trigger={<span hidden />}
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setPending(null);
        }}
        title={pending ? `${ACTIONS[pending.action].label}?` : ''}
        description={pending?.report.target_label ?? ''}
        footer={
          <>
            <Button variant="ghost" disabled={busy} onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button loading={busy} onClick={() => void confirm()}>
              Confirm
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-ink">
          <p>{pending && ACTIONS[pending.action].effect}</p>
          {pending && ACTIONS[pending.action].sendsReason && (
            <p>An email with the reason is attempted separately and may not be delivered.</p>
          )}
          {pending && ACTIONS[pending.action].sendsReason && (
            <div className="rounded-xl border border-amber-300 bg-warning-bg p-3 text-warning-text">
              <p className="font-semibold">
                The affected user can see this text. Check that it doesn’t reveal who reported them:
              </p>
              <p className="mt-1 break-words whitespace-pre-wrap">{reason.trim()}</p>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
