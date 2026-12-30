// T-30 tenant journeys over the real router, auth provider and API client.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatVisitTime, istDateInput, istTimeInput } from '../../../../visits';
import {
  apiError,
  DAY,
  focusWindow,
  remountPage,
  held,
  HOUR,
  json,
  makeUser,
  OWNER,
  pause,
  PHONE,
  PROPERTY,
  renderApp,
  ROOM,
  settle,
  signIn,
  signOut,
  TENANT,
  TENANT_2,
  uuid,
  VisitServer,
  type Call,
  type ServerVisit,
} from '../../test-utils/visit-harness';

let server: VisitServer;
beforeEach(() => {
  server = new VisitServer();
  server.install();
});
afterEach(async () => {
  cleanup();
  await settle(0);
  vi.restoreAllMocks();
});

const isPost = (call: Call) => call.method === 'POST' && call.path === '/visits';
const isPatch = (call: Call) => call.method === 'PATCH';
const isList = (call: Call) => call.method === 'GET' && call.path === '/visits';
/** Visit actions only: “Report this user” is offered in every state and is checked separately. */
const visitActionButtons = (article: { queryAllByRole: (role: 'button') => HTMLElement[] }) =>
  article.queryAllByRole('button').filter((b) => b.textContent !== 'Report this user');
const failed = () => Promise.reject(new TypeError('Failed to fetch'));

describe('requesting a visit', () => {
  const dialog = () => screen.findByRole('dialog', { name: 'Request a visit' });
  const send = () => screen.getByRole('button', { name: 'Send request' });
  async function open() {
    const opener = await screen.findByRole('button', { name: 'Request a visit' });
    await userEvent.click(opener);
    return opener;
  }
  async function openForm() {
    renderApp('/property/hill-view');
    const opener = await open();
    await dialog();
    await waitFor(() => expect(send()).toBeEnabled());
    return opener;
  }
  const at = () => Date.now() + 2 * DAY;
  function fill(instant = at(), message = 'Is the room quiet?') {
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: istDateInput(instant) } });
    fireEvent.change(screen.getByLabelText('Time (IST)'), {
      target: { value: istTimeInput(instant) },
    });
    fireEvent.change(screen.getByLabelText(/Message to the owner/), { target: { value: message } });
    return new Date(Math.floor(instant / 60_000) * 60_000).toISOString();
  }

  it('asks a guest to sign in, returns to the stay and never submits by itself', async () => {
    server.user = null;
    renderApp('/property/hill-view');
    await open();
    const gate = await screen.findByRole('dialog', { name: 'Sign in to continue' });
    await userEvent.click(within(gate).getByRole('link', { name: 'Sign in' }));
    await screen.findByLabelText(/email/i);
    server.user = TENANT;
    await signIn();
    expect(await screen.findByRole('button', { name: 'Request a visit' })).toBeInTheDocument();
    await pause();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.writes).toHaveLength(0);
  });

  it('explains verification to an unverified student and resends the link', async () => {
    server.user = makeUser(TENANT.id, 'tenant', false);
    renderApp('/property/hill-view');
    await open();
    expect(await screen.findByText('Verify your email first')).toBeVisible();
    // An email check says nothing about whether the person is a student (T-46, D6).
    expect(screen.getByText(/from student accounts with a verified email address\./)).toBeVisible();
    expect(screen.queryByText(/verified students/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Resend verification email' }));
    expect(await screen.findByText('A new verification link has been sent.')).toBeVisible();
    const resend = server.calls.find((c) => c.path === '/auth/resend-verification')!;
    expect(resend.body).toEqual({ email: server.user.email });
    expect(server.count('GET', '/visits')).toBe(0);
    expect(server.writes).toHaveLength(0);

    server.user = TENANT;
    await userEvent.click(screen.getByRole('button', { name: /I’ve verified/ }));
    expect(await screen.findByLabelText('Date')).toBeVisible();
  });

  it('sends exactly one request with IST converted to UTC, the room and the CSRF token', async () => {
    const opener = await openForm();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveClass(
      'fixed',
      'right-0',
      'bottom-0',
      'left-0',
      'max-h-[90dvh]',
      'w-full',
      'rounded-t-3xl',
      'border-b-0',
    );
    expect(dialog).not.toHaveClass('top-1/2', '-translate-y-1/2');
    expect(dialog.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    const requested = fill(undefined, '  Is the room quiet?  ');
    await userEvent.selectOptions(screen.getByLabelText('Room (optional)'), ROOM);
    const answer = held();
    let commit!: () => Response;
    server.intercept = (call, proceed) => {
      if (!isPost(call)) return undefined;
      commit = proceed;
      return answer.promise;
    };
    const form = send().closest('[role="dialog"]')!.querySelector('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await userEvent.click(send());
    await pause();
    expect(server.writes).toHaveLength(1);
    expect(server.writes[0]!.body).toEqual({
      property_id: PROPERTY,
      room_configuration_id: ROOM,
      requested_datetime: requested,
      message: 'Is the room quiet?',
    });
    expect(server.writes[0]!.headers.get('X-CSRF-Token')).toBe('sess.t30');
    await answer.release(commit());
    expect(await screen.findByText('Your visit request was sent')).toBeVisible();
    expect(screen.getByText(formatVisitTime(requested))).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(opener).toHaveFocus());

    // Reopening shows the active visit instead of a second form.
    await open();
    expect(await screen.findByText('You already have a visit for this stay')).toBeVisible();
    await userEvent.click(screen.getByRole('link', { name: 'View my visits' }));
    expect(await screen.findByRole('heading', { name: 'Hill View PG' })).toBeVisible();
  });

  it('refuses past times and times beyond 30 days without sending', async () => {
    await openForm();
    fill(Date.now() - HOUR);
    await userEvent.click(send());
    expect(screen.getByText(/Choose a time in the future/)).toBeVisible();
    fill(Date.now() + 30 * DAY + 5 * 60_000);
    expect(screen.getByText(/within the next 30 days/)).toBeVisible();
    fill(at(), 'x'.repeat(501));
    await userEvent.click(send());
    expect(screen.getByText('Use at most 500 characters.')).toBeVisible();
    expect(server.writes).toHaveLength(0);
  });

  it.each([
    ['403 CSRF', () => apiError(403, 'CSRF_TOKEN_EXPIRED'), /security check expired/],
    ['404', () => apiError(404, 'PROPERTY_NOT_FOUND'), /isn’t available any more/],
    [
      '422',
      () =>
        apiError(422, 'VALIDATION_ERROR', 'Visit time must be in the future.', {
          requested_datetime: 'Server says: in the future.',
        }),
      /Server says/,
    ],
    [
      '429',
      () => apiError(429, 'RATE_LIMITED', 'x', {}, { 'Retry-After': '7200' }),
      /up to 10 a day.*about 2 hours/,
    ],
  ])('keeps the details after a definite %s and allows another try', async (_name, fail, text) => {
    await openForm();
    fill();
    server.intercept = (call) => (isPost(call) ? fail() : undefined);
    await userEvent.click(send());
    expect(await screen.findByText(text)).toBeVisible();
    expect(screen.getByLabelText(/Message to the owner/)).toHaveValue('Is the room quiet?');
    expect(server.writes).toHaveLength(1);
    server.intercept = () => undefined;
    await userEvent.click(send());
    expect(await screen.findByText('Your visit request was sent')).toBeVisible();
    expect(server.visits).toHaveLength(1);
  });

  it('never sends or queues a request while offline', async () => {
    await openForm();
    fill();
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await userEvent.click(send());
    expect(await screen.findByText(/You’re offline, so nothing was sent/)).toBeVisible();
    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await pause();
    expect(server.writes).toHaveLength(0);
    expect(screen.getByLabelText(/Message to the owner/)).toHaveValue('Is the room quiet?');
  });

  it('asks an expired session to sign in again', async () => {
    await openForm();
    fill();
    server.intercept = (call) => {
      if (!isPost(call)) return undefined;
      server.user = null;
      return apiError(401, 'SESSION_EXPIRED');
    };
    await userEvent.click(send());
    expect(await screen.findByRole('dialog', { name: 'Sign in to continue' })).toBeVisible();
  });

  it('shows the existing visit when the server already has an active one', async () => {
    await openForm();
    fill();
    server.add('accepted', { property_id: PROPERTY, property_slug: 'hill-view' });
    await userEvent.click(send());
    expect(await screen.findByText('You already have a visit for this stay')).toBeVisible();
    expect(screen.getByText('Accepted')).toBeVisible();
  });

  it('locks after a lost answer and finds the request that was saved', async () => {
    await openForm();
    fill();
    server.intercept = (call, proceed) => {
      if (!isPost(call)) return undefined;
      proceed();
      return failed();
    };
    await userEvent.click(send());
    expect(await screen.findByText(/couldn’t confirm whether your request was sent/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Send request' })).toBeNull();
    expect(screen.getByLabelText('Date')).toBeDisabled();
    expect(server.writes).toHaveLength(1);

    // A failed check proves nothing, so the request stays locked.
    server.intercept = (call) => (isList(call) ? failed() : undefined);
    const check = screen.getByRole('button', { name: 'Check whether it was sent' });
    await userEvent.click(check);
    expect(await screen.findByText(/couldn’t check whether your request was sent/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Send request' })).toBeNull();

    // Two taps make one check.
    const listed = held();
    let reads = 0;
    server.intercept = (call) => {
      if (!isList(call)) return undefined;
      reads += 1;
      return listed.promise;
    };
    fireEvent.click(check);
    fireEvent.click(check);
    await pause();
    expect(reads).toBe(1);
    server.intercept = () => undefined;
    await listed.release(json({ items: server.visits.map((v) => server.view(v)), total: 1 }));
    expect(await screen.findByText('Your visit request was sent')).toBeVisible();
    expect(server.writes).toHaveLength(1);
  });

  it('releases a lost request only after every visit was listed without it', async () => {
    for (let i = 0; i < 101; i += 1) server.add('cancelled');
    await openForm();
    const requested = fill();
    server.intercept = (call) => (isPost(call) ? failed() : undefined);
    await userEvent.click(send());
    await screen.findByText(/couldn’t confirm whether your request was sent/);
    server.calls.length = 0;
    await userEvent.click(screen.getByRole('button', { name: 'Check whether it was sent' }));
    expect(await screen.findByText(/We found no visit request for this stay/)).toBeVisible();
    expect(server.calls.filter(isList).map((c) => c.query.get('offset'))).toEqual(['0', '100']);
    server.intercept = () => undefined;
    await userEvent.click(send());
    expect(await screen.findByText('Your visit request was sent')).toBeVisible();
    expect(server.writes.at(-1)!.body).toMatchObject({ requested_datetime: requested });
  });

  it.each([
    ['another stay', { property_id: uuid(3, 99) }],
    ['another time', { requested_datetime: '2030-01-01T00:00:00Z' }],
    ['another account', { tenant_id: TENANT_2.id }],
    ['another status', { status: 'accepted' }],
    ['another message', { message: 'changed' }],
    ['no body that can be read', null],
  ])('treats a success for %s as unconfirmed and keeps the input', async (_name, change) => {
    await openForm();
    fill();
    server.intercept = (call, proceed) => {
      if (!isPost(call)) return undefined;
      proceed();
      if (!change) return json('ok', 201);
      const view = server.view(server.visits[0]!);
      const when = 'requested_datetime' in change ? change.requested_datetime : undefined;
      return json(
        { ...view, ...change, ...(when ? { effective_scheduled_datetime: when } : {}) },
        201,
      );
    };
    await userEvent.click(send());
    expect(await screen.findByText(/couldn’t confirm whether your request was sent/)).toBeVisible();
    expect(screen.getByLabelText(/Message to the owner/)).toHaveValue('Is the room quiet?');
    expect(screen.queryByText('Your visit request was sent')).toBeNull();
  });

  it('does not send until existing visits could be listed', async () => {
    server.intercept = (call) => (isList(call) ? apiError(503, 'UNAVAILABLE') : undefined);
    renderApp('/property/hill-view');
    await open();
    expect(await screen.findByText(/couldn’t check your existing visits/)).toBeVisible();
    expect(send()).toBeDisabled();
    fill();
    // Pressing Enter in a field cannot bypass the disabled button.
    fireEvent.submit(screen.getByRole('dialog').querySelector('form')!);
    await pause();
    expect(server.writes).toHaveLength(0);
    server.intercept = () => undefined;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(send()).toBeEnabled());
    expect(screen.getByLabelText(/Message to the owner/)).toHaveValue('Is the room quiet?');
  });

  it('keeps the open dialog and its input through a session check on window focus', async () => {
    await openForm();
    fill();
    const me = held();
    server.intercept = (call) => (call.path === '/auth/me' ? me.promise : undefined);
    await focusWindow();
    expect(screen.getByLabelText(/Message to the owner/)).toHaveValue('Is the room quiet?');
    expect(send()).toBeEnabled();
    server.intercept = () => undefined;
    await me.release(json({ user: TENANT, profile: null }));
    await waitFor(() => expect(send()).toBeEnabled());
    expect(screen.getByLabelText(/Message to the owner/)).toHaveValue('Is the room quiet?');
  });

  it('offers no way to send until the first session check has finished', async () => {
    const me = held();
    server.intercept = (call) => (call.path === '/auth/me' ? me.promise : undefined);
    renderApp('/property/hill-view');
    await open();
    expect(within(await dialog()).getByLabelText('Checking your session')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Send request' })).toBeNull();
    server.intercept = () => undefined;
    await me.release(json({ user: TENANT, profile: null }));
    await waitFor(() => expect(send()).toBeEnabled());
    expect(server.writes).toHaveLength(0);
  });

  it('disables Send in an open dialog while a replaced session is loading', async () => {
    await openForm();
    fill();
    const me = held();
    server.intercept = (call) => (call.path === '/auth/me' ? me.promise : undefined);
    // Another tab signed in, perhaps to another account, so the input is dropped as well.
    const otherTab = new BroadcastChannel('dormiostay-session');
    otherTab.postMessage('/auth/login');
    otherTab.close();
    await waitFor(() => expect(send()).toBeDisabled());
    expect(screen.getByLabelText(/Message to the owner/)).toHaveValue('');
    await userEvent.click(send());
    expect(server.writes).toHaveLength(0);
    server.intercept = () => undefined;
    await me.release(json({ user: TENANT, profile: null }));
    await waitFor(() => expect(send()).toBeEnabled());
  });

  it('closes for another account and drops the previous input', async () => {
    await openForm();
    fill(undefined, 'private words');
    server.user = TENANT_2;
    await act(async () => {
      window.dispatchEvent(new Event('dormiostay-session-changed'));
      window.dispatchEvent(new Event('focus'));
      await settle();
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await open();
    await dialog();
    await waitFor(() => expect(send()).toBeEnabled());
    expect(screen.getByLabelText(/Message to the owner/)).toHaveValue('');
  });

  it('ignores a late answer after signing out and back in to the same account', async () => {
    await openForm();
    fill();
    const answer = held();
    let commit!: () => Response;
    server.intercept = (call, proceed) => {
      if (!isPost(call)) return undefined;
      commit = proceed;
      return answer.promise;
    };
    await userEvent.click(send());
    await pause();
    const late = commit();
    server.visits = [];
    await signOut();
    server.user = TENANT;
    await signIn();
    await answer.release(late);
    expect(screen.queryByText('Your visit request was sent')).toBeNull();
    expect(screen.queryByText(/couldn’t confirm/)).toBeNull();
  });

  it('offers owners no visit request, and tells admins that only students can request one', async () => {
    server.user = OWNER;
    renderApp('/property/hill-view');
    await screen.findByRole('heading', { level: 1, name: 'Hill View PG' });
    expect(screen.queryByRole('button', { name: 'Request a visit' })).toBeNull();
    cleanup();

    const admin = makeUser(OWNER.id, 'admin');
    server.user = admin;
    server.intercept = (call) =>
      call.path === '/auth/admin/session' ? json({ ...admin, mfa_verified: true }) : undefined;
    renderApp('/property/hill-view');
    await open();
    expect(await screen.findByText('Only student accounts can request a visit.')).toBeVisible();
    expect(server.calls.some(isList)).toBe(false);
  });
});

describe('My visits', () => {
  const card = (name: string) =>
    screen.getByRole('heading', { name: new RegExp(`^${name}$`) }).closest('article')!;
  const findCard = async (name: string) => {
    await screen.findByRole('heading', { name: new RegExp(`^${name}$`) });
    return card(name);
  };
  const openPage = () => renderApp('/tenant/visits');
  const past = () => new Date(Date.now() - HOUR).toISOString();
  const refresh = () => userEvent.click(screen.getByRole('button', { name: 'Refresh' }));

  it('shows an empty state, and a retry when loading fails', async () => {
    server.intercept = (call) => (isList(call) ? failed() : undefined);
    openPage();
    expect(await screen.findByText('Your visits couldn’t load')).toBeVisible();
    server.intercept = () => undefined;
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No visits yet')).toBeVisible();
  });

  it.each([
    ['pending', ['Cancel visit'], false],
    ['reschedule_requested', ['Confirm new time', 'Cancel visit'], false],
    ['accepted', ['I visited', 'Cancel visit'], true],
    ['confirmed', ['I visited', 'Cancel visit'], true],
    ['completed', [], true],
    ['rejected', [], false],
    ['cancelled', [], false],
    ['no_show', [], false],
  ])('offers only legal actions for a due %s visit', async (status, actions, phone) => {
    server.add(status, {
      requested_datetime: past(),
      ...(['reschedule_requested', 'confirmed'].includes(status)
        ? { proposed_datetime: past() }
        : {}),
    });
    openPage();
    const article = within(await findCard('Stay 1'));
    expect(visitActionButtons(article).map((b) => b.textContent)).toEqual(actions);
    expect(article.getByRole('button', { name: 'Report this user: Stay 1' })).toBeEnabled();
    expect(article.queryByText(new RegExp('98765'))).toEqual(phone ? expect.anything() : null);
    // Finished visits of a listed stay can lead back to it, never to a new request by itself.
    expect(article.queryByRole('link', { name: /Request again/ }) !== null).toBe(
      ['completed', 'rejected', 'cancelled', 'no_show'].includes(status),
    );
    expect(server.writes).toHaveLength(0);
  });

  it('does not offer completion before the visit time', async () => {
    server.add('accepted');
    openPage();
    const article = within(await findCard('Stay 1'));
    expect(article.queryByRole('button', { name: /I visited/ })).toBeNull();
    expect(article.getByText(/once the visit time has passed/)).toBeVisible();
  });

  it('hides everything about a withdrawn stay but keeps the visit manageable', async () => {
    const visit = server.add('accepted', { hidden: true, room_configuration_id: ROOM });
    server.add('cancelled', { hidden: true });
    openPage();
    const cards = await screen.findAllByRole('article');
    expect(cards).toHaveLength(2);
    expect(document.body).not.toHaveTextContent(/98765|Stay 1|Double sharing/);
    expect(screen.queryByRole('link', { name: /Request again/ })).toBeNull();
    expect(within(cards[0]!).getByText(/History isn’t available/)).toBeInTheDocument();
    await userEvent.click(within(cards[0]!).getByRole('button', { name: /Cancel visit/ }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel visit' }),
    );
    await waitFor(() => expect(visit.status).toBe('cancelled'));
    expect(document.body).not.toHaveTextContent(/98765|Stay 1/);
  });

  it('does not offer “Request again” while another visit for the stay is open', async () => {
    server.add('cancelled', { property_id: PROPERTY, property_name: 'Same stay' });
    server.add('pending', { property_id: PROPERTY, property_name: 'Same stay' });
    openPage();
    expect(await screen.findAllByRole('article')).toHaveLength(2);
    expect(screen.queryByRole('link', { name: /Request again/ })).toBeNull();
  });

  it('confirms a suggested time optimistically and reveals the phone only once confirmed', async () => {
    const visit = server.add('reschedule_requested');
    openPage();
    await findCard('Stay 1');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm new time: Stay 1' }));
    const dialog = screen.getByRole('dialog', { name: 'Confirm the new time?' });
    expect(dialog).toHaveTextContent(formatVisitTime(visit.proposed_datetime!));
    const answer = held();
    let commit!: () => Response;
    server.intercept = (call, proceed) => {
      if (!isPatch(call)) return undefined;
      commit = proceed;
      return answer.promise;
    };
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm new time' }));
    const article = within(card('Stay 1'));
    expect(article.getByText('Confirmed')).toBeVisible();
    expect(article.getByText(/isn’t confirmed yet/)).toBeVisible();
    expect(article.queryByText(/98765/)).toBeNull();
    expect(visitActionButtons(article)).toHaveLength(0);
    expect(card('Stay 1')).toHaveFocus();
    await answer.release(commit());
    expect(server.writes).toHaveLength(1);
    expect(server.writes[0]!.path).toBe(`/visits/${visit.id}`);
    expect(server.writes[0]!.body).toEqual({ action: 'confirm-new-time' });
    expect(server.writes[0]!.headers.get('X-CSRF-Token')).toBe('sess.t30');
    expect(await within(card('Stay 1')).findByText(/98765/)).toBeVisible();
    expect(screen.getByRole('status', { name: 'Visit updates' })).toHaveTextContent(
      'Stay 1. Saved. Status: Confirmed.',
    );
  });

  it('cancels with a note after confirmation, and removes the phone at once', async () => {
    const visit = server.add('accepted');
    openPage();
    await findCard('Stay 1');
    expect(screen.getByText(/98765/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel visit: Stay 1' }));
    // Escape changes nothing and returns to the card.
    await userEvent.keyboard('{Escape}');
    expect(card('Stay 1')).toHaveFocus();
    expect(server.writes).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel visit: Stay 1' }));
    await userEvent.type(screen.getByLabelText(/Reason for the owner/), 'Found a room');
    const answer = held();
    let commit!: () => Response;
    server.intercept = (call, proceed) => {
      if (!isPatch(call)) return undefined;
      commit = proceed;
      return answer.promise;
    };
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel visit' }),
    );
    expect(screen.queryByText(/98765/)).toBeNull();
    await answer.release(commit());
    expect(server.writes[0]!.body).toEqual({ action: 'cancel', note: 'Found a room' });
    expect(visit.status).toBe('cancelled');
    expect(await screen.findByRole('heading', { name: 'Past (1)' })).toBeVisible();
    expect(screen.queryByText(/98765/)).toBeNull();
  });

  it('confirms a due visit, and rolls back when the server says it is not due', async () => {
    server.add('accepted', { requested_datetime: past() });
    server.intercept = (call) =>
      isPatch(call)
        ? apiError(409, 'VISIT_NOT_YET_DUE', 'Cannot confirm before its scheduled time.')
        : undefined;
    openPage();
    await findCard('Stay 1');
    const complete = async () => {
      await userEvent.click(screen.getByRole('button', { name: 'I visited: Stay 1' }));
      await userEvent.click(screen.getByRole('button', { name: 'Yes, I visited' }));
    };
    await complete();
    expect(await screen.findByText('Cannot confirm before its scheduled time.')).toBeVisible();
    expect(within(card('Stay 1')).getByText('Accepted')).toBeVisible();
    server.intercept = () => undefined;
    await complete();
    expect(await within(await findCard('Stay 1')).findByText('Completed')).toBeVisible();
    expect(server.writes).toHaveLength(2);
    expect(server.writes[1]!.body).toEqual({ action: 'tenant-confirm-completed' });
  });

  it('cancels from a stale pending view after the owner suggested a time', async () => {
    const visit = server.add('pending');
    openPage();
    await findCard('Stay 1');
    visit.proposed_datetime = new Date(Date.now() + 4 * DAY).toISOString();
    server.move(visit, 'owner', 'propose_new_time', 'reschedule_requested', 'Later is better');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel visit: Stay 1' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel visit' }),
    );
    expect(await screen.findByText('Saved. Status: Cancelled.')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  async function loseCancel(name: string, apply: boolean) {
    server.intercept = (call, proceed) => {
      if (!isPatch(call)) return undefined;
      if (apply) proceed();
      return failed();
    };
    await userEvent.click(screen.getByRole('button', { name: `Cancel visit: ${name}` }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel visit' }),
    );
    expect(await screen.findByText(/couldn’t confirm whether this was saved/)).toBeVisible();
    server.intercept = () => undefined;
  }

  it('keeps a lost action locked through ordinary refreshes, and checks every page', async () => {
    server.add('pending'); // The oldest, so it is on the second page.
    for (let i = 0; i < 100; i += 1) server.add('cancelled');
    openPage();
    await findCard('Stay 1');
    await loseCancel('Stay 1', false);
    await refresh();
    await pause();
    const check = screen.getByRole('button', { name: /Check latest status/ });
    expect(screen.queryByRole('button', { name: 'Cancel visit: Stay 1' })).toBeNull();

    server.calls.length = 0;
    await userEvent.click(check);
    expect(await screen.findByText(/This change hasn’t been applied/)).toBeVisible();
    expect(
      server.calls
        .filter(isList)
        .slice(0, 2)
        .map((c) => c.query.get('offset')),
    ).toEqual(['0', '100']);
    expect(screen.getByRole('button', { name: 'Cancel visit: Stay 1' })).toBeEnabled();
    expect(server.writes).toHaveLength(0);
  });

  it('settles a lost action that was saved, without sending it again', async () => {
    server.add('pending');
    openPage();
    await findCard('Stay 1');
    await loseCancel('Stay 1', true);
    await userEvent.click(screen.getByRole('button', { name: /Check latest status/ }));
    expect(await screen.findByText('Checked with DormioStay. Status: Cancelled.')).toBeVisible();
    expect(server.writes).toHaveLength(1);
  });

  it.each([
    ['another visit', { id: uuid(5, 77) }],
    ['another status', { status: 'rejected' }],
    ['a phone it may not disclose', { owner_phone: PHONE }],
  ])('does not accept a success that describes %s', async (_name, change) => {
    server.add('pending');
    openPage();
    await findCard('Stay 1');
    server.intercept = (call, proceed) => {
      if (!isPatch(call)) return undefined;
      proceed();
      return json({ ...server.view(server.visits[0]!), ...change });
    };
    await userEvent.click(screen.getByRole('button', { name: 'Cancel visit: Stay 1' }));
    await userEvent.type(screen.getByLabelText(/Reason for the owner/), 'kept words');
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel visit' }),
    );
    expect(await screen.findByText(/couldn’t confirm whether this was saved/)).toBeVisible();
    expect(within(card('Stay 1')).getByText('Pending')).toBeVisible();
    expect(document.body).not.toHaveTextContent('98765');
  });

  it('does not let a read that began before an action undo its result', async () => {
    const visit = server.add('pending');
    openPage();
    await findCard('Stay 1');
    const old = held();
    const before = json({ items: [server.view(visit)], total: 1 });
    let first = true;
    server.intercept = (call) => {
      if (!isList(call) || !first) return undefined;
      first = false;
      return old.promise;
    };
    await refresh();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel visit: Stay 1' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel visit' }),
    );
    await screen.findByText('Saved. Status: Cancelled.');
    await old.release(before);
    expect(within(card('Stay 1')).getByText('Cancelled')).toBeVisible();
    expect(screen.queryByText('Pending')).toBeNull();
  });

  it('F1: a delayed confirmation cannot bring back a stay and phone that were hidden', async () => {
    const visit = server.add('reschedule_requested');
    openPage();
    await findCard('Stay 1');
    const answer = held();
    let commit!: () => Response;
    server.intercept = (call, proceed) => {
      if (!isPatch(call)) return undefined;
      commit = proceed;
      return answer.promise;
    };
    await userEvent.click(screen.getByRole('button', { name: 'Confirm new time: Stay 1' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm new time' }),
    );
    await pause();
    // Answered while the stay was listed, with its name and phone, but delivered late.
    const full = commit();
    visit.status = 'reschedule_requested';
    visit.hidden = true;
    await refresh();
    expect(await screen.findByText('Stay not listed right now')).toBeVisible();
    visit.status = 'confirmed';
    const next = held();
    server.intercept = (call) => (isList(call) ? next.promise : undefined);
    await answer.release(full);
    expect(await screen.findByText('Saved. Status: Confirmed.')).toBeVisible();
    expect(document.body).not.toHaveTextContent(/Stay 1|98765/);
    expect(document.querySelectorAll('a[href^="tel:"]')).toHaveLength(0);
    // Only the read that follows may disclose them again.
    visit.hidden = false;
    await next.release(json({ items: [server.view(visit)], total: 1 }));
    await findCard('Stay 1');
    expect(document.querySelector('a[href="tel:+919876543210"]')).toBeVisible();
  });

  it('hides phone numbers while a refresh has failed', async () => {
    const visit = server.add('accepted');
    openPage();
    await findCard('Stay 1');
    expect(screen.getByText(/98765/)).toBeVisible();
    server.intercept = (call) => (isList(call) ? failed() : undefined);
    await refresh();
    expect(await screen.findByText(/Couldn’t refresh your visits/)).toBeVisible();
    expect(screen.queryByText(/98765/)).toBeNull();
    // The listing was withdrawn meanwhile: the next good read removes its details too.
    visit.hidden = true;
    server.intercept = () => undefined;
    await refresh();
    expect(await screen.findByText('Stay not listed right now')).toBeVisible();
    expect(screen.queryByText(/98765/)).toBeNull();
  });

  it.each([
    [
      'moves a visit backwards',
      (v: Record<string, unknown>) => ({
        ...v,
        status: 'pending',
        events: (v.events as object[]).slice(0, 1),
      }),
    ],
    [
      'swaps one final status for another',
      (v: Record<string, unknown>) => ({
        ...v,
        status: 'rejected',
        events: (v.events as object[]).map((event, i) =>
          i === 0
            ? event
            : {
                ...event,
                actor_role: 'owner',
                actor_id: OWNER.id,
                action: 'reject',
                to_status: 'rejected',
              },
        ),
      }),
    ],
    [
      'belongs to another tenant',
      (v: Record<string, unknown>) => ({ ...v, tenant_id: TENANT_2.id }),
    ],
    [
      'changes the requested stay',
      (v: Record<string, unknown>) => ({ ...v, property_id: uuid(3, 50) }),
    ],
  ])('rejects a refresh that %s', async (_name, change) => {
    const visit = server.add('cancelled');
    openPage();
    await findCard('Stay 1');
    server.intercept = (call) =>
      isList(call) ? json({ items: [change(server.view(visit))], total: 1 }) : undefined;
    await refresh();
    expect(await screen.findByText(/Couldn’t refresh your visits/)).toBeVisible();
    expect(within(card('Stay 1')).getByText('Cancelled')).toBeVisible();
  });

  it('rejects a page that does not match its own total', async () => {
    const visit = server.add('pending');
    server.intercept = (call) =>
      isList(call) ? json({ items: [server.view(visit)], total: 2 }) : undefined;
    openPage();
    expect(await screen.findByText('Your visits couldn’t load')).toBeVisible();
  });

  it.each([
    [401, 'SESSION_EXPIRED'],
    [403, 'ACCOUNT_DISABLED'],
    [403, 'SOMETHING_NEW'],
  ])('conceals every visit after a %s %s', async (status, code) => {
    server.add('accepted');
    openPage();
    await findCard('Stay 1');
    server.intercept = (call) => (isList(call) ? apiError(status, code) : undefined);
    await refresh();
    await waitFor(() => expect(screen.queryByText('Stay 1')).toBeNull());
    expect(document.body).not.toHaveTextContent('98765');
    expect(await screen.findByText('Visits aren’t available for this account')).toBeVisible();
    const reads = server.calls.filter(isList).length;
    await pause();
    expect(server.calls.filter(isList)).toHaveLength(reads);
    server.intercept = () => undefined;
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await findCard('Stay 1')).toBeVisible();
  });

  it('keeps an action in flight, locked, across a remount of the page', async () => {
    server.add('pending');
    openPage();
    await findCard('Stay 1');
    const answer = held();
    let commit!: () => Response;
    server.intercept = (call, proceed) => {
      if (!isPatch(call)) return undefined;
      commit = proceed;
      return answer.promise;
    };
    await userEvent.click(screen.getByRole('button', { name: 'Cancel visit: Stay 1' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel visit' }),
    );
    await remountPage();
    await findCard('Stay 1');
    expect(screen.getByText(/isn’t confirmed yet/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /Cancel visit/ })).toBeNull();
    await answer.release(commit());
    expect(await screen.findByText('Saved. Status: Cancelled.')).toBeVisible();
    expect(server.writes).toHaveLength(1);
  });

  it('carries nothing to another account or to a new sign-in', async () => {
    server.add('pending');
    server.add('accepted', { tenant_id: TENANT_2.id, property_name: 'Their stay' });
    openPage();
    await findCard('Stay 1');
    const answer = held();
    let commit!: () => Response;
    server.intercept = (call, proceed) => {
      if (!isPatch(call)) return undefined;
      commit = proceed;
      return answer.promise;
    };
    await userEvent.click(screen.getByRole('button', { name: 'Cancel visit: Stay 1' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel visit' }),
    );
    await pause();
    const late = commit();
    await signOut();
    expect(document.body).not.toHaveTextContent('Stay 1');
    server.user = TENANT_2;
    await signIn();
    await answer.release(late);
    expect(await findCard('Their stay')).toBeVisible();
    expect(document.body).not.toHaveTextContent('Stay 1');
    expect(screen.getByRole('status', { name: 'Visit updates' })).toBeEmptyDOMElement();
  });

  const updates = () => screen.getByRole('status', { name: 'Visit updates' });
  async function confirmNewTime() {
    const visit = server.add('reschedule_requested');
    openPage();
    await findCard('Stay 1');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm new time: Stay 1' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm new time' }),
    );
    await waitFor(() =>
      expect(updates()).toHaveTextContent(/^Stay 1\. Saved\. Status: Confirmed\.$/),
    );
    await pause();
    return visit;
  }

  it.each<[string, (visit: ServerVisit) => void]>([
    ['hides the stay', (visit) => void (visit.hidden = true)],
    ['shows a later status', (visit) => server.move(visit, 'owner', 'cancel', 'cancelled')],
    [
      'hides the stay and shows a later status',
      (visit) => {
        visit.hidden = true;
        server.move(visit, 'owner', 'cancel', 'cancelled');
      },
    ],
  ])(
    'empties the accessible update once a refresh %s, also after a remount',
    async (_n, change) => {
      const visit = await confirmNewTime();
      change(visit);
      await refresh();
      await pause();
      expect(updates()).toBeEmptyDOMElement();
      if (visit.hidden) expect(document.body).not.toHaveTextContent('Stay 1');
      const before = updates();
      await remountPage();
      await screen.findAllByRole('article');
      // The region itself was replaced, so this is a new mount reading the kept session state.
      expect(updates()).not.toBe(before);
      expect(updates()).toBeEmptyDOMElement();
      if (visit.hidden) expect(document.body).not.toHaveTextContent('Stay 1');
    },
  );

  it('keeps a still valid accessible update when only another visit changes', async () => {
    const other = server.add('accepted', { property_name: 'Other stay' });
    server.add('accepted', { property_name: 'Hidden stay', hidden: true });
    const visit = server.add('pending', { property_name: 'Mine' });
    openPage();
    await findCard('Mine');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel visit: Mine' }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel visit' }),
    );
    await waitFor(() => expect(updates()).toHaveTextContent('Mine. Saved. Status: Cancelled.'));
    other.hidden = true;
    server.move(other, 'owner', 'cancel', 'cancelled');
    await refresh();
    await pause();
    expect(document.body).not.toHaveTextContent('Other stay');
    expect(visit.status).toBe('cancelled');
    expect(updates()).toHaveTextContent('Mine. Saved. Status: Cancelled.');
  });

  it('empties the accessible update at sign-out', async () => {
    await confirmNewTime();
    await signOut();
    expect(document.body).not.toHaveTextContent('Stay 1');
    server.user = TENANT;
    await signIn();
    await findCard('Stay 1');
    expect(updates()).toBeEmptyDOMElement();
  });

  it('empties the accessible update when access is refused', async () => {
    await confirmNewTime();
    server.intercept = (call) =>
      isList(call) ? apiError(403, 'ACCOUNT_DISABLED', 'Account disabled.') : undefined;
    await refresh();
    await screen.findByText('Visits aren’t available for this account');
    expect(updates()).toBeEmptyDOMElement();
    expect(document.body).not.toHaveTextContent('Stay 1');
  });
});
