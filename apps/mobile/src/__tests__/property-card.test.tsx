import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react-native';
import { PropertyCard } from '../components/property-card';
import { PriceDisplay } from '../components/price-display';
import { TrustBadge } from '../components/trust-badge';
import { RoomConfigCard } from '../components/room-config-card';
import { MOCK_LISTINGS } from '../fixtures/mock-listings';

describe('Property Discovery & Display Components', () => {
  const sampleListing = MOCK_LISTINGS[0]!;

  describe('PriceDisplay', () => {
    it('formats INR currency with proper separators and billing period', async () => {
      await render(<PriceDisplay amount={7500} period="month" />);
      expect(screen.getByText('₹7,500')).toBeTruthy();
      expect(screen.getByText('/ month')).toBeTruthy();
    });

    it('renders alternative periods and sizes', async () => {
      await render(<PriceDisplay amount={120000} period="year" size="large" />);
      expect(screen.getByText('₹1,20,000')).toBeTruthy();
      expect(screen.getByText('/ year')).toBeTruthy();
    });

    it('renders without period suffix when period is empty', async () => {
      await render(<PriceDisplay amount={5000} period="" />);
      expect(screen.getByText('₹5,000')).toBeTruthy();
      expect(screen.queryByText('/ month')).toBeNull();
    });
  });

  describe('TrustBadge', () => {
    it('renders verified badge with label and accessible icon', async () => {
      await render(<TrustBadge kind="verified" />);
      expect(screen.getByText('Verified')).toBeTruthy();
    });

    it('renders campus proximity badge with distance label', async () => {
      await render(<TrustBadge kind="campus" label="4 min walk" />);
      expect(screen.getByText('4 min walk')).toBeTruthy();
    });

    it('renders featured and safety badges', async () => {
      await render(<TrustBadge kind="featured" />);
      expect(screen.getByText('Featured')).toBeTruthy();

      await render(<TrustBadge kind="safety" />);
      expect(screen.getByText('Student Safe')).toBeTruthy();
    });
  });

  describe('RoomConfigCard', () => {
    const config = sampleListing.roomConfigurations[0]!;

    it('renders room configuration details and selection state', async () => {
      const onSelect = jest.fn();
      await render(<RoomConfigCard room={config} isSelected={false} onSelect={onSelect} />);

      expect(screen.getByText('Single Sharing')).toBeTruthy();
      expect(screen.getByText('₹9,500')).toBeTruthy();
      expect(screen.getByText('Deposit: ₹9,500')).toBeTruthy();
      expect(screen.getByText('1 beds available')).toBeTruthy();

      const selectBtn = screen.getByText('Select Room');
      fireEvent.press(selectBtn);
      expect(onSelect).toHaveBeenCalledTimes(1);
    });

    it('shows selected state', async () => {
      await render(<RoomConfigCard room={config} isSelected={true} onSelect={jest.fn()} />);
      expect(screen.getByText('Selected')).toBeTruthy();
    });
  });

  describe('PropertyCard', () => {
    it('renders listing headline, area, distance, and price', async () => {
      await render(<PropertyCard listing={sampleListing} isFavorite={false} />);

      expect(screen.getByText(sampleListing.name)).toBeTruthy();
      expect(screen.getByText(new RegExp(sampleListing.area))).toBeTruthy();
      expect(screen.getByText('₹7,500')).toBeTruthy();
      expect(screen.getByText('/ month')).toBeTruthy();
      expect(screen.getByText(sampleListing.availability)).toBeTruthy();
    });

    it('fires onToggleFavorite callback when favorite button is pressed', async () => {
      const onToggleFavorite = jest.fn();
      await render(
        <PropertyCard
          listing={sampleListing}
          isFavorite={false}
          onToggleFavorite={onToggleFavorite}
        />,
      );

      const favButton = screen.getByLabelText(/Save .* to favorites/i);
      expect(favButton).toBeTruthy();
      fireEvent.press(favButton);
      expect(onToggleFavorite).toHaveBeenCalledWith(sampleListing.id);
    });

    it('fires onPress callback when card is pressed', async () => {
      const onPress = jest.fn();
      await render(<PropertyCard listing={sampleListing} onPress={onPress} />);

      const card = screen.getByLabelText(new RegExp(`^${sampleListing.name},`, 'i'));
      fireEvent.press(card);
      expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('renders structured white rounded card with separate view details action', async () => {
      await render(<PropertyCard listing={sampleListing} />);

      // Accessible View Details button is present
      expect(screen.getByText('View details')).toBeTruthy();

      // Outer card has 18dp radius and white background
      const card = screen.getByLabelText(new RegExp(`^${sampleListing.name},`, 'i'));
      expect(card.props.style).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            backgroundColor: '#FFFFFF',
            borderRadius: 18,
            borderWidth: 1.5,
            borderColor: '#CBD5E1',
          }),
        ]),
      );
    });
  });
});
