// Ordering and duplicate protection below the pages, where no button state can hide a gap.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactNode } from 'react';
import {
  DAY,
  held,
  json,
  OWNER,
  PHONE,
  PROPERTY,
  ROOM,
  settle,
  TENANT,
  uuid,
  VisitServer,
  type Call,
  type ServerVisit,
} from '../test-utils/visit-harness';
import { logoutApi, type UserResponse } from './auth-api';
import { useVisitsSession } from './visits-session';

let server: VisitServer;
beforeEach(() => {
  server = new VisitServer();
  server.install();
});
afterEach(() => vi.restoreAllMocks());

function open(user: UserResponse) {
  server.user = user;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  return renderHook(() => useVisitsSession(user), { wrapper }).result.current[0];
}
const isList = (call: Call) => call.method === 'GET' && call.path === '/visits';
const payload = () => ({
  property_id: PROPERTY,
  room_configuration_id: null,
  requested_datetime: new Date(Date.now() + DAY).toISOString(),
  message: null,
});
const page = (...visits: unknown[]) => json({ items: visits, total: visits.length });

type Raw = Record<string, unknown>;
type RawEvent = Record<string, unknown>;

describe('VisitsSession', () => {
  it('sends one write however often an action or request is repeated', async () => {
    const visit = server.add('pending', { property_id: uuid(3, 9) });
    const session = open(OWNER);
    await session.scan(undefined);
    await Promise.all([
      session.act(visit.id, 'accept'),
      session.act(visit.id, 'accept'),
      session.act(visit.id, 'reject'),
    ]);
    expect(server.writes.map((w) => w.body)).toEqual([{ action: 'accept' }]);

    const tenant = open(TENANT);
    await tenant.scan(undefined);
    server.calls.length = 0;
    const body = payload();
    await Promise.all([tenant.request(body), tenant.request(body)]);
    expect(server.writes).toHaveLength(1);
  });

  it('keeps a newer state when a read that began earlier answers later', async () => {
    const visit = server.add('pending');
    const session = open(OWNER);
    await session.scan(undefined);
    const old = held();
    const before = page(server.view(visit));
    server.intercept = (call) => (isList(call) ? old.promise : undefined);
    const reading = session.scan(undefined);
    server.intercept = () => undefined;
    await session.act(visit.id, 'accept');
    await old.release(before);
    await reading;
    expect(session.getSnapshot().known[visit.id]!.visit.status).toBe('accepted');
  });

  it('never takes a visit back to the answer of a slower action', async () => {
    const visit = server.add('pending');
    const session = open(OWNER);
    await session.scan(undefined);
    const answer = held();
    let commit!: () => Response;
    server.intercept = (call, proceed) => {
      if (call.method !== 'PATCH') return undefined;
      commit = proceed;
      return answer.promise;
    };
    const acting = session.act(visit.id, 'accept');
    await settle();
    const accepted = commit();
    server.move(visit, 'tenant', 'cancel', 'cancelled');
    await session.scan(undefined);
    await answer.release(accepted);
    await acting;
    const snapshot = session.getSnapshot();
    expect(snapshot.known[visit.id]!.visit.status).toBe('cancelled');
    expect(snapshot.notices[visit.id]).toBe('Saved. Status: Cancelled.');
  });

  it('keeps the more cautious contact details of two overlapping answers', async () => {
    const visit = server.add('accepted');
    const session = open(TENANT);
    const old = held();
    const full = page(server.view(visit));
    server.intercept = (call) => (isList(call) ? old.promise : undefined);
    const reading = session.scan(undefined);
    visit.hidden = true;
    server.intercept = () => undefined;
    await session.scan(undefined);
    await old.release(full);
    await reading;
    expect(session.getSnapshot().known[visit.id]!.visit).toMatchObject({
      property_name: null,
      property_slug: null,
      owner_phone: null,
    });
  });

  it('reports a filtered scan as incomplete when visits moved between its pages', async () => {
    for (let i = 0; i < 101; i += 1) server.add('pending');
    const session = open(OWNER);
    // Every second page is read after one visit has left the filter.
    server.intercept = (call) => {
      if (isList(call) && call.query.get('offset') === '100') {
        const full = server.visits.filter((v) => v.status === 'pending');
        return json({ items: [server.view(full[0]!)], total: 101 });
      }
      return undefined;
    };
    const scan = await session.scan('pending');
    expect(scan).toMatchObject({ complete: false, total: 101 });
    expect(scan.ids).toHaveLength(100);
    expect(server.calls.filter(isList)).toHaveLength(4);
  });

  it('never takes an older visit for the result of a lost request', async () => {
    const body = payload();
    server.add('cancelled', {
      property_id: PROPERTY,
      requested_datetime: body.requested_datetime,
    });
    const session = open(TENANT);
    await session.scan(undefined);
    server.intercept = (call) =>
      call.method === 'POST' && call.path === '/visits'
        ? Promise.reject(new TypeError('Failed to fetch'))
        : undefined;
    await session.request(body);
    expect(session.getSnapshot().requests[PROPERTY]!.problem!.locked).toBe(true);
    await session.checkRequest(PROPERTY);
    const request = session.getSnapshot().requests[PROPERTY]!;
    expect(request.sentId).toBeNull();
    expect(request.problem!.message).toMatch(/We found no visit request/);
  });

  it('drops everything as soon as signing out begins, before the server answers', async () => {
    const visit = server.add('accepted');
    const lost = server.add('pending');
    const session = open(TENANT);
    await session.scan(undefined);
    session.setDraft(visit.id, { note: 'private' });
    session.setRequestDraft(PROPERTY, { message: 'private too' });
    server.intercept = (call) =>
      call.method === 'PATCH' ? Promise.reject(new TypeError('Failed to fetch')) : undefined;
    await session.act(lost.id, 'cancel');
    // Everything that must disappear is really there first.
    const before = session.getSnapshot();
    expect(Object.keys(before.known).sort()).toEqual([visit.id, lost.id].sort());
    expect(before.known[visit.id]!.visit.owner_phone).toBe(PHONE);
    expect(before.drafts[visit.id]!.note).toBe('private');
    expect(Object.keys(before.writes)).toEqual([lost.id]);
    expect(Object.keys(before.requestDrafts)).toEqual([PROPERTY]);

    const bye = held();
    server.intercept = (call) => (call.path === '/auth/logout' ? bye.promise : undefined);
    const leaving = logoutApi();
    // Synchronously, with the sign-out request still unanswered.
    expect(session.getSnapshot()).toEqual({
      known: {},
      writes: {},
      requests: {},
      drafts: {},
      requestDrafts: {},
      notices: {},
      announcement: '',
      checking: null,
      refused: null,
    });
    await settle();
    await bye.release(json({ status: 'ok' }));
    await leaving;
    server.calls.length = 0;
    await session.act(visit.id, 'cancel');
    expect(server.writes).toHaveLength(0);
  });

  /** Holds the next write; `commit` applies it on the server and returns its answer. */
  function holdWrite() {
    const answer = held();
    const control = { answer, commit: (): Response => json({}) };
    server.intercept = (call, proceed) => {
      if (call.method === 'GET' || !call.path.startsWith('/visits')) return undefined;
      control.commit = proceed;
      return answer.promise;
    };
    return control;
  }

  it('F4: a newer approval check replaces one still in flight, whose answer is ignored', async () => {
    server.add('pending');
    const session = open(OWNER);
    await session.scan(undefined);
    const old = held();
    server.intercept = (call) => (call.path === '/users/me/profile' ? old.promise : undefined);
    const first = session.confirmApproval().then(
      () => 'approved',
      () => 'not confirmed',
    );
    await settle();
    server.intercept = () => undefined;
    server.approval = 'rejected';
    await expect(session.confirmApproval()).rejects.toThrow();
    expect(session.getSnapshot().known).toEqual({});
    await old.release(
      json({ account: { ...OWNER, owner_application_status: 'approved' }, profile: {} }),
    );
    expect(await first).toBe('not confirmed');
    expect(session.getSnapshot().known).toEqual({});
  });

  it('F1: an overlapping older read cannot restore a hidden stay, even with a later status', async () => {
    const visit = server.add('accepted');
    const session = open(TENANT);
    const old = held();
    server.intercept = (call) => (isList(call) ? old.promise : undefined);
    const reading = session.scan(undefined);
    server.intercept = () => undefined;
    visit.hidden = true;
    await session.scan(undefined);
    visit.hidden = false;
    server.move(visit, 'tenant', 'tenant_confirm_completed', 'completed');
    await old.release(page(server.view(visit)));
    await reading;
    expect(session.getSnapshot().known[visit.id]!.visit).toMatchObject({
      status: 'completed',
      property_name: null,
      owner_phone: null,
    });
  });

  it('F1: a creation answer cannot restore a stay another read has since hidden', async () => {
    const older = server.add('cancelled', { property_id: PROPERTY, property_name: 'Hill View PG' });
    const session = open(TENANT);
    await session.scan(undefined);
    const control = holdWrite();
    const requesting = session.request(payload());
    await settle();
    older.hidden = true;
    await session.scan(undefined);
    await control.answer.release(control.commit());
    await requesting;
    const { requests, known } = session.getSnapshot();
    const sent = requests[PROPERTY]!.sentId!;
    expect(known[sent]!.visit).toMatchObject({ property_name: null, property_slug: null });
    // A later read decides again.
    older.hidden = false;
    await session.scan(undefined);
    expect(session.getSnapshot().known[sent]!.visit.property_name).toBe('Hill View PG');
  });

  it('F1: an action answer cannot restore a withheld phone, until a later read does', async () => {
    const visit = server.add('accepted', {
      requested_datetime: new Date(Date.now() - DAY).toISOString(),
    });
    const session = open(TENANT);
    await session.scan(undefined);
    const control = holdWrite();
    const acting = session.act(visit.id, 'tenant-confirm-completed');
    await settle();
    server.intercept = (call) =>
      isList(call) ? page({ ...server.view(visit), owner_phone: null }) : undefined;
    await session.scan(undefined);
    await control.answer.release(control.commit());
    await acting;
    expect(session.getSnapshot().known[visit.id]).toMatchObject({
      visit: { status: 'completed', owner_phone: null },
    });
    server.intercept = () => undefined;
    await session.scan(undefined);
    expect(session.getSnapshot().known[visit.id]).toMatchObject({
      visit: { owner_phone: PHONE },
    });
  });

  it('F2: a creation answer that contradicts the same visit stays unconfirmed', async () => {
    const session = open(TENANT);
    await session.scan(undefined);
    const control = holdWrite();
    session.setRequestDraft(PROPERTY, { message: 'kept' });
    const requesting = session.request(payload());
    await settle();
    const answer = control.commit();
    const created = server.visits[0]!;
    // While the request is out, a read ties the same visit id to another stay.
    server.intercept = (call) =>
      isList(call) ? page({ ...server.view(created), property_id: uuid(3, 77) }) : undefined;
    await session.scan(undefined);
    await control.answer.release(answer);
    await requesting;
    const snapshot = session.getSnapshot();
    expect(snapshot.requests[PROPERTY]).toMatchObject({ sentId: null, problem: { locked: true } });
    expect(snapshot.requestDrafts[PROPERTY]!.message).toBe('kept');
    expect(snapshot.known[created.id]!.visit.property_id).toBe(uuid(3, 77));
  });

  it('F2: a suggestion answer that contradicts a newer read stays unconfirmed', async () => {
    const visit = server.add('pending');
    const session = open(OWNER);
    await session.scan(undefined);
    const control = holdWrite();
    session.setDraft(visit.id, { note: 'kept' });
    const mine = Date.now() + 3 * DAY;
    const acting = session.act(visit.id, 'propose-new-time', { proposedAt: mine });
    await settle();
    const answer = control.commit();
    const other = new Date(Date.now() + 5 * DAY).toISOString();
    visit.proposed_datetime = other;
    await session.scan(undefined);
    await control.answer.release(answer);
    await acting;
    const snapshot = session.getSnapshot();
    expect(snapshot.writes[visit.id]!.problem!.locked).toBe(true);
    expect(snapshot.drafts[visit.id]!.note).toBe('kept');
    expect(snapshot.known[visit.id]!.visit.proposed_datetime).toBe(other);
    expect(snapshot.notices[visit.id]).toBeUndefined();

    // The check releases it and does not claim that this suggestion was the one saved.
    server.intercept = () => undefined;
    await session.check(visit.id);
    expect(session.getSnapshot().writes[visit.id]).toBeUndefined();
    expect(session.getSnapshot().notices[visit.id]).toBe(
      'Your change was not applied. This visit’s status is now: New time suggested.',
    );
  });

  /** What the server would answer for a copy of this visit after the given changes. */
  function viewOf(visit: ServerVisit, change: (copy: ServerVisit) => void): Raw {
    const copy = { ...visit, events: [...visit.events] };
    change(copy);
    return server.view(copy);
  }

  it.each([
    [
      'a time suggested before acceptance',
      (copy: ServerVisit) => {
        copy.proposed_datetime = new Date().toISOString();
        server.move(copy, 'owner', 'propose_new_time', 'reschedule_requested');
        server.move(copy, 'tenant', 'cancel', 'cancelled');
      },
    ],
    [
      'another note for the same status',
      (copy: ServerVisit) => server.move(copy, 'owner', 'accept', 'accepted', 'Other'),
    ],
    [
      'a cancellation without acceptance',
      (copy: ServerVisit) => server.move(copy, 'tenant', 'cancel', 'cancelled'),
    ],
  ])('F2: an acceptance contradicted by %s stays unconfirmed', async (_name, change) => {
    const visit = server.add('pending');
    const session = open(OWNER);
    await session.scan(undefined);
    const control = holdWrite();
    const acting = session.act(visit.id, 'accept');
    await settle();
    const raw = viewOf(visit, change);
    const answer = control.commit();
    server.intercept = (call) => (isList(call) ? page(raw) : undefined);
    await session.scan(undefined);
    await control.answer.release(answer);
    await acting;
    expect(session.getSnapshot().writes[visit.id]?.problem?.locked).toBe(true);
    expect(session.getSnapshot().known[visit.id]!.visit.status).toBe(raw.status);
  });

  /** After each full first page, one listed visit leaves `pending`, up to `times` times. */
  function shrinkDuringScan(times: number) {
    let left = times;
    server.intercept = (call, proceed) => {
      if (!isList(call) || call.query.get('offset') !== '0' || left === 0) return undefined;
      const first = proceed();
      left -= 1;
      const leaving = server.visits.find((v) => v.status === 'pending')!;
      server.move(leaving, 'tenant', 'cancel', 'cancelled');
      return first;
    };
  }

  it('F3: a scan whose population shrank starts over instead of skipping a visit', async () => {
    for (let i = 0; i < 101; i += 1) server.add('pending');
    const oldest = server.visits.at(-1)!;
    const session = open(OWNER);
    shrinkDuringScan(1);
    const scan = await session.scan('pending');
    expect(scan).toMatchObject({ complete: true, total: 100 });
    expect(scan.ids).toContain(oldest.id);
    expect(server.calls.filter(isList).map((c) => c.query.get('offset'))).toEqual([
      '0',
      '100',
      '0',
    ]);
  });

  it('F3: a scan that never settles is bounded and reported as incomplete', async () => {
    for (let i = 0; i < 103; i += 1) server.add('pending');
    const session = open(OWNER);
    shrinkDuringScan(99);
    const scan = await session.scan('pending');
    expect(scan.complete).toBe(false);
    expect(server.calls.filter(isList)).toHaveLength(4);
  });

  // ------------------------------------------------------------------ F2: room and history facts

  const other = uuid(4, 2);
  const withRoom = (raw: Raw, room: string | null) => ({
    ...raw,
    room_configuration_id: room,
    room_sharing_type: room ? 'double' : null,
  });
  const withFirstEvent = (raw: Raw, change: RawEvent) => ({
    ...raw,
    events: (raw.events as RawEvent[]).map((event, i) =>
      i === 0 ? { ...event, ...change } : event,
    ),
  });
  /** Accepts a visit as the owner; `answer` alters the success before it is delivered. */
  async function acceptWith(
    room: string | null,
    answer: (raw: Raw) => Raw,
    meanwhile?: (raw: Raw) => Raw,
  ) {
    const visit = server.add('pending', { room_configuration_id: room });
    const session = open(OWNER);
    await session.scan(undefined);
    session.setDraft(visit.id, { note: 'kept' });
    const control = holdWrite();
    const acting = session.act(visit.id, 'accept');
    await settle();
    if (meanwhile) {
      server.intercept = (call) => (isList(call) ? page(meanwhile(server.view(visit))) : undefined);
      await session.scan(undefined);
    }
    control.commit();
    await control.answer.release(json(answer(server.view(visit))));
    await acting;
    server.intercept = () => undefined;
    return { session, visit, known: () => session.getSnapshot().known[visit.id]!.visit };
  }
  function expectUnconfirmed(session: ReturnType<typeof open>, id: string) {
    const snapshot = session.getSnapshot();
    expect(snapshot.writes[id]?.problem?.locked).toBe(true);
    expect(snapshot.drafts[id]!.note).toBe('kept');
    expect(snapshot.notices[id]).toBeUndefined();
    expect(snapshot.announcement).toBe('');
    expect(server.writes).toHaveLength(1);
  }

  it('F2: a roomless request is not confirmed while a read ties it to a room', async () => {
    const session = open(TENANT);
    await session.scan(undefined);
    session.setRequestDraft(PROPERTY, { message: 'kept' });
    const control = holdWrite();
    const requesting = session.request(payload());
    await settle();
    const answer = control.commit();
    const created = server.visits[0]!;
    server.intercept = (call) =>
      isList(call) ? page(withRoom(server.view(created), ROOM)) : undefined;
    await session.scan(undefined);
    await control.answer.release(answer);
    await requesting;
    const snapshot = session.getSnapshot();
    expect(snapshot.requests[PROPERTY]).toMatchObject({ sentId: null, problem: { locked: true } });
    expect(snapshot.requestDrafts[PROPERTY]!.message).toBe('kept');
    expect(snapshot.announcement).toBe('');
    expect(snapshot.known[created.id]!.visit.room_configuration_id).toBe(ROOM);
    // The explicit check finds the request as it was sent, without sending it again.
    server.intercept = () => undefined;
    await session.checkRequest(PROPERTY);
    expect(session.getSnapshot().requests[PROPERTY]!.sentId).toBe(created.id);
    expect(server.writes).toHaveLength(1);
  });

  it.each([
    ['a room for a roomless visit', null, (raw: Raw) => withRoom(raw, ROOM)],
    ['another room', ROOM, (raw: Raw) => withRoom(raw, other)],
    ['another note', null, (raw: Raw) => withFirstEvent(raw, { note: 'rewritten' })],
    ['another actor role', null, (raw: Raw) => withFirstEvent(raw, { actor_role: 'admin' })],
    ['another actor', null, (raw: Raw) => withFirstEvent(raw, { actor_id: OWNER.id })],
    [
      'another scheduled time',
      null,
      (raw: Raw) => withFirstEvent(raw, { scheduled_datetime: '2026-02-01T00:00:00Z' }),
    ],
    [
      'another event time',
      null,
      (raw: Raw) => withFirstEvent(raw, { created_at: '2026-02-01T00:00:00Z' }),
    ],
    ['another transition', null, (raw: Raw) => withFirstEvent(raw, { to_status: 'cancelled' })],
    ['a replaced history entry', null, (raw: Raw) => withFirstEvent(raw, { id: uuid(6, 999) })],
    [
      'one history entry twice',
      null,
      (raw: Raw) => {
        const events = raw.events as RawEvent[];
        return { ...raw, events: [...events, { ...events[0], note: 'rewritten' }] };
      },
    ],
  ])('F2: an acceptance answered with %s stays unconfirmed', async (_name, room, answer) => {
    const { session, visit, known } = await acceptWith(room, answer);
    expectUnconfirmed(session, visit.id);
    expect(known()).toMatchObject({ status: 'pending', room_configuration_id: room });
    expect(known().events).toHaveLength(1);
    expect(known().events[0]).toMatchObject({ note: null, actor_role: 'tenant' });
    // The explicit check settles it from the server's own record, without another write.
    await session.check(visit.id);
    expect(session.getSnapshot().writes[visit.id]).toBeUndefined();
    expect(known()).toMatchObject({ status: 'accepted', room_configuration_id: room });
    expect(server.writes).toHaveLength(1);
  });

  it('F2: an answer cannot bring back a room that a read showed as removed', async () => {
    // The read still saw `pending`, so the later acceptance cannot name the room any more.
    const { session, visit, known } = await acceptWith(
      ROOM,
      (raw) => withRoom(raw, ROOM),
      (raw) => withRoom(raw, null),
    );
    expectUnconfirmed(session, visit.id);
    expect(known()).toMatchObject({ status: 'pending', room_configuration_id: null });
  });

  it('F2: a slower answer of the same status is accepted without the removed room', async () => {
    const visit = server.add('pending', { room_configuration_id: ROOM });
    const session = open(OWNER);
    await session.scan(undefined);
    const control = holdWrite();
    const acting = session.act(visit.id, 'accept');
    await settle();
    const answer = control.commit();
    visit.room_configuration_id = null;
    await session.scan(undefined);
    await control.answer.release(answer);
    await acting;
    const snapshot = session.getSnapshot();
    expect(snapshot.notices[visit.id]).toBe('Saved. Status: Accepted.');
    expect(snapshot.known[visit.id]!.visit).toMatchObject({
      status: 'accepted',
      room_configuration_id: null,
      room_sharing_type: null,
    });
  });

  it.each([
    ['the same room', ROOM, (raw: Raw) => raw, ROOM],
    ['a removed room', ROOM, (raw: Raw) => withRoom(raw, null), null],
    ['no room', null, (raw: Raw) => raw, null],
    [
      'the same history written differently',
      null,
      (raw: Raw) => ({
        ...raw,
        events: (raw.events as RawEvent[])
          .map((event) => ({
            ...event,
            id: String(event.id).toUpperCase(),
            actor_id: String(event.actor_id).toUpperCase(),
            created_at: String(event.created_at).replace('Z', '+00:00'),
          }))
          .reverse(),
      }),
      null,
    ],
  ])('F2: an acceptance answered with %s is saved', async (_name, room, answer, expected) => {
    const { session, visit, known } = await acceptWith(room, answer);
    expect(session.getSnapshot().notices[visit.id]).toBe('Saved. Status: Accepted.');
    expect(known()).toMatchObject({ status: 'accepted', room_configuration_id: expected });
    expect(known().events).toHaveLength(2);
  });

  it.each([
    ['gives a roomless visit a room', null, (raw: Raw) => withRoom(raw, ROOM)],
    ['changes the room', ROOM, (raw: Raw) => withRoom(raw, other)],
    ['rewrites history', null, (raw: Raw) => withFirstEvent(raw, { note: 'rewritten' })],
  ])('F2: a read that %s is refused and unlocks nothing', async (_name, room, change) => {
    const visit = server.add('pending', { room_configuration_id: room });
    const session = open(OWNER);
    await session.scan(undefined);
    const before = session.getSnapshot().known[visit.id]!.visit;
    server.intercept = (call) =>
      call.method === 'PATCH' ? Promise.reject(new TypeError('Failed to fetch')) : undefined;
    await session.act(visit.id, 'accept');
    server.move(visit, 'owner', 'accept', 'accepted');
    server.intercept = (call) => (isList(call) ? page(change(server.view(visit))) : undefined);
    await session.check(visit.id);
    const snapshot = session.getSnapshot();
    expect(snapshot.known[visit.id]!.visit).toEqual(before);
    expect(snapshot.writes[visit.id]!.problem!.locked).toBe(true);
    // An honest later read settles it.
    server.intercept = () => undefined;
    await session.check(visit.id);
    expect(session.getSnapshot().known[visit.id]!.visit.status).toBe('accepted');
    expect(session.getSnapshot().writes[visit.id]).toBeUndefined();
  });

  it('F2: an answer that adds history without a status change stays unconfirmed', async () => {
    const visit = server.add('pending');
    const session = open(OWNER);
    await session.scan(undefined);
    session.setDraft(visit.id, { note: 'kept' });
    const control = holdWrite();
    const acting = session.act(visit.id, 'accept');
    await settle();
    control.commit();
    await session.scan(undefined);
    const raw: Raw = server.view(visit);
    const events = raw.events as RawEvent[];
    await control.answer.release(
      json({ ...raw, events: [...events, { ...events[1], id: uuid(6, 999) }] }),
    );
    await acting;
    expectUnconfirmed(session, visit.id);
    expect(session.getSnapshot().known[visit.id]!.visit.events).toHaveLength(2);
  });

  it('F2: rewritten history is noticed even after the stay was hidden meanwhile', async () => {
    const visit = server.add('pending');
    const session = open(TENANT);
    await session.scan(undefined);
    session.setDraft(visit.id, { note: 'kept' });
    const control = holdWrite();
    const acting = session.act(visit.id, 'cancel');
    await settle();
    visit.hidden = true;
    await session.scan(undefined);
    visit.hidden = false;
    control.commit();
    await control.answer.release(json(withFirstEvent(server.view(visit), { note: 'rewritten' })));
    await acting;
    expectUnconfirmed(session, visit.id);
    expect(session.getSnapshot().known[visit.id]!.visit).toMatchObject({
      property_name: null,
      events: [],
    });
  });

  it('F2: an overlapping older read cannot bring back a removed room', async () => {
    const visit = server.add('pending', { room_configuration_id: ROOM });
    const session = open(OWNER);
    const old = held();
    const before = page(server.view(visit));
    server.intercept = (call) => (isList(call) ? old.promise : undefined);
    const reading = session.scan(undefined);
    server.intercept = () => undefined;
    visit.room_configuration_id = null;
    await session.scan(undefined);
    await old.release(before);
    await reading;
    expect(session.getSnapshot().known[visit.id]!.visit).toMatchObject({
      room_configuration_id: null,
      room_sharing_type: null,
    });
  });

  it('F2: a lost request is still found after its room was removed', async () => {
    const session = open(TENANT);
    await session.scan(undefined);
    server.intercept = (call, proceed) => {
      if (call.method !== 'POST' || call.path !== '/visits') return undefined;
      proceed();
      return Promise.reject(new TypeError('Failed to fetch'));
    };
    await session.request({ ...payload(), room_configuration_id: ROOM });
    const created = server.visits[0]!;
    created.room_configuration_id = null;
    server.move(created, 'tenant', 'cancel', 'cancelled');
    await session.checkRequest(PROPERTY);
    expect(session.getSnapshot().requests[PROPERTY]!.sentId).toBe(created.id);
    expect(server.writes).toHaveLength(1);
  });

  // --------------------------------------------------------------- F2: the complete history

  const oneMicrosecondLater = (iso: unknown) => String(iso).replace(/(\.\d{3})Z$/, '$1001Z');
  const withLastEvent = (raw: Raw, change: RawEvent) => ({
    ...raw,
    events: (raw.events as RawEvent[]).map((event, i, all) =>
      i === all.length - 1 ? { ...event, ...change } : event,
    ),
  });

  it.each([
    ['an empty history', (raw: Raw) => ({ ...raw, events: [] })],
    ['a claim that the listing is hidden from its owner', hideFromOwner],
    [
      'a second creation under another id',
      (raw: Raw) => {
        const events = raw.events as RawEvent[];
        return { ...raw, events: [...events, { ...events[0], id: uuid(6, 999) }] };
      },
    ],
    [
      'a creation time one microsecond later',
      (raw: Raw) =>
        withFirstEvent(raw, {
          created_at: oneMicrosecondLater((raw.events as RawEvent[])[0]!.created_at),
        }),
    ],
    [
      'a transition made by someone else',
      (raw: Raw) => withLastEvent(raw, { actor_id: uuid(2, 9) }),
    ],
    [
      'a note that was not sent',
      (raw: Raw) => ({ ...withLastEvent(raw, { note: 'Other' }), owner_response_note: 'Other' }),
    ],
  ])('F2: an acceptance answered with %s stays unconfirmed', async (_name, answer) => {
    const { session, visit, known } = await acceptWith(null, answer);
    expectUnconfirmed(session, visit.id);
    expect(known().status).toBe('pending');
    expect(known().property_name).toBe('Stay 1');
    expect(known().events).toHaveLength(1);
    await session.check(visit.id);
    expect(session.getSnapshot().writes[visit.id]).toBeUndefined();
    expect(known()).toMatchObject({ status: 'accepted' });
    expect(server.writes).toHaveLength(1);
  });
  function hideFromOwner(raw: Raw): Raw {
    return { ...raw, property_name: null, property_slug: null, events: [] };
  }

  it('F2: an empty history never replaces the baseline a rewritten one is compared with', async () => {
    const visit = server.add('accepted');
    const session = open(OWNER);
    await session.scan(undefined);
    const before = session.getSnapshot().known;
    for (const bad of [
      { ...server.view(visit), events: [] },
      withFirstEvent(server.view(visit), { id: uuid(6, 999) }),
    ]) {
      server.intercept = (call) => (isList(call) ? page(bad) : undefined);
      await expect(session.scan(undefined)).rejects.toThrow();
      expect(session.getSnapshot().known).toEqual(before);
    }
  });

  it('F2: a check that answers with an empty history keeps the lock', async () => {
    const visit = server.add('pending');
    const session = open(OWNER);
    await session.scan(undefined);
    session.setDraft(visit.id, { note: 'kept' });
    server.intercept = (call) =>
      call.method === 'PATCH' ? Promise.reject(new TypeError('Failed to fetch')) : undefined;
    await session.act(visit.id, 'accept');
    server.move(visit, 'owner', 'accept', 'accepted');
    server.intercept = (call) =>
      isList(call) ? page({ ...server.view(visit), events: [] }) : undefined;
    await session.check(visit.id);
    expectUnconfirmed(session, visit.id);
  });

  it.each([
    ['the same history', () => undefined, true],
    [
      'further steps',
      (copy: ServerVisit) => server.move(copy, 'tenant', 'cancel', 'cancelled', 'Found a room'),
      true,
    ],
    ['another history entry', (raw: Raw) => withLastEvent(raw, { id: uuid(6, 999) }), false],
    [
      'an event time one microsecond later',
      (raw: Raw) => withLastEvent(raw, { created_at: oneMicrosecondLater(raw.created_at) }),
      false,
    ],
  ] as const)(
    'F2: history known before a stay was hidden is still compared when it returns with %s',
    async (_name, change, accepted) => {
      const visit = server.add('accepted');
      const session = open(TENANT);
      await session.scan(undefined);
      visit.hidden = true;
      await session.scan(undefined);
      // The retained comparison data is not part of what pages can see.
      expect(session.getSnapshot().known[visit.id]!.visit).toMatchObject({
        property_name: null,
        owner_phone: null,
        events: [],
      });
      expect(JSON.stringify(session.getSnapshot())).not.toMatch(/Stay 1|98765|"accept"/);
      visit.hidden = false;
      if (_name === 'further steps') (change as (copy: ServerVisit) => void)(visit);
      const raw = accepted ? server.view(visit) : (change as (raw: Raw) => Raw)(server.view(visit));
      server.intercept = (call) => (isList(call) ? page(raw) : undefined);
      const reading = session.scan(undefined);
      await (accepted ? reading : expect(reading).rejects.toThrow());
      expect(session.getSnapshot().known[visit.id]!.visit.property_name).toBe(
        accepted ? 'Stay 1' : null,
      );
    },
  );

  it.each([
    [
      'skips a status seen while it was hidden',
      (copy: ServerVisit) => server.move(copy, 'tenant', 'cancel', 'cancelled'),
      false,
    ],
    [
      'gives that status another note',
      (copy: ServerVisit) => {
        server.move(copy, 'owner', 'accept', 'accepted');
        server.move(copy, 'owner', 'cancel', 'cancelled', 'Closed');
      },
      false,
    ],
    [
      'includes it',
      (copy: ServerVisit) => {
        server.move(copy, 'owner', 'accept', 'accepted', 'Ring the bell');
        server.move(copy, 'owner', 'cancel', 'cancelled', 'Closed');
      },
      true,
    ],
  ] as const)('F2: a history that %s after a hidden spell', async (_name, steps, accepted) => {
    const visit = server.add('pending', { hidden: true });
    const session = open(TENANT);
    await session.scan(undefined);
    const accept = viewOf(visit, (copy) =>
      server.move(copy, 'owner', 'accept', 'accepted', 'Ring the bell'),
    );
    const cancel = viewOf(visit, (copy) => {
      server.move(copy, 'owner', 'accept', 'accepted', 'Ring the bell');
      server.move(copy, 'owner', 'cancel', 'cancelled', 'Closed');
    });
    for (const raw of [accept, cancel]) {
      server.intercept = (call) => (isList(call) ? page(raw) : undefined);
      await session.scan(undefined);
    }
    const shown = viewOf(visit, (copy) => {
      copy.hidden = false;
      steps(copy);
      copy.owner_response_note = 'Closed';
    });
    // The first variant was cancelled by the student, so its history holds no owner note.
    if (_name.startsWith('skips')) shown.owner_response_note = null;
    server.intercept = (call) => (isList(call) ? page(shown) : undefined);
    const reading = session.scan(undefined);
    await (accepted ? reading : expect(reading).rejects.toThrow());
  });

  it('F2: a history changed after signing out and in again is not compared with the old one', async () => {
    const visit = server.add('accepted');
    const session = open(TENANT);
    await session.scan(undefined);
    session.end();
    const raw = withLastEvent(server.view(visit), { id: uuid(6, 999) });
    server.intercept = (call) => (isList(call) ? page(raw) : undefined);
    await session.scan(undefined);
    expect(session.getSnapshot().known[visit.id]!.visit.events).toHaveLength(2);
  });

  it.each([
    ['another note', (raw: Raw) => withLastEvent(raw, { note: 'Other' })],
    [
      'the owner as its author',
      (raw: Raw) => withLastEvent(raw, { actor_role: 'owner', actor_id: OWNER.id }),
    ],
  ])('F2: a tenant cancellation answered with %s stays unconfirmed', async (_name, answer) => {
    const visit = server.add('accepted');
    const session = open(TENANT);
    await session.scan(undefined);
    server.intercept = (call, proceed) =>
      call.method === 'PATCH'
        ? proceed()
            .json()
            .then((raw: Raw) => json(answer(raw)))
        : undefined;
    await session.act(visit.id, 'cancel');
    expect(session.getSnapshot().writes[visit.id]?.problem?.locked).toBe(true);
    expect(session.getSnapshot().known[visit.id]!.visit.status).toBe('accepted');
    expect(server.writes).toHaveLength(1);
  });

  it.each([
    ['the same history', undefined, 'Stay 1'],
    ['another history entry', { id: uuid(6, 999) }, null],
  ])(
    'F2: history known only from an answer behind a newer hidden read is compared with %s',
    async (_name, change, name) => {
      const visit = server.add('reschedule_requested', { hidden: true });
      const session = open(TENANT);
      await session.scan(undefined);
      const control = holdWrite();
      const acting = session.act(visit.id, 'confirm-new-time');
      await settle();
      visit.hidden = false;
      const answer = control.commit();
      visit.hidden = true;
      server.move(visit, 'owner', 'cancel', 'cancelled');
      server.intercept = (call) => (isList(call) ? page(server.view(visit)) : undefined);
      await session.scan(undefined);
      await control.answer.release(answer);
      await acting;
      const shown = () => session.getSnapshot().known[visit.id]!.visit;
      expect(shown()).toMatchObject({ status: 'cancelled', property_name: null, events: [] });
      visit.hidden = false;
      const raw = server.view(visit);
      const events = raw.events as RawEvent[];
      const changed = events.map((event) =>
        event.action === 'confirm_new_time' ? { ...event, ...change } : event,
      );
      server.intercept = (call) => (isList(call) ? page({ ...raw, events: changed }) : undefined);
      const reading = session.scan(undefined);
      await (name ? reading : expect(reading).rejects.toThrow());
      expect(shown().property_name).toBe(name);
    },
  );

  it.each([
    ['completed', 'completed', 'tenant_confirm_completed', 'tenant'],
    ['confirmed', 'confirmed', 'confirm_new_time', 'tenant'],
  ] as const)(
    'F2: an owner note cannot change when a hidden visit becomes %s',
    async (_name, to, action, role) => {
      const visit = server.add(to === 'confirmed' ? 'reschedule_requested' : 'accepted', {
        hidden: true,
      });
      const session = open(TENANT);
      await session.scan(undefined);
      server.move(visit, role, action, to);
      const raw = server.view(visit);
      server.intercept = (call) =>
        isList(call) ? page({ ...raw, owner_response_note: 'Other' }) : undefined;
      await expect(session.scan(undefined)).rejects.toThrow();
      server.intercept = (call) => (isList(call) ? page(raw) : undefined);
      await session.scan(undefined);
      expect(session.getSnapshot().known[visit.id]!.visit.status).toBe(to);
    },
  );

  it('F2: history first shown after a hidden spell is kept for comparison', async () => {
    const visit = server.add('accepted', { hidden: true });
    const session = open(TENANT);
    await session.scan(undefined);
    visit.hidden = false;
    await session.scan(undefined);
    visit.hidden = true;
    await session.scan(undefined);
    visit.hidden = false;
    const raw = withLastEvent(server.view(visit), { id: uuid(6, 999) });
    server.intercept = (call) => (isList(call) ? page(raw) : undefined);
    await expect(session.scan(undefined)).rejects.toThrow();
  });

  // ------------------------------------------------------------------- accessible announcement

  async function cancelled(extra: Partial<ServerVisit> = {}) {
    const visit = server.add('accepted', extra);
    const session = open(TENANT);
    await session.scan(undefined);
    await session.act(visit.id, 'cancel');
    const announcement = () => session.getSnapshot().announcement;
    expect(announcement()).toBe('Stay 1. Saved. Status: Cancelled.');
    return { visit, session, announcement };
  }

  it('announcement: a late answer does not bring back a concealed stay', async () => {
    const { visit, session, announcement } = await cancelled();
    const late = held();
    const visible = page(server.view(visit));
    server.intercept = (call) => (isList(call) ? late.promise : undefined);
    const reading = session.scan(undefined);
    await settle();
    visit.hidden = true;
    server.intercept = () => undefined;
    await session.scan(undefined);
    expect(announcement()).toBe('');
    await late.release(visible);
    await reading;
    expect(announcement()).toBe('');
    // Nor does the stay itself becoming visible again: the message was about an earlier moment.
    visit.hidden = false;
    await session.scan(undefined);
    expect(announcement()).toBe('');
  });

  it('announcement: a late action answer names no stay a read has concealed', async () => {
    const visit = server.add('accepted');
    const session = open(TENANT);
    await session.scan(undefined);
    const control = holdWrite();
    const acting = session.act(visit.id, 'cancel');
    await settle();
    const answer = control.commit();
    visit.hidden = true;
    server.intercept = (call) => (isList(call) ? page(server.view(visit)) : undefined);
    await session.scan(undefined);
    await control.answer.release(answer);
    await acting;
    expect(session.getSnapshot().announcement).toBe('Visit. Saved. Status: Cancelled.');
    visit.hidden = false;
    server.intercept = () => undefined;
    await session.scan(undefined);
    expect(session.getSnapshot().announcement).toBe('Visit. Saved. Status: Cancelled.');
  });

  it('announcement: another visit to the same stay can show that it is concealed', async () => {
    const old = server.add('cancelled', { property_id: PROPERTY, property_name: 'Stay 1' });
    const { session, announcement } = await cancelled({
      property_id: PROPERTY,
      property_name: 'Stay 1',
    });
    const hidden = server.view({ ...old, hidden: true });
    server.intercept = (call) => (isList(call) ? page(hidden) : undefined);
    await session.scan(undefined);
    expect(announcement()).toBe('');
  });

  it('announcement: it follows its own visit, not others, and a same-status read keeps it', async () => {
    const other = server.add('accepted', { property_name: 'Other', hidden: true });
    const visit = server.add('accepted', { property_name: 'Stay 1' });
    const session = open(TENANT);
    await session.scan(undefined);
    await session.act(visit.id, 'cancel');
    server.move(other, 'owner', 'cancel', 'cancelled');
    await session.scan(undefined);
    expect(session.getSnapshot().known[other.id]!.visit.status).toBe('cancelled');
    expect(session.getSnapshot().announcement).toBe('Stay 1. Saved. Status: Cancelled.');
  });

  it('announcement: a sent request is announced until its visit moves on', async () => {
    const session = open(TENANT);
    await session.scan(undefined);
    await session.request(payload());
    await session.scan(undefined);
    expect(session.getSnapshot().announcement).toBe('Your visit request was sent.');
    server.move(server.visits[0]!, 'owner', 'accept', 'accepted');
    await session.scan(undefined);
    expect(session.getSnapshot().announcement).toBe('');
  });

  it('announcement: a request answered after its visit moved on is still announced', async () => {
    const session = open(TENANT);
    await session.scan(undefined);
    const answer = held();
    let commit!: () => Response;
    server.intercept = (call, proceed) => {
      if (call.method !== 'POST') return undefined;
      commit = proceed;
      return answer.promise;
    };
    const sending = session.request(payload());
    await settle();
    const created = commit();
    server.move(server.visits[0]!, 'owner', 'accept', 'accepted');
    await session.scan(undefined);
    await answer.release(created);
    await sending;
    await session.scan(undefined);
    expect(session.getSnapshot().announcement).toBe('Your visit request was sent.');
  });

  it('announcement: a stay visible again is named, whatever an older answer concealed', async () => {
    const same = { property_id: PROPERTY, property_name: 'Stay 1' };
    const old = server.add('cancelled', { ...same, hidden: true });
    const visit = server.add('accepted', same);
    const session = open(TENANT);
    for (const one of [old, visit]) {
      server.intercept = (call) => (isList(call) ? page(server.view(one)) : undefined);
      await session.scan(undefined);
    }
    await session.act(visit.id, 'cancel');
    await session.scan(undefined);
    expect(session.getSnapshot().announcement).toBe('Stay 1. Saved. Status: Cancelled.');
  });
});
