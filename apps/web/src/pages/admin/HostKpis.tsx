import { CircleCheck, FileX, Hourglass, Users } from 'lucide-react';
import type { AdminHostCounts } from '../../lib/admin-hosts-api';
import type { DailySubmissions } from '../../lib/admin-overview-api';
import { share } from '../../lib/chart';
import { HUES } from '../../lib/console-colors';
import type { HostApplicationStatus } from '../../lib/host-application-api';
import { APPLICATION, type HostFilter } from './host-styles';
import { columns, ring, stackedBar, submissionLine, type Mark } from './kpi-graphs';
import { KpiCard, KpiGrid } from './KpiCard';

const number = (value: number) => value.toLocaleString('en-IN');
const EVERY = ['submitted', 'needs_info', 'approved', 'rejected', 'draft'] as const;
const NONE: AdminHostCounts = {
  submitted: 0,
  needs_info: 0,
  approved: 0,
  rejected: 0,
  draft: 0,
  all: 0,
};

export function HostKpis({
  counts,
  submissions,
  busy,
  status,
  onSelect,
}: {
  counts: AdminHostCounts | undefined;
  /** Submissions per day. Without them the first card draws the statuses instead. */
  submissions: DailySubmissions[] | undefined;
  busy: boolean;
  status: HostFilter;
  onSelect: (status: HostFilter) => void;
}) {
  const mark = (key: HostApplicationStatus): Mark => ({
    label: APPLICATION[key].label,
    count: counts?.[key] ?? 0,
    whole: counts?.all ?? 0,
    dot: HUES[APPLICATION[key].hue].dot,
  });
  const { submitted, needs_info, approved, rejected, draft, all } = counts ?? NONE;
  /** One tab shows one status, so a card opens the first of its own that has something in it. */
  const opens = (parts: readonly HostApplicationStatus[]) => {
    const target = parts.find((part) => counts && counts[part] > 0) ?? parts[0]!;
    return {
      value: counts && parts.reduce((sum, part) => sum + counts[part], 0),
      action: `Show ${APPLICATION[target].label.toLowerCase()}`,
      pressed: parts.some((part) => part === status),
      onSelect: () => onSelect(target),
    };
  };
  return (
    <KpiGrid label="Host application summary" busy={busy}>
      <KpiCard
        hue="blue"
        icon={Users}
        label="Total applications"
        value={counts?.all}
        action="Show all applications"
        pressed={status === 'all'}
        onSelect={() => onSelect('all')}
        note={all === 0 ? 'None yet' : 'In every status'}
        graph={
          counts &&
          (submissions && submissions.length > 0
            ? submissionLine(submissions)
            : columns(EVERY.map(mark)))
        }
      />
      <KpiCard
        {...opens(['submitted', 'needs_info'])}
        hue={submitted + needs_info > 0 ? 'amber' : 'slate'}
        icon={Hourglass}
        label="Pending review"
        lifted={submitted + needs_info > 0}
        pill={submitted > 0 ? 'Action required' : undefined}
        note={`${number(submitted)} submitted · ${number(needs_info)} waiting for the owner`}
        graph={
          counts &&
          columns([
            { ...mark('submitted'), dot: 'bg-amber-500' },
            { ...mark('needs_info'), dot: 'bg-amber-300' },
          ])
        }
      />
      <KpiCard
        {...opens(['approved'])}
        hue="emerald"
        icon={CircleCheck}
        label="Approved"
        note={all === 0 ? 'None yet' : `${share(approved, all)} of all applications`}
        graph={
          counts &&
          ring([
            mark('approved'),
            { label: 'Not approved', count: all - approved, whole: all, dot: 'bg-[#a7d8c5]' },
          ])
        }
      />
      <KpiCard
        {...opens(['rejected', 'draft'])}
        hue={rejected + draft > 0 ? 'rose' : 'slate'}
        icon={FileX}
        label="Rejected or draft"
        note={`${number(rejected)} rejected · ${number(draft)} draft`}
        graph={counts && stackedBar(EVERY.map(mark), 'No applications')}
      />
    </KpiGrid>
  );
}
