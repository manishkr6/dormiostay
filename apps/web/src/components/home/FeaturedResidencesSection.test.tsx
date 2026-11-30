import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FeaturedResidencesSection } from './FeaturedResidencesSection';
import { MOCK_LISTINGS } from '../../fixtures/mock-listings';

describe('FeaturedResidencesSection', () => {
  const featuredListings = MOCK_LISTINGS.filter((l) => l.isFeatured);

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders section title, subtitle, and sponsored badge', () => {
    render(<FeaturedResidencesSection />);

    expect(
      screen.getByRole('heading', { level: 2, name: 'Featured Residences' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Discover highlighted student stays selected for greater visibility.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Sponsored promotional listing')).toBeInTheDocument();
  });

  it('renders exactly the featured demo listings in rotation', () => {
    render(<FeaturedResidencesSection />);

    // Starts on first featured listing
    expect(
      screen.getByRole('heading', { level: 3, name: featuredListings[0]!.name }),
    ).toBeInTheDocument();
  });

  it('implements desktop horizontal image-left (45%) and info-right (55%) layout inside one card', () => {
    render(<FeaturedResidencesSection />);

    const card = screen.getByRole('group', { name: new RegExp(featuredListings[0]!.name) });
    expect(card).toBeInTheDocument();

    // Check inner flex-col / lg:flex-row container
    const flexContainer = card.querySelector('.flex.flex-col.lg\\:flex-row');
    expect(flexContainer).not.toBeNull();

    // Check 45% image container and 55% info container
    const imageContainer = card.querySelector('.lg\\:w-\\[45\\%\\]');
    const infoContainer = card.querySelector('.lg\\:w-\\[55\\%\\]');
    expect(imageContainer).not.toBeNull();
    expect(infoContainer).not.toBeNull();
  });

  it('navigates manually with Next and Previous buttons', () => {
    render(<FeaturedResidencesSection />);

    const nextBtn = screen.getByRole('button', { name: 'Next featured residence' });
    const prevBtn = screen.getByRole('button', { name: 'Previous featured residence' });

    // Initial slide
    expect(screen.getByText(featuredListings[0]!.name)).toBeInTheDocument();

    // Next slide
    fireEvent.click(nextBtn);
    expect(screen.getByText(featuredListings[1]!.name)).toBeInTheDocument();

    // Previous slide
    fireEvent.click(prevBtn);
    expect(screen.getByText(featuredListings[0]!.name)).toBeInTheDocument();
  });

  it('navigates via pagination tab dots', () => {
    render(<FeaturedResidencesSection />);

    const dots = screen.getAllByRole('tab');
    expect(dots).toHaveLength(featuredListings.length);

    fireEvent.click(dots[2]!);
    expect(screen.getByText(featuredListings[2]!.name)).toBeInTheDocument();
  });

  it('advances automatically every 3 seconds during autoplay', () => {
    render(<FeaturedResidencesSection />);

    expect(screen.getByText(featuredListings[0]!.name)).toBeInTheDocument();

    // Advance 3000ms
    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.getByText(featuredListings[1]!.name)).toBeInTheDocument();
  });

  it('pauses autoplay on mouse hover', () => {
    render(<FeaturedResidencesSection />);
    const section = screen.getByRole('region', { name: 'Featured Residences' });

    // Mouse enter pauses autoplay
    fireEvent.mouseEnter(section);

    act(() => {
      vi.advanceTimersByTime(9000);
    });

    // Still on first listing because hover paused it
    expect(screen.getByText(featuredListings[0]!.name)).toBeInTheDocument();

    // Mouse leave resumes autoplay
    fireEvent.mouseLeave(section);

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.getByText(featuredListings[1]!.name)).toBeInTheDocument();
  });

  it('isolates the Save action without triggering card navigation', () => {
    const onToggleSave = vi.fn();
    const onViewResidence = vi.fn();

    render(
      <FeaturedResidencesSection
        onToggleSave={onToggleSave}
        onViewResidence={onViewResidence}
        savedIds={new Set(['prop-pg-001'])}
      />,
    );

    const saveButton = screen.getByRole('button', {
      name: new RegExp(`Remove ${featuredListings[0]!.name} from saved`, 'i'),
    });
    expect(saveButton).toBeInTheDocument();

    fireEvent.click(saveButton);
    expect(onToggleSave).toHaveBeenCalledWith(featuredListings[0]!.id);
    expect(onViewResidence).not.toHaveBeenCalled();
  });

  it('calls onViewResidence when View residence CTA is clicked', () => {
    const onViewResidence = vi.fn();

    render(<FeaturedResidencesSection onViewResidence={onViewResidence} />);

    const viewButton = screen.getByRole('button', {
      name: `View residence details for ${featuredListings[0]!.name}`,
    });
    fireEvent.click(viewButton);

    expect(onViewResidence).toHaveBeenCalledWith(featuredListings[0]);
  });
});
