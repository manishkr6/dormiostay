import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../lib/api-client';
import { useOptionalAuth } from '../../lib/auth-store';
import {
  getAdminDocumentViewLink,
  getAdminHostApplicationDetail,
  listAdminHostApplications,
  reviewAdminHostApplication,
  updateAdminOwnerAccountStatus,
  type AdminReviewAction,
  type OwnerAccountStatusAction,
} from '../../lib/admin-hosts-api';
import { useStatusFilter } from '../../hooks/use-status-filter';
import type { HostApplicationStatus } from '../../lib/host-application-api';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Modal } from '../../components/ui/modal';
import { Drawer } from '../../components/ui/drawer';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { Textarea } from '../../components/ui/textarea';

type StatusFilter = 'all' | HostApplicationStatus;

const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'submitted', label: 'Submitted' },
  { key: 'needs_info', label: 'Needs info' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'draft', label: 'Draft' },
];
const STATUS_KEYS = STATUS_FILTERS.map((filter) => filter.key);

const STATUS_TONE: Record<
  HostApplicationStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'error'
> = {
  draft: 'neutral',
  submitted: 'info',
  needs_info: 'warning',
  approved: 'success',
  rejected: 'error',
};

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

function formatError(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Unable to complete admin host review action.';
}

export function AdminHostsPage() {
  const adminId = useOptionalAuth()?.user?.id;
  return <AdminHostQueue key={adminId} adminId={adminId} />;
}

function AdminHostQueue({ adminId }: { adminId: string | undefined }) {
  const queryClient = useQueryClient();
  const refreshSession = useOptionalAuth()?.refreshSession;

  const {
    status: statusFilter,
    setStatus: setStatusFilter,
    page,
    setPage,
  } = useStatusFilter(STATUS_KEYS, 'submitted');
  const pageSize = 20;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [accountReason, setAccountReason] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<
    | { kind: 'decision'; action: AdminReviewAction; version: string }
    | { kind: 'account'; action: OwnerAccountStatusAction }
    | null
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [openingDocId, setOpeningDocId] = useState<string | null>(null);

  const request = useRef<AbortController | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const decisionTrigger = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  const [download, setDownload] = useState<{ url: string; id: string; lifetimeMs: number } | null>(
    null,
  );
  const [isMutating, setIsMutating] = useState(false);
  useLayoutEffect(() => () => request.current?.abort(), []);
  useLayoutEffect(() => {
    if (!download) return;
    const timer = setTimeout(() => setDownload(null), download.lifetimeMs);
    return () => clearTimeout(timer);
  }, [download]);

  const queueQuery = useQuery({
    queryKey: ['admin', adminId, 'hosts', statusFilter, page, pageSize],
    queryFn: ({ signal }) =>
      listAdminHostApplications({ status: statusFilter, page, page_size: pageSize }, signal),
    retry: false,
  });

  const detailQuery = useQuery({
    queryKey: ['admin', adminId, 'host-detail', selectedId],
    queryFn: ({ signal }) => getAdminHostApplicationDetail(selectedId!, signal),
    enabled: Boolean(selectedId),
    retry: false,
  });

  useEffect(() => {
    if (
      [queueQuery.error, detailQuery.error].some(
        (err) => err instanceof ApiError && (err.status === 401 || err.status === 403),
      )
    )
      void refreshSession?.();
  }, [queueQuery.error, detailQuery.error, refreshSession]);

  function handleAuthFailure(err: unknown) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      void refreshSession?.();
    }
  }

  async function handleOpenDocument(documentId: string) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setDownload(null);
    setActionError(null);
    setActionSuccess(null);
    setOpeningDocId(documentId);
    try {
      const link = await getAdminDocumentViewLink(documentId, controller.signal);
      if (controller.signal.aborted) return;
      const url = new URL(link.url);
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.port ||
        !/^[a-z0-9-]+\.r2\.cloudflarestorage\.com$/.test(url.hostname)
      )
        throw new Error('Unexpected document destination.');
      setDownload({ url: url.href, id: documentId, lifetimeMs: link.expires_in * 1000 });
    } catch (err) {
      if (controller.signal.aborted) return;
      handleAuthFailure(err);
      setActionError(formatError(err));
    } finally {
      if (request.current === controller) {
        request.current = null;
        setOpeningDocId(null);
      }
    }
  }

  function closeApplication() {
    request.current?.abort();
    request.current = null;
    setSelectedId(null);
    setDownload(null);
    setIsMutating(false);
    setOpeningDocId(null);
  }

  function openApplication(id: string) {
    setSelectedId(id);
    setReviewNotes('');
    setAccountReason('');
    setPendingConfirm(null);
    setActionError(null);
    setActionSuccess(null);
  }

  function requestDecision(action: AdminReviewAction) {
    setActionError(null);
    setActionSuccess(null);
    const trimmed = reviewNotes.trim();
    if (trimmed.length < 5) {
      setActionError('Enter a review reason of at least 5 characters.');
      return;
    }
    decisionTrigger.current = document.activeElement as HTMLElement;
    if (detailQuery.data)
      setPendingConfirm({ kind: 'decision', action, version: detailQuery.data.updated_at });
  }

  function requestAccountAction(action: OwnerAccountStatusAction) {
    setActionError(null);
    setActionSuccess(null);
    if (accountReason.trim().length < 5) {
      setActionError('Enter an account moderation reason of at least 5 characters.');
      return;
    }
    decisionTrigger.current = document.activeElement as HTMLElement;
    setPendingConfirm({ kind: 'account', action });
  }

  async function confirmPendingAction() {
    const detail = detailQuery.isSuccess ? detailQuery.data : undefined;
    if (!detail || !pendingConfirm || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setDownload(null);
    setIsMutating(true);
    setPendingConfirm(null);
    try {
      if (pendingConfirm.kind === 'decision') {
        const updated = await reviewAdminHostApplication(
          detail.id,
          {
            action: pendingConfirm.action,
            review_notes: reviewNotes.trim(),
            expected_updated_at: pendingConfirm.version,
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        queryClient.setQueryData(['admin', adminId, 'host-detail', detail.id], updated);
        setActionSuccess(`Application updated to ${updated.status}.`);
      } else {
        const res = await updateAdminOwnerAccountStatus(
          detail.owner_id,
          { action: pendingConfirm.action, reason: accountReason.trim() },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setActionSuccess(
          res.owner_account_status === 'suspended'
            ? `Owner suspended (${res.sessions_revoked} session(s) revoked).`
            : 'Owner account reactivated.',
        );
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      handleAuthFailure(err);
      setActionError(formatError(err));
    } finally {
      if (!controller.signal.aborted) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['admin', adminId, 'hosts'] }),
          queryClient.invalidateQueries({ queryKey: ['admin', adminId, 'overview'] }),
          queryClient.invalidateQueries({ queryKey: ['admin', adminId, 'host-detail', detail.id] }),
        ]);
      }
      if (request.current === controller) {
        request.current = null;
        setIsMutating(false);
      }
    }
  }

  const total = queueQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.min(500, Math.ceil(total / pageSize)));
  const detail = detailQuery.isSuccess ? detailQuery.data : undefined;

  return (
    <div className="flex flex-col gap-4 py-6">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 ref={heading} tabIndex={-1}>
            Host Applications
          </h1>
          <p className="muted">
            Review owner verification submissions, inspect private documents, and manage owner
            account status.
          </p>
        </div>
      </div>

      <div
        className="flex"
        role="group"
        aria-label="Application status filter"
        style={{ gap: '0.5rem', flexWrap: 'wrap' }}
      >
        {STATUS_FILTERS.map((f) => (
          <Button
            key={f.key}
            type="button"
            variant={statusFilter === f.key ? 'primary' : 'secondary'}
            aria-pressed={statusFilter === f.key}
            onClick={() => setStatusFilter(f.key)}
          >
            {f.label}
          </Button>
        ))}
      </div>

      {queueQuery.isLoading && (
        <Card>
          <p>Loading host applications…</p>
        </Card>
      )}

      {queueQuery.isError && (
        <ErrorState
          title="Unable to load host applications"
          description={formatError(queueQuery.error)}
          onRetry={() => void queueQuery.refetch()}
        />
      )}

      {queueQuery.isSuccess && queueQuery.data.items.length === 0 && (
        <EmptyState
          title="No host applications found"
          description="No owner applications match the selected status filter."
          action={
            <Button type="button" variant="secondary" onClick={() => setStatusFilter('all')}>
              Show all
            </Button>
          }
        />
      )}

      {queueQuery.isSuccess && queueQuery.data.items.length > 0 && (
        <Card>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th align="left">Applicant</th>
                  <th align="left">Business</th>
                  <th align="left">Application</th>
                  <th align="left">Account</th>
                  <th align="left">Docs</th>
                  <th align="left">Submitted</th>
                  <th align="right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {queueQuery.data.items.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div>{item.legal_name}</div>
                      <small className="muted">{item.owner_email}</small>
                    </td>
                    <td>{item.business_name ?? '—'}</td>
                    <td>
                      <Badge tone={STATUS_TONE[item.status]}>{item.status}</Badge>
                    </td>
                    <td>
                      <Badge tone={item.owner_account_status === 'active' ? 'success' : 'error'}>
                        {item.owner_account_status}
                      </Badge>
                    </td>
                    <td>{item.document_count}</td>
                    <td>{formatDate(item.submitted_at)}</td>
                    <td align="right">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={(e) => {
                          trigger.current = e.currentTarget;
                          openApplication(item.id);
                        }}
                      >
                        Review
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div
            className="row"
            style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: '1rem' }}
          >
            <span>
              Page {page} of {totalPages} ({total} total)
            </span>
            <div className="row" style={{ gap: '0.5rem' }}>
              <Button
                type="button"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage(Math.max(1, page - 1))}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={page >= totalPages}
                onClick={() => setPage(Math.min(totalPages, page + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Drawer
        trigger={<span aria-hidden="true" style={{ display: 'none' }} />}
        open={Boolean(selectedId)}
        onOpenChange={(open) => {
          if (!open) closeApplication();
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          (trigger.current?.isConnected ? trigger.current : heading.current)?.focus();
        }}
        title={detail ? `Review: ${detail.legal_name}` : 'Host Application Review'}
        description="Inspect applicant information, view private verification documents, and record a review decision."
      >
        {detailQuery.isLoading && <p>Loading application details…</p>}
        {detailQuery.isError && (
          <ErrorState
            title="Unable to load application detail"
            description={formatError(detailQuery.error)}
            onRetry={() => void detailQuery.refetch()}
          />
        )}

        {detail && (
          <div className="stack" style={{ gap: '1rem' }}>
            <div className="row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
              <Badge tone={STATUS_TONE[detail.status]}>Application: {detail.status}</Badge>
              <Badge tone={detail.owner_account_status === 'active' ? 'success' : 'error'}>
                Account: {detail.owner_account_status}
              </Badge>
            </div>

            <div>
              <p>
                <strong>Owner email:</strong> {detail.owner_email}
              </p>
              <p>
                <strong>Business:</strong> {detail.business_name ?? '—'}
              </p>
              <p>
                <strong>Contact phone:</strong> {detail.contact_phone}
              </p>
              <p>
                <strong>Property address:</strong> {detail.property_address}
              </p>
              {detail.notes && (
                <p>
                  <strong>Applicant notes:</strong> {detail.notes}
                </p>
              )}
              {detail.review_notes && (
                <p>
                  <strong>Latest review notes:</strong> {detail.review_notes}
                </p>
              )}
            </div>

            <section aria-label="Verification documents">
              <h3>Verification Documents ({detail.documents.length})</h3>
              {detail.documents.length === 0 ? (
                <p className="muted">No verification documents uploaded.</p>
              ) : (
                <ul className="stack" style={{ listStyle: 'none', padding: 0, gap: '0.5rem' }}>
                  {detail.documents.map((doc) => (
                    <li
                      key={doc.id}
                      className="row"
                      style={{ justifyContent: 'space-between', alignItems: 'center' }}
                    >
                      <span>
                        {doc.doc_type} ({doc.content_type},{' '}
                        {Math.max(1, Math.round(doc.size_bytes / 1024))} KB) — {doc.status}
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={
                          Boolean(openingDocId) ||
                          isMutating ||
                          !['submitted', 'needs_info'].includes(detail.status)
                        }
                        onClick={() => void handleOpenDocument(doc.id)}
                      >
                        {openingDocId === doc.id ? 'Opening…' : 'View document'}
                      </Button>
                      {download?.id === doc.id && (
                        <a
                          href={download.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          referrerPolicy="no-referrer"
                        >
                          Download private document
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {actionError && (
              <div role="alert" style={{ color: 'var(--color-danger, #b91c1c)' }}>
                {actionError}
              </div>
            )}
            {actionSuccess && (
              <div
                role="status"
                aria-live="polite"
                style={{ color: 'var(--color-success, #15803d)' }}
              >
                {actionSuccess}
              </div>
            )}

            <section aria-label="Review decision">
              <h3>Application Decision</h3>
              <Textarea
                id="admin-review-notes"
                label="Review notes (required)"
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Explain verification outcome or requested updates"
                rows={3}
              />
              <div className="row" style={{ gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
                <Button
                  type="button"
                  variant="primary"
                  disabled={
                    isMutating ||
                    detail.status !== 'submitted' ||
                    detail.owner_account_status !== 'active' ||
                    !detail.documents.some((d) => d.status !== 'rejected')
                  }
                  onClick={() => requestDecision('approve')}
                >
                  Approve
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={isMutating || detail.status !== 'submitted'}
                  onClick={() => requestDecision('needs_info')}
                >
                  Needs info
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={
                    isMutating || (detail.status !== 'submitted' && detail.status !== 'needs_info')
                  }
                  onClick={() => requestDecision('reject')}
                >
                  Reject
                </Button>
              </div>
            </section>

            <section aria-label="Owner account moderation">
              <h3>Owner Account Status</h3>
              <Textarea
                id="owner-account-reason"
                label="Moderation reason (required)"
                value={accountReason}
                onChange={(e) => setAccountReason(e.target.value)}
                placeholder="Reason for suspending or reactivating this owner"
                rows={2}
              />
              <div className="row" style={{ gap: '0.5rem', marginTop: '0.5rem' }}>
                {detail.owner_account_status === 'active' && (
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={isMutating}
                    onClick={() => requestAccountAction('suspend')}
                  >
                    Suspend owner
                  </Button>
                )}
                {detail.owner_account_status === 'suspended' && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isMutating}
                    onClick={() => requestAccountAction('reactivate')}
                  >
                    Reactivate owner
                  </Button>
                )}
              </div>
            </section>

            {pendingConfirm && (
              <Modal
                open
                trigger={<span hidden />}
                title={`Confirm action: ${pendingConfirm.action}`}
                description={`${detail.legal_name} — ${
                  {
                    approve: 'Approve this host application and notify the Owner.',
                    reject: 'Reject this application and send your reason to the Owner.',
                    needs_info: 'Return this application to the Owner for corrections.',
                    suspend: 'Suspend this Owner and revoke all active sessions.',
                    reactivate: 'Restore account access. The Owner must sign in again.',
                  }[pendingConfirm.action]
                }`}
                onOpenChange={(open) => {
                  if (!open) setPendingConfirm(null);
                }}
                onCloseAutoFocus={(e) => {
                  e.preventDefault();
                  if (
                    decisionTrigger.current?.isConnected &&
                    !decisionTrigger.current.matches(':disabled')
                  )
                    decisionTrigger.current.focus();
                  else document.getElementById('admin-review-notes')?.focus();
                }}
              >
                <p>{pendingConfirm.kind === 'decision' ? reviewNotes : accountReason}</p>
                <div className="row" style={{ gap: '0.5rem' }}>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={isMutating}
                    onClick={() => void confirmPendingAction()}
                  >
                    {isMutating ? 'Submitting…' : 'Confirm'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isMutating}
                    onClick={() => setPendingConfirm(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </Modal>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
