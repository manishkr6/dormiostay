import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { AllPgsSection } from './AllPgsSection';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function stay(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: `Stay ${id}`,
    slug: `stay-${id}`,
    category_id: 'c',
    category_name: 'PG',
    gender_policy: null,
    verification_status: 'unverified',
    published_at: null,
    updated_at: '2026-12-12T00:00:00Z',
    last_availability_update_at: null,
    starting_monthly_rent: 6500,
    matching_available_beds: 4,
    total_available_beds: 4,
    sharing_types: [],
    location: null,
    cover_image: null,
    amenities: [],
    distance_km: null,
    distance_is_approximate: null,
    distance_label: null,
    ...overrides,
  };
}

type Search = (params: URLSearchParams) => Response;

function renderSection(search: Search) {
  const calls: URLSearchParams[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://x.test');
    if (!url.pathname.endsWith('/properties')) return Promise.resolve(json({ items: [] }));
    calls.push(url.searchParams);
    return Promise.resolve(search(url.searchParams));
  });
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AllPgsSection />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { calls, container };
}

const page = (items: unknown[], total = items.length, number = 1) =>
  json({ items, total, page: number, page_size: 12 });
const button = (name: string) => screen.getByRole('button', { name });
const link = (name: string) => screen.getByRole('link', { name });
const card = (name: string) => within(screen.getByRole('link', { name }).closest('article')!);

afterEach(() => {
  vi.restoreAllMocks();
});

it('shows what the API returned for each stay, and nothing it did not', async () => {
  const { container } = renderSection(() =>
    page([
      stay('1', { gender_policy: 'boys', category_name: 'Hostel' }),
      stay('2', {
        gender_policy: 'girls',
        verification_status: 'verified',
        total_available_beds: 1,
        sharing_types: ['triple', 'double'],
        amenities: [{ id: 'a', name: 'Wi-Fi', icon: 'wifi' }],
        location: { public_address_text: 'Lower Tadong', location_name: 'Tadong', landmark: null },
      }),
      stay('3', {
        gender_policy: 'coed',
        starting_monthly_rent: null,
        total_available_beds: null,
      }),
      stay('4', { total_available_beds: 0 }),
    ]),
  );

  expect(await screen.findByRole('link', { name: 'Stay 1' })).toHaveAttribute(
    'href',
    '/property/stay-1',
  );
  expect(card('Stay 1').getByText('Boys')).toBeVisible();
  expect(card('Stay 1').getByText('4 beds left')).toBeVisible();
  expect(card('Stay 1').getByText('₹6,500')).toBeVisible();
  expect(card('Stay 1').queryByText('Verified')).toBeNull();
  expect(card('Stay 1').queryByRole('list')).toBeNull();
  expect(card('Stay 1').getByRole('img', { name: 'Photo unavailable for Stay 1' })).toBeVisible();

  expect(card('Stay 2').getByText('Girls')).toBeVisible();
  expect(card('Stay 2').getByText('Verified')).toBeVisible();
  expect(card('Stay 2').getByText('1 bed left')).toBeVisible();
  expect(card('Stay 2').getByText('Double')).toBeVisible();
  expect(card('Stay 2').getByText('Triple')).toBeVisible();
  expect(card('Stay 2').getByText('Wi-Fi')).toBeVisible();
  expect(card('Stay 2').getByText('Lower Tadong')).toBeVisible();

  expect(card('Stay 3').getByText('Co-ed')).toBeVisible();
  expect(card('Stay 3').getByText('Rent on request')).toBeVisible();
  expect(card('Stay 3').queryByText(/bed/)).toBeNull();
  expect(card('Stay 4').getByText('Currently full')).toBeVisible();

  expect(screen.getAllByText('View stay')).toHaveLength(4);
  expect(screen.queryByRole('button', { name: 'Load More Stays' })).toBeNull();
  expect(link('Filters')).toHaveAttribute('href', '/search');
  expect(container.querySelector('.lucide-sparkles, .lucide-sparkle, .lucide-star')).toBeNull();
});

it('loads more stays only while the API has more, and shows each stay once', async () => {
  const first = Array.from({ length: 12 }, (_, i) => stay(String(i + 1)));
  let failing = true;
  const { calls } = renderSection((params) => {
    if (params.get('page') === '1') return page(first, 14);
    if (failing) return json({ error: { code: 'X', message: 'x' } }, 500);
    return page([stay('12'), stay('13'), stay('14')], 14, 2);
  });

  await userEvent.click(await screen.findByRole('button', { name: 'Load More Stays' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('More stays couldn’t load');
  expect(screen.getAllByRole('article')).toHaveLength(12);

  failing = false;
  await userEvent.click(button('Load More Stays'));
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(14));
  expect(calls.at(-1)?.get('page')).toBe('2');
  expect(screen.queryByRole('button', { name: 'Load More Stays' })).toBeNull();
});

it('explains an empty catalog and links to owners, about and the areas', async () => {
  renderSection(() => page([]));
  expect(
    await screen.findByRole('heading', { name: 'Verified stays are launching soon' }),
  ).toBeVisible();
  expect(link('List Your Property')).toHaveAttribute('href', '/for-owners');
  expect(link('About DormioStay')).toHaveAttribute('href', '/about');
  expect(link('View All Stays')).toHaveAttribute('href', '/search');
  expect(link('Majitar (SMIT)')).toHaveAttribute('href', '/search?location_query=Majitar');
  expect(screen.queryByRole('button', { name: 'Load More Stays' })).toBeNull();
  expect(screen.queryByRole('article')).toBeNull();
});

it('names the filters that match nothing, sends them to the API and resets them', async () => {
  const { calls } = renderSection((params) =>
    params.has('gender_policy') || params.has('max_rent') ? page([]) : page([stay('1')]),
  );
  await screen.findByRole('link', { name: 'Stay 1' });

  await userEvent.click(button('Girls'));
  expect(
    await screen.findByRole('heading', { name: 'No approved stays match “Girls” yet' }),
  ).toBeVisible();
  await userEvent.click(button('Up to ₹8,000'));
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Sort PGs' }), 'recent');
  expect(
    await screen.findByRole('heading', {
      name: 'No approved stays match “Girls + Up to ₹8,000” yet',
    }),
  ).toBeVisible();
  await waitFor(() =>
    expect(Object.fromEntries(calls.at(-1)!)).toEqual({
      gender_policy: 'girls',
      max_rent: '8000',
      sort: 'recent',
      page: '1',
    }),
  );
  const search = '/search?max_rent=8000&gender_policy=girls&sort=recent';
  expect(link('Open Full Search')).toHaveAttribute('href', search);
  expect(link('Filters')).toHaveAttribute('href', search);

  await userEvent.click(button('Reset Filters'));
  expect(await screen.findByRole('link', { name: 'Stay 1' })).toBeVisible();
  expect(button('All Stays')).toHaveAttribute('aria-pressed', 'true');
  expect(button('Girls')).toHaveAttribute('aria-pressed', 'false');
});
