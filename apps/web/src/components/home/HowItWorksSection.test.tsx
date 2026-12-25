import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HowItWorksSection } from './HowItWorksSection';

const scrollBy = vi.fn();
let intersect: (isIntersecting: boolean) => void;

function setup({ desktop = true } = {}) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: desktop && query.includes('min-width'),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  render(
    <MemoryRouter>
      <HowItWorksSection />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  scrollBy.mockClear();
  vi.stubGlobal('scrollBy', scrollBy);
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    run(0);
    return 0;
  });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(notify: (entries: { isIntersecting: boolean }[]) => void) {
        intersect = (isIntersecting) => notify([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const step = (name: string) => screen.getByRole('button', { name });
/** The left column version that is not hidden. */
const shown = (text: string) => screen.getByText(text).closest('[aria-hidden]');
const expectStep = (number: number, title: string, headline: string) => {
  expect(screen.getByText(`STEP 0${number} OF 03`)).toBeVisible();
  expect(step(title)).toHaveAttribute('aria-current', 'step');
  expect(step(`Go to step ${number}: ${title}`)).toHaveAttribute('aria-current', 'step');
  expect(document.querySelectorAll('[aria-current="step"]')).toHaveLength(2);
  expect(shown(headline)).toHaveAttribute('aria-hidden', 'false');
};

it('switches everything for owners and starts again at step 01', async () => {
  setup();
  const heading = screen.getByRole('heading', { level: 2 });
  expect(heading).toHaveTextContent('From Search to Move-In in Three Steps');
  expect(screen.getByRole('link', { name: 'Explore Student Stays' })).toHaveAttribute(
    'href',
    '/search',
  );
  await userEvent.click(step('Request a Free Visit'));
  expectStep(3, 'Request a Free Visit', 'See the room before you decide');

  await userEvent.click(screen.getByRole('tab', { name: 'For Students' }));
  await userEvent.keyboard('{ArrowRight}');
  expect(screen.getByRole('tab', { name: 'For Owners' })).toHaveAttribute('aria-selected', 'true');
  expect(heading).toHaveTextContent('From Application to First Visit in Three Steps');
  expectStep(1, 'Sign In & Apply as Host', 'Tell us who is hosting');
  expect(screen.getByRole('link', { name: 'Start Listing' })).toHaveAttribute(
    'href',
    '/for-owners',
  );
  const cards = within(screen.getByRole('tabpanel'));
  expect(cards.getAllByRole('heading', { level: 3 }).map((title) => title.textContent)).toEqual([
    'Sign In & Apply as Host',
    'Review & Publish Rooms',
    'Manage Beds & Visits',
  ]);
  expect(cards.getByText('Free beds')).toBeVisible();
  expect(cards.queryByText('Majitar')).toBeNull();
});

it('goes to a step from its card and from the progress bar', async () => {
  setup();
  await userEvent.click(step('Compare Listing Details'));
  expectStep(2, 'Compare Listing Details', 'Know what the owner offers');
  expect(shown('Start with the place and the price')).toHaveAttribute('aria-hidden', 'true');
  await userEvent.click(step('Go to step 3: Request a Free Visit'));
  expectStep(3, 'Request a Free Visit', 'See the room before you decide');
  expect(scrollBy).toHaveBeenCalledTimes(2);
  expect(scrollBy).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: 'smooth' }));
});

it('follows the scroll position only while the section is on screen', () => {
  setup();
  const section = document.getElementById('how-it-works')!;
  const list = screen.getByRole('tabpanel').querySelector('ol')!;
  let top = 100;
  vi.spyOn(section, 'getBoundingClientRect').mockImplementation(() => ({ top }) as DOMRect);
  vi.spyOn(list, 'getBoundingClientRect').mockImplementation(() => ({ top: top + 64 }) as DOMRect);
  // 52px until the left column sticks, then 348px beside it: the track is 80% of 400px.
  vi.spyOn(list, 'offsetHeight', 'get').mockReturnValue(348);
  const scrollTo = (distance: number) => {
    top = 100 - distance;
    act(() => {
      fireEvent.scroll(window);
    });
  };

  scrollTo(400);
  expectStep(1, 'Search by Area & Budget', 'Start with the place and the price');
  act(() => intersect(true));
  scrollTo(0);
  expectStep(1, 'Search by Area & Budget', 'Start with the place and the price');
  scrollTo(160);
  expectStep(2, 'Compare Listing Details', 'Know what the owner offers');
  expect(list.style.getPropertyValue('--fill')).toBe('0.5');
  scrollTo(320);
  expectStep(3, 'Request a Free Visit', 'See the room before you decide');
  scrollTo(100);
  expectStep(1, 'Search by Area & Budget', 'Start with the place and the price');
  act(() => intersect(false));
  scrollTo(320);
  expectStep(1, 'Search by Area & Budget', 'Start with the place and the price');
});

it('puts the action after the steps on one column, and does not move the page on a tap', async () => {
  setup({ desktop: false });
  expect(screen.queryByText(/^STEP 0/)).toBeNull();
  const link = screen.getByRole('link', { name: 'Explore Student Stays' });
  expect(
    screen.getByRole('tabpanel').compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  await userEvent.click(step('Compare Listing Details'));
  expect(step('Compare Listing Details')).toHaveAttribute('aria-current', 'step');
  expect(scrollBy).not.toHaveBeenCalled();
});

it('makes no claim that the site cannot keep', async () => {
  setup();
  const claims = /on-site|1-click|one-click|meals included|time slot|tested|guarantee|pay online/i;
  const section = document.getElementById('how-it-works')!;
  expect(section.textContent).not.toMatch(claims);
  await userEvent.click(screen.getByRole('tab', { name: 'For Owners' }));
  expect(section.textContent).not.toMatch(claims);
  expect(section.textContent).toContain('shares only your phone number, never your full address');
});
