import { ChevronLeft, ChevronRight, Search, X, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../../components/ui/button';
import { auditExactTime, auditRelativeTime } from '../../lib/audit-format';
import { cn } from '../../lib/utils';

/** The status tabs of a queue, each with its count. */
export function QueueTabs<T extends string>({
  label: name,
  filters,
  status,
  counts,
  onChange,
}: {
  label: string;
  filters: readonly { key: T; label: string }[];
  status: T;
  counts: Record<T, number> | undefined;
  onChange: (status: T) => void;
}) {
  return (
    <div role="group" aria-label={name} className="flex flex-wrap gap-1.5">
      {filters.map(({ key, label }) => {
        const active = status === key;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            aria-describedby={counts && `queue-count-${key}`}
            onClick={() => onChange(key)}
            className={cn(
              'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] leading-5 font-medium transition-colors pointer-coarse:min-h-11',
              active
                ? 'border-transparent bg-linear-to-r from-console-accent to-indigo-600 text-white shadow-md shadow-violet-500/25'
                : 'border-console-line bg-surface text-console-ink hover:border-violet-300 hover:bg-violet-50',
            )}
          >
            {label}
            {counts && (
              <span
                id={`queue-count-${key}`}
                aria-hidden="true"
                className={cn(
                  'min-w-5 rounded-full px-1.5 text-center text-[11px] leading-5 font-semibold tabular-nums',
                  active ? 'bg-white text-violet-800' : 'bg-[#eeedf5] text-console-muted',
                )}
              >
                {counts[key].toLocaleString('en-IN')}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** The API has no search, so this says that it looks only at the rows already on the page. */
export function PageFilter({
  by,
  label = `Filter this page by ${by}`,
  clearLabel = 'Clear page filter',
  value,
  onChange,
}: {
  /** The fields that it looks at, such as "name or email". */
  by: string;
  /** For a page that already holds every row. */
  label?: string;
  clearLabel?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative w-full">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-console-muted"
      />
      <input
        type="text"
        autoComplete="off"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 w-full rounded-[10px] border border-console-line bg-surface pr-10 pl-9 text-[13px] text-ellipsis text-console-ink placeholder:text-console-muted hover:border-[#cdc8e3] pointer-coarse:h-11 pointer-coarse:text-base"
      />
      {value && (
        <button
          type="button"
          aria-label={clearLabel}
          onClick={() => onChange('')}
          className="absolute top-0 right-0 inline-flex h-full w-10 items-center justify-center text-console-muted hover:text-console-ink"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function QueueEmptyState({
  icon: Icon,
  title,
  description,
  hint,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  hint?: string | undefined;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <span
        aria-hidden="true"
        className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-violet-200 bg-linear-to-br from-violet-100 to-indigo-50 text-violet-700 shadow-sm"
      >
        <Icon className="h-6 w-6" />
      </span>
      <h2 className="font-sans text-base! leading-6! font-semibold text-console-ink">{title}</h2>
      <p className="mt-1 text-sm leading-5 text-console-muted">{description}</p>
      {hint && <p className="mt-3 text-xs leading-4 text-console-muted">{hint}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Submitted({ iso, now }: { iso: string | null; now: number }) {
  if (!iso) return <span className="text-muted">Not submitted</span>;
  const [day, clock] = auditExactTime(iso).replace(' IST', '').split(', ');
  const relative = auditRelativeTime(iso, now);
  return (
    <time dateTime={iso} title={auditExactTime(iso)} className="whitespace-nowrap tabular-nums">
      <span className="block text-ink">{day}</span>
      <span className="block text-muted">
        {clock}
        {relative && ` · ${relative}`}
      </span>
    </time>
  );
}

/** A long address wraps before its @, not inside a word. */
export function Email({ address }: { address: string | undefined }) {
  const [name, ...domain] = (address ?? '').split('@');
  return (
    <>
      {name}
      <wbr />
      {domain.length > 0 && `@${domain.join('@')}`}
    </>
  );
}

export function QueuePager({
  label,
  page,
  totalPages,
  total,
  summary,
  onPage,
}: {
  label: string;
  page: number;
  totalPages: number;
  total: number;
  /** Replaces the total, such as "Showing 1–20 of 57 emails". */
  summary?: string;
  onPage: (page: number) => void;
}) {
  return (
    <nav
      aria-label={label}
      className="flex flex-wrap items-center justify-between gap-3 border-t border-console-line px-5 py-3"
    >
      <span className="text-xs leading-4 text-muted tabular-nums">
        {summary
          ? `${summary} · Page ${page} of ${totalPages}`
          : `Page ${page} of ${totalPages} (${total} total)`}
      </span>
      <span className="flex gap-2">
        <Button
          variant="secondary"
          size="small"
          className="border-console-line!"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <ChevronLeft aria-hidden="true" className="h-4 w-4" />
          Previous
        </Button>
        <Button
          variant="secondary"
          size="small"
          className="border-console-line!"
          disabled={page >= totalPages}
          onClick={() => onPage(page + 1)}
        >
          Next
          <ChevronRight aria-hidden="true" className="h-4 w-4" />
        </Button>
      </span>
    </nav>
  );
}
