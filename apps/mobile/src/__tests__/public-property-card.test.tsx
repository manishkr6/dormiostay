import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { PublicPropertySearchItem } from '../../../discovery-search';
import {
  PublicPropertyCard,
  publicAreaLabel,
  publicImageUri,
} from '../components/public-property-card';

jest.mock('../hooks/use-reduced-motion', () => ({ useReducedMotion: () => true }));

const item: PublicPropertySearchItem = {
  id: 'p1',
  name: 'Hillview Girls PG',
  slug: 'hillview-girls-pg',
  category_id: 'c1',
  category_name: 'PG',
  gender_policy: 'girls',
  verification_status: 'verified',
  published_at: null,
  updated_at: '2026-12-01T00:00:00Z',
  last_availability_update_at: null,
  starting_monthly_rent: 7500,
  matching_available_beds: null,
  total_available_beds: 4,
  sharing_types: ['double'],
  location: {
    location_id: 'l1',
    location_name: 'Tadong',
    public_address_text: 'Near Tadong bazaar, Gangtok',
    public_latitude: 27.31234,
    public_longitude: 88.59876,
    landmark: null,
    is_exact_location: false,
  },
  cover_image: { url: 'http://insecure.example/photo.jpg', alt_text: 'Front' },
  amenities: [
    { id: 'a1', name: 'Wi-Fi', icon: null },
    { id: 'a2', name: 'Meals', icon: null },
    { id: 'a3', name: 'Laundry', icon: null },
    { id: 'a4', name: 'Hot water', icon: null },
  ],
  distance_km: null,
  distance_is_approximate: null,
  distance_label: null,
};

describe('PublicPropertyCard', () => {
  it('shows public facts only and never coordinates', async () => {
    const onPress = jest.fn();
    await render(
      <PublicPropertyCard
        item={item}
        hasActiveRoomFilters={false}
        onPress={onPress}
        onSaveAttempt={jest.fn()}
      />,
    );
    expect(screen.getByText('Hillview Girls PG')).toBeTruthy();
    expect(screen.getByText('Near Tadong bazaar, Gangtok')).toBeTruthy();
    expect(screen.getByText('₹7,500')).toBeTruthy();
    expect(screen.getByText('4 beds left')).toBeTruthy();
    expect(screen.getByText('Wi-Fi • Meals • Laundry • +1 more')).toBeTruthy();
    expect(screen.queryByText(/27\.31|88\.59/)).toBeNull();
    // Insecure image URLs are never loaded.
    expect(screen.getByText('Photo not available')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Hillview Girls PG\./ }));
    expect(onPress).toHaveBeenCalledWith(item);
  });

  it('suppresses the badge when the matching count is unknown under room filters', async () => {
    await render(
      <PublicPropertyCard
        item={item}
        hasActiveRoomFilters
        onPress={jest.fn()}
        onSaveAttempt={jest.fn()}
      />,
    );
    expect(screen.queryByText(/beds? left|Currently full|No matching/)).toBeNull();
  });

  it('shows Currently full and Rent on request honestly', async () => {
    await render(
      <PublicPropertyCard
        item={{ ...item, total_available_beds: 0, starting_monthly_rent: null }}
        hasActiveRoomFilters={false}
        onPress={jest.fn()}
        onSaveAttempt={jest.fn()}
      />,
    );
    expect(screen.getByText('Currently full')).toBeTruthy();
    expect(screen.getByText('Rent on request')).toBeTruthy();
  });

  it('keeps save as a separate control that does not open the property', async () => {
    const onPress = jest.fn();
    const onSaveAttempt = jest.fn();
    await render(
      <PublicPropertyCard
        item={item}
        hasActiveRoomFilters={false}
        onPress={onPress}
        onSaveAttempt={onSaveAttempt}
      />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Save Hillview Girls PG' }));
    expect(onSaveAttempt).toHaveBeenCalledWith(item);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('only loads HTTPS images, sized for Cloudinary', () => {
    expect(publicImageUri('http://x/a.jpg', 400)).toBeNull();
    expect(publicImageUri('/src/fixtures/dev-assets/a.jpg', 400)).toBeNull();
    expect(publicImageUri('https://cdn.example/a.jpg', 400)).toBe('https://cdn.example/a.jpg');
    expect(publicImageUri('https://res.cloudinary.com/demo/image/upload/v1/a.jpg', 357)).toBe(
      'https://res.cloudinary.com/demo/image/upload/c_fill,w_400,q_auto,f_auto/v1/a.jpg',
    );
    expect(publicAreaLabel({ ...item, location: null })).toBe('Sikkim');
  });
});
