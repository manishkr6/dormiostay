import { useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, ShieldCheck, ShieldOff } from 'lucide-react';
import { Link } from 'react-router';
import { ApiError } from '../../lib/api-client';
import { useOptionalAuth } from '../../lib/auth-store';
import {
  getAdminPropertyDetail,
  listAdminProperties,
  moderateAdminProperty,
  updateAdminPropertyVerification,
  type AdminPropertyModerationAction,
  type AdminPropertyVerificationAction,
} from '../../lib/admin-properties-api';
import { useStatusFilter } from '../../hooks/use-status-filter';
import { formatRupees, sharingLabel, type PropertyStatus } from '../../lib/properties-api';
import { propertyPreviewPath } from '../../lib/property-detail-api';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Drawer } from '../../components/ui/drawer';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { Modal } from '../../components/ui/modal';
import { Textarea } from '../../components/ui/textarea';

type StatusFilter = 'all' | PropertyStatus;

const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'pending_review', label: 'Pending review' },
  { key: 'changes_requested', label: 'Changes requested' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'suspended', label: 'Suspended' },
  { key: 'draft', label: 'Draft' },
  { key: 'archived', label: 'Archived' },
];
const STATUS_KEYS = STATUS_FILTERS.map((filter) => filter.key);

const STATUS_TONE: Record<PropertyStatus, 'neutral' | 'info' | 'warning' | 'success' | 'error'> = {
  draft: 'neutral',
  pending_review: 'info',
  changes_requested: 'warning',
  approved: 'success',
  rejected: 'error',
  suspended: 'error',
  archived: 'neutral',
};

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

function formatError(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Unable to complete listing moderation action.';
}

export function AdminPropertiesPage() {
  const adminId = useOptionalAuth()?.user?.id;
  return <AdminPropertyQueue key={adminId} adminId={adminId} />;
}

function AdminPropertyQueue({ adminId }: { adminId: string | undefined }) {
  const queryClient = useQueryClient();

  const {
    status: statusFilter,
    setStatus: setStatusFilter,
    page,
    setPage,
  } = useStatusFilter(STATUS_KEYS, 'pending_review');
  const pageSize = 20;

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [moderationNotes, setModerationNotes] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [badgeReason, setBadgeReason] = useState('');
  const [pendingConfirm, setPendingConfirm] = useState<
    | { kind: 'moderation'; action: AdminPropertyModerationAction; version: number }
    | { kind: 'verification'; action: AdminPropertyVerificationAction; version: number }
    | null
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [isMutating, setIsMutating] = useState(false);

  const requestRef = useRef<AbortController | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const decisionTriggerRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => () => requestRef.current?.abort(), []);

  const queueQuery = useQuery({
    queryKey: ['admin', adminId, 'properties', statusFilter, page, pageSize],
    queryFn: ({ signal }) =>
      listAdminProperties({ status: statusFilter, page, page_size: pageSize }, signal),
    enabled: Boolean(adminId),
  });

  const detailQuery = useQuery({
    queryKey: ['admin', adminId, 'property-detail', selectedId],
    queryFn: ({ signal }) => getAdminPropertyDetail(selectedId!, signal),
    enabled: Boolean(adminId && selectedId),
  });

  const openDetail = (id: string, button: HTMLButtonElement) => {
    triggerRef.current = button;
    setSelectedId(id);
    setModerationNotes('');
    setInternalNote('');
    setBadgeReason('');
    setActionError(null);
    setActionSuccess(null);
    setPendingConfirm(null);
  };

  const closeDetail = () => {
    requestRef.current?.abort();
    requestRef.current = null;
    setIsMutating(false);
    setSelectedId(null);
    setPendingConfirm(null);
    setActionError(null);
    setActionSuccess(null);
  };

  const detail = detailQuery.data;
  const trimmedNotes = moderationNotes.trim();
  const trimmedBadgeReason = badgeReason.trim();
  const totalPages = queueQuery.data
    ? Math.max(1, Math.ceil(queueQuery.data.total / queueQuery.data.page_size))
    : 1;

  const requestModeration = (action: AdminPropertyModerationAction, el: HTMLElement) => {
    if (!detail) return;
    if (trimmedNotes.length < 5) {
      setActionError('Please enter at least 5 characters of moderator notes/reason.');
      return;
    }
    setActionError(null);
    decisionTriggerRef.current = el;
    setPendingConfirm({ kind: 'moderation', action, version: detail.review_version });
  };

  const requestVerification = (action: AdminPropertyVerificationAction, el: HTMLElement) => {
    if (!detail) return;
    if (action === 'remove' && trimmedBadgeReason.length < 5) {
      setActionError('Please enter at least 5 characters explaining Verified badge removal.');
      return;
    }
    setActionError(null);
    decisionTriggerRef.current = el;
    setPendingConfirm({ kind: 'verification', action, version: detail.review_version });
  };

  const handleConfirm = async () => {
    if (!detail || !pendingConfirm || requestRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller;
    setIsMutating(true);
    setActionError(null);
    setActionSuccess(null);

    try {
      const updated =
        pendingConfirm.kind === 'moderation'
          ? await moderateAdminProperty(
              detail.id,
              {
                action: pendingConfirm.action,
                notes: trimmedNotes || null,
                ...((pendingConfirm.action === 'suspend' || pendingConfirm.action === 'restore') &&
                internalNote.trim()
                  ? { internal_note: internalNote.trim() }
                  : {}),
                expected_review_version: pendingConfirm.version,
              },
              controller.signal,
            )
          : await updateAdminPropertyVerification(
              detail.id,
              {
                action: pendingConfirm.action,
                reason: trimmedBadgeReason || null,
                expected_review_version: pendingConfirm.version,
              },
              controller.signal,
            );

      if (controller.signal.aborted) return;
      queryClient.setQueryData(['admin', adminId, 'property-detail', detail.id], updated);
      await queryClient.invalidateQueries({ queryKey: ['admin', adminId, 'properties'] });
      if (controller.signal.aborted) return;
      setPendingConfirm(null);
      setModerationNotes('');
      setInternalNote('');
      setBadgeReason('');
      setActionSuccess(
        pendingConfirm.kind === 'moderation'
          ? `Listing status updated to "${updated.status.replace(/_/g, ' ')}".`
          : `Verified badge ${updated.verification_status === 'verified' ? 'awarded' : 'removed'}.`,
      );
      decisionTriggerRef.current?.focus();
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err instanceof ApiError && err.code === 'STALE_PROPERTY_STATE') {
        setActionError(
          'Another administrator updated this listing first. Review the latest details before acting again.',
        );
        await Promise.all([
          queryClient.invalidateQueries({
            queryKey: ['admin', adminId, 'property-detail', detail.id],
          }),
          queryClient.invalidateQueries({ queryKey: ['admin', adminId, 'properties'] }),
          queryClient.invalidateQueries({ queryKey: ['admin', adminId, 'overview'] }),
        ]);
        if (!controller.signal.aborted) setPendingConfirm(null);
      } else {
        setActionError(formatError(err));
      }
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setIsMutating(false);
      }
    }
  };

  return (
    <div className="mx-auto max-w-[1200px] space-y-6 py-6">
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#6D4AFF]">
          Admin Moderation
        </p>
        <h1 className="font-heading text-2xl font-bold text-[#312E81] sm:text-3xl">
          Property listing moderation
        </h1>
        <p className="text-sm text-[#64748B]">
          Review submitted student accommodations, verify details, moderate status, and manage
          DormioStay Verified badges separately.
        </p>
      </div>

      <div role="tablist" aria-label="Filter listings by status" className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((f) => {
          const active = statusFilter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setStatusFilter(f.key)}
              className={`min-h-[40px] rounded-full px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] ${
                active
                  ? 'bg-[#312E81] text-white'
                  : 'border border-[#CFCABD] bg-white text-[#312E81] hover:bg-[#F3F0FF]'
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {queueQuery.isLoading ? (
        <Card className="p-6 text-sm text-[#64748B]">Loading property moderation queue...</Card>
      ) : queueQuery.isError ? (
        <ErrorState
          title="Could not load moderation queue"
          description={formatError(queueQuery.error)}
          onRetry={() => void queueQuery.refetch()}
        />
      ) : (queueQuery.data?.items ?? []).length === 0 ? (
        <EmptyState
          title="No listings match this filter"
          description="Submitted property listings awaiting review will appear here."
          action={
            <Button type="button" variant="secondary" onClick={() => setStatusFilter('all')}>
              Show all listings
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {queueQuery.data!.items.map((item) => (
            <Card
              key={item.id}
              className="flex flex-col justify-between gap-4 border border-[#E5E2DA] bg-white p-5 sm:flex-row sm:items-center"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-heading text-lg font-semibold text-[#312E81]">{item.name}</h2>
                  <Badge tone={STATUS_TONE[item.status]}>{item.status.replace(/_/g, ' ')}</Badge>
                  {item.verification_status === 'verified' ? (
                    <Badge tone="success">Verified</Badge>
                  ) : null}
                </div>
                <p className="text-xs text-[#64748B]">
                  Owner: <span className="font-medium text-[#171923]">{item.owner_email}</span> ·{' '}
                  {item.room_count} rooms · {item.image_count} photos · Submitted{' '}
                  {formatDate(item.submitted_at)} · v{item.review_version}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  to={propertyPreviewPath(item.slug)}
                  aria-label={`Preview ${item.name} as students will see it`}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-[#312E81] transition-colors hover:bg-[#F3F0FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] motion-reduce:transition-none"
                >
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  Preview
                </Link>
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-[44px]"
                  onClick={(e) => openDetail(item.id, e.currentTarget)}
                >
                  Review listing
                </Button>
              </div>
            </Card>
          ))}

          {totalPages > 1 ? (
            <div className="flex items-center justify-between pt-2">
              <Button
                type="button"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage(Math.max(1, page - 1))}
              >
                Previous
              </Button>
              <span className="text-xs text-[#64748B]">
                Page {page} of {totalPages}
              </span>
              <Button
                type="button"
                variant="secondary"
                disabled={page >= totalPages}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          ) : null}
        </div>
      )}

      <Drawer
        trigger={<span aria-hidden="true" style={{ display: 'none' }} />}
        open={Boolean(selectedId)}
        onOpenChange={(open) => {
          if (!open) closeDetail();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const button = triggerRef.current;
          if (button?.isConnected) button.focus();
          else
            document
              .querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')
              ?.focus();
        }}
        title={detail ? detail.name : 'Listing moderation'}
        description="Inspect owner, address, rooms, photos, moderation status, and Verified badge."
      >
        {detailQuery.isLoading ? (
          <p className="text-sm text-[#64748B]">Loading listing details...</p>
        ) : detailQuery.isError ? (
          <ErrorState
            title="Could not load listing details"
            description={formatError(detailQuery.error)}
            onRetry={() => void detailQuery.refetch()}
          />
        ) : detail ? (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={STATUS_TONE[detail.status]}>{detail.status.replace(/_/g, ' ')}</Badge>
              {detail.verification_status === 'verified' ? (
                <Badge tone="success">DormioStay Verified</Badge>
              ) : (
                <Badge tone="neutral">Unverified</Badge>
              )}
              <span className="text-xs text-[#64748B]">Review v{detail.review_version}</span>
            </div>

            {actionError ? (
              <p
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900"
              >
                {actionError}
              </p>
            ) : null}
            {actionSuccess ? (
              <p
                role="status"
                className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900"
              >
                {actionSuccess}
              </p>
            ) : null}

            <section className="space-y-1.5 rounded-xl border border-[#E5E2DA] bg-[#FAF9F6] p-3.5">
              <h3 className="font-heading text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                Owner & Location
              </h3>
              <p>{detail.description}</p>
              <p>
                House rules:{' '}
                {[
                  detail.gender_policy,
                  detail.food_policy,
                  detail.visitor_policy,
                  detail.smoking_policy,
                ]
                  .filter(Boolean)
                  .map((rule) => rule?.replace(/_/g, ' '))
                  .join(' · ') || 'Unspecified'}
              </p>
              <p>
                <strong>Owner:</strong> {detail.owner_email} ({detail.owner_account_status}, host{' '}
                {detail.owner_application_status ?? 'none'})
              </p>
              {detail.location ? (
                <>
                  <p>
                    <strong>Private full address:</strong> {detail.location.private_full_address}
                  </p>
                  <p>
                    <strong>Public summary:</strong> {detail.location.public_address_text}
                  </p>
                </>
              ) : (
                <p className="text-red-700">No location saved.</p>
              )}
            </section>

            <section className="space-y-2 rounded-xl border border-[#E5E2DA] bg-[#FAF9F6] p-3.5">
              <h3 className="font-heading text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                Rooms & Photos
              </h3>
              <ul className="space-y-1 text-xs">
                {detail.rooms.map((r) => (
                  <li key={r.id}>
                    {sharingLabel(r.sharing_type)} — {formatRupees(r.monthly_rent)}/mo ·{' '}
                    {r.available_beds}/{r.total_beds} beds available
                  </li>
                ))}
              </ul>
              <p className="pt-1 text-xs text-[#64748B]">
                {detail.images.length} active photo{detail.images.length === 1 ? '' : 's'}
              </p>
              {detail.images.length > 0 ? (
                <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-3">
                  {detail.images.map((img) => (
                    <figure
                      key={img.id}
                      className="overflow-hidden rounded-lg border border-[#E5E2DA] bg-white"
                    >
                      <img src={img.url} alt={img.alt_text} className="h-24 w-full object-cover" />
                      <figcaption className="flex items-center justify-between gap-1 px-2 py-1 text-[11px] text-[#64748B]">
                        <span className="truncate">{img.alt_text}</span>
                        {img.is_cover ? <Badge tone="info">Cover</Badge> : null}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              ) : null}
            </section>

            <section className="space-y-3 rounded-xl border border-[#E5E2DA] bg-white p-3.5">
              <h3 className="font-heading text-sm font-semibold text-[#312E81]">
                Moderation decision
              </h3>
              <Textarea
                label="Moderator notes / reason"
                value={moderationNotes}
                onChange={(e) => setModerationNotes(e.target.value)}
                placeholder="Owner-visible reason for this decision (at least 5 characters)"
                helper="Shown to the owner. Don’t identify anyone who reported the listing."
                rows={3}
              />
              {detail.status === 'approved' || detail.status === 'suspended' ? (
                <Textarea
                  label="Internal note (optional)"
                  value={internalNote}
                  onChange={(e) => setInternalNote(e.target.value)}
                  helper="Admins only. Recorded when suspending or restoring."
                  maxLength={2000}
                  rows={2}
                />
              ) : null}
              <div className="flex flex-wrap gap-2">
                {detail.status === 'pending_review' ? (
                  <Button
                    type="button"
                    variant="primary"
                    disabled={isMutating}
                    onClick={(e) => requestModeration('approve', e.currentTarget)}
                  >
                    Approve listing
                  </Button>
                ) : null}
                {detail.status === 'pending_review' || detail.status === 'approved' ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isMutating}
                    onClick={(e) => requestModeration('request_changes', e.currentTarget)}
                  >
                    Request changes
                  </Button>
                ) : null}
                {detail.status === 'pending_review' || detail.status === 'changes_requested' ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isMutating}
                    onClick={(e) => requestModeration('reject', e.currentTarget)}
                  >
                    Reject
                  </Button>
                ) : null}
                {detail.status === 'approved' ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isMutating}
                    onClick={(e) => requestModeration('suspend', e.currentTarget)}
                  >
                    Suspend listing
                  </Button>
                ) : null}
                {detail.status === 'suspended' ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isMutating}
                    onClick={(e) => requestModeration('restore', e.currentTarget)}
                  >
                    Restore to changes requested
                  </Button>
                ) : null}
              </div>
            </section>

            <section className="space-y-3 rounded-xl border border-[#E5E2DA] bg-[#F3F0FF]/50 p-3.5">
              <h3 className="font-heading text-sm font-semibold text-[#312E81]">
                DormioStay Verified badge (separate audit)
              </h3>
              <Textarea
                label="Badge audit note"
                value={badgeReason}
                onChange={(e) => setBadgeReason(e.target.value)}
                placeholder="Required when removing the Verified badge (min 5 chars)"
                rows={2}
              />
              <div className="flex flex-wrap gap-2">
                {detail.status === 'approved' && detail.verification_status === 'unverified' ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isMutating}
                    onClick={(e) => requestVerification('award', e.currentTarget)}
                  >
                    <ShieldCheck className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Award Verified badge
                  </Button>
                ) : null}
                {detail.verification_status === 'verified' ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isMutating}
                    onClick={(e) => requestVerification('remove', e.currentTarget)}
                  >
                    <ShieldOff className="mr-1.5 h-4 w-4" aria-hidden="true" />
                    Remove Verified badge
                  </Button>
                ) : null}
              </div>
            </section>
          </div>
        ) : null}
      </Drawer>

      <Modal
        trigger={<span hidden />}
        open={Boolean(pendingConfirm)}
        onOpenChange={(open) => {
          if (!open) setPendingConfirm(null);
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const button = decisionTriggerRef.current;
          if (button?.isConnected && !button.matches(':disabled')) button.focus();
          else document.querySelector<HTMLTextAreaElement>('[role="dialog"] textarea')?.focus();
        }}
        title="Confirm moderation action"
        description="Review the target listing and version before applying this change."
      >
        <div className="space-y-4">
          <p className="text-sm text-[#171923]">
            {pendingConfirm?.kind === 'moderation' && pendingConfirm.action === 'reject'
              ? 'Rejection closes this listing to further Owner edits and submission. '
              : ''}
            {pendingConfirm?.kind === 'moderation'
              ? `Apply "${pendingConfirm.action.replace(/_/g, ' ')}" to "${detail?.name}" (v${pendingConfirm.version})?`
              : `${pendingConfirm?.action === 'award' ? 'Award' : 'Remove'} DormioStay Verified badge on "${detail?.name}" (v${pendingConfirm?.version})?`}
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={isMutating}
              onClick={() => setPendingConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              loading={isMutating}
              onClick={() => void handleConfirm()}
            >
              Confirm
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
