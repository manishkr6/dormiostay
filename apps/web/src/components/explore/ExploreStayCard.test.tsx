import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import type { PublicPropertySearchItem } from '../../lib/public-discovery-api';
import { ExploreStayCard, type ExploreStayCardProps } from './ExploreStayCard';

const item: PublicPropertySearchItem = {
  id: 'a',
  name: 'Pine Ridge',
  slug: 'pine-ridge',
  category_id: 'c',
  category_name: 'PG',
  gender_policy: 'girls',
  verification_status: 'verified',
  published_at: null,
  updated_at: '2026-12-12T00:00:00Z',
  last_availability_update_at: null,
  starting_monthly_rent: 12500,
  matching_available_beds: 2,
  total_available_beds: 4,
  sharing_types: ['double'],
  location: null,
  cover_image: null,
  amenities: ['Wi-Fi', 'Meals', 'Laundry', 'Geyser'].map((name) => ({
    id: name,
    name,
    icon: null,
  })),
  distance_km: null,
  distance_is_approximate: null,
  distance_label: null,
};
const show = (props: Partial<ExploreStayCardProps> = {}) =>
  render(
    <MemoryRouter>
      <ExploreStayCard item={item} {...props} />
    </MemoryRouter>,
  );

it('shows real quick-scan details from the search result', () => {
  show();
  const card = screen.getByRole('article');
  expect(screen.getByRole('link', { name: 'Pine Ridge' })).toHaveAttribute(
    'href',
    '/property/pine-ridge',
  );
  expect(card).toHaveTextContent('From ₹12,500 /mo');
  expect(card).toHaveTextContent('No photo yet');
  expect(card).toHaveTextContent('4 beds left');
  expect(card).toHaveTextContent('Double');
  expect(card).toHaveTextContent('View stay');
  expect(card).not.toHaveTextContent(/Updated /i);
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    'Wi-Fi',
    'Meals',
    'Laundry',
    '+1 more',
  ]);
  expect(card).not.toHaveTextContent(/rating/i);
  expect(screen.queryByRole('button', { name: /map/ })).toBeNull();
});

it('leaves out empty facts, and says when a stay is full or has no listed rent', () => {
  const bare = {
    ...item,
    gender_policy: null,
    sharing_types: [],
    amenities: [],
    updated_at: '',
  };
  const { unmount } = show({ item: bare });
  expect(screen.queryByRole('list')).toBeNull();
  unmount();
  show({ item: { ...bare, total_available_beds: 0, starting_monthly_rent: null } });
  expect(screen.getByText('Currently full')).toBeInTheDocument();
  expect(screen.getByText('Rent on request')).toBeInTheDocument();
});

it('links to its pin by pointer, focus and button, and marks the selected card', async () => {
  const user = userEvent.setup();
  const map = {
    selected: false,
    highlighted: false,
    onHover: vi.fn(),
    onUnhover: vi.fn(),
    onSelect: vi.fn(),
  };
  const { unmount } = show({ map });
  await user.click(screen.getByRole('button', { name: 'Show on map: Pine Ridge' }));
  expect(map.onHover).toHaveBeenCalledWith('a');
  expect(map.onSelect).toHaveBeenCalledWith('a');
  unmount();
  show({ map: { ...map, selected: true } });
  expect(screen.getByRole('article')).toHaveAttribute('data-selected', 'true');
  expect(screen.getByRole('button', { name: 'Shown on map: Pine Ridge' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(screen.getByText('View stay')).toBeInTheDocument();
});
