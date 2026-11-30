import React from 'react';
import { render, fireEvent, screen, waitFor, cleanup, act } from '@testing-library/react-native';
import { FeaturedResidencesCarousel } from '../components/featured-residences-carousel';
import { MOCK_LISTINGS } from '../fixtures/mock-listings';

// Mock useReducedMotion
jest.mock('../hooks/use-reduced-motion', () => ({
  useReducedMotion: () => false,
}));

describe('FeaturedResidencesCarousel', () => {
  const featured = MOCK_LISTINGS.filter((l) => l.isFeatured);

  afterEach(() => {
    cleanup();
  });

  it('renders section title, subtitle, and Sponsored badge', async () => {
    await render(<FeaturedResidencesCarousel />);

    expect(screen.getByText('Featured Residences')).toBeTruthy();
    expect(
      screen.getByText('Highlighted student stays selected for greater visibility.'),
    ).toBeTruthy();
    expect(screen.getByText('Sponsored')).toBeTruthy();
  });

  it('renders initial featured residence details', async () => {
    await render(<FeaturedResidencesCarousel />);

    expect(screen.getByText(featured[0]!.name)).toBeTruthy();
    expect(screen.getByText(new RegExp(featured[0]!.area))).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View residence' })).toBeTruthy();
  });

  it('cycles through slides using Next and Previous controls', async () => {
    await render(<FeaturedResidencesCarousel />);

    const nextBtn = screen.getByLabelText('Next featured residence');
    const prevBtn = screen.getByLabelText('Previous featured residence');

    expect(screen.getByText(featured[0]!.name)).toBeTruthy();

    fireEvent.press(nextBtn);
    await waitFor(() => {
      expect(screen.getByText(featured[1]!.name)).toBeTruthy();
    });

    fireEvent.press(prevBtn);
    await waitFor(() => {
      expect(screen.getByText(featured[0]!.name)).toBeTruthy();
    });
  });

  it('navigates via pagination tab dots', async () => {
    await render(<FeaturedResidencesCarousel />);

    const targetDot = screen.getByLabelText(`Go to slide 2: ${featured[1]!.name}`);
    fireEvent.press(targetDot);

    await waitFor(() => {
      expect(screen.getByText(featured[1]!.name)).toBeTruthy();
    });
  });

  it('advances automatically every 3 seconds during autoplay', async () => {
    jest.useFakeTimers();
    try {
      await render(<FeaturedResidencesCarousel />);

      expect(screen.getByText(featured[0]!.name)).toBeTruthy();

      await act(async () => {
        jest.advanceTimersByTime(3000);
      });

      expect(screen.getByText(featured[1]!.name)).toBeTruthy();
    } finally {
      cleanup();
      jest.useRealTimers();
    }
  });

  it('isolates the Save action without selecting the card', async () => {
    const onToggleSave = jest.fn();
    const onSelectResidence = jest.fn();

    await render(
      <FeaturedResidencesCarousel
        onToggleSave={onToggleSave}
        onSelectResidence={onSelectResidence}
        savedIds={new Set(['prop-pg-001'])}
      />,
    );

    const saveButton = screen.getByLabelText(
      new RegExp(`Remove ${featured[0]!.name} from saved`, 'i'),
    );
    fireEvent.press(saveButton);

    expect(onToggleSave).toHaveBeenCalledWith(featured[0]!.id);
    expect(onSelectResidence).not.toHaveBeenCalled();
  });

  it('calls onSelectResidence when View residence CTA is pressed', async () => {
    const onSelectResidence = jest.fn();

    await render(<FeaturedResidencesCarousel onSelectResidence={onSelectResidence} />);

    const viewButton = screen.getByRole('button', { name: 'View residence' });
    fireEvent.press(viewButton);

    expect(onSelectResidence).toHaveBeenCalledWith(featured[0]);
  });
});
