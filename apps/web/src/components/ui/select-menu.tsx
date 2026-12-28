import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '../../lib/utils';

export interface SelectMenuOption<T extends string> {
  value: T;
  label: string;
}

/**
 * A select with an opaque list of its own. The focus stays on the button, as in a native select.
 * The list is a manual popover: the browser draws it above everything, so no card, scroll area or
 * drawer can cut it off.
 */
export function SelectMenu<T extends string>({
  id,
  label,
  prefix,
  value,
  options,
  onChange,
  invalid = false,
  describedBy,
  className,
}: {
  id?: string;
  /** The accessible name, when no `<label>` names the `id`. */
  label?: string;
  /** Shown before the value, such as "Sort". */
  prefix?: string;
  value: T;
  options: readonly SelectMenuOption<T>[];
  onChange: (value: T) => void;
  invalid?: boolean;
  describedBy?: string | undefined;
  className?: string;
}) {
  const listId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const typed = useRef({ text: '', at: 0 });
  const open = active !== null;
  const chosen = options.findIndex((option) => option.value === value);

  useLayoutEffect(() => {
    const [trigger, popup] = [button.current, list.current];
    if (!open || !trigger || !popup) return;
    // Set here, because a browser that does not know popovers must still show the list.
    if ('showPopover' in popup) {
      popup.popover = 'manual';
      popup.showPopover();
    }
    const at = trigger.getBoundingClientRect();
    popup.style.minWidth = `${at.width}px`;
    const { width, height } = popup.getBoundingClientRect();
    const below = at.bottom + 6;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, at.top - height - 6) : below;
    popup.style.top = `${top}px`;
    popup.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - width - 8))}px`;
  }, [open]);

  useEffect(() => {
    if (active === null) return;
    list.current?.children[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      const target = event.target as Node | null;
      const inside = list.current?.contains(target);
      if (event.type === 'pointerdown' && button.current?.contains(target)) return;
      if (event.type === 'resize' || !inside) setActive(null);
    };
    document.addEventListener('pointerdown', close, true);
    // The list does not move with the page, so scrolling the page closes it.
    document.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      document.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const choose = (index: number) => {
    setActive(null);
    const option = options[index];
    if (option && option.value !== value) onChange(option.value);
  };
  const last = options.length - 1;

  function onKeyDown(event: KeyboardEvent) {
    const { key } = event;
    if (key === 'Tab') return setActive(null);
    if (key === 'Escape') {
      if (!open) return;
      event.stopPropagation(); // the panel around it stays open
      return setActive(null);
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(key)) {
      event.preventDefault();
      event.stopPropagation();
      if (active === null) return setActive(Math.max(0, chosen));
      if (key === 'Enter' || key === ' ') return choose(active);
      if (key === 'Home') return setActive(0);
      if (key === 'End') return setActive(last);
      return setActive(Math.min(last, Math.max(0, active + (key === 'ArrowDown' ? 1 : -1))));
    }
    if (key.length !== 1) return;
    const again = event.timeStamp - typed.current.at < 700;
    typed.current = { text: (again ? typed.current.text : '') + key, at: event.timeStamp };
    const text = typed.current.text.toLowerCase();
    const found = options.findIndex((option) => option.label.toLowerCase().startsWith(text));
    if (found >= 0) setActive(found);
  }

  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onClick={() => setActive(open ? null : Math.max(0, chosen))}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
        className={cn(
          'inline-flex h-10 min-w-0 items-center justify-between gap-2 rounded-[10px] border bg-surface px-3 text-left text-[13px] leading-5 text-console-ink transition-colors pointer-coarse:h-11',
          invalid ? 'border-rose-500' : 'border-console-line hover:border-[#cdc8e3]',
          open && 'border-violet-400',
          className,
        )}
      >
        <span className="truncate">
          {prefix && <span className="text-console-muted">{prefix}: </span>}
          <span className={cn(prefix && 'font-medium')}>{options[chosen]?.label ?? '—'}</span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'h-4 w-4 shrink-0 text-console-muted transition-transform',
            open && 'rotate-180',
          )}
        />
      </button>
      {open && (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label={label ?? prefix ?? 'Choices'}
          // Keeps the focus on the button.
          onMouseDown={(event) => event.preventDefault()}
          className="fixed inset-auto z-50 m-0 max-h-[min(280px,calc(100dvh-16px))] max-w-[calc(100vw-16px)] list-none overflow-y-auto overscroll-contain rounded-xl border border-[#E6E4F0] bg-white p-1 text-console-ink shadow-[0_16px_40px_-12px_rgba(24,23,58,0.28)]"
        >
          {options.map((option, i) => (
            <li
              key={option.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={option.value === value}
              onMouseMove={() => active !== i && setActive(i)}
              onClick={(event) => {
                event.stopPropagation();
                choose(i);
              }}
              className={cn(
                'flex min-h-9 cursor-pointer items-center justify-between gap-4 rounded-lg px-2.5 text-[13px] leading-5 pointer-coarse:min-h-11',
                active === i && 'bg-violet-50',
                option.value === value && 'font-medium text-violet-800',
              )}
            >
              {option.label}
              <Check
                aria-hidden="true"
                className={cn(
                  'h-4 w-4 shrink-0 text-console-accent',
                  option.value !== value && 'invisible',
                )}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
