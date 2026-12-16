import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { PublicPropertySearchItem } from '../../lib/public-discovery-api';
import { PublicPropertyCard } from './PublicPropertyCard';

function item(beds: Record<string, unknown>): PublicPropertySearchItem {
  return {
    id: '55555555-5555-4555-8555-555555555555',
    name: 'Kanchenjunga View PG',
    slug: 'kanchenjunga-view-pg',
    category_id: '66666666-6666-4666-8666-666666666666',
    category_name: 'PG',
    gender_policy: 'girls',
    verification_status: 'verified',
    published_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-12T00:00:00Z',
    last_availability_update_at: '2026-12-12T00:00:00Z',
    starting_monthly_rent: 6500,
    matching_available_beds: 2,
    total_available_beds: 4,
    sharing_types: ['double'],
    location: null,
    cover_image: null,
    amenities: [],
    distance_km: null,
    distance_is_approximate: null,
    distance_label: null,
    ...beds,
  } as PublicPropertySearchItem;
}

function renderCard(beds: Record<string, unknown>, hasActiveRoomFilters: boolean) {
  return render(
    <MemoryRouter>
      <PublicPropertyCard item={item(beds)} hasActiveRoomFilters={hasActiveRoomFilters} />
    </MemoryRouter>,
  );
}

describe('PublicPropertyCard availability', () => {
  it.each([
    [false, { matching_available_beds: 4, total_available_beds: 4 }, '4 beds left'],
    [false, { matching_available_beds: 1, total_available_beds: 1 }, '1 bed left'],
    [false, { matching_available_beds: 0, total_available_beds: 0 }, 'Currently full'],
    [true, { matching_available_beds: 0, total_available_beds: 0 }, 'Currently full'],
    [true, { matching_available_beds: 0, total_available_beds: 3 }, 'No matching beds available'],
    [true, { matching_available_beds: 2, total_available_beds: 5 }, '2 matching beds left'],
    [true, { matching_available_beds: 1, total_available_beds: 5 }, '1 matching bed left'],
  ])('filters=%s %o shows "%s"', (filtered, beds, label) => {
    renderCard(beds, filtered);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('does not report unknown availability as full', () => {
    renderCard({ matching_available_beds: undefined, total_available_beds: null }, true);
    expect(screen.queryByText('Currently full')).not.toBeInTheDocument();
    expect(screen.queryByText('No matching beds available')).not.toBeInTheDocument();
    expect(screen.queryByText(/beds? left/)).not.toBeInTheDocument();
  });

  it('shows no badge when the matching count is unknown under active room filters', () => {
    renderCard({ matching_available_beds: undefined, total_available_beds: 3 }, true);
    expect(screen.queryByText(/beds? left/)).not.toBeInTheDocument();
    expect(screen.queryByText('No matching beds available')).not.toBeInTheDocument();
    expect(screen.queryByText('Currently full')).not.toBeInTheDocument();
  });

  it('still reports a known zero total as full when the matching count is unknown', () => {
    renderCard({ matching_available_beds: null, total_available_beds: 0 }, true);
    expect(screen.getByText('Currently full')).toBeInTheDocument();
  });
});

describe('PublicPropertyCard details link (T-27)', () => {
  it('links to the canonical /property route and carries the selected institution', () => {
    const inst = '33333333-3333-4333-8333-333333333333';
    const { rerender } = render(
      <MemoryRouter>
        <PublicPropertyCard item={item({ slug: 'hill view' })} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Kanchenjunga View PG' })).toHaveAttribute(
      'href',
      '/property/hill%20view',
    );
    rerender(
      <MemoryRouter>
        <PublicPropertyCard item={item({})} institutionId={inst} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Kanchenjunga View PG' })).toHaveAttribute(
      'href',
      `/property/kanchenjunga-view-pg?institution_id=${inst}`,
    );
  });

  it('never links a public card to a private preview (C5)', () => {
    render(
      <MemoryRouter>
        <PublicPropertyCard item={item({})} institutionId="33333333-3333-4333-8333-333333333333" />
      </MemoryRouter>,
    );
    const links = screen.getAllByRole('link');
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      const href = link.getAttribute('href') ?? '';
      expect(new URL(href, 'https://x.test').searchParams.has('preview')).toBe(false);
      expect(href).not.toMatch(/preview/i);
    }
  });
});
