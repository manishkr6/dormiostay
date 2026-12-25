import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { PublicPropertySearchItem } from '../../../discovery-search';
import { FeaturedResidencesCarousel } from '../components/featured-residences-carousel';

jest.mock('../hooks/use-reduced-motion', () => ({ useReducedMotion: () => true }));

const stay = (n: number, over: Partial<PublicPropertySearchItem> = {}) =>
  ({
    id: `f${n}`,
    name: `Placement ${n}`,
    slug: `placement-${n}`,
    category_id: 'c1',
    category_name: 'PG',
    gender_policy: 'girls',
    verification_status: 'unverified',
    published_at: null,
    updated_at: '2026-12-01T00:00:00Z',
    last_availability_update_at: null,
    starting_monthly_rent: 6000,
    matching_available_beds: null,
    total_available_beds: 3,
    sharing_types: ['double'],
    location: null,
    cover_image: null,
    amenities: [],
    distance_km: null,
    distance_is_approximate: null,
    distance_label: null,
    ...over,
  }) as PublicPropertySearchItem;

describe('FeaturedResidencesCarousel', () => {
  it('renders nothing at all without live placements', async () => {
    const view = await render(<FeaturedResidencesCarousel items={[]} cardActions={() => ({})} />);
    expect(view.toJSON()).toBeNull();
  });

  it('labels live placements as sponsored without implying they are Verified', async () => {
    await render(
      <FeaturedResidencesCarousel items={[stay(1), stay(2)]} cardActions={() => ({})} />,
    );
    expect(screen.getByRole('header', { name: 'Featured Residences' })).toBeTruthy();
    expect(screen.getByText('Sponsored')).toBeTruthy();
    expect(screen.getByText('Placement 1')).toBeTruthy();
    expect(screen.getByText('Placement 2')).toBeTruthy();
    expect(screen.queryByText('Verified')).toBeNull();
  });

  it('keeps opening and saving a placement separate', async () => {
    const onPress = jest.fn();
    const onSaveAttempt = jest.fn();
    await render(
      <FeaturedResidencesCarousel
        items={[stay(1)]}
        cardActions={() => ({ onPress, onSaveAttempt })}
      />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Save Placement 1' }));
    expect(onSaveAttempt).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: /^Placement 1\./ }));
    expect(onPress).toHaveBeenCalledWith(expect.objectContaining({ slug: 'placement-1' }));
  });
});
