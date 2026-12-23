import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { PageHead } from '../../components/seo/PageHead';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { Input } from '../../components/ui/input';
import { Select } from '../../components/ui/select';
import { Skeleton } from '../../components/ui/skeleton';
import {
  AUDIT_ACTIONS,
  AUDIT_ACTOR_ROLES,
  AUDIT_MAX_OFFSET,
  AUDIT_PAGE_SIZE,
  AUDIT_TARGET_TYPES,
  auditLabel,
  listAuditLog,
  type AuditEntry,
} from '../../lib/admin-overview-api';
import { ApiError } from '../../lib/api-client';
import { useOptionalAuth } from '../../lib/auth-store';
import { formatReportTime } from '../../lib/reports-api';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NO_FILTERS = {
  actor_role: '',
  action: '',
  target_type: '',
  target_id: '',
  date_from: '',
  date_to: '',
};
type Filters = typeof NO_FILTERS;

function formatValue(value: unknown): string {
  if (value === null || value === '') return '—';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** A snapshot can leave a field out, which is not the same as a change to nothing. */
function describeChange({ before, after }: AuditEntry, field: string): string {
  const old = before && field in before ? formatValue(before[field]) : null;
  const current = after && field in after ? formatValue(after[field]) : null;
  if (current === null) return `${old} (before)`;
  return old === null || old === current ? current : `${old} → ${current}`;
}

/** Every value is rendered as text by React, never as HTML. */
function Changes({ entry }: { entry: AuditEntry }) {
  const fields = [
    ...new Set([...Object.keys(entry.before ?? {}), ...Object.keys(entry.after ?? {})]),
  ];
  if (fields.length === 0) return null;
  return (
    <dl className="space-y-1 text-xs">
      {fields.map((field) => (
        <div key={field} className="flex flex-wrap gap-x-2">
          <dt className="font-semibold text-muted">{auditLabel(field)}</dt>
          <dd className="min-w-0 break-all text-ink">{describeChange(entry, field)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AdminAuditPage() {
  const adminId = useOptionalAuth()?.user?.id;
  return <AuditLog key={adminId} adminId={adminId} />;
}

function AuditLog({ adminId }: { adminId: string | undefined }) {
  const refreshSession = useOptionalAuth()?.refreshSession;
  const [form, setForm] = useState<Filters>(NO_FILTERS);
  const [errors, setErrors] = useState<{ target_id?: string; date_to?: string }>({});
  const [applied, setApplied] = useState<Filters>(NO_FILTERS);
  // Chosen from a row, so no name or email address is ever typed into a query.
  const [actor, setActor] = useState<NonNullable<AuditEntry['actor']> | null>(null);
  const [offset, setOffset] = useState(0);

  const query = { ...applied, ...(actor ? { actor_id: actor.id } : {}) };
  const audit = useQuery({
    queryKey: ['admin', adminId, 'audit', query, offset],
    queryFn: ({ signal }) => listAuditLog(query, offset, signal),
    enabled: Boolean(adminId),
    refetchOnMount: 'always',
  });
  const { error } = audit;
  useEffect(() => {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403))
      void refreshSession?.();
  }, [error, refreshSession]);

  const field = (name: keyof Filters) => ({
    value: form[name],
    onChange: (event: { target: { value: string } }) =>
      setForm((previous) => ({ ...previous, [name]: event.target.value })),
  });
  const apply = (event: FormEvent) => {
    event.preventDefault();
    const next = { ...form, target_id: form.target_id.trim() };
    const problems = {
      ...(next.target_id && !UUID.test(next.target_id)
        ? { target_id: 'Enter the full ID, as shown on an entry.' }
        : {}),
      ...(next.date_from && next.date_to && next.date_to < next.date_from
        ? { date_to: 'The last day cannot be before the first day.' }
        : {}),
    };
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;
    setApplied(next);
    setOffset(0);
  };
  const clear = () => {
    setForm(NO_FILTERS);
    setApplied(NO_FILTERS);
    setErrors({});
    setActor(null);
    setOffset(0);
  };
  const filtered = actor !== null || Object.values(applied).some(Boolean);
  const total = audit.data?.total ?? 0;
  const nextOffset = offset + AUDIT_PAGE_SIZE;
  const hasNext = nextOffset < total;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
      <PageHead title="Admin audit log" description="Read-only audit log." noIndex />
      <div>
        <h1 className="font-heading text-2xl font-bold text-primary-900 sm:text-3xl">Audit log</h1>
        <p className="mt-1 text-sm text-muted">
          Newest first, in IST. Entries cannot be changed or deleted. Only approved fields are
          shown; private details are left out.
        </p>
      </div>

      <form
        onSubmit={apply}
        noValidate
        aria-label="Audit log filters"
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
      >
        <Select label="Actor role" {...field('actor_role')}>
          <option value="">Any role</option>
          {AUDIT_ACTOR_ROLES.map((role) => (
            <option key={role} value={role}>
              {auditLabel(role)}
            </option>
          ))}
        </Select>
        <Select label="Action" {...field('action')}>
          <option value="">Any action</option>
          {AUDIT_ACTIONS.map((action) => (
            <option key={action} value={action}>
              {auditLabel(action)}
            </option>
          ))}
        </Select>
        <Select label="Target type" {...field('target_type')}>
          <option value="">Any target</option>
          {AUDIT_TARGET_TYPES.map((target) => (
            <option key={target} value={target}>
              {auditLabel(target)}
            </option>
          ))}
        </Select>
        <Input
          label="Target ID"
          autoComplete="off"
          {...field('target_id')}
          {...(errors.target_id ? { error: errors.target_id } : {})}
        />
        <Input label="From" type="date" {...field('date_from')} />
        <Input
          label="To"
          type="date"
          {...field('date_to')}
          {...(errors.date_to ? { error: errors.date_to } : {})}
        />
        <div className="flex flex-wrap gap-2 sm:col-span-full">
          <Button type="submit">Apply filters</Button>
          <Button type="button" variant="secondary" onClick={clear}>
            Clear filters
          </Button>
        </div>
      </form>

      {actor && (
        <Button
          variant="secondary"
          aria-label={`Stop filtering by ${actor.display_name}`}
          onClick={() => {
            setActor(null);
            setOffset(0);
          }}
        >
          Actor: {actor.display_name} ({actor.role})
          <X aria-hidden="true" className="h-4 w-4" />
        </Button>
      )}

      {audit.isError ? (
        <ErrorState
          title="Could not load the audit log"
          description={audit.error.message}
          onRetry={() => void audit.refetch()}
        />
      ) : !audit.data ? (
        <Skeleton label="Loading audit log" className="h-64 w-full rounded-xl" />
      ) : audit.data.items.length === 0 ? (
        <EmptyState
          title="No entries"
          description={
            filtered ? 'No entries match these filters.' : 'No activity has been recorded yet.'
          }
          action={null}
        />
      ) : (
        <ul aria-label="Audit entries" className="space-y-3">
          {audit.data.items.map((entry) => (
            <li key={entry.id}>
              <Card className="space-y-2 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold break-words text-primary-900">
                    {auditLabel(entry.action)}
                  </h2>
                  <time dateTime={entry.created_at} className="text-xs text-muted">
                    {formatReportTime(entry.created_at)}
                  </time>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm text-ink">
                  {entry.actor ? (
                    <>
                      <span className="break-words">{entry.actor.display_name}</span>
                      <Badge tone="neutral">{entry.actor.role}</Badge>
                      {actor?.id !== entry.actor.id && (
                        <Button
                          variant="secondary"
                          size="small"
                          aria-label={`Show only entries by ${entry.actor.display_name}`}
                          onClick={() => {
                            setActor(entry.actor);
                            setOffset(0);
                          }}
                        >
                          Only this actor
                        </Button>
                      )}
                    </>
                  ) : (
                    <span>System</span>
                  )}
                </div>
                <p className="text-xs break-all text-muted">
                  {auditLabel(entry.target_type)}: {entry.target_id ?? 'no ID'}
                </p>
                {entry.reason && (
                  <p className="text-sm break-words whitespace-pre-wrap text-ink">
                    Reason: {entry.reason}
                  </p>
                )}
                <Changes entry={entry} />
              </Card>
            </li>
          ))}
        </ul>
      )}

      {audit.data && (offset > 0 || hasNext) && (
        <nav aria-label="Audit log pages" className="space-y-2">
          <div className="flex items-center justify-between">
            <Button
              variant="secondary"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - AUDIT_PAGE_SIZE))}
            >
              Previous
            </Button>
            <span className="text-xs text-muted">
              Page {offset / AUDIT_PAGE_SIZE + 1} of{' '}
              {Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE))}
              {audit.data.total_capped && '+'}
            </span>
            <Button
              variant="secondary"
              disabled={!hasNext || nextOffset > AUDIT_MAX_OFFSET}
              onClick={() => setOffset(nextOffset)}
            >
              Next
            </Button>
          </div>
          {hasNext && nextOffset > AUDIT_MAX_OFFSET && (
            <p className="text-xs text-muted">Choose a date range to see older entries.</p>
          )}
        </nav>
      )}
    </div>
  );
}
