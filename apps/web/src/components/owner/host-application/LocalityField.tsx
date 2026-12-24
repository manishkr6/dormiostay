import { useState, type KeyboardEvent } from 'react';
import { CircleAlert, LocateFixed, X } from 'lucide-react';
import type { LocalityChoice, LocalityDetection } from '../../../hooks/use-locality-detection';
import type { PublicLocation } from '../../../lib/master-data-api';
import { Input } from '../../ui/input';

const INPUT_ID = 'host-city-location';
const LIST_ID = `${INPUT_ID}-list`;
const optionId = (index: number) => `${LIST_ID}-${index}`;
const focusInput = () => document.getElementById(INPUT_ID)?.focus();
const normalize = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

/** A searchable list of localities, with an optional suggestion from this device's position. */
export function LocalityField({
  locations,
  listState,
  onRetry,
  value,
  disabled,
  detection,
}: {
  locations: readonly PublicLocation[];
  listState: 'loading' | 'ready' | 'failed';
  onRetry: () => void;
  value: LocalityChoice;
  disabled: boolean;
  detection: LocalityDetection;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const { fill, detecting, error } = detection;

  const selected = locations.find((location) => location.id === value.id);
  const text = value.text ?? selected?.name ?? '';
  const needle = normalize(value.text ?? '');
  const options = locations.filter((location) =>
    [location.name, ...location.aliases].some((name) => normalize(name).includes(needle)),
  );
  const expanded = open && !disabled && listState === 'ready';
  const problem =
    disabled || open || listState !== 'ready'
      ? null
      : value.id && !selected
        ? 'Your saved locality is no longer listed. Pick another one, or clear it.'
        : !value.id && needle
          ? 'Pick your locality from the list, or clear it.'
          : null;

  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const type = (next: string) => {
    // A name typed in full counts as picked. Any other text belongs to no locality.
    const typed = normalize(next);
    const exact =
      locations.find((location) => normalize(location.name) === typed) ??
      locations.find((location) => location.aliases.some((alias) => normalize(alias) === typed));
    detection.choose({ id: exact?.id ?? '', text: next });
    setOpen(true);
    setActive(-1);
  };
  const pick = (location: PublicLocation) => {
    detection.choose({ id: location.id, text: null });
    close();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (options.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next =
        !open || active < 0
          ? step === 1
            ? 0
            : options.length - 1
          : (active + step + options.length) % options.length;
      setOpen(true);
      setActive(next);
      document.getElementById(optionId(next))?.scrollIntoView?.({ block: 'nearest' });
    } else if (event.key === 'Enter' && expanded) {
      // Enter answers the list. It must not submit the application.
      event.preventDefault();
      const choice = options[active] ?? (needle && options.length === 1 ? options[0] : undefined);
      if (choice) pick(choice);
      else if (value.id) close();
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
    }
  };

  return (
    <div className="relative min-w-0">
      <div className="relative">
        <Input
          key={fill?.run ?? 0}
          id={INPUT_ID}
          label="Locality / City"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={LIST_ID}
          aria-activedescendant={expanded && options[active] ? optionId(active) : undefined}
          autoComplete="off"
          spellCheck={false}
          maxLength={120}
          placeholder="Type to search (optional)"
          value={text}
          disabled={disabled}
          className={detection.localityFilled ? 'host-flash pr-11' : 'pr-11'}
          {...(problem ? { error: problem } : {})}
          onClick={() => setOpen(true)}
          onChange={(event) => type(event.target.value)}
          onKeyDown={onKeyDown}
          onBlur={close}
        />
        {!disabled && (text || value.id) && (
          <button
            type="button"
            aria-label="Clear locality"
            className="absolute right-1.5 top-[33px] inline-flex h-10 w-10 items-center justify-center rounded-full text-muted hover:bg-[#f4f0ff]"
            onClick={() => {
              detection.choose({ id: '', text: null });
              focusInput();
            }}
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
        {expanded && (
          <ul
            id={LIST_ID}
            role="listbox"
            aria-label="Localities"
            // Keeps focus in the field, so that a click is not lost to its blur.
            onMouseDown={(event) => event.preventDefault()}
            className="absolute inset-x-0 top-[82px] z-10 max-h-60 overflow-y-auto rounded-md border border-border bg-surface p-1 shadow-lg"
          >
            {options.map((location, index) => (
              <li
                key={location.id}
                id={optionId(index)}
                role="option"
                aria-selected={location.id === value.id}
                onClick={() => pick(location)}
                className={`flex min-h-11 cursor-pointer items-center rounded-sm px-3 text-sm ${
                  index === active ? 'bg-[#ede9fe] text-primary-900' : 'hover:bg-[#f4f0ff]'
                } ${location.id === value.id ? 'font-semibold' : ''}`}
              >
                {location.name}
              </li>
            ))}
            {options.length === 0 && (
              <li role="presentation" className="px-3 py-2 text-sm text-muted">
                No listed locality matches.
              </li>
            )}
          </ul>
        )}
      </div>
      {!disabled && (
        <button
          type="button"
          disabled={detecting || listState !== 'ready'}
          onClick={detection.detect}
          className="absolute -top-1 right-0 inline-flex min-h-7 items-center gap-1 rounded-full px-2 text-xs font-semibold text-primary-700 hover:bg-[#f4f0ff] disabled:opacity-60"
        >
          <LocateFixed aria-hidden="true" className="h-3.5 w-3.5" />
          Use current location
        </button>
      )}
      {!disabled && listState === 'failed' && (
        <p className="mt-2 text-xs text-muted">
          The list of localities couldn’t load.{' '}
          <button
            type="button"
            className="min-h-8 font-semibold text-primary-700 underline"
            onClick={onRetry}
          >
            Reload localities
          </button>
        </p>
      )}
      <div role="status">
        {!disabled && detecting && (
          <p className="host-shimmer mt-2 rounded-md px-3 py-2 text-xs text-primary-900">
            Detecting location...
          </p>
        )}
        {!disabled && fill?.note && !detecting && (
          <p className="host-tone-warning mt-2 flex items-start gap-2 rounded-md border px-3 py-2 text-xs">
            <CircleAlert aria-hidden="true" className="h-4 w-4 shrink-0 text-[#d97706]" />
            {fill.note} Only your locality was filled in, so please enter your street address.
          </p>
        )}
      </div>
      {!disabled && error && (
        <p
          role="alert"
          className="host-tone-warning mt-2 flex items-start gap-2 rounded-md border px-3 py-2 text-xs"
        >
          <CircleAlert aria-hidden="true" className="h-4 w-4 shrink-0 text-[#d97706]" />
          {error}
        </p>
      )}
    </div>
  );
}
