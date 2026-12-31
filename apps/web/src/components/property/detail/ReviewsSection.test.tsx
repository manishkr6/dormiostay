import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { containsPhoneNumber } from '../../../lib/reviews-api';
import type { PropertyReviewsResponse, ReviewItem } from '../../../lib/reviews-api';
import type { PublicPropertyDetail } from '../../../lib/property-detail-api';
import { PropertyBadges } from './PropertyDetailSections';
import { ReviewsSection } from './ReviewsSection';

const api = vi.fn();
vi.mock('../../../lib/api-client', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/api-client')>('../../../lib/api-client')),
  apiClient: (...args: unknown[]) => api(...args),
}));

const SAMPLE_REVIEW: ReviewItem = {
  id: 'rev-1',
  property_id: 'prop-1',
  reviewer_display_name: 'Aarav S.',
  reviewer_initials: 'AS',
  verified_visit: true,
  rating: 5,
  cleanliness_rating: 5,
  food_rating: null,
  wifi_power_rating: 4,
  safety_rating: 5,
  comment: 'Quiet rooms and friendly staff.',
  owner_reply: null,
  owner_replied_at: null,
  status: 'published',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  is_mine: false,
};

function makeResponse(overrides: Partial<PropertyReviewsResponse> = {}): PropertyReviewsResponse {
  return {
    summary: {
      review_count: 0,
      rating_avg: null,
      distribution: { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 },
      sub_rating_avgs: { cleanliness: null, food: null, wifi_power: null, safety: null },
    },
    items: [],
    total: 0,
    limit: 5,
    offset: 0,
    viewer_state: {
      can_review: false,
      ineligible_reason: null,
      my_reviews: [],
      eligible_visits: [],
      is_owner: false,
    },
    ...overrides,
  };
}

function renderReviews(onReport = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ReviewsSection
          propertySlug="hill-view-pg"
          propertyName="Hill View PG"
          viewerKey="anon:guest"
          returnTo="/property/hill-view-pg"
          onReport={onReport}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { onReport };
}

describe('ReviewsSection', () => {
  beforeEach(() => {
    api.mockReset();
  });

  it('renders a calm zero-review empty state with no 0.0 rating and shows the eligibility banner', async () => {
    api.mockResolvedValue(makeResponse());
    renderReviews();

    expect(
      await screen.findByText('No reviews yet — visited this stay? Share your experience.'),
    ).toBeVisible();
    expect(screen.queryByText(/0\.0/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Write a review/i })).toBeNull();
    expect(
      screen.getByText(/After you confirm a completed visit, you can share a rating/),
    ).toBeVisible();
  });

  it('renders summary panel, omits null sub-rating pills, and places Show all above the banner', async () => {
    api.mockResolvedValue(
      makeResponse({
        summary: {
          review_count: 6,
          rating_avg: 4.5,
          distribution: { '5': 4, '4': 1, '3': 1, '2': 0, '1': 0 },
          sub_rating_avgs: { cleanliness: 4.8, food: null, wifi_power: 4.2, safety: 4.7 },
        },
        items: [SAMPLE_REVIEW],
        total: 6,
      }),
    );
    const { onReport } = renderReviews();

    expect(await screen.findByText('4.5')).toBeVisible();
    expect(screen.getByText('Based on 6 verified visits')).toBeVisible();
    expect(screen.getByText('Cleanliness')).toBeVisible();
    expect(screen.getByText('Wi-Fi & Power')).toBeVisible();
    expect(screen.getByText('Safety')).toBeVisible();
    expect(screen.queryByText('Food')).toBeNull();

    const showAll = screen.getByRole('button', { name: /Show more reviews/i });
    const banner = screen.getByText(/After you confirm a completed visit, you can share a rating/);
    expect(showAll.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Report' }));
    expect(onReport).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'review', reviewId: 'rev-1' }),
    );
  });

  it('shows Write a review for eligible students, hides the banner, and blocks phone numbers', async () => {
    api.mockResolvedValueOnce(
      makeResponse({
        viewer_state: {
          can_review: true,
          ineligible_reason: null,
          my_reviews: [],
          eligible_visits: [{ visit_request_id: 'v1', confirmed_at: SAMPLE_REVIEW.created_at }],
          is_owner: false,
        },
      }),
    );
    renderReviews();

    const writeBtn = await screen.findByRole('button', { name: /Write a review/i });
    expect(screen.queryByText(/After you confirm a completed visit/)).toBeNull();
    await userEvent.click(writeBtn);

    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Overall rating: 5 stars' }));
    const textarea = within(dialog).getByLabelText(/Your experience/i);
    fireEvent.change(textarea, { target: { value: 'Call me at +91 98765 43210' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Submit review' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/do not include phone numbers/i);
    expect(api).toHaveBeenCalledTimes(1);

    fireEvent.change(textarea, { target: { value: 'Great stay and clean study room.' } });
    api.mockResolvedValueOnce({ ...SAMPLE_REVIEW, is_mine: true });
    api.mockResolvedValueOnce(makeResponse());
    await userEvent.click(within(dialog).getByRole('button', { name: 'Submit review' }));

    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        '/properties/hill-view-pg/reviews',
        expect.objectContaining({
          method: 'POST',
          body: expect.objectContaining({
            rating: 5,
            visit_request_id: 'v1',
            comment: 'Great stay and clean study room.',
          }),
        }),
      ),
    );
  });

  it('keeps a moderated review read-only and shows only its author reason', async () => {
    api.mockResolvedValue(
      makeResponse({
        viewer_state: {
          can_review: false,
          is_owner: false,
          ineligible_reason: 'already_reviewed',
          eligible_visits: [],
          my_reviews: [
            {
              ...SAMPLE_REVIEW,
              status: 'hidden',
              is_mine: true,
              visit_request_id: 'v1',
              moderation_reason: 'Remove the contact details.',
            },
          ],
        },
      }),
    );
    renderReviews();
    expect(await screen.findByRole('status')).toHaveTextContent('Remove the contact details.');
    expect(screen.queryByRole('button', { name: /edit your review/i })).toBeNull();
  });

  it('appends the next offset even after 50 reviews', async () => {
    const page = makeResponse({
      summary: { ...makeResponse().summary, review_count: 51, rating_avg: 5 },
      total: 51,
      items: Array.from({ length: 50 }, (_, i) => ({ ...SAMPLE_REVIEW, id: String(i) })),
    });
    api.mockResolvedValueOnce(page).mockResolvedValueOnce({
      ...page,
      offset: 50,
      items: [{ ...SAMPLE_REVIEW, comment: 'Last review' }],
    });
    renderReviews();
    await userEvent.click(await screen.findByRole('button', { name: 'Show more reviews' }));
    expect(await screen.findByText('Last review')).toBeVisible();
    expect(api.mock.calls[1]![0]).toContain('offset=50');
    expect(screen.queryByRole('button', { name: 'Show more reviews' })).toBeNull();
  });

  it('selects the visit and navigates each star group with one tab stop', async () => {
    api.mockResolvedValue(
      makeResponse({
        viewer_state: {
          can_review: true,
          is_owner: false,
          ineligible_reason: null,
          my_reviews: [],
          eligible_visits: ['first', 'second'].map((visit_request_id) => ({
            visit_request_id,
            confirmed_at: SAMPLE_REVIEW.created_at,
          })),
        },
      }),
    );
    renderReviews();
    await userEvent.selectOptions(await screen.findByRole('combobox'), 'second');
    await userEvent.click(screen.getByRole('button', { name: 'Write a review' }));
    const group = screen.getByRole('radiogroup', { name: 'Overall rating' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.filter((r) => r.tabIndex === 0)).toHaveLength(1);
    radios[0]!.focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(radios[4]).toHaveFocus();
    expect(radios[4]).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Submit review' }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        '/properties/hill-view-pg/reviews',
        expect.objectContaining({
          body: expect.objectContaining({ visit_request_id: 'second', rating: 5 }),
        }),
      ),
    );
  });
  it('disables saving while confirming deletion of an existing review', async () => {
    api.mockResolvedValue(
      makeResponse({
        viewer_state: {
          can_review: false,
          is_owner: false,
          ineligible_reason: 'already_reviewed',
          eligible_visits: [],
          my_reviews: [
            { ...SAMPLE_REVIEW, is_mine: true, visit_request_id: 'v1', moderation_reason: null },
          ],
        },
      }),
    );
    renderReviews();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit your review' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete review' }));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  it('validates and saves an owner reply', async () => {
    api.mockResolvedValue(
      makeResponse({
        summary: {
          review_count: 1,
          rating_avg: 5,
          distribution: { '5': 1, '4': 0, '3': 0, '2': 0, '1': 0 },
          sub_rating_avgs: { cleanliness: 5, food: null, wifi_power: 4, safety: 5 },
        },
        items: [SAMPLE_REVIEW],
        total: 1,
        viewer_state: {
          can_review: false,
          ineligible_reason: 'is_owner',
          my_reviews: [],
          eligible_visits: [],
          is_owner: true,
        },
      }),
    );
    renderReviews();

    const replyBtn = await screen.findByRole('button', { name: 'Reply' });
    await userEvent.click(replyBtn);
    const box = screen.getByPlaceholderText(/polite reply/i);
    fireEvent.change(box, { target: { value: 'Call 9876543210' } });
    await userEvent.click(screen.getByRole('button', { name: 'Post reply' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/do not include phone numbers/i);

    fireEvent.change(box, { target: { value: 'Thank you for visiting!' } });
    api.mockResolvedValueOnce({
      ...SAMPLE_REVIEW,
      owner_reply: 'Thank you for visiting!',
      owner_replied_at: new Date().toISOString(),
    });
    api.mockResolvedValueOnce(makeResponse());
    await userEvent.click(screen.getByRole('button', { name: 'Post reply' }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        '/reviews/rev-1/reply',
        expect.objectContaining({ method: 'PUT', body: { reply: 'Thank you for visiting!' } }),
      ),
    );
  });
});

describe('PropertyBadges rating pill', () => {
  const baseDetail = {
    id: 'prop-1',
    name: 'Hill View PG',
    slug: 'hill-view-pg',
    category_id: 'cat-1',
    category_name: 'Girls PG',
    description: null,
    gender_policy: 'girls',
    food_policy: null,
    visitor_policy: null,
    curfew_time: null,
    smoking_policy: null,
    verification_status: 'verified',
    published_at: null,
    last_availability_update_at: null,
    location: null,
    rooms: [],
    images: [],
    amenity_ids: [],
  } as PublicPropertyDetail;

  it('hides the rating pill when rating_count is 0 and shows it when > 0', () => {
    const { rerender } = render(
      <PropertyBadges detail={{ ...baseDetail, rating_count: 0, rating_avg: null }} />,
    );
    expect(screen.queryByRole('button', { name: /Rated/i })).toBeNull();

    rerender(<PropertyBadges detail={{ ...baseDetail, rating_count: 4, rating_avg: 4.6 }} />);
    expect(
      screen.getByRole('button', { name: /Rated 4\.6 out of 5 from 4 reviews/i }),
    ).toHaveTextContent('4.6 (4)');
  });
});

it('matches the API phone detection cases', () => {
  for (const text of ['12000.00', '2025-2026', 'Room 204', '₹8500', '2.5 km'])
    expect(containsPhoneNumber(text)).toBe(false);
  for (const text of [
    '98765/43210',
    '98765_43210',
    '98765\u200b43210',
    '९८७६५४३२१०',
    '+91 98765 43210',
  ])
    expect(containsPhoneNumber(text)).toBe(true);
});
