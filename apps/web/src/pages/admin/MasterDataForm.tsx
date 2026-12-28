import { ChevronRight, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/button';
import { SelectMenu } from '../../components/ui/select-menu';
import type { AuditJump } from '../../layouts/admin/QuickSearch';
import type { LocationType } from '../../lib/master-data-api';
import { cn } from '../../lib/utils';
import { StatePill } from './host-parts';
import {
  ACTIVE,
  DEACTIVATION,
  INACTIVE,
  LEVEL,
  levelOf,
  LEVELS,
  pathTo,
  sorted,
  WORDS,
  type FieldProblem,
  type MasterForm,
  type MasterItem,
  type MasterTab,
} from './master-data';

const INPUT =
  'h-10 w-full rounded-[10px] border border-console-line bg-surface px-3 text-[13px] leading-5 text-console-ink placeholder:text-console-muted hover:border-[#cdc8e3] aria-invalid:border-rose-500 pointer-coarse:h-11 pointer-coarse:text-base';

function Labelled({
  id,
  label,
  problem,
  children,
}: {
  id: string;
  label: string;
  problem?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-xs leading-5 font-medium text-ink">
        {label}
      </label>
      {children}
      {problem && (
        <p id={`${id}-problem`} role="alert" className="mt-1 text-xs leading-4 text-rose-800">
          {problem}
        </p>
      )}
    </div>
  );
}

/** Enter, a comma, or leaving the field adds the alias. */
function Aliases({
  id,
  value,
  invalid,
  onChange,
}: {
  id: string;
  value: string[];
  invalid: boolean;
  onChange: (aliases: string[]) => void;
}) {
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const add = (raw: string) => {
    const seen = new Set(value.map((alias) => alias.toLowerCase()));
    const added = raw
      .split(',')
      .map((part) => part.trim().replace(/\s+/g, ' '))
      .filter((part) => part && !seen.has(part.toLowerCase()) && seen.add(part.toLowerCase()));
    if (added.length > 0) onChange([...value, ...added]);
    setText('');
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((alias) => (
        <span
          key={alias}
          className="inline-flex min-h-8 max-w-full items-center gap-0.5 rounded-full border border-violet-200 bg-violet-50 pl-2.5 text-xs leading-4 text-violet-900"
        >
          <span className="wrap-anywhere">{alias}</span>
          <button
            type="button"
            aria-label={`Remove alias ${alias}`}
            onClick={() => {
              onChange(value.filter((other) => other !== alias));
              input.current?.focus();
            }}
            className="inline-flex h-8 w-7 shrink-0 items-center justify-center rounded-full hover:text-rose-700 pointer-coarse:h-11 pointer-coarse:w-9"
          >
            <X aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        </span>
      ))}
      <span className="relative min-w-32 flex-1">
        <Plus
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-console-muted"
        />
        <input
          ref={input}
          id={id}
          type="text"
          autoComplete="off"
          value={text}
          placeholder="Add alias"
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-problem` : undefined}
          onChange={(event) =>
            event.target.value.includes(',') ? add(event.target.value) : setText(event.target.value)
          }
          onBlur={() => add(text)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !text.trim()) return;
            event.preventDefault();
            add(text);
          }}
          className="h-8 w-full rounded-full border border-dashed border-[#c4bfdc] bg-surface pr-3 pl-7 text-xs text-console-ink placeholder:text-console-muted aria-invalid:border-rose-500 pointer-coarse:h-11 pointer-coarse:text-base"
        />
      </span>
    </div>
  );
}

function StatusChange({
  tab,
  item,
  below,
  institutions,
  busy,
  onConfirm,
  onCancel,
}: {
  tab: MasterTab;
  item: MasterItem;
  /** The active locations directly below it, and the active institutions in it. */
  below: number;
  institutions: number;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  const linked = [
    below > 0 && `${below} active ${below === 1 ? 'location' : 'locations'} directly below it`,
    institutions > 0 &&
      `${institutions} active ${institutions === 1 ? 'institution' : 'institutions'} in it`,
  ].filter(Boolean);
  return (
    <div
      ref={box}
      role="group"
      tabIndex={-1}
      aria-labelledby="master-confirm-title"
      aria-describedby="master-confirm-text"
      className={cn(
        'rounded-xl border px-3 py-2.5 text-xs leading-5',
        item.is_active
          ? 'border-rose-200 bg-rose-50 text-rose-900'
          : 'border-emerald-200 bg-emerald-50 text-emerald-900',
      )}
    >
      <p id="master-confirm-title" className="text-[13px] font-semibold">
        {item.is_active ? 'Deactivate' : 'Reactivate'} {item.name}?
      </p>
      <div id="master-confirm-text" className="space-y-1">
        {item.is_active ? (
          <>
            <p>{DEACTIVATION[tab]}</p>
            {linked.length > 0 && (
              <p className="font-medium">
                It has {linked.join(' and ')}. They stay active
                {below > 0 && ', but a search for a wider area no longer reaches the ones below'}.
              </p>
            )}
          </>
        ) : (
          <p>
            It is offered again in search and listing forms.
            {tab === 'locations' && ' Locations below it do not change.'}
          </p>
        )}
      </div>
      <div className="mt-2 flex gap-2">
        <Button
          size="small"
          variant={item.is_active ? 'destructive' : 'primary'}
          disabled={busy}
          onClick={onConfirm}
        >
          Confirm {item.is_active ? 'deactivation' : 'reactivation'}
        </Button>
        <Button size="small" variant="secondary" disabled={busy} onClick={onCancel}>
          Back
        </Button>
      </div>
    </div>
  );
}

export function MasterDataForm({
  tab,
  item,
  form,
  dirty,
  problem,
  busy,
  confirming,
  locations,
  institutions,
  onChange,
  onSave,
  onStatus,
  onConfirming,
  onCancel,
}: {
  tab: MasterTab;
  /** Undefined for a new entry. */
  item: MasterItem | undefined;
  form: MasterForm;
  dirty: boolean;
  problem: FieldProblem | null;
  busy: boolean;
  /** Asks whether to change the status. */
  confirming: boolean;
  locations: MasterItem[];
  institutions: MasterItem[];
  onChange: (change: Partial<MasterForm>) => void;
  onSave: () => void;
  onStatus: () => void;
  onConfirming: (confirming: boolean) => void;
  onCancel: () => void;
}) {
  const root = useRef<HTMLFormElement>(null);
  // Goes to the field that was refused.
  useEffect(() => {
    if (problem) root.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [problem]);

  const { one } = WORDS[tab];
  const byId = new Map(locations.map((location) => [location.id, location]));
  const path = pathTo(tab === 'locations' ? form.parent_id : form.location_id, byId);
  const text = (field: 'name' | 'display_order' | 'latitude' | 'longitude' | 'icon') => ({
    id: `master-${field}`,
    type: 'text',
    autoComplete: 'off',
    value: form[field],
    'aria-invalid': problem?.field === field || undefined,
    'aria-describedby': problem?.field === field ? `master-${field}-problem` : undefined,
    onChange: (event: { target: { value: string } }) => onChange({ [field]: event.target.value }),
    className: INPUT,
  });
  const refused = (field: keyof MasterForm) =>
    problem?.field === field ? problem.text : undefined;
  const choices = (items: MasterItem[]) =>
    sorted(items, 'name')
      .sort((a, b) => levelOf(b.type!) - levelOf(a.type!))
      .map((location) => ({
        value: location.id,
        label: `${location.name} (${LEVEL[location.type!].label}${location.is_active ? '' : ', inactive'})`,
      }));
  const audit: AuditJump | undefined = item && { audit: { target_id: item.id } };

  return (
    <form
      ref={root}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
      className="space-y-3 pt-3"
    >
      {item && confirming && (
        <StatusChange
          tab={tab}
          item={item}
          institutions={
            tab === 'locations'
              ? institutions.filter((i) => i.is_active && i.location_id === item.id).length
              : 0
          }
          busy={busy}
          onConfirm={onStatus}
          below={
            tab === 'locations'
              ? locations.filter((l) => l.is_active && l.parent_id === item.id).length
              : 0
          }
          onCancel={() => onConfirming(false)}
        />
      )}

      {(item || path.length > 0) && (tab === 'locations' || tab === 'institutions') && (
        <ol
          aria-label="Place in the hierarchy"
          className="flex list-none flex-wrap items-center gap-x-1 rounded-[10px] border border-console-line bg-console-canvas px-3 py-1.5 text-xs leading-5 text-console-muted"
        >
          {path.map((location) => (
            <li key={location.id} className="inline-flex items-center gap-1">
              {location.name}
              <ChevronRight aria-hidden="true" className="h-3 w-3" />
            </li>
          ))}
          <li className="font-medium wrap-anywhere text-console-ink">
            {form.name.trim() || `New ${one}`}
          </li>
        </ol>
      )}

      <Labelled id="master-name" label="Name" problem={refused('name')}>
        <input {...text('name')} aria-required="true" />
      </Labelled>

      {tab === 'locations' && (
        <>
          <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-3">
            <Labelled id="master-type" label="Type">
              <SelectMenu<LocationType>
                id="master-type"
                className="w-full"
                value={form.type}
                options={LEVELS.map((type) => ({ value: type, label: LEVEL[type].label }))}
                onChange={(type) => {
                  const parent = byId.get(form.parent_id);
                  // The API wants a parent from a higher level.
                  const fits = parent && levelOf(parent.type!) < levelOf(type);
                  onChange({ type, ...(fits ? {} : { parent_id: '' }) });
                }}
              />
            </Labelled>
            <Labelled
              id="master-display_order"
              label="Display order"
              problem={refused('display_order')}
            >
              <input {...text('display_order')} inputMode="numeric" />
            </Labelled>
          </div>
          <Labelled id="master-parent" label="Parent location">
            <SelectMenu
              id="master-parent"
              className="w-full"
              value={form.parent_id}
              options={[
                { value: '', label: 'None (top level)' },
                ...choices(
                  locations.filter(
                    (location) =>
                      location.id !== item?.id && levelOf(location.type!) < levelOf(form.type),
                  ),
                ),
              ]}
              onChange={(parent_id) => onChange({ parent_id })}
            />
          </Labelled>
        </>
      )}

      {tab === 'institutions' && (
        <Labelled id="master-location" label="Location" problem={refused('location_id')}>
          <SelectMenu
            id="master-location"
            className="w-full"
            value={form.location_id}
            invalid={problem?.field === 'location_id'}
            describedBy={problem?.field === 'location_id' ? 'master-location-problem' : undefined}
            options={[{ value: '', label: 'Choose a location' }, ...choices(locations)]}
            onChange={(location_id) => onChange({ location_id })}
          />
        </Labelled>
      )}

      {(tab === 'locations' || tab === 'institutions') && (
        <>
          <Labelled id="master-aliases" label="Aliases" problem={refused('aliases')}>
            <Aliases
              key={item?.id}
              id="master-aliases"
              value={form.aliases}
              invalid={problem?.field === 'aliases'}
              onChange={(aliases) => onChange({ aliases })}
            />
          </Labelled>
          <div className="grid grid-cols-2 gap-3">
            <Labelled id="master-latitude" label="Latitude" problem={refused('latitude')}>
              <input {...text('latitude')} inputMode="decimal" placeholder="27.33" />
            </Labelled>
            <Labelled id="master-longitude" label="Longitude" problem={refused('longitude')}>
              <input {...text('longitude')} inputMode="decimal" placeholder="88.61" />
            </Labelled>
          </div>
        </>
      )}

      {tab === 'amenities' && (
        <Labelled id="master-icon" label="Icon identifier" problem={refused('icon')}>
          <input {...text('icon')} placeholder="wifi" />
        </Labelled>
      )}

      {item ? (
        <p className="flex flex-wrap items-center gap-2 text-xs leading-5 text-muted">
          <StatePill state={item.is_active ? ACTIVE : INACTIVE} srPrefix="Status: " />
          {item.is_active
            ? 'Offered in search and listing forms'
            : 'Not offered in search or forms'}
        </p>
      ) : (
        <label className="flex min-h-8 items-center gap-2 text-[13px] leading-5 text-ink pointer-coarse:min-h-11">
          <input
            type="checkbox"
            checked={form.is_active}
            onChange={(event) => onChange({ is_active: event.target.checked })}
            className="h-4 w-4 accent-[#6D3DF5]"
          />
          Active (offered in search and listing forms)
        </label>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button
          type="submit"
          size="medium"
          disabled={busy || (item !== undefined && !dirty)}
          className="col-span-2 bg-linear-to-r from-console-accent to-indigo-600 text-sm!"
        >
          {item ? 'Save changes' : `Create ${one}`}
        </Button>
        {item && (
          <Button
            size="medium"
            variant="secondary"
            disabled={busy || confirming}
            onClick={() => onConfirming(true)}
            className={cn(
              'px-2! text-[13px]!',
              item.is_active
                ? 'border-rose-300! text-rose-700! hover:bg-rose-50!'
                : 'border-emerald-300! text-emerald-800! hover:bg-emerald-50!',
            )}
          >
            {item.is_active ? 'Deactivate' : 'Reactivate'}
          </Button>
        )}
        <Button
          size="medium"
          variant="secondary"
          disabled={busy}
          onClick={onCancel}
          className={cn('border-console-line! px-2! text-[13px]!', !item && 'col-span-2')}
        >
          Cancel
        </Button>
      </div>

      <p className="text-center text-[11px] leading-4 text-console-muted">
        All changes are audit-logged.{' '}
        <Link to="/admin/audit" state={audit} className="font-medium text-console-accent-strong">
          Audit Log
        </Link>
      </p>
    </form>
  );
}
