import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WhyTrustSection } from './WhyTrustSection';

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
    Promise.resolve(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <WhyTrustSection />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(container.querySelector('section#dormiostay-standard')).toHaveAccessibleName(
    'Why Students & Owners Trust DormioStay',
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const tab = (name: string) => screen.getByRole('tab', { name });
const button = (name: string) => screen.getByRole('button', { name });
const room = (name: string) => screen.getByText(name).closest('button')!;
const card = (title: string) =>
  within(screen.getByRole('heading', { level: 3, name: title }).closest('article')!);

it('changes the subtitle and all five introductions for owners, also from the keyboard', async () => {
  const texts = () => [
    screen.getByRole('heading', { level: 2 }).nextElementSibling!.textContent,
    ...screen
      .getAllByRole('heading', { level: 3 })
      .map((heading) => heading.nextElementSibling!.textContent),
  ];
  const students = texts();
  expect(students).toHaveLength(6);
  await userEvent.click(tab('For Students'));
  await userEvent.keyboard('{ArrowRight}');
  expect(tab('For Owners')).toHaveAttribute('aria-selected', 'true');
  expect(tab('For Owners')).toHaveFocus();
  texts().forEach((text, index) => expect(text).not.toBe(students[index]));
  [
    /serious students.*Zero brokerage/,
    /your host application and each listing before it goes live/,
    /fewer mismatched calls/,
    /Majitar for SMIT, or Tadong for Sikkim University and ICFAI/,
    /Accepting a visit shares only your phone number/,
    /Update your free beds yourself/,
  ].forEach((copy, index) => expect(texts()[index]).toMatch(copy));
  expect(screen.getByText(/Rent and details lock once submitted or live/)).toBeVisible();
});

it('says that stays are reviewed, and gives owners a next step', async () => {
  expect(
    screen.getByText('Reviewed Student Stays Across Sikkim · Direct Owner Listings'),
  ).toBeVisible();
  expect(screen.queryByRole('link', { name: 'List Your Property' })).toBeNull();
  await userEvent.click(tab('For Owners'));
  expect(screen.getByRole('link', { name: 'List Your Property' })).toHaveAttribute(
    'href',
    '/for-owners',
  );
  await userEvent.click(tab('Visit Confirmed'));
  expect(screen.getByText('Only your phone number is shared')).toBeVisible();
  expect(screen.getByText(/full street address is not shared/)).toBeVisible();
});

it('opens one review check at a time and promises no on-site inspection', async () => {
  const first = button('Room details and photos');
  const utilities = button('Geyser, Wi-Fi and utilities');
  expect(first).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('1/5 inspecting')).toBeVisible();
  await userEvent.click(utilities);
  expect(utilities).toHaveAttribute('aria-expanded', 'true');
  expect(first).toHaveAttribute('aria-expanded', 'false');
  expect(document.getElementById(utilities.getAttribute('aria-controls')!)).toHaveTextContent(
    'We do not test them on site',
  );
  await userEvent.click(utilities);
  expect(utilities).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByText('Tap to inspect')).toBeVisible();
  expect(screen.getByText(/not an in-person inspection/)).toBeVisible();
});

it('recalculates the example total and says that it is an example', async () => {
  const costs = card('Know the full monthly cost');
  const total = () => costs.getByText('Total Monthly Cost').nextElementSibling;
  expect(total()).toHaveTextContent('₹10,000');
  await userEvent.click(tab('Single'));
  expect(total()).toHaveTextContent('₹12,500');
  const meals = screen.getByRole('switch', { name: 'Meals' });
  await userEvent.click(meals);
  expect(meals).toHaveAttribute('aria-checked', 'false');
  expect(total()).toHaveTextContent('₹9,500');
  await userEvent.click(tab('Triple'));
  expect(total()).toHaveTextContent('₹5,500');
  expect(costs.getByText('Sample Example')).toBeVisible();
  expect(costs.getByText(/^Illustrative example — actual rent/)).toBeVisible();
});

it('links each campus to its area and marks the distances as made up', async () => {
  const campus = card('Search around your campus');
  expect(campus.getByText('0.4 km')).toBeVisible();
  expect(campus.getByRole('link', { name: 'Explore near SMIT Majitar' })).toHaveAttribute(
    'href',
    '/search?location_query=Majitar',
  );
  await userEvent.click(tab('ICFAI Gangtok'));
  expect(campus.queryByText('0.4 km')).toBeNull();
  expect(campus.getByRole('link', { name: 'Explore near ICFAI Gangtok' })).toHaveAttribute(
    'href',
    '/search?location_query=Tadong',
  );
  expect(campus.getByText(/^Made-up straight-line distances/)).toBeVisible();
});

it('shares the phone number, not the address, once a visit is accepted', async () => {
  const privacy = card('Private details stay private');
  expect(privacy.getByText('Approximate area, phone hidden')).toBeVisible();
  await userEvent.click(tab('Visit Confirmed'));
  expect(privacy.getByText('Owner’s phone number shared')).toBeVisible();
  expect(privacy.getByText(/full address is not added/)).toBeVisible();
});

it('selects a sample room and previews a request without sending one', async () => {
  await userEvent.click(room('Single Room'));
  expect(room('Single Room')).toHaveAttribute('aria-pressed', 'true');
  expect(room('Double Sharing')).toHaveAttribute('aria-pressed', 'false');

  const before = vi.mocked(fetch).mock.calls.length;
  await userEvent.click(button('Preview Visit Request'));
  expect(screen.getByRole('status')).toHaveTextContent('Sample Preview — No Request Sent');
  await userEvent.click(button('Dismiss preview message'));
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
  expect(vi.mocked(fetch).mock.calls).toHaveLength(before);
});

it('dismisses the preview message by itself, counting from the last press', () => {
  vi.useFakeTimers();
  fireEvent.click(button('Preview Visit Request'));
  act(() => vi.advanceTimersByTime(3000));
  fireEvent.click(button('Preview Visit Request'));
  act(() => vi.advanceTimersByTime(3000));
  expect(screen.getByRole('status')).toHaveTextContent('No Request Sent');
  act(() => vi.advanceTimersByTime(1500));
  expect(screen.getByRole('status')).toBeEmptyDOMElement();
});
