// T-30 owner journeys over the real router, auth provider and API client.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { istDateInput, istTimeInput } from '../../../../visits';
import {
  apiError,
  DAY,
  focusWindow,
  remountPage,
  held,
  HOUR,
  json,
  OWNER,
  pause,
  renderApp,
  ROOM,
  settle,
  signIn,
  signOut,
  uuid,
  VisitServer,
  type Call,
} from '../../test-utils/visit-harness';

let server: VisitServer;
beforeEach(() => {
  server = new VisitServer();
  server.user = OWNER;
  server.install();
});
afterEach(async () => {
  cleanup();
  await settle(0);
  vi.restoreAllMocks();
});

const isPatch = (call: Call) => call.method === 'PATCH';
const isList = (call: Call) => call.method === 'GET' && call.path === '/visits';
const failed = () => Promise.reject(new TypeError('Failed to fetch'));
const past = () => new Date(Date.now() - HOUR).toISOString();
const openPage = () => renderApp('/owner/visits');
const card = (stay: string) =>
  screen
    .getAllByText(stay)
    .map((el) => el.closest('article'))
    .find((el): el is HTMLElement => el !== null)!;
const button = (label: string, stay = 'Stay 1') =>
  screen.getByRole('button', { name: `${label}: Asha Rai, ${stay}` });
const findButton = (label: string, stay = 'Stay 1') =>
  screen.findByRole('button', { name: `${label}: Asha Rai, ${stay}` });
/** Visit actions only: “Report this user” is offered in every state and is checked separately. */
const visitActionButtons = (article: { queryAllByRole: (role: 'button') => HTMLElement[] }) =>
  article.queryAllByRole('button').filter((b) => b.textContent !== 'Report this user');
const inDialog = (name: string) => within(screen.getByRole('dialog')).getByRole('button', { name });

/** Holds the next action; `commit` applies it on the server. */
function holdAction() {
  const answer = held();
  const control = { answer, commit: (): Response => json({}) };
  server.intercept = (call, proceed) => {
    if (!isPatch(call)) return undefined;
    control.commit = proceed;
    return answer.promise;
  };
  return control;
}

describe('OwnerVisitsPage', () => {
  it('lists every pending request first, including old ones, and loads the rest in pages', async () => {
    server.add('pending', { requested_datetime: new Date(Date.now() + 5 * DAY).toISOString() });
    for (let i = 0; i < 60; i += 1) server.add('cancelled');
    server.add('pending', { requested_datetime: new Date(Date.now() + DAY).toISOString() });
    openPage();
    expect(await screen.findByRole('heading', { name: 'Pending requests (2)' })).toBeVisible();
    const order = () => screen.getAllByRole('article').map((a) => a.textContent);
    // The sooner visit first, then the old request that is not on the first page of all visits.
    expect(order()[0]).toContain('Stay 62');
    expect(order()[1]).toContain('Stay 1');
    expect(order()).toHaveLength(51);
    await userEvent.click(screen.getByRole('button', { name: 'Load more visits' }));
    await waitFor(() => expect(order()).toHaveLength(62));
    expect(screen.queryByRole('button', { name: 'Load more visits' })).toBeNull();
    expect(new Set(order()).size).toBe(62);
    expect(document.body).not.toHaveTextContent('98765');
  });

  it('puts agreed visits on a timeline by day and counts every status', async () => {
    const at = (ms: number) => ({ proposed_datetime: new Date(Date.now() + ms).toISOString() });
    server.add('confirmed', at(3 * DAY));
    server.add('accepted');
    server.add('reschedule_requested', at(4 * DAY));
    server.add('pending');
    for (const status of ['no_show', 'cancelled', 'completed'] as const) server.add(status);
    openPage();
    const timeline = await screen.findByRole('region', { name: 'Scheduled visits' });
    // Soonest first, whatever the order they were requested in.
    const order = within(timeline).getAllByRole('article');
    expect(order.map((a) => /Stay \d/.exec(a.textContent ?? '')?.[0])).toEqual([
      'Stay 2',
      'Stay 1',
      'Stay 3',
    ]);
    expect(within(timeline).getAllByRole('list', { name: /\d/ })).toHaveLength(3);
    expect(within(timeline).getByTestId('visit-dot-accepted')).toBeInTheDocument();
    expect(within(timeline).getByTestId('visit-dot-reschedule_requested')).toBeInTheDocument();
    const closed = screen.getByRole('region', { name: 'Closed visits' });
    expect(within(closed).getAllByRole('article')).toHaveLength(3);
    const summary = screen.getByRole('group', { name: 'Visit summary' });
    expect(summary).toHaveTextContent('Pending1Awaiting your reply');
    expect(summary).toHaveTextContent('Accepted2+1 awaiting student');
    expect(summary).toHaveTextContent('Closed / No-show31 no-show');
    // Everything is loaded, so no extra reads were needed for the counts.
    expect(server.calls.filter(isList)).toHaveLength(2);
  });

  it('counts visits beyond the loaded page, or says that the count is a minimum', async () => {
    for (let i = 0; i < 3; i += 1) server.add('accepted');
    for (let i = 0; i < 60; i += 1) server.add('cancelled');
    openPage();
    const summary = await screen.findByRole('group', { name: 'Visit summary' });
    await waitFor(() => expect(summary).toHaveTextContent('Accepted3'));
    expect(summary).toHaveTextContent('Closed / No-show60');
    cleanup();

    server.intercept = (call) =>
      isList(call) && call.query.get('limit') === '1' ? failed() : undefined;
    openPage();
    const partial = await screen.findByRole('group', { name: 'Visit summary' });
    expect(partial).toHaveTextContent('Accepted0+');
    expect(partial).toHaveTextContent('Closed / No-show50+');
  });

  it('accepts in one tap with a note, once, and then updates the dashboard count', async () => {
    server.add('pending');
    server.add('pending');
    renderApp('/owner');
    const stat = async () => (await screen.findByText('Pending visits')).closest('a')!.textContent;
    expect(await stat()).toContain('2');
    await userEvent.click(screen.getByRole('link', { name: 'View all visits' }));
    await findButton('Accept');
    await userEvent.click(within(card('Stay 1')).getByText('Add a response note'));
    await userEvent.type(
      within(card('Stay 1')).getByLabelText('Response note for Asha Rai'),
      'Ring the bell',
    );
    const control = holdAction();
    const accept = button('Accept');
    fireEvent.click(accept);
    fireEvent.click(accept);
    expect(within(card('Stay 1')).getByText('Accepted')).toBeVisible();
    expect(within(card('Stay 1')).getByText(/isn’t confirmed yet/)).toBeVisible();
    await pause();
    await control.answer.release(control.commit());
    expect(server.writes).toHaveLength(1);
    expect(server.writes[0]!.body).toEqual({ action: 'accept', note: 'Ring the bell' });
    expect(server.writes[0]!.headers.get('X-CSRF-Token')).toBe('sess.t30');
    expect(await screen.findByRole('heading', { name: 'Pending requests (1)' })).toBeVisible();
    expect(within(card('Stay 1')).getAllByText('Ring the bell').length).toBeGreaterThan(0);

    // The cached dashboard is not shown with its old count.
    const dashboard = held();
    server.intercept = (call) => (call.path === '/owner/dashboard' ? dashboard.promise : undefined);
    await userEvent.click(screen.getAllByRole('link', { name: 'Overview' })[0]!);
    await pause();
    expect(screen.queryByText('Pending visits')).toBeNull();
    server.intercept = () => undefined;
    cleanup();
    renderApp('/owner');
    expect(await stat()).toContain('1');
  });

  it('rejects only after confirmation', async () => {
    const visit = server.add('pending');
    openPage();
    await userEvent.click(await findButton('Reject'));
    expect(server.writes).toHaveLength(0);
    await userEvent.type(screen.getByLabelText(/Note to the student/), 'Full this month');
    await userEvent.click(inDialog('Reject request'));
    expect(await screen.findByText('Saved. Status: Rejected.')).toBeVisible();
    expect(server.writes.map((w) => w.body)).toEqual([
      { action: 'reject', note: 'Full this month' },
    ]);
    expect(visit.owner_response_note).toBe('Full this month');
    expect(screen.getByText('You’ve answered every request.')).toBeVisible();
  });

  it('suggests another IST time, at any hour, and refuses times the server would refuse', async () => {
    server.add('pending');
    openPage();
    await userEvent.click(await findButton('Suggest another time'));
    const set = (instant: number) => {
      fireEvent.change(screen.getByLabelText('Date'), {
        target: { value: istDateInput(instant) },
      });
      fireEvent.change(screen.getByLabelText('Time (IST)'), {
        target: { value: istTimeInput(instant) },
      });
    };
    await userEvent.click(inDialog('Send suggestion'));
    expect(screen.getByText('Choose a date.')).toBeVisible();
    set(Date.now() + 31 * DAY);
    expect(screen.getByText(/within the next 30 days/)).toBeVisible();
    await userEvent.click(inDialog('Send suggestion'));
    expect(server.writes).toHaveLength(0);

    // 03:15 IST three days from now.
    const date = istDateInput(Date.now() + 3 * DAY);
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: date } });
    fireEvent.change(screen.getByLabelText('Time (IST)'), { target: { value: '03:15' } });
    await userEvent.click(inDialog('Send suggestion'));
    expect(await screen.findByText('Saved. Status: New time suggested.')).toBeVisible();
    expect(server.writes[0]!.body).toEqual({
      action: 'propose-new-time',
      proposed_datetime: new Date(`${date}T03:15:00+05:30`).toISOString(),
    });
    expect(visitActionButtons(within(card('Stay 1')))).toHaveLength(0);
    expect(within(card('Stay 1')).getByText(/First requested for/)).toBeVisible();
  });

  it('treats a suggestion saved at another time as unconfirmed and keeps the input', async () => {
    const visit = server.add('pending');
    openPage();
    await userEvent.click(await findButton('Suggest another time'));
    const at = Date.now() + 3 * DAY;
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: istDateInput(at) } });
    fireEvent.change(screen.getByLabelText('Time (IST)'), { target: { value: '10:00' } });
    await userEvent.type(screen.getByLabelText(/Note to the student/), 'Mornings suit us');
    server.intercept = (call, proceed) => {
      if (!isPatch(call)) return undefined;
      proceed();
      const wrong = { ...visit, proposed_datetime: new Date(at + DAY).toISOString() };
      const answer = server.view({ ...wrong, status: 'reschedule_requested' });
      // The stored visit is unchanged, so a check reports that nothing was applied.
      visit.status = 'pending';
      visit.proposed_datetime = null;
      visit.owner_response_note = null;
      visit.events.pop();
      return json(answer);
    };
    await userEvent.click(inDialog('Send suggestion'));
    expect(await screen.findByText(/couldn’t confirm whether this was saved/)).toBeVisible();
    server.intercept = () => undefined;
    await userEvent.click(screen.getByRole('button', { name: /Check latest status/ }));
    expect(await screen.findByText(/hasn’t been applied/)).toBeVisible();
    await userEvent.click(button('Suggest another time'));
    expect(screen.getByLabelText('Time (IST)')).toHaveValue('10:00');
    expect(screen.getByLabelText(/Note to the student/)).toHaveValue('Mornings suit us');
  });

  it.each([
    ['pending', ['Accept', 'Suggest another time', 'Reject']],
    ['reschedule_requested', []],
    ['accepted', ['Mark no-show', 'Cancel visit']],
    ['confirmed', ['Mark no-show', 'Cancel visit']],
    ['rejected', []],
    ['completed', []],
    ['cancelled', []],
    ['no_show', []],
  ])('offers only legal actions for a due %s visit', async (status, actions) => {
    server.add(status, {
      requested_datetime: past(),
      ...(['reschedule_requested', 'confirmed'].includes(status)
        ? { proposed_datetime: past() }
        : {}),
    });
    openPage();
    await screen.findAllByText('Stay 1');
    expect(visitActionButtons(within(card('Stay 1'))).map((b) => b.textContent)).toEqual(actions);
  });

  it('marks a no-show and cancels with confirmation', async () => {
    server.add('accepted', { requested_datetime: past() });
    server.add('confirmed');
    openPage();
    await userEvent.click(await findButton('Mark no-show'));
    await userEvent.click(inDialog('Mark no-show'));
    expect(await screen.findByText('Saved. Status: No-show.')).toBeVisible();
    // The other visit is still ahead, so it can only be cancelled.
    expect(visitActionButtons(within(card('Stay 2'))).map((b) => b.textContent)).toEqual([
      'Cancel visit',
    ]);
    await userEvent.click(button('Cancel visit', 'Stay 2'));
    await userEvent.click(inDialog('Cancel visit'));
    expect(await screen.findByText('Saved. Status: Cancelled.')).toBeVisible();
    expect(server.writes.map((w) => w.body)).toEqual([
      { action: 'mark-no-show' },
      { action: 'cancel' },
    ]);
  });

  it('shows what happened instead when the student cancelled first', async () => {
    const visit = server.add('pending');
    openPage();
    await findButton('Accept');
    server.move(visit, 'tenant', 'cancel', 'cancelled', 'Found another place');
    await userEvent.click(button('Accept'));
    expect(
      await screen.findByText(
        'Your change was not applied. This visit’s status is now: Cancelled.',
      ),
    ).toBeVisible();
    expect(server.writes).toHaveLength(1);
    expect(visitActionButtons(within(card('Stay 1')))).toHaveLength(0);
    expect(within(card('Stay 1')).queryByText('Accepted')).toBeNull();
  });

  it('does not mistake a student’s cancellation for a lost rejection', async () => {
    const visit = server.add('pending');
    openPage();
    await userEvent.click(await findButton('Reject'));
    server.intercept = (call) => {
      if (!isPatch(call)) return undefined;
      server.move(visit, 'tenant', 'cancel', 'cancelled');
      return failed();
    };
    await userEvent.click(inDialog('Reject request'));
    await screen.findByText(/couldn’t confirm whether this was saved/);
    await userEvent.click(screen.getByRole('button', { name: /Check latest status/ }));
    expect(
      await screen.findByText(
        'Your change was not applied. This visit’s status is now: Cancelled.',
      ),
    ).toBeVisible();
  });

  it('keeps a newer step that a read showed before the action was answered', async () => {
    const visit = server.add('pending');
    openPage();
    await findButton('Accept');
    const control = holdAction();
    await userEvent.click(button('Accept'));
    await pause();
    const accepted = control.commit();
    server.move(visit, 'tenant', 'cancel', 'cancelled');
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await pause();
    await control.answer.release(accepted);
    expect(within(card('Stay 1')).getByText('Cancelled')).toBeVisible();
    expect(within(card('Stay 1')).queryByRole('button', { name: /Cancel visit/ })).toBeNull();
  });

  it('keeps an unsent note and open dialog through a session check, but not a new sign-in', async () => {
    server.add('pending');
    openPage();
    await userEvent.click(await findButton('Reject'));
    await userEvent.type(screen.getByLabelText(/Note to the student/), 'Draft words');
    await focusWindow();
    expect(await screen.findByLabelText(/Note to the student/)).toHaveValue('Draft words');
    await signOut();
    server.user = OWNER;
    await signIn();
    await findButton('Reject');
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(button('Reject'));
    expect(screen.getByLabelText(/Note to the student/)).toHaveValue('');
  });

  it('locks only the visit whose result is unknown', async () => {
    server.add('pending');
    server.add('pending');
    openPage();
    await findButton('Accept');
    server.intercept = (call) => (isPatch(call) ? apiError(500, 'INTERNAL_ERROR') : undefined);
    await userEvent.click(button('Accept'));
    await screen.findByText(/couldn’t confirm whether this was saved/);
    expect(within(card('Stay 1')).queryByRole('button', { name: /Accept/ })).toBeNull();
    expect(button('Accept', 'Stay 2')).toBeEnabled();
  });

  it('conceals visits when host approval is withdrawn during an action', async () => {
    server.add('pending');
    openPage();
    await findButton('Accept');
    server.approval = 'rejected';
    server.intercept = (call) =>
      isPatch(call) ? apiError(403, 'OWNER_APPROVAL_REQUIRED') : undefined;
    await userEvent.click(button('Accept'));
    expect(
      await screen.findByRole('heading', { name: 'Host verification application' }),
    ).toBeVisible();
    expect(screen.queryByText('Stay 1')).toBeNull();
  });

  const refresh = () => userEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  const isProfile = (call: Call) => call.path === '/users/me/profile';

  it.each([
    [
      'names a room nobody asked for',
      (raw: Record<string, unknown>) => ({
        ...raw,
        room_configuration_id: ROOM,
        room_sharing_type: 'double',
      }),
      'Double sharing',
    ],
    [
      'rewrites the history',
      (raw: Record<string, unknown>) => ({
        ...raw,
        events: (raw.events as object[]).map((event, i) =>
          i === 0 ? { ...event, note: 'Rewritten note' } : event,
        ),
      }),
      'Rewritten note',
    ],
    [
      'has no history',
      (raw: Record<string, unknown>) => ({ ...raw, events: [] }),
      'History isn’t available',
    ],
    [
      'names the creation twice',
      (raw: Record<string, unknown>) => {
        const events = raw.events as object[];
        return { ...raw, events: [...events, { ...events[0], id: uuid(6, 999) }] };
      },
      'History isn’t available',
    ],
  ])('F2: an acceptance whose answer %s is not shown as saved', async (_name, change, leaked) => {
    const visit = server.add('pending');
    openPage();
    await findButton('Accept');
    await userEvent.click(within(card('Stay 1')).getByText('Add a response note'));
    await userEvent.type(screen.getByLabelText('Response note for Asha Rai'), 'Ring the bell');
    const control = holdAction();
    await userEvent.click(button('Accept'));
    await pause();
    control.commit();
    await control.answer.release(json(change(server.view(visit))));
    expect(await screen.findByText(/couldn’t confirm whether this was saved/)).toBeVisible();
    expect(within(card('Stay 1')).getByText('Pending')).toBeVisible();
    expect(document.body).not.toHaveTextContent(/Saved\./);
    expect(document.body).not.toHaveTextContent(leaked);
    expect(screen.queryByRole('button', { name: /^Accept/ })).toBeNull();
    server.intercept = () => undefined;
    await userEvent.click(screen.getByRole('button', { name: /Check latest status/ }));
    expect(await screen.findByText('Checked with DormioStay. Status: Accepted.')).toBeVisible();
    expect(document.body).not.toHaveTextContent(leaked);
    expect(server.writes).toHaveLength(1);
  });

  it('F4: an ordinary Refresh notices withdrawn approval and asks for no visits', async () => {
    server.add('pending');
    openPage();
    await findButton('Accept');
    server.approval = 'rejected';
    server.calls.length = 0;
    await refresh();
    expect(
      await screen.findByRole('heading', { name: 'Host verification application' }),
    ).toBeVisible();
    expect(screen.queryByText('Stay 1')).toBeNull();
    expect(screen.queryByRole('button', { name: /Accept/ })).toBeNull();
    await pause();
    expect(server.calls.some(isList)).toBe(false);
  });

  it('F4: returning to the window notices withdrawn approval and asks for no visits', async () => {
    server.add('pending');
    const { client } = openPage();
    await findButton('Accept');
    const refocus = async () => {
      act(() => {
        for (const query of client.getQueryCache().getAll())
          query.setState({ dataUpdatedAt: Date.now() - 120_000 });
      });
      await pause();
      server.calls.length = 0;
      await focusWindow();
      await pause();
    };
    await refocus();
    // Still approved: approval is asked first, then the visits, and the page stays open.
    const order = server.calls.filter((call) => isProfile(call) || isList(call)).map(isProfile);
    expect(order[0]).toBe(true);
    expect(order.lastIndexOf(true)).toBe(0);
    expect(order).toContain(false);
    expect(button('Accept')).toBeEnabled();
    server.approval = 'rejected';
    await refocus();
    expect(
      await screen.findByRole('heading', { name: 'Host verification application' }),
    ).toBeVisible();
    expect(screen.queryByText('Stay 1')).toBeNull();
    expect(server.calls.some(isList)).toBe(false);
  });

  it('F4: a late approval answer cannot reopen visits after approval was lost', async () => {
    server.add('pending');
    openPage();
    await findButton('Accept');
    const late = held();
    const approvedAnswer = json({
      account: { ...OWNER, owner_application_status: 'approved' },
      profile: { full_name: 'Synthetic', phone: null, avatar_url: null },
    });
    server.intercept = (call) => (isProfile(call) ? late.promise : undefined);
    await refresh();
    await pause();
    server.intercept = () => undefined;
    server.approval = 'rejected';
    // Another tab signed in again, which starts every read afresh.
    const otherTab = new BroadcastChannel('dormiostay-session');
    otherTab.postMessage('/auth/login');
    otherTab.close();
    expect(
      await screen.findByRole('heading', { name: 'Host verification application' }),
    ).toBeVisible();
    server.calls.length = 0;
    await late.release(approvedAnswer);
    await pause();
    expect(screen.getByRole('heading', { name: 'Host verification application' })).toBeVisible();
    expect(screen.queryByText('Stay 1')).toBeNull();
    expect(server.calls.some(isList)).toBe(false);
  });

  it('F4: a cached approval shows nothing until it has been confirmed again', async () => {
    server.add('pending');
    openPage();
    await findButton('Accept');
    const answer = held();
    server.intercept = (call) => (isProfile(call) ? answer.promise : undefined);
    server.calls.length = 0;
    await remountPage();
    expect(await screen.findByLabelText('Checking host approval')).toBeVisible();
    expect(screen.queryByText('Stay 1')).toBeNull();
    expect(server.calls.some(isList)).toBe(false);
    server.intercept = () => undefined;
    await answer.release(
      json({
        account: { ...OWNER, owner_application_status: 'approved' },
        profile: { full_name: 'Synthetic', phone: null, avatar_url: null },
      }),
    );
    expect(await findButton('Accept')).toBeEnabled();
  });

  it('F4: checking an unknown result also confirms approval first', async () => {
    server.add('pending');
    openPage();
    await findButton('Accept');
    server.intercept = (call) => (isPatch(call) ? failed() : undefined);
    await userEvent.click(button('Accept'));
    await screen.findByText(/couldn’t confirm whether this was saved/);
    server.approval = 'rejected';
    server.calls.length = 0;
    await userEvent.click(screen.getByRole('button', { name: /Check latest status/ }));
    expect(
      await screen.findByRole('heading', { name: 'Host verification application' }),
    ).toBeVisible();
    expect(server.calls.some(isList)).toBe(false);
  });

  it('F4: an unavailable approval check hides visits, keeps input and can be retried', async () => {
    server.add('pending');
    openPage();
    await userEvent.click(await findButton('Reject'));
    await userEvent.type(screen.getByLabelText(/Note to the student/), 'Kept words');
    await userEvent.keyboard('{Escape}');
    server.intercept = (call) => (isProfile(call) ? apiError(503, 'UNAVAILABLE') : undefined);
    await refresh();
    expect(await screen.findByText('Could not check host approval')).toBeVisible();
    expect(screen.queryByText('Stay 1')).toBeNull();
    server.intercept = () => undefined;
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await userEvent.click(await findButton('Reject'));
    expect(screen.getByLabelText(/Note to the student/)).toHaveValue('Kept words');
  });

  it('F3: says so when pending requests keep changing while they are listed', async () => {
    for (let i = 0; i < 103; i += 1) server.add('pending');
    server.intercept = (call, proceed) => {
      if (!isList(call) || call.query.get('status') !== 'pending') return undefined;
      if (call.query.get('offset') !== '0') return undefined;
      const first = proceed();
      const leaving = server.visits.find((v) => v.status === 'pending')!;
      server.move(leaving, 'tenant', 'cancel', 'cancelled');
      return first;
    };
    openPage();
    expect(await screen.findByText(/Some visits couldn’t be listed/)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Pending requests' })).toBeVisible();
    server.intercept = () => undefined;
    await refresh();
    expect(await screen.findByRole('heading', { name: 'Pending requests (101)' })).toBeVisible();
    expect(screen.queryByText(/Some visits couldn’t be listed/)).toBeNull();
  });

  it('never asks for visits while the host is not approved', async () => {
    server.approval = 'submitted';
    server.add('pending');
    openPage();
    expect(
      await screen.findByRole('heading', { name: 'Host verification application' }),
    ).toBeVisible();
    expect(server.calls.some(isList)).toBe(false);
  });

  it('links to Visits from the owner navigation and shows an honest empty state', async () => {
    renderApp('/owner');
    await screen.findByText('Pending visits');
    expect(screen.queryByText(/T-30/)).toBeNull();
    await userEvent.click(screen.getByRole('link', { name: 'Visits' }));
    expect(await screen.findByText('No visit requests yet')).toBeVisible();
  });
});
