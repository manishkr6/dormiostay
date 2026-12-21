import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { isActiveVisitStatus, type Visit } from '../../../../visits';
import { VisitCard } from '../../components/visits/VisitCard';
import { VisitsPageFrame } from '../../components/visits/VisitsPageFrame';
import { EmptyState } from '../../components/ui/empty-state';
import { useAuth } from '../../lib/auth-store';
import type { UserResponse } from '../../lib/auth-api';
import { useMediaQuery } from '../../lib/use-media-query';
import { useNow } from '../../lib/visit-form';
import { allVisitsQueryKey } from '../../lib/visits-api';
import { useVisitsSession } from '../../lib/visits-session';

export function TenantVisitsPage() {
  const { user, status } = useAuth();
  if (status !== 'authenticated' || user?.role !== 'tenant') return null;
  return <TenantVisits key={`${user.id}:${user.status}`} user={user} />;
}

const time = (visit: Visit) => Date.parse(visit.effective_scheduled_datetime);

function TenantVisits({ user }: { user: UserResponse }) {
  const [session, snapshot] = useVisitsSession(user);
  const now = useNow();
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const query = useQuery({
    queryKey: allVisitsQueryKey(user.id),
    queryFn: ({ signal }) => session.scan(undefined, signal),
    enabled: snapshot.refused === null,
    retry: false,
    networkMode: 'always',
    refetchOnMount: 'always',
  });
  const visits = (query.data?.ids ?? []).flatMap((id) => snapshot.known[id]?.visit ?? []);
  const upcoming = visits
    .filter((visit) => isActiveVisitStatus(visit.status))
    .sort((a, b) => time(a) - time(b));
  const past = visits
    .filter((visit) => !isActiveVisitStatus(visit.status))
    .sort((a, b) => time(b) - time(a));
  const complete = query.data?.complete === true;

  const card = (visit: Visit) => (
    <li key={visit.id}>
      <VisitCard
        visit={visit}
        write={snapshot.writes[visit.id]}
        draft={session.draft(visit.id)}
        notice={snapshot.notices[visit.id]}
        checking={snapshot.checking}
        session={session}
        now={now}
        isDesktop={isDesktop}
        contactConfirmed={!query.isError}
        canRequestAgain={
          complete &&
          !query.isError &&
          !isActiveVisitStatus(visit.status) &&
          visit.property_slug !== null &&
          session.activeVisitFor(visit.property_id) === null
        }
      />
    </li>
  );

  return (
    <VisitsPageFrame
      title="My visits"
      intro="Follow your visit requests and reply to owners. All times are in India Standard Time."
      snapshot={snapshot}
      session={session}
      query={query}
      incomplete={query.data !== undefined && !complete}
    >
      {visits.length === 0 ? (
        <EmptyState
          title="No visits yet"
          description="Open a stay you like and choose “Request a visit” to pick a time."
          action={
            <Link
              to="/search"
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-primary-600 px-5 text-sm font-semibold text-white hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2"
            >
              Browse stays
            </Link>
          }
        />
      ) : (
        <>
          <section aria-labelledby="upcoming-visits" className="space-y-3">
            <h2
              id="upcoming-visits"
              className="font-heading text-xl font-semibold text-primary-900"
            >
              Upcoming and open ({upcoming.length})
            </h2>
            {upcoming.length === 0 ? (
              <p className="text-sm text-muted">No open visits right now.</p>
            ) : (
              <ul className="space-y-3">{upcoming.map(card)}</ul>
            )}
          </section>
          {past.length > 0 && (
            <section aria-labelledby="past-visits" className="space-y-3">
              <h2 id="past-visits" className="font-heading text-xl font-semibold text-primary-900">
                Past ({past.length})
              </h2>
              <ul className="space-y-3">{past.map(card)}</ul>
            </section>
          )}
        </>
      )}
    </VisitsPageFrame>
  );
}
