import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { PropertyCard } from './PropertyCard';
import { PropertyCardSkeleton } from './PropertyCardSkeleton';
import { MOCK_LISTINGS, type PropertyListing } from '../../fixtures/mock-listings';

describe('PropertyCard', () => {
  const sampleListing: PropertyListing = MOCK_LISTINGS[0]!;

  it('renders property name, distance, sharing types, and formatted INR rent', () => {
    render(<PropertyCard listing={sampleListing} />);

    expect(
      screen.getByRole('heading', { level: 4, name: 'Pine Ridge Student Residency' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Tadong')).toBeInTheDocument();
    expect(screen.getByText(/350m from ICFAI University/)).toBeInTheDocument();
    expect(screen.getByText('Single')).toBeInTheDocument();
    expect(screen.getByText('Double')).toBeInTheDocument();
    // Currency check
    expect(screen.getByText('₹7,500')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
  });

  it('toggles favorite button with proper aria-pressed attribute', async () => {
    const user = userEvent.setup();
    const handleToggle = vi.fn();

    const { rerender } = render(
      <PropertyCard listing={sampleListing} isSaved={false} onToggleSave={handleToggle} />,
    );

    const heartBtn = screen.getByRole('button', {
      name: `Save ${sampleListing.name} to favorites`,
    });
    expect(heartBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(heartBtn);
    expect(handleToggle).toHaveBeenCalledWith(sampleListing.id);

    rerender(<PropertyCard listing={sampleListing} isSaved={true} onToggleSave={handleToggle} />);
    expect(
      screen.getByRole('button', { name: `Remove ${sampleListing.name} from saved` }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('handles image loading error gracefully by displaying placeholder', () => {
    render(<PropertyCard listing={sampleListing} />);

    const img = screen.getByRole('img', { name: sampleListing.coverImageAlt });
    expect(img).toBeInTheDocument();

    // Trigger image error
    fireEvent.error(img);

    expect(screen.getByLabelText('Image not available placeholder')).toBeInTheDocument();
  });

  it('supports keyboard navigation via Enter key', async () => {
    const user = userEvent.setup();
    const handleClick = vi.fn();

    render(<PropertyCard listing={sampleListing} onClick={handleClick} />);
    const card = screen.getByRole('region', {
      name: `${sampleListing.name}, ${sampleListing.area}`,
    });

    card.focus();
    expect(card).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(handleClick).toHaveBeenCalledWith(sampleListing);
  });
});

describe('PropertyCardSkeleton', () => {
  it('renders skeleton states matching card layout to avoid layout shift', () => {
    render(<PropertyCardSkeleton />);
    expect(screen.getByRole('status', { name: 'Loading property photo' })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading title' })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading price' })).toBeInTheDocument();
  });
});
