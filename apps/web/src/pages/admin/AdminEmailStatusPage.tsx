import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { PageHead } from '../../components/seo/PageHead';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { EmptyState } from '../../components/ui/empty-state';
import { ErrorState } from '../../components/ui/error-state';
import { Skeleton } from '../../components/ui/skeleton';
import {
  listAdminEmailStatus,
  type AdminEmailStatusItem,
  type EmailOutboxStatus,
} from '../../lib/notifications-api';

const STATUS_OPTIONS: Array<{ value: '' | EmailOutboxStatus; label: string }> = [
  { value: '', label: 'All statuses' },
  { value: 'queued', label: 'Queued' },
  { value: 'sending', label: 'Sending' },
  { value: 'accepted_by_provider', label: 'Accepted' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'failed', label: 'Failed' },
];

function statusVariant(status: EmailOutboxStatus): 'success' | 'warning' | 'error' | 'neutral' {
  if (status === 'delivered') return 'success';
  if (status === 'failed') return 'error';
  if (status === 'queued' || status === 'sending') return 'warning';
  return 'neutral';
}

function formatIst(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

export function AdminEmailStatusPage() {
  const [statusFilter, setStatusFilter] = useState<'' | EmailOutboxStatus>('');
  const [items, setItems] = useState<AdminEmailStatusItem[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (filter: '' | EmailOutboxStatus) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await listAdminEmailStatus({ status: filter, limit: 50, offset: 0 });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load email outbox status.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void listAdminEmailStatus({ status: statusFilter, limit: 50, offset: 0 })
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setTotal(res.total);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to load email outbox status.');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [statusFilter]);

  return (
    <div className="space-y-6">
      <PageHead
        title="Email Delivery Status | DormioStay Admin"
        description="Status-only transactional email outbox summary."
      />

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#312E81]">Email delivery status</h1>
          <p className="mt-1 text-sm text-[#4B5563]">
            Status-only outbox summary ({total} total). Recipient, subject, body, and provider error
            details are hidden by policy.
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="small"
          onClick={() => void load(statusFilter)}
        >
          <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by delivery status">
        {STATUS_OPTIONS.map((opt) => (
          <Button
            key={opt.value || 'all'}
            type="button"
            size="small"
            variant={statusFilter === opt.value ? 'primary' : 'secondary'}
            onClick={() => {
              setIsLoading(true);
              setStatusFilter(opt.value);
            }}
          >
            {opt.label}
          </Button>
        ))}
      </div>

      {isLoading ? (
        <div className="space-y-2" aria-label="Loading email status">
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
        </div>
      ) : error ? (
        <ErrorState
          title="Unable to load email status"
          description={error}
          onRetry={() => void load(statusFilter)}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No email records"
          description="No outbox entries match the selected status."
          action={
            statusFilter ? (
              <Button
                type="button"
                variant="secondary"
                size="small"
                onClick={() => setStatusFilter('')}
              >
                Show all statuses
              </Button>
            ) : null
          }
        />
      ) : (
        <Card className="overflow-x-auto border-[#E5E2DA] bg-white p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E5E2DA] bg-[#FAF9F6] text-xs uppercase text-[#4B5563]">
              <tr>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Event category</th>
                <th className="px-4 py-3">Created (IST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E2DA]">
              {items.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-3">
                    <Badge tone={statusVariant(row.status)}>{row.status}</Badge>
                  </td>
                  <td className="px-4 py-3 font-medium text-[#312E81]">{row.event_category}</td>
                  <td className="px-4 py-3 text-[#4B5563]">{formatIst(row.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
