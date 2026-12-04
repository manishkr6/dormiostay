import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BrandWordmark } from './BrandWordmark';

describe('BrandWordmark (Web)', () => {
  it('renders light variant with Deep Indigo Dormio and Royal Violet Stay as one continuous accessible name', () => {
    render(<BrandWordmark variant="light" />);
    const wordmark = screen.getByText('DormioStay');
    expect(wordmark).toBeInTheDocument();

    const dormio = screen.getByText('Dormio');
    const stay = screen.getByText('Stay');
    expect(dormio).toHaveClass('text-brand-dormio-light');
    expect(stay).toHaveClass('text-brand-stay-light');
  });

  it('renders dark variant with White Dormio and Light Lavender Stay', () => {
    render(<BrandWordmark variant="dark" />);
    const dormio = screen.getByText('Dormio');
    const stay = screen.getByText('Stay');
    expect(dormio).toHaveClass('text-brand-dormio-dark');
    expect(stay).toHaveClass('text-brand-stay-dark');
  });

  it('preserves original /assets/dormiostay-logo.png when showLogo is true', () => {
    const { container } = render(<BrandWordmark variant="light" showLogo />);
    const img = container.querySelector('img');
    expect(img).toHaveAttribute('src', '/assets/dormiostay-logo.png');
  });
});
