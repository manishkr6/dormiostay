import { CircleCheck, CircleSlash, Flag, Inbox } from 'lucide-react';
import { share } from '../../lib/chart';
import { HUES } from '../../lib/console-colors';
import { REPORT_STATUSES, type AdminReportCounts, type ReportStatus } from '../../lib/reports-api';
import { columns, line, ring, stackedBar, type Mark } from './kpi-graphs';
import { KpiCard, KpiGrid } from './KpiCard';
import { REPORT, type ReportFilter } from './report-styles';

const number = (value: number) => value.toLocaleString('en-IN');

/** The cards cover every target, so choosing one also drops the target filter. */
export function ReportKpis({
  counts,
  busy,
  status,
  onSelect,
}: {
  counts: AdminReportCounts | undefined;
  busy: boolean;
  /** Undefined while the list shows one kind of target only. */
  status: ReportFilter | undefined;
  onSelect: (status: ReportFilter) => void;
}) {
  const all = counts?.all ?? 0;
  const count = (key: ReportStatus) => counts?.[key] ?? 0;
  const mark = (key: ReportStatus): Mark => ({
    label: REPORT[key].label,
    count: count(key),
    whole: all,
    dot: HUES[REPORT[key].hue].dot,
  });
  const open = counts?.open ?? 0;
  const card = (target: ReportFilter) => ({
    pressed: status === target,
    onSelect: () => onSelect(target),
  });
  const part = (key: ReportStatus) =>
    all === 0 ? 'None yet' : `${share(count(key), all)} of all reports`;
  return (
    <KpiGrid label="Report summary" busy={busy}>
      <KpiCard
        {...card('all')}
        hue="blue"
        icon={Inbox}
        label="Total reports"
        value={counts?.all}
        action="Show all reports"
        note={all === 0 ? 'None yet' : 'Oldest first · all statuses'}
        // The API counts by status only, not by day.
        graph={counts && line(REPORT_STATUSES.map(mark))}
      />
      <KpiCard
        {...card('open')}
        hue={open > 0 ? 'rose' : 'slate'}
        icon={Flag}
        label="Open reports"
        value={counts?.open}
        action="Show open reports"
        lifted={open > 0}
        pill={open > 0 ? 'Action required' : undefined}
        note={`${number(count('pending'))} pending · ${number(count('under_investigation'))} investigating · ${number(count('action_required'))} action req.`}
        graph={
          counts &&
          columns([
            mark('pending'),
            { ...mark('under_investigation'), dot: 'bg-rose-300' },
            mark('action_required'),
          ])
        }
      />
      <KpiCard
        {...card('resolved')}
        hue="emerald"
        icon={CircleCheck}
        label="Resolved"
        value={counts?.resolved}
        action="Show resolved"
        note={part('resolved')}
        graph={
          counts &&
          ring([
            mark('resolved'),
            {
              label: 'Not resolved',
              count: all - count('resolved'),
              whole: all,
              dot: 'bg-[#a7d8c5]',
            },
          ])
        }
      />
      <KpiCard
        {...card('dismissed')}
        hue="violet"
        icon={CircleSlash}
        label="Dismissed"
        value={counts?.dismissed}
        action="Show dismissed"
        note={part('dismissed')}
        graph={
          counts &&
          stackedBar(
            [
              ...REPORT_STATUSES.filter((key) => key !== 'dismissed').map(mark),
              { ...mark('dismissed'), dot: 'bg-violet-500' },
            ],
            'No reports',
          )
        }
      />
    </KpiGrid>
  );
}
