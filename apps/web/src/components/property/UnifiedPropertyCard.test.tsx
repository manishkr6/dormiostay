import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { PublicPropertySearchItem } from '../../lib/public-discovery-api';
import { UnifiedPropertyCard } from './UnifiedPropertyCard';

const baseItem: PublicPropertySearchItem = {
  id: 'prop-1',
  name: 'Deorali Pines Girls PG',
  slug: 'deorali-pines-girls-pg',
  category_id: 'cat-1',
  category_name: 'PG',
  gender_policy: 'girls',
  verification_status: 'verified',
  published_at: null,
  updated_at: '2026-12-28T00:00:00Z',
  last_availability_update_at: null,
  starting_monthly_rent: 7400,
  matching_available_beds: 3,
  total_available_beds: 3,
  sharing_types: ['double', 'single'],
  location: {
    location_id: 'loc-1',
    location_name: 'Deorali',
    public_address_text: 'Deorali, Gangtok',
    public_latitude: 27.31,
    public_longitude: 88.6,
    landmark: 'Near Deorali Ropeway Station',
    is_exact_location: true,
  },
  cover_image: {
    url: '/assets/owner-approved-hero-bg.webp',
    alt_text: 'Deorali Pines Girls PG view',
  },
  amenities: ['CCTV', 'Geyser', 'Laundry', 'Meals', 'Wi-Fi', 'Parking'].map((name) => ({
    id: name,
    name,
    icon: null,
  })),
  distance_km: null,
  distance_is_approximate: null,
  distance_label: null,
};

function renderCard(props: Partial<Parameters<typeof UnifiedPropertyCard>[0]> = {}) {
  return render(
    <MemoryRouter>
      <UnifiedPropertyCard item={baseItem} {...props} />
    </MemoryRouter>,
  );
}

describe('UnifiedPropertyCard', () => {
  it('renders full-bleed overlays, title directly below photo, sharing pills, colored amenities, and View stay CTA', () => {
    renderCard();
    const card = screen.getByRole('article');

    expect(card).toHaveTextContent('Girls');
    expect(card).toHaveTextContent('Verified');
    expect(card).toHaveTextContent('3 beds left');
    expect(card).toHaveTextContent('Deorali Pines Girls PG');
    expect(card).toHaveTextContent('Deorali, Gangtok');
    expect(card).toHaveTextContent('Near Deorali Ropeway Station');
    expect(card).toHaveTextContent('Single');
    expect(card).toHaveTextContent('Double');
    expect(card).toHaveTextContent('From ₹7,400 /mo');
    expect(card).toHaveTextContent('View stay');

    // No category/updated-time row above the title
    expect(card).not.toHaveTextContent(/Updated /i);

    // No Show on map button without onShowOnMap
    expect(screen.queryByRole('button', { name: /Show on map/i })).toBeNull();

    // Max 3 visible amenities + +3 overflow badge
    const amenityList = screen.getByRole('list', { name: 'Key amenities' });
    expect(
      within(amenityList)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['CCTV', 'Geyser', 'Laundry', '+3 more']);
  });

  it('deduplicates leading "Near " prefixes on landmarks and hides landmarks already in area', () => {
    const cases: Array<{ landmark: string | null; expected: string | null }> = [
      { landmark: 'Near Near Deorali Ropeway Station', expected: 'Near Deorali Ropeway Station' },
      { landmark: 'near  SMIT Gate', expected: 'Near SMIT Gate' },
      { landmark: 'Deorali Ropeway Station', expected: 'Near Deorali Ropeway Station' },
      { landmark: 'Deorali', expected: null },
      { landmark: 'Near ', expected: null },
    ];

    for (const { landmark, expected } of cases) {
      const { unmount } = renderCard({
        item: {
          ...baseItem,
          location: { ...baseItem.location!, landmark },
        },
      });
      const card = screen.getByRole('article');
      if (expected) {
        expect(card).toHaveTextContent(expected);
        expect(card).not.toHaveTextContent('Near Near');
      } else {
        expect(card).not.toHaveTextContent(/Near\s/);
      }
      unmount();
    }
  });

  it('shows the "Show on map" pill only when onShowOnMap is provided and reflects mapSelected state', async () => {
    const user = userEvent.setup();
    const onShowOnMap = vi.fn();

    const { unmount } = renderCard({ onShowOnMap });
    const mapBtn = screen.getByRole('button', {
      name: 'Show on map: Deorali Pines Girls PG',
    });
    expect(mapBtn).toHaveAttribute('aria-pressed', 'false');
    await user.click(mapBtn);
    expect(onShowOnMap).toHaveBeenCalledWith('prop-1');
    unmount();

    renderCard({ onShowOnMap, mapSelected: true });
    expect(screen.getByRole('article')).toHaveAttribute('data-selected', 'true');
    expect(
      screen.getByRole('button', { name: 'Shown on map: Deorali Pines Girls PG' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('renders real per-sharing-type prices below the amenities row', () => {
    renderCard({
      item: {
        ...baseItem,
        sharing_prices: [
          { sharing_type: 'single', monthly_rent: 9500 },
          { sharing_type: 'double', monthly_rent: 7400 },
        ],
      },
    });
    const card = screen.getByRole('article');
    expect(card).toHaveTextContent('Single₹9,500');
    expect(card).toHaveTextContent('Double₹7,400');

    const text = card.textContent ?? '';
    expect(text.indexOf('Laundry')).toBeLessThan(text.indexOf('Single'));
  });

  it('renders pagination dots and slides between real photos when multiple images exist', async () => {
    const user = userEvent.setup();
    renderCard({
      item: {
        ...baseItem,
        images: [
          { url: '/assets/owner-approved-hero-bg.webp', alt_text: 'Exterior view' },
          { url: '/assets/hero-bg.webp', alt_text: 'Bedroom view' },
          { url: '/assets/owner-banner-bg.webp', alt_text: 'Mountain view' },
        ],
      },
    });

    const dot1 = screen.getByRole('button', {
      name: 'View photo 1 of 3 for Deorali Pines Girls PG',
    });
    const dot2 = screen.getByRole('button', {
      name: 'View photo 2 of 3 for Deorali Pines Girls PG',
    });
    expect(dot1).toHaveAttribute('aria-pressed', 'true');
    expect(dot2).toHaveAttribute('aria-pressed', 'false');

    await user.click(dot2);
    expect(dot1).toHaveAttribute('aria-pressed', 'false');
    expect(dot2).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Next photo of Deorali Pines Girls PG' }));
    expect(
      screen.getByRole('button', { name: 'View photo 3 of 3 for Deorali Pines Girls PG' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('supports list layout and omits optional rows when data is absent', () => {
    renderCard({
      layout: 'list',
      item: {
        ...baseItem,
        gender_policy: null,
        verification_status: 'unverified',
        starting_monthly_rent: null,
        total_available_beds: 0,
        sharing_types: [],
        amenities: [],
        location: null,
      },
    });
    const card = screen.getByRole('article');
    expect(card.className).toContain('sm:flex-row');
    expect(card).toHaveTextContent('Currently full');
    expect(card).toHaveTextContent('Rent on request');
    expect(screen.queryByRole('list', { name: 'Key amenities' })).toBeNull();
    expect(card).not.toHaveTextContent('Verified');
  });
});
