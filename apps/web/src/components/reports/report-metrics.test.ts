import { it, expect } from 'vitest';
import { buildCategoryCounts, reportCategoryLabel } from './report-metrics';
it('keeps reviews separate from listing and conduct reports', () => {
  expect(reportCategoryLabel('review')).toBe('Review');
  expect(
    buildCategoryCounts([
      {
        target_type: 'review',
        id: 'review-report',
        target_label: 'A review on a stay',
        reason: 'harassment',
        status: 'pending',
        property_name: null,
        created_at: '2026-12-30',
        updated_at: '2026-12-30',
      },
    ]),
  ).toEqual({ listing: 0, user: 0, review: 1 });
});
