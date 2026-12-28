import {
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { ClipboardPaste } from 'lucide-react';
import { cn } from '../../lib/utils';

const LENGTH = 6;
const digitsOf = (text: string) => text.replace(/\D/g, '');

/**
 * Six boxes over one real text field. One field keeps the label, autofill of one-time codes, and
 * pasting as the browser does them; the boxes only show it. The code lives in the form state alone.
 */
export function OtpInput({
  id,
  label,
  value,
  onChange,
  error,
  disabled,
  autoFocus = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  disabled?: boolean;
  /** For a step that has just replaced another one. */
  autoFocus?: boolean;
}) {
  const [position, setPosition] = useState(0);
  const [focused, setFocused] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const boxes = useRef<HTMLDivElement>(null);
  const active = Math.min(position, value.length, LENGTH - 1);

  const update = (next: string, at: number) => {
    setNotice(null);
    setPosition(Math.max(0, Math.min(LENGTH - 1, at)));
    if (next !== value) onChange(next);
  };
  const insertAll = (text: string): boolean => {
    const digits = digitsOf(text);
    if (digits.length !== LENGTH) {
      setNotice('That is not a 6-digit code.');
      return false;
    }
    update(digits, LENGTH - 1);
    return true;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const { key } = event;
    if (/^\d$/.test(key)) {
      event.preventDefault();
      update(value.slice(0, active) + key + value.slice(active + 1), active + 1);
    } else if (key === 'Backspace') {
      event.preventDefault();
      // An empty box clears the one before it, as in a normal field.
      const at = active < value.length ? active : active - 1;
      if (at >= 0) update(value.slice(0, at) + value.slice(at + 1), at);
    } else if (key === 'Delete') {
      event.preventDefault();
      update(value.slice(0, active) + value.slice(active + 1), active);
    } else if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Home' || key === 'End') {
      event.preventDefault();
      setPosition(
        { ArrowLeft: Math.max(0, active - 1), ArrowRight: active + 1, Home: 0, End: LENGTH }[key],
      );
    }
  };
  const onPointerDown = (event: PointerEvent) => {
    const items = [...(boxes.current?.querySelectorAll('[data-box]') ?? [])];
    const hit = items.findIndex((box) => event.clientX <= box.getBoundingClientRect().right);
    setPosition(hit === -1 ? LENGTH - 1 : hit);
  };
  const onPaste = (event: ClipboardEvent) => {
    event.preventDefault();
    insertAll(event.clipboardData.getData('text'));
  };
  const pasteFromClipboard = async () => {
    try {
      insertAll(await navigator.clipboard.readText());
    } catch {
      setNotice('The browser did not allow reading the clipboard. Paste into the boxes instead.');
    }
    input.current?.focus();
  };

  const message = error ?? notice;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-6 items-center justify-between gap-3">
        <label htmlFor={id} className="text-[13px] leading-5 font-medium text-console-ink">
          {label}
        </label>
        <button
          type="button"
          disabled={disabled}
          onClick={() => void pasteFromClipboard()}
          className="inline-flex min-h-6 items-center gap-1.5 rounded-md text-xs leading-4 font-medium text-console-accent-strong hover:underline disabled:opacity-50 pointer-coarse:min-h-11"
        >
          <ClipboardPaste aria-hidden="true" className="h-3.5 w-3.5" />
          Paste code
        </button>
      </div>
      <div className="relative" onPointerDown={onPointerDown}>
        <div ref={boxes} aria-hidden="true" className="flex items-center gap-1.5 sm:gap-2.5">
          {Array.from({ length: LENGTH }, (_, i) => (
            <div key={i} className="contents">
              {i === LENGTH / 2 && (
                <span className="shrink-0 px-0.5 text-lg text-console-muted">–</span>
              )}
              <span
                data-box
                className={cn(
                  'flex h-13 min-w-0 flex-1 items-center justify-center rounded-xl border bg-surface text-[22px] font-semibold text-console-ink tabular-nums transition-[border-color,box-shadow] sm:h-14 sm:text-2xl',
                  error ? 'border-error' : 'border-[#d9d5ea]',
                  focused &&
                    i === active &&
                    'border-console-accent shadow-[0_0_0_4px_rgba(109,61,245,0.16)]',
                  disabled && 'opacity-60',
                )}
              >
                {value[i] ??
                  (focused && i === active ? (
                    <span className="h-6 w-px animate-pulse bg-console-accent" />
                  ) : null)}
              </span>
            </div>
          ))}
        </div>
        <input
          ref={(element) => {
            input.current = element;
          }}
          id={id}
          value={value}
          // The form replaces the previous step, so the next thing to do is here.
          autoFocus={autoFocus}
          disabled={disabled}
          inputMode="numeric"
          autoComplete="one-time-code"
          aria-required="true"
          aria-invalid={error ? true : undefined}
          aria-describedby={message ? `${id}-message` : undefined}
          onFocus={() => {
            setFocused(true);
            setPosition(value.length);
          }}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onChange={(event) => {
            // Autofill, and phone keyboards that send no key events.
            const next = digitsOf(event.target.value).slice(0, LENGTH);
            update(next, next.length);
          }}
          className="absolute inset-0 h-full w-full cursor-text rounded-xl border-0 bg-transparent text-base text-transparent caret-transparent outline-none! selection:bg-transparent"
        />
      </div>
      {message && (
        <p
          id={`${id}-message`}
          role={error ? undefined : 'status'}
          className={cn(
            'm-0 text-xs leading-4',
            error ? 'text-(--color-error-text)' : 'text-console-muted',
          )}
        >
          {message}
        </p>
      )}
    </div>
  );
}
