import { useCallback, useRef, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useDismiss } from '../../hooks/use-dismiss';
import type { AuditRange } from '../../lib/admin-overview-api';
import { AUDIT_WINDOWS, istDay, rangeProblem } from '../../lib/audit-range';
import { cn } from '../../lib/utils';

const NAMES = { '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days' };
const SEGMENT =
  'min-h-8 flex-1 rounded-lg px-3 text-[13px] leading-4 font-medium whitespace-nowrap transition-colors pointer-coarse:min-h-11';
const segment = (active: boolean) =>
  cn(
    SEGMENT,
    active
      ? 'bg-linear-to-r from-violet-600 to-indigo-600 text-white shadow-sm'
      : 'text-console-muted hover:text-console-accent-strong',
  );

function CustomRange({
  range,
  now,
  onApply,
}: {
  range: AuditRange;
  now: number;
  onApply: (range: AuditRange) => void;
}) {
  const [from, setFrom] = useState('date_from' in range ? range.date_from : '');
  const [to, setTo] = useState('date_to' in range ? range.date_to : istDay(now));
  const [problem, setProblem] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = rangeProblem(from, to);
    setProblem(found);
    if (!found) onApply({ date_from: from, date_to: to });
  };
  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label="Custom period"
      className="grid gap-3 min-[400px]:grid-cols-2"
    >
      <Input
        label="From"
        type="date"
        value={from}
        className="min-h-11 py-2 sm:text-sm"
        onChange={(event) => setFrom(event.target.value)}
      />
      <Input
        label="To"
        type="date"
        value={to}
        className="min-h-11 py-2 sm:text-sm"
        onChange={(event) => setTo(event.target.value)}
      />
      {problem && (
        <p role="alert" className="col-span-full m-0 text-xs text-(--color-error-text)">
          {problem}
        </p>
      )}
      <div className="col-span-full flex items-center justify-between gap-3">
        <p className="m-0 text-xs leading-4 text-console-muted">Whole days in IST, up to 366.</p>
        <Button type="submit" size="small">
          Apply
        </Button>
      </div>
    </form>
  );
}

export function AuditRangeSwitcher({
  range,
  now,
  onChange,
}: {
  range: AuditRange;
  now: number;
  onChange: (range: AuditRange) => void;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, panel, toggle);
  const chosen = 'window' in range ? range.window : 'custom';
  return (
    <div className="relative w-full sm:w-auto">
      <div
        role="group"
        aria-label="Period"
        className="flex rounded-xl border border-console-line bg-surface p-1 shadow-sm"
      >
        {AUDIT_WINDOWS.map((window) => (
          <button
            key={window}
            type="button"
            title={NAMES[window]}
            aria-pressed={chosen === window}
            onClick={() => {
              onChange({ window });
              close();
            }}
            className={segment(chosen === window)}
          >
            {window}
          </button>
        ))}
        <button
          ref={toggle}
          type="button"
          aria-pressed={chosen === 'custom'}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={segment(chosen === 'custom')}
        >
          Custom
        </button>
      </div>
      {open && (
        <div
          ref={panel}
          className="absolute top-full right-0 z-10 mt-2 w-[380px] max-w-full rounded-xl border border-console-line bg-surface p-4 shadow-pop sm:max-w-none"
        >
          <CustomRange
            range={range}
            now={now}
            onApply={(next) => {
              onChange(next);
              close();
              toggle.current?.focus();
            }}
          />
        </div>
      )}
    </div>
  );
}
