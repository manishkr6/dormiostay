import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Check, Clock, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { VISIT_SHARING_LABELS, type Visit } from '../../../../../visits';
import { ownerDashboardScopeKey } from '../../../lib/owner-dashboard-api';
import { cn } from '../../../lib/utils';
import { listVisits, sendVisitAction, visitsScopeKey } from '../../../lib/visits-api';
import { Button } from '../../ui/button';
import { VisitRail, VisitRailRow } from '../../visits/VisitRail';
import { Skeleton } from '../../ui/skeleton';
import { ArrowLink, CardHeading } from './overview-parts';
import { CARD, PILL, TILE, TONES } from './overview-styles';

const SHOWN = 3;

function istSlot(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Time pending';
  return `${new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date)} IST`;
}

function initials(name: string | null): string {
  const parts = (name ?? 'Student').trim().split(/\s+/).filter(Boolean);
  const letters =
    parts.length > 1 ? `${parts[0]![0]}${parts.at(-1)![0]}` : (parts[0] ?? 'ST').slice(0, 2);
  return letters.toUpperCase();
}

/** The next pending visit requests, which can be answered here. */
export function IncomingVisitsCard({
  ownerId,
  pendingCount,
}: {
  ownerId: string;
  pendingCount: number;
}) {
  const queryClient = useQueryClient();
  const [problem, setProblem] = useState<string | null>(null);
  // Stays in place after it was accepted, so the answer is visible; the list itself drops it.
  const [accepted, setAccepted] = useState<Visit | null>(null);
  const viewer = { role: 'owner' as const, userId: ownerId };
  const query = useQuery({
    queryKey: [...visitsScopeKey(ownerId), 'overview-pending'],
    queryFn: ({ signal }) =>
      listVisits(viewer, { status: 'pending', limit: 100, offset: 0 }, signal),
    retry: false,
    networkMode: 'always',
    refetchOnMount: 'always',
  });
  const bySlot = (a: Visit, b: Visit) =>
    Date.parse(a.effective_scheduled_datetime) - Date.parse(b.effective_scheduled_datetime);
  const next = (query.data?.items ?? [])
    .filter((visit) => visit.id !== accepted?.id)
    .sort(bySlot)
    .slice(0, SHOWN);
  const rows = accepted ? [...next, accepted].sort(bySlot) : next;

  const answer = useMutation({
    networkMode: 'always',
    mutationFn: ({ visit, action }: { visit: Visit; action: 'accept' | 'reject' }) =>
      sendVisitAction(viewer, visit, action === 'accept' ? 'accepted' : 'rejected', { action }),
    onMutate: () => setProblem(null),
    onSuccess: (visit) => {
      if (visit.status === 'accepted') setAccepted(visit);
    },
    onError: (error) =>
      setProblem(
        error instanceof Error ? error.message : 'Could not update the visit. Please try again.',
      ),
    // Also after a failure: the visit may have changed on the server.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: visitsScopeKey(ownerId) }),
        queryClient.invalidateQueries({ queryKey: ownerDashboardScopeKey(ownerId) }),
      ]),
  });

  return (
    <section aria-labelledby="incoming-visits-heading" className={CARD}>
      <CardHeading
        id="incoming-visits-heading"
        icon={CalendarClock}
        tone="amber"
        title="Incoming visit requests"
        pill={
          <span className={cn(PILL, pendingCount > 0 ? TONES.amber : TONES.slate)}>
            {pendingCount} pending
          </span>
        }
        action={<ArrowLink to="/owner/visits">View all visits</ArrowLink>}
      />

      {problem && (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-error/30 bg-error-bg px-3 py-2 text-xs font-medium text-error-text"
        >
          {problem}
        </p>
      )}

      {query.isPending ? (
        <Skeleton label="Loading visit requests" className="mt-3 h-16 w-full rounded-xl" />
      ) : query.isError && !query.data ? (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-[#FEF3C7]/60 px-3.5 py-2.5 text-xs font-medium text-[#92400E]"
        >
          Couldn’t load your visit requests.
          <Button variant="secondary" size="small" onClick={() => void query.refetch()}>
            Try again
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <p className="mt-3 max-w-none! rounded-xl border border-dashed border-[#DDD8EB] bg-[#FAF9FD] px-4 py-3.5 text-xs font-medium text-[#475569]">
          No pending visit requests right now.
        </p>
      ) : (
        <VisitRail className="mt-3">
          <ul className="space-y-2.5">
            {rows.map((visit) => {
              const name = visit.tenant_name ?? 'Student';
              const busy = answer.isPending && answer.variables.visit.id === visit.id;
              return (
                <VisitRailRow
                  key={visit.id}
                  at={visit.effective_scheduled_datetime}
                  status={visit.status}
                >
                  <div
                    className={cn(
                      TILE,
                      'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between lg:max-xl:flex-col lg:max-xl:items-stretch',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#EFEAFE] to-[#E2DCFB] text-xs font-bold text-[#4338CA] shadow-sm ring-2 ring-white"
                      >
                        {initials(visit.tenant_name)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold leading-5 text-[#1E1B4B]">
                          {name}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <p className="line-clamp-2 text-xs leading-4 text-[#475569]">
                            {visit.property_name ?? 'Property'}
                          </p>
                          {visit.room_sharing_type && (
                            <span className={cn(PILL, 'bg-[#F0EDFD] text-[#4338CA]')}>
                              {VISIT_SHARING_LABELS[visit.room_sharing_type]}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 flex items-center gap-1 text-[11.5px] text-[#64748B]">
                          <Clock aria-hidden="true" className="h-3 w-3 shrink-0 text-[#94A3B8]" />
                          {istSlot(visit.effective_scheduled_datetime)}
                        </p>
                      </div>
                    </div>
                    {visit.status === 'accepted' ? (
                      <p
                        role="status"
                        className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[#0F766E]"
                      >
                        <Check aria-hidden="true" className="h-4 w-4" />
                        Visit accepted
                      </p>
                    ) : (
                      <div className="flex w-full shrink-0 gap-2 sm:w-auto">
                        <Button
                          size="small"
                          loading={busy && answer.variables.action === 'accept'}
                          disabled={answer.isPending}
                          aria-label={`Accept visit from ${name}`}
                          onClick={() => answer.mutate({ visit, action: 'accept' })}
                          className="min-h-[42px]! min-w-0 flex-1 justify-center whitespace-nowrap rounded-xl! bg-[#5B3FF6]! px-4! text-xs! text-white! shadow-sm transition! enabled:hover:bg-[#4B31E0]! motion-safe:enabled:hover:-translate-y-px sm:min-h-9! sm:flex-initial lg:max-xl:flex-1"
                        >
                          Accept
                        </Button>
                        <Button
                          variant="secondary"
                          size="small"
                          loading={busy && answer.variables.action === 'reject'}
                          disabled={answer.isPending}
                          aria-label={`Decline visit from ${name}`}
                          onClick={() => answer.mutate({ visit, action: 'reject' })}
                          className="min-h-[42px]! min-w-0 flex-1 justify-center whitespace-nowrap rounded-xl! border-[#E2E0EC]! px-4! text-xs! text-[#475569]! transition! enabled:hover:border-[#FECACA]! enabled:hover:bg-[#FEF2F2]! enabled:hover:text-[#DC2626]! sm:min-h-9! sm:flex-initial lg:max-xl:flex-1"
                        >
                          Decline
                        </Button>
                      </div>
                    )}
                  </div>
                </VisitRailRow>
              );
            })}
          </ul>
        </VisitRail>
      )}

      <p className="mt-3 flex max-w-none! items-center gap-2 rounded-xl border border-[#EAE7F2] bg-[#F7F6FB] px-3.5 py-2 text-[11.5px] leading-4 text-[#475569]">
        <ShieldCheck
          aria-hidden="true"
          className="h-4.5 w-4.5 shrink-0 fill-[#059669] text-white"
        />
        Your phone number is shared only after you accept a visit request.
      </p>
    </section>
  );
}
