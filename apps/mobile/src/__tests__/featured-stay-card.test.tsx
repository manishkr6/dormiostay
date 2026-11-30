import React from 'react';
import { render, fireEvent, screen, act, cleanup } from '@testing-library/react-native';
import { FeaturedStayCard } from '../components/featured-stay-card';
import { FEATURED_STAYS } from '../fixtures/mock-listings';

describe('FeaturedStayCard Carousel & Data Mapping', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders exactly 3 distinct mock properties with correct titles, areas, and prices', async () => {
    await render(<FeaturedStayCard />);

    // Section title
    expect(screen.getByText('Featured Stay')).toBeTruthy();
    expect(screen.getByText('See all')).toBeTruthy();

    // Verify all 3 distinct mock properties are rendered in carousel slides
    expect(screen.getByText('Mountain View Residency')).toBeTruthy();
    expect(screen.getByText('Tadong, Gangtok')).toBeTruthy();
    expect(screen.getByText(/₹8,500/)).toBeTruthy();

    expect(screen.getByText('Pinewood Student Living')).toBeTruthy();
    expect(screen.getByText('Development Area, Gangtok')).toBeTruthy();
    expect(screen.getByText(/₹7,200/)).toBeTruthy();

    expect(screen.getByText('Himalayan Comfort Hostel')).toBeTruthy();
    expect(screen.getByText('Deorali, Gangtok')).toBeTruthy();
    expect(screen.getByText(/₹9,000/)).toBeTruthy();
  });

  it('automatically slides to the next featured property every 3 seconds', async () => {
    jest.useFakeTimers();
    try {
      await render(<FeaturedStayCard />);

      expect(screen.getByText('Mountain View Residency')).toBeTruthy();

      await act(async () => {
        jest.advanceTimersByTime(3000);
      });

      expect(screen.getByText('Pinewood Student Living')).toBeTruthy();

      await act(async () => {
        jest.advanceTimersByTime(3000);
      });

      expect(screen.getByText('Himalayan Comfort Hostel')).toBeTruthy();
    } finally {
      cleanup();
      jest.useRealTimers();
    }
  });

  it('renders 3 unique slide badges without duplicate labels', async () => {
    await render(<FeaturedStayCard />);

    expect(screen.getByText("Editor's Pick")).toBeTruthy();
    expect(screen.getByText('Student Favorite')).toBeTruthy();
    expect(screen.getByText('Top Rated')).toBeTruthy();
  });

  it('provides 3 pagination dots matching the 3 featured properties', async () => {
    await render(<FeaturedStayCard />);

    expect(screen.getByLabelText('Go to slide 1')).toBeTruthy();
    expect(screen.getByLabelText('Go to slide 2')).toBeTruthy();
    expect(screen.getByLabelText('Go to slide 3')).toBeTruthy();
  });

  it('allows saving and unsaving a featured property without triggering card select', async () => {
    const onToggleSave = jest.fn();
    const onSelectProperty = jest.fn();

    await render(
      <FeaturedStayCard
        onToggleSave={onToggleSave}
        onSelectProperty={onSelectProperty}
        savedIds={new Set(['prop-featured-001'])}
      />,
    );

    // Slide 1 is saved
    const unsaveButton = screen.getByLabelText(
      `Remove ${FEATURED_STAYS[0]!.name} from saved`,
    );
    fireEvent.press(unsaveButton);
    expect(onToggleSave).toHaveBeenCalledWith('prop-featured-001');
    expect(onSelectProperty).not.toHaveBeenCalled();
  });

  it('selects property when the card is pressed', async () => {
    const onSelectProperty = jest.fn();

    await render(
      <FeaturedStayCard onSelectProperty={onSelectProperty} />,
    );

    const cardButton = screen.getByLabelText(
      new RegExp(`Featured Stay: ${FEATURED_STAYS[0]!.name}`, 'i'),
    );
    fireEvent.press(cardButton);
    expect(onSelectProperty).toHaveBeenCalledWith(FEATURED_STAYS[0]);
  });
});
