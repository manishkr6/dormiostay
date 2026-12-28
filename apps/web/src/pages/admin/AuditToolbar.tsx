import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Select } from '../../components/ui/select';
import {
  AUDIT_ACTIONS,
  AUDIT_ACTOR_ROLES,
  AUDIT_TARGET_TYPES,
  auditLabel,
} from '../../lib/admin-overview-api';
import { auditTitle, shortId } from '../../lib/audit-format';
import { cn } from '../../lib/utils';
import { NO_FILTERS, type AuditFilterValues } from './audit-filters';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const PANEL = ['action', 'target_type', 'date_from', 'date_to'] as const;
type PanelValues = Pick<AuditFilterValues, (typeof PANEL)[number]>;
const NO_PANEL: PanelValues = { action: '', target_type: '', date_from: '', date_to: '' };
const ROLES: ('' | (typeof AUDIT_ACTOR_ROLES)[number])[] = [
  '',
  'admin',
  'owner',
  'tenant',
  'system',
];
// 16px text on phones keeps iOS from zooming in on a focused field.
const CONTROL = 'min-h-11 py-2 sm:text-sm';

function FilterPanel({
  applied,
  onApply,
}: {
  applied: AuditFilterValues;
  onApply: (values: PanelValues) => void;
}) {
  const [form, setForm] = useState<PanelValues>({
    action: applied.action,
    target_type: applied.target_type,
    date_from: applied.date_from,
    date_to: applied.date_to,
  });
  const [dateError, setDateError] = useState<string | null>(null);
  const field = (name: keyof PanelValues) => ({
    className: CONTROL,
    value: form[name],
    onChange: (event: { target: { value: string } }) =>
      setForm((previous) => ({ ...previous, [name]: event.target.value })),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (form.date_from && form.date_to && form.date_to < form.date_from)
      setDateError('The last day cannot be before the first day.');
    else onApply(form);
  };
  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label="More filters"
      className="grid gap-3 sm:grid-cols-2"
    >
      <Select label="Action" {...field('action')}>
        <option value="">Any action</option>
        {AUDIT_ACTIONS.map((action) => (
          <option key={action} value={action}>
            {auditTitle(action)}
          </option>
        ))}
      </Select>
      <Select label="Target type" {...field('target_type')}>
        <option value="">Any target</option>
        {AUDIT_TARGET_TYPES.map((target) => (
          <option key={target} value={target}>
            {auditLabel(target)}
          </option>
        ))}
      </Select>
      <Input label="From" type="date" {...field('date_from')} />
      <Input
        label="To"
        type="date"
        {...field('date_to')}
        {...(dateError ? { error: dateError } : {})}
      />
      <div className="flex justify-end gap-2 sm:col-span-full">
        <Button variant="ghost" size="small" onClick={() => onApply(NO_PANEL)}>
          Reset
        </Button>
        <Button type="submit" size="small">
          Apply
        </Button>
      </div>
    </form>
  );
}

function TargetSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(value);
  const [invalid, setInvalid] = useState(false);
  // Follow the applied value, for example after its chip is removed.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
    setInvalid(false);
  }
  const input = useRef<HTMLInputElement>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const id = text.trim();
    const bad = id !== '' && !UUID.test(id);
    setInvalid(bad);
    if (!bad) onChange(id);
  };
  return (
    <form onSubmit={submit} noValidate role="search" className="relative min-w-0 flex-1">
      <label htmlFor="audit-target-id" className="sr-only">
        Target ID
      </label>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-muted"
      />
      <input
        id="audit-target-id"
        ref={input}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setInvalid(false);
        }}
        placeholder="Target UUID"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? 'audit-target-id-error' : undefined}
        className="h-10 w-full rounded-xl border border-border bg-surface pr-10 pl-9 text-base text-ink placeholder:text-muted hover:border-border-strong aria-invalid:border-error sm:text-sm"
      />
      {text && (
        <button
          type="button"
          aria-label="Clear target ID"
          onClick={() => {
            setText('');
            setInvalid(false);
            if (value) onChange('');
            input.current?.focus();
          }}
          className="absolute top-0 right-0 inline-flex h-10 w-10 items-center justify-center rounded-xl text-muted hover:text-primary-800"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      )}
      {invalid && (
        <p
          id="audit-target-id-error"
          role="alert"
          className="mt-1 text-xs leading-4 text-(--color-error-text)"
        >
          Enter the full ID, as copied from an entry.
        </p>
      )}
    </form>
  );
}

export function AuditToolbar({
  applied,
  onChange,
}: {
  applied: AuditFilterValues;
  /** Every change goes to the server; nothing is filtered in the browser. */
  onChange: (changes: Partial<AuditFilterValues>) => void;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const count = PANEL.filter((name) => applied[name]).length;

  useEffect(() => {
    if (!open) return;
    const onClick = ({ target }: globalThis.MouseEvent) => {
      const inside = (element: HTMLElement | null) => element?.contains(target as Node);
      if (!inside(panel.current) && !inside(toggle.current)) setOpen(false);
    };
    const onKey = ({ key }: KeyboardEvent) => {
      if (key !== 'Escape') return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="relative flex flex-wrap items-start gap-2">
      <div
        role="group"
        aria-label="Actor role"
        className="flex w-full rounded-xl bg-surface-muted p-1 lg:w-auto"
      >
        {ROLES.map((role) => (
          <button
            key={role}
            type="button"
            aria-pressed={applied.actor_role === role}
            onClick={() => onChange({ actor_role: role })}
            className={cn(
              'min-h-8 flex-1 rounded-lg px-1 text-[13px] leading-4 font-medium transition-colors sm:px-3.5 pointer-coarse:min-h-11',
              applied.actor_role === role
                ? 'bg-surface text-primary-900 shadow-sm'
                : 'text-ink/75 hover:text-primary-900',
            )}
          >
            {role ? auditLabel(role) : 'All'}
          </button>
        ))}
      </div>
      <TargetSearch value={applied.target_id} onChange={(target_id) => onChange({ target_id })} />
      <button
        ref={toggle}
        type="button"
        aria-expanded={open}
        aria-controls="audit-filter-panel"
        onClick={() => setOpen(!open)}
        className={cn(
          'inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-border bg-surface px-3 text-sm leading-5 font-medium text-ink transition-colors hover:border-border-strong pointer-coarse:h-11',
          (open || count > 0) && 'text-primary-800',
        )}
      >
        <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
        {count > 0 ? `Filters · ${count}` : 'Filters'}
      </button>
      {open && (
        <div
          ref={panel}
          id="audit-filter-panel"
          className="w-full rounded-2xl border border-border bg-surface p-4 sm:absolute sm:top-full sm:right-0 sm:z-10 sm:mt-2 sm:w-[440px] sm:shadow-pop"
        >
          <FilterPanel
            applied={applied}
            onApply={(values) => {
              onChange(values);
              setOpen(false);
              toggle.current?.focus();
            }}
          />
        </div>
      )}
    </div>
  );
}

const CHIPS: {
  name: keyof AuditFilterValues;
  label: string;
  format: (value: string) => string;
}[] = [
  { name: 'actor_role', label: 'Role', format: auditLabel },
  { name: 'action', label: 'Action', format: auditTitle },
  { name: 'target_type', label: 'Target', format: auditLabel },
  { name: 'target_id', label: 'Target ID', format: shortId },
  { name: 'date_from', label: 'From', format: (day) => day },
  { name: 'date_to', label: 'To', format: (day) => day },
];

function Chip({ text, onRemove }: { text: string; onRemove: () => void }) {
  return (
    <button
      type="button"
      title={text}
      aria-label={`Remove filter ${text}`}
      onClick={onRemove}
      className="inline-flex min-h-7 max-w-64 min-w-0 items-center gap-1.5 rounded-full border border-border bg-surface pr-2 pl-3 text-xs leading-4 font-medium text-ink transition-colors hover:border-border-strong hover:text-primary-800 pointer-coarse:min-h-11"
    >
      <span className="min-w-0 truncate">{text}</span>
      <X aria-hidden="true" className="h-3.5 w-3.5 text-muted" />
    </button>
  );
}

export function AuditFilterChips({
  applied,
  actorName,
  onChange,
  onRemoveActor,
  onClear,
}: {
  applied: AuditFilterValues;
  actorName: string | undefined;
  onChange: (changes: Partial<AuditFilterValues>) => void;
  onRemoveActor: () => void;
  onClear: () => void;
}) {
  const chips = CHIPS.filter(({ name }) => applied[name] !== NO_FILTERS[name]);
  if (!actorName && chips.length === 0) return null;
  return (
    <div role="group" aria-label="Active filters" className="flex flex-wrap items-center gap-2">
      {actorName && <Chip text={`Actor: ${actorName}`} onRemove={onRemoveActor} />}
      {chips.map(({ name, label, format }) => (
        <Chip
          key={name}
          text={`${label}: ${format(applied[name])}`}
          onRemove={() => onChange({ [name]: '' })}
        />
      ))}
      <button
        type="button"
        onClick={onClear}
        className="min-h-7 rounded-md px-1.5 text-xs leading-4 font-medium text-muted underline-offset-4 hover:text-primary-800 hover:underline pointer-coarse:min-h-11"
      >
        Clear all
      </button>
    </div>
  );
}
