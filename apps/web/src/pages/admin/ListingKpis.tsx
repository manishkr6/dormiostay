import { BadgeCheck, CircleCheck, Hourglass, House } from 'lucide-react';
import type { DailySubmissions } from '../../lib/admin-overview-api';
import { PROPERTY_STATUSES, type AdminPropertyCounts } from '../../lib/admin-properties-api';
import { share } from '../../lib/chart';
import { HUES } from '../../lib/console-colors';
import type { PropertyStatus } from '../../lib/properties-api';
import { columns, ring, stackedBar, submissionLine, type Mark } from './kpi-graphs';
import { KpiCard, KpiGrid } from './KpiCard';
import { LISTING, type BadgeFilter, type ListingFilter } from './listing-styles';

const number = (value: number) => value.toLocaleString('en-IN');

export function ListingKpis({
  counts,
  submissions,
  badges,
  busy,
  status,
  badge,
  onSelect,
}: {
  counts: AdminPropertyCounts | undefined;
  /** Submissions per day. Without them the first card draws the statuses instead. */
  submissions: DailySubmissions[] | undefined;
  /** The listings that students can see now, and how many of them have the badge. */
  badges: { verified: number; live: number } | undefined;
  busy: boolean;
  status: ListingFilter;
  badge: BadgeFilter;
  onSelect: (status: ListingFilter, badge?: BadgeFilter) => void;
}) {
  const all = counts?.all ?? 0;
  const count = (key: PropertyStatus) => counts?.[key] ?? 0;
  const mark = (key: PropertyStatus): Mark => ({
    label: LISTING[key].label,
    count: count(key),
    whole: all,
    dot: HUES[LISTING[key].hue].dot,
  });
  const pending = count('pending_review');
  const card = (target: ListingFilter) => ({
    pressed: status === target && badge === null,
    onSelect: () => onSelect(target),
  });
  return (
    <KpiGrid label="Listing summary" busy={busy}>
      <KpiCard
        {...card('all')}
        hue="blue"
        icon={House}
        label="Total listings"
        value={counts?.all}
        action="Show all listings"
        note={all === 0 ? 'None yet' : 'In every status'}
        graph={
          counts &&
          (submissions && submissions.length > 0
            ? submissionLine(submissions)
            : columns(PROPERTY_STATUSES.map(mark)))
        }
      />
      <KpiCard
        {...card('pending_review')}
        hue={pending > 0 ? 'amber' : 'slate'}
        icon={Hourglass}
        label="Pending review"
        value={counts && pending}
        action="Show pending review"
        lifted={pending > 0}
        pill={pending > 0 ? 'Action required' : undefined}
        note={`${number(pending)} awaiting · ${number(count('changes_requested'))} changes requested`}
        graph={
          counts &&
          columns([
            { ...mark('pending_review'), dot: 'bg-amber-500' },
            { ...mark('changes_requested'), dot: 'bg-amber-300' },
          ])
        }
      />
      <KpiCard
        {...card('approved')}
        hue="emerald"
        icon={CircleCheck}
        label="Approved"
        value={counts?.approved}
        action="Show approved"
        note={all === 0 ? 'None yet' : `${share(count('approved'), all)} of all listings`}
        graph={
          counts &&
          ring([
            mark('approved'),
            {
              label: 'Not approved',
              count: all - count('approved'),
              whole: all,
              dot: 'bg-[#a7d8c5]',
            },
          ])
        }
      />
      <KpiCard
        hue="violet"
        icon={BadgeCheck}
        label="Verified badges"
        value={badges?.verified}
        action="Show approved listings with the badge"
        pressed={status === 'approved' && badge === 'verified'}
        onSelect={() => onSelect('approved', 'verified')}
        note={
          badges?.live
            ? `${number(badges.verified)} of ${number(badges.live)} live listings`
            : 'No live listings yet'
        }
        graph={
          badges &&
          stackedBar(
            [
              {
                label: 'Verified',
                count: badges.verified,
                whole: badges.live,
                dot: 'bg-violet-500',
              },
              {
                label: 'Live, not verified',
                count: badges.live - badges.verified,
                whole: badges.live,
                dot: 'bg-slate-400',
              },
            ],
            'No live listings',
          )
        }
      />
    </KpiGrid>
  );
}
