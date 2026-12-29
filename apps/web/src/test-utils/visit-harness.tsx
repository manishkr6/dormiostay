// A stateful stand-in for the T-29 API behind the real router, auth provider and API client.
// Its transition table is written out separately from the client rules on purpose.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { MemoryRouter, useNavigate, type NavigateFunction } from 'react-router';
import { vi } from 'vitest';
import { AppRoutes } from '../app/router';
import { ToastProvider } from '../components/ui/toast';
import { clearCsrfToken } from '../lib/api-client';
import { loginApi, logoutApi, type UserResponse } from '../lib/auth-api';
import { AuthProvider } from '../lib/auth-context';

export const uuid = (kind: number, n: number) =>
  `${String(kind).repeat(8)}-1111-4111-8111-${String(n).padStart(12, '0')}`;
export const TENANT = makeUser(uuid(1, 1), 'tenant');
export const TENANT_2 = makeUser(uuid(1, 2), 'tenant');
export const OWNER = makeUser(uuid(2, 1), 'owner');
export const PROPERTY = uuid(3, 1);
export const ROOM = uuid(4, 1);
export const PHONE = '+91 98765 43210';
export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export function makeUser(
  id: string,
  role: UserResponse['role'],
  email_verified = true,
): UserResponse {
  return {
    id,
    email: `${role}-${id.slice(-2)}@example.test`,
    role,
    status: 'active',
    email_verified,
    created_at: '2026-01-01T00:00:00Z',
  };
}

export interface ServerVisit {
  id: string;
  property_id: string;
  property_name: string;
  property_slug: string;
  /** The listing is withdrawn, so the tenant sees none of its details. */
  hidden?: boolean;
  room_configuration_id: string | null;
  tenant_id: string;
  requested_datetime: string;
  proposed_datetime: string | null;
  message: string | null;
  status: string;
  owner_response_note: string | null;
  tenant_confirmed_completed_at: string | null;
  created_at: string;
  events: {
    action: string;
    actor_role: string;
    from: string | null;
    to: string;
    note: string | null;
  }[];
}

const RULES: Record<string, { from: string[]; to: string; due?: boolean }> = {
  'tenant cancel': {
    from: ['pending', 'reschedule_requested', 'accepted', 'confirmed'],
    to: 'cancelled',
  },
  'tenant confirm-new-time': { from: ['reschedule_requested'], to: 'confirmed' },
  'tenant tenant-confirm-completed': {
    from: ['accepted', 'confirmed'],
    to: 'completed',
    due: true,
  },
  'owner accept': { from: ['pending'], to: 'accepted' },
  'owner reject': { from: ['pending'], to: 'rejected' },
  'owner propose-new-time': { from: ['pending'], to: 'reschedule_requested' },
  'owner cancel': { from: ['accepted', 'confirmed'], to: 'cancelled' },
  'owner mark-no-show': { from: ['accepted', 'confirmed'], to: 'no_show', due: true },
};
/** The shortest history the T-29 trigger can have written for each status. */
const PATHS: Record<string, [role: string, action: string, to: string][]> = {
  pending: [],
  accepted: [['owner', 'accept', 'accepted']],
  rejected: [['owner', 'reject', 'rejected']],
  reschedule_requested: [['owner', 'propose_new_time', 'reschedule_requested']],
  confirmed: [
    ['owner', 'propose_new_time', 'reschedule_requested'],
    ['tenant', 'confirm_new_time', 'confirmed'],
  ],
  completed: [
    ['owner', 'accept', 'accepted'],
    ['tenant', 'tenant_confirm_completed', 'completed'],
  ],
  cancelled: [['tenant', 'cancel', 'cancelled']],
  no_show: [
    ['owner', 'accept', 'accepted'],
    ['owner', 'mark_no_show', 'no_show'],
  ],
};
const ACTIVE = ['pending', 'reschedule_requested', 'accepted', 'confirmed'];

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
export const apiError = (
  status: number,
  code: string,
  message = code,
  fields: Record<string, string> = {},
  headers: Record<string, string> = {},
) => json({ error: { code, message, fields } }, status, headers);

export interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
  headers: Headers;
}
export type Intercept = (
  call: Call,
  /** Lets the server handle the call now and returns its answer. */
  proceed: () => Response,
) => Response | Promise<Response> | undefined;

export class VisitServer {
  user: UserResponse | null = TENANT;
  approval = 'approved';
  visits: ServerVisit[] = [];
  calls: Call[] = [];
  intercept: Intercept = () => undefined;
  private created = 0;

  add(status: string, extra: Partial<ServerVisit> = {}): ServerVisit {
    this.created += 1;
    const n = this.created;
    const proposed = ['reschedule_requested', 'confirmed'].includes(status);
    const visit: ServerVisit = {
      id: uuid(5, n),
      property_id: uuid(3, n),
      property_name: `Stay ${n}`,
      property_slug: `stay-${n}`,
      room_configuration_id: null,
      tenant_id: TENANT.id,
      requested_datetime: new Date(Date.now() + 2 * DAY).toISOString(),
      proposed_datetime: proposed ? new Date(Date.now() + 3 * DAY).toISOString() : null,
      message: null,
      status: 'pending',
      owner_response_note: null,
      tenant_confirmed_completed_at: null,
      created_at: new Date(Date.now() - 10 * DAY + n * 1000).toISOString(),
      events: [],
      ...extra,
    };
    visit.events.push({
      action: 'create',
      actor_role: 'tenant',
      from: null,
      to: 'pending',
      note: visit.message,
    });
    for (const [role, action, to] of PATHS[status]!) this.move(visit, role, action, to);
    this.visits.unshift(visit);
    return visit;
  }

  view(visit: ServerVisit): Record<string, unknown> {
    const tenant = this.user?.role === 'tenant';
    const hidden = tenant && visit.hidden === true;
    const proposal = visit.events.findIndex((event) => event.action === 'propose_new_time');
    const reveals = ['accepted', 'confirmed', 'completed'].includes(visit.status);
    return {
      id: visit.id,
      property_id: visit.property_id,
      property_name: hidden ? null : visit.property_name,
      property_slug: hidden ? null : visit.property_slug,
      room_configuration_id: visit.room_configuration_id,
      room_sharing_type: !hidden && visit.room_configuration_id ? 'double' : null,
      tenant_id: visit.tenant_id,
      tenant_name: tenant ? null : 'Asha Rai',
      owner_phone: tenant && !hidden && reveals ? PHONE : null,
      requested_datetime: visit.requested_datetime,
      proposed_datetime: visit.proposed_datetime,
      effective_scheduled_datetime: visit.proposed_datetime ?? visit.requested_datetime,
      message: visit.message,
      status: visit.status,
      owner_response_note: visit.owner_response_note,
      tenant_confirmed_completed_at: visit.tenant_confirmed_completed_at,
      created_at: visit.created_at,
      // Deliberately useless for ordering, as the real one can be.
      updated_at: '2026-01-01T00:00:00Z',
      events: hidden
        ? []
        : visit.events.map((event, index) => ({
            id: uuid(6, Number(visit.id.slice(-6)) * 10 + index),
            actor_id: event.actor_role === 'owner' ? OWNER.id : visit.tenant_id,
            actor_role: event.actor_role,
            action: event.action,
            from_status: event.from,
            to_status: event.to,
            note: event.note,
            scheduled_datetime:
              proposal >= 0 && index >= proposal
                ? visit.proposed_datetime
                : visit.requested_datetime,
            created_at: visit.created_at,
          })),
    };
  }

  private mine() {
    return this.visits.filter((v) => this.user?.role === 'owner' || v.tenant_id === this.user?.id);
  }

  /** Applies a transition as another party would, without a request from this client. */
  move(visit: ServerVisit, role: string, action: string, to: string, note: string | null = null) {
    visit.events.push({ action, actor_role: role, from: visit.status, to, note });
    visit.status = to;
    if (role === 'owner' && note !== null) visit.owner_response_note = note;
    if (to === 'completed') visit.tenant_confirmed_completed_at = new Date().toISOString();
  }

  private handle(call: Call): Response {
    const { method, path, query } = call;
    if (path === '/auth/csrf') return json({ token: 'sess.t30' });
    if (path === '/auth/me')
      return this.user ? json({ user: this.user, profile: null }) : apiError(401, 'UNAUTHORIZED');
    if (path === '/auth/logout') {
      this.user = null;
      return json({ status: 'ok' });
    }
    if (path === '/auth/login') return json({ user: this.user });
    if (path === '/auth/resend-verification')
      return json({ status: 'ok', message: 'A new verification link has been sent.' });
    if (path === '/saved') return json({ items: [], total: 0, limit: 200 });
    if (path === '/users/me/profile')
      return json({
        account: { ...this.user, owner_application_status: this.approval },
        profile: {
          full_name: 'Synthetic',
          phone: null,
          avatar_url: null,
          preferred_areas: [],
        },
      });
    if (path === '/owner/application') return json({ application: null });
    if (path === '/owner/dashboard') return json(this.dashboard());
    if (path === `/properties/hill-view`) return json(this.property());
    if (path.endsWith('/views')) return new Response(null, { status: 204 });
    if (path === '/visits' && method === 'GET') {
      const status = query.get('status');
      const all = this.mine().filter((v) => !status || v.status === status);
      const limit = Number(query.get('limit'));
      const offset = Number(query.get('offset'));
      return json({
        items: all.slice(offset, offset + limit).map((v) => this.view(v)),
        total: all.length,
      });
    }
    if (path === '/visits' && method === 'POST') {
      const body = call.body as Record<string, string | null>;
      if (this.mine().some((v) => v.property_id === body.property_id && ACTIVE.includes(v.status)))
        return apiError(409, 'VISIT_ALREADY_ACTIVE');
      const visit = this.add('pending', {
        property_id: body.property_id!,
        property_name: 'Hill View PG',
        property_slug: 'hill-view',
        room_configuration_id: body.room_configuration_id ?? null,
        tenant_id: this.user!.id,
        requested_datetime: body.requested_datetime!,
        message: body.message ?? null,
        created_at: new Date().toISOString(),
      });
      return json(this.view(visit), 201);
    }
    const match = /^\/visits\/([^/]+)$/.exec(path);
    if (match && method === 'PATCH') {
      const body = call.body as { action: string; note?: string; proposed_datetime?: string };
      const visit = this.mine().find((v) => v.id === match[1]);
      const rule = RULES[`${this.user?.role} ${body.action}`];
      if (!rule) return apiError(403, 'FORBIDDEN_ACTION');
      if (!visit) return apiError(404, 'VISIT_NOT_FOUND', 'Visit request not found.');
      if (!rule.from.includes(visit.status)) return apiError(409, 'INVALID_VISIT_TRANSITION');
      const at = Date.parse(visit.proposed_datetime ?? visit.requested_datetime);
      if (rule.due && at > Date.now())
        return apiError(409, 'VISIT_NOT_YET_DUE', 'Not before the scheduled time.');
      const role = this.user!.role;
      if (body.proposed_datetime) visit.proposed_datetime = body.proposed_datetime;
      this.move(visit, role, body.action.replaceAll('-', '_'), rule.to, body.note ?? null);
      return json(this.view(visit));
    }
    if (/^\/(institutions|locations|amenities|categories|properties)/.test(path))
      return json({ items: [], total: 0, page: 1, page_size: 12 });
    return apiError(404, 'NOT_FOUND');
  }

  private dashboard() {
    const pending = this.visits.filter((v) => v.status === 'pending').length;
    return {
      listing_counts: {
        total: 1,
        draft: 0,
        pending_review: 0,
        changes_requested: 0,
        approved: 1,
        rejected: 0,
        suspended: 0,
        archived: 0,
      },
      pending_visit_requests_count: pending,
      enquiries: { supported: false, count: null, label: 'Enquiries (coming in T-40)' },
      stale_threshold_days: 14,
      needs_attention: {
        stale_availability: [],
        pending_visits: pending
          ? [{ property_id: PROPERTY, property_name: 'Hill View PG', pending_count: pending }]
          : [],
        changes_requested: [],
      },
      properties: [],
      total_properties: 1,
      limit: 20,
      offset: 0,
    };
  }

  private property() {
    return {
      id: PROPERTY,
      name: 'Hill View PG',
      slug: 'hill-view',
      category_id: uuid(7, 1),
      category_name: 'PG',
      description: null,
      gender_policy: 'coed',
      food_policy: null,
      visitor_policy: null,
      curfew_time: null,
      smoking_policy: null,
      verification_status: 'verified',
      published_at: '2026-01-01T00:00:00Z',
      last_availability_update_at: null,
      location: null,
      rooms: [
        {
          id: ROOM,
          property_id: PROPERTY,
          sharing_type: 'double',
          description: null,
          monthly_rent: 6500,
          security_deposit: 0,
          additional_charges: null,
          total_beds: 4,
          available_beds: 2,
          is_active: true,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
      ],
      images: [],
      amenity_ids: [],
      amenities: [],
      is_preview: false,
    };
  }

  install() {
    clearCsrfToken();
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
        'http://localhost',
      );
      const call: Call = {
        method: init?.method ?? 'GET',
        path: url.pathname.replace('/api/v1', ''),
        query: url.searchParams,
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
        headers: new Headers(init?.headers),
      };
      this.calls.push(call);
      const proceed = () => this.handle(call);
      try {
        return Promise.resolve(this.intercept(call, proceed) ?? proceed());
      } catch (error) {
        return Promise.reject(error);
      }
    });
  }

  count(method: string, path: string | RegExp) {
    return this.calls.filter(
      (c) =>
        c.method === method && (typeof path === 'string' ? c.path === path : path.test(c.path)),
    ).length;
  }
  get writes() {
    return this.calls.filter((c) => c.path.startsWith('/visits') && c.method !== 'GET');
  }
}

/** A response the test releases when it chooses. */
export function held() {
  let release!: (response: Response) => void;
  let drop!: () => void;
  const promise = new Promise<Response>((resolve, reject) => {
    release = resolve;
    drop = () => reject(new TypeError('Failed to fetch'));
  });
  return {
    promise,
    release: (response: Response) =>
      act(async () => {
        release(response);
        await promise;
        await settle();
      }),
    drop: () =>
      act(async () => {
        drop();
        await settle();
      }),
  };
}
export const settle = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
export const pause = (ms = 30) => act(() => settle(ms));

let navigate: NavigateFunction;
// eslint-disable-next-line react-refresh/only-export-components -- a test helper is never hot-reloaded
function Navigator() {
  const current = useNavigate();
  useEffect(() => {
    navigate = current;
  }, [current]);
  return null;
}
/** Leaves for a public page and comes back, so the page mounts again in the same session. */
export async function remountPage() {
  await act(async () => void (await navigate('/privacy')));
  // The page loads on demand; until it is shown, the previous one is still mounted.
  await screen.findByRole('heading', { level: 1, name: /privacy/i });
  await act(async () => {
    await navigate(-1);
    await settle();
  });
}

export function renderApp(path: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 }, mutations: { retry: false } },
  });
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <AuthProvider>
          <ToastProvider>
            <MemoryRouter initialEntries={[path]}>
              <Navigator />
              <AppRoutes />
            </MemoryRouter>
          </ToastProvider>
        </AuthProvider>
      </QueryClientProvider>,
    ),
  };
}

export const signOut = () => act(async () => void (await logoutApi()));
export const signIn = () =>
  act(async () => void (await loginApi({ email: 'a@example.test', password: 'synthetic-only' })));
export const focusWindow = () =>
  act(async () => {
    window.dispatchEvent(new Event('focus'));
    await settle();
  });
