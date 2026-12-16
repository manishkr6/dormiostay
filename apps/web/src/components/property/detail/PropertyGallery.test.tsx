// T-27 gallery and lightbox: deterministic local fixture photos, no provider calls.
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PropertyGallery } from './PropertyGallery';
import type { PublicPropertyDetailImage } from '../../../lib/property-detail-api';

function photos(count: number): PublicPropertyDetailImage[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    url: `https://res.cloudinary.com/demo/image/upload/v1/fixture/p${i}.jpg`,
    alt_text: `Fixture photo ${i}`,
    sort_order: i,
    is_cover: i === 2,
  }));
}

const featured = () =>
  screen
    .getByRole('region', { name: 'Property photos' })
    .querySelector('div > img') as HTMLImageElement;

describe('PropertyGallery (desktop)', () => {
  it('shows the cover first, a four-photo rail with selection and a real photo count', async () => {
    render(<PropertyGallery images={photos(6)} propertyName="Fixture PG" layout="desktop" />);
    expect(featured()).toHaveAttribute('alt', 'Fixture photo 2');
    expect(featured().src).toContain(
      '/image/upload/f_auto,q_auto,c_limit,w_1600/v1/fixture/p2.jpg',
    );
    const rail = screen.getByRole('list', { name: 'Choose a photo' });
    const thumbs = within(rail).getAllByRole('button');
    expect(thumbs).toHaveLength(4);
    expect(thumbs[0]).toHaveAttribute('aria-pressed', 'true');
    expect(within(rail).getByText('+2')).toBeInTheDocument();
    // Thumbnails are lazy; only the featured photo loads eagerly.
    within(rail)
      .getAllByRole('img')
      .forEach((img) => expect(img).toHaveAttribute('loading', 'lazy'));
    expect(featured()).toHaveAttribute('loading', 'eager');

    await userEvent.click(thumbs[1]!);
    expect(thumbs[1]).toHaveAttribute('aria-pressed', 'true');
    expect(featured()).toHaveAttribute('alt', 'Fixture photo 0');
    expect(screen.getByRole('button', { name: /View photos \(6 photos\)/ })).toBeInTheDocument();
  });

  it('opens an accessible lightbox with keyboard, buttons, swipe and focus restoration', async () => {
    render(<PropertyGallery images={photos(3)} propertyName="Fixture PG" layout="desktop" />);
    const open = screen.getByRole('button', { name: /View photos/ });
    await userEvent.click(open);
    const dialog = screen.getByRole('dialog', { name: 'Fixture PG photos' });
    expect(dialog).toHaveAccessibleDescription(/Photo 1 of 3/);
    expect(within(dialog).getByRole('img', { name: 'Fixture photo 2' })).toBeInTheDocument();

    await userEvent.keyboard('{ArrowRight}');
    expect(dialog).toHaveAccessibleDescription(/Photo 2 of 3/);
    await userEvent.click(within(dialog).getByRole('button', { name: /Next photo/ }));
    expect(dialog).toHaveAccessibleDescription(/Photo 3 of 3/);
    await userEvent.keyboard('{ArrowRight}');
    expect(dialog).toHaveAccessibleDescription(/Photo 1 of 3/);
    await userEvent.keyboard('{ArrowLeft}');
    expect(dialog).toHaveAccessibleDescription(/Photo 3 of 3/);

    const figure = dialog.querySelector('figure') as HTMLElement;
    const start = [{ clientX: 200, clientY: 100 }];
    fireEvent.touchStart(figure, { touches: start, changedTouches: start });
    const end = [{ clientX: 80, clientY: 100 }];
    fireEvent.touchEnd(figure, { touches: [], changedTouches: end });
    expect(dialog).toHaveAccessibleDescription(/Photo 1 of 3/);

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(open).toHaveFocus();
  });

  it('handles zero, one and failed photos honestly without inventing images', () => {
    const { rerender } = render(
      <PropertyGallery images={[]} propertyName="Fixture PG" layout="desktop" />,
    );
    expect(screen.getByRole('img', { name: 'No photos yet for Fixture PG' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /View photos/ })).toBeNull();

    rerender(<PropertyGallery images={photos(1)} propertyName="Fixture PG" layout="desktop" />);
    expect(screen.queryByRole('list', { name: 'Choose a photo' })).toBeNull();
    expect(screen.getByRole('button', { name: /View photos \(1 photo\)/ })).toBeInTheDocument();
    fireEvent.error(featured());
    expect(
      screen.getByRole('img', { name: 'Photo could not be loaded for Fixture PG' }),
    ).toBeInTheDocument();
  });

  it('has no previous/next controls when there is a single photo', async () => {
    render(<PropertyGallery images={photos(1)} propertyName="Fixture PG" layout="desktop" />);
    await userEvent.click(screen.getByRole('button', { name: /View photos/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: /Next photo|Previous photo/ })).toBeNull();
  });
});

describe('PropertyGallery (mobile)', () => {
  it('renders an edge-to-edge swipe carousel with a counter and opens the viewer at a photo', async () => {
    render(<PropertyGallery images={photos(3)} propertyName="Fixture PG" layout="mobile" />);
    const track = screen.getByRole('list', { name: /swipe to browse \(3 photos\)/ });
    expect(within(track).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    const imgs = within(track).getAllByRole('img');
    expect(imgs[0]).toHaveAttribute('loading', 'eager');
    expect(imgs[1]).toHaveAttribute('loading', 'lazy');
    expect(imgs[0]!.getAttribute('src')).toContain('w_800');

    await userEvent.click(
      within(track).getByRole('button', { name: /Open photo 2 of 3 full screen/ }),
    );
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(/Photo 2 of 3/);
  });
});
