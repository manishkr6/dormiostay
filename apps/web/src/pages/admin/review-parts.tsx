import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useId, type ReactNode, type Ref } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/ui/button';
import type { AuditJump } from '../../layouts/admin/QuickSearch';
import { cn } from '../../lib/utils';

export interface ReviewNotice {
  /** The row that the message is about. */
  id: string;
  tone: 'success' | 'error' | 'busy';
  text: string;
}

const NOTICES: Record<ReviewNotice['tone'], string> = {
  success: 'border-emerald-200 bg-emerald-100 text-emerald-900',
  error: 'border-rose-200 bg-rose-100 text-rose-900',
  busy: 'border-violet-200 bg-violet-100 text-violet-900',
};
export function NoticeBar({ notice }: { notice: ReviewNotice }) {
  return (
    <div
      role={notice.tone === 'error' ? 'alert' : 'status'}
      className={cn('rounded-xl border px-3 py-2 text-sm leading-5', NOTICES[notice.tone])}
    >
      {notice.text}
    </div>
  );
}

/**
 * The frame of the review: a panel beside the list on a wide screen, otherwise a drawer over it.
 * The panel is a dialog too, but not a modal one, so the list stays in use next to it.
 */
export function ReviewFrame({
  split,
  name,
  fallback,
  description,
  eyebrow = 'Quick Review',
  verb = 'Review',
  notice,
  panel,
  onClose,
  onClosed,
  children,
}: {
  split: boolean;
  name: string | undefined;
  /** The title while the name is not known. */
  fallback: string;
  description: string;
  /** The small line above the title. */
  eyebrow?: ReactNode;
  /** Comes before the name in the accessible name. */
  verb?: string;
  notice: ReviewNotice | null;
  panel: Ref<HTMLDivElement>;
  onClose: () => void;
  /** Puts the focus back after the drawer has closed. */
  onClosed: () => void;
  children: ReactNode;
}) {
  const id = useId();
  const title = name ?? fallback;
  // The heading shows only the name; its accessible name also says what this is.
  const label = name && `${verb}: ${name}`;
  const headline = 'font-heading text-xl! leading-7! font-bold wrap-anywhere text-console-ink';
  const close = (
    <Button
      variant="icon"
      className="absolute top-2.5 right-2.5"
      aria-label={`Close ${verb.toLowerCase()}`}
      {...(split ? { onClick: onClose } : {})}
    >
      <X aria-hidden="true" />
    </Button>
  );
  const content = (heading: ReactNode) => (
    <>
      <header className="shrink-0 border-b border-console-line py-3 pr-14 pl-5">
        <p className="text-xs leading-4 font-semibold text-console-accent-strong">{eyebrow}</p>
        {heading}
      </header>
      {notice && (
        <div className="shrink-0 px-5 pt-3">
          <NoticeBar notice={notice} />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4">{children}</div>
    </>
  );

  if (split)
    return (
      <div
        ref={panel}
        role="dialog"
        aria-modal="false"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-help`}
        tabIndex={-1}
        onKeyDown={(event) => {
          // Keys pressed in a dialog opened from here bubble up through React as well.
          if (event.key === 'Escape' && event.currentTarget.contains(event.target as Node))
            onClose();
        }}
        className="flex max-h-[calc(100dvh-108px)] min-w-0 flex-col overflow-hidden rounded-2xl border border-violet-200/80 bg-surface shadow-[0_12px_36px_-16px_rgba(109,61,245,0.22)] focus-visible:outline-offset-0 lg:sticky lg:top-[92px]"
      >
        {content(
          <>
            <h2 id={`${id}-title`} aria-label={label} className={headline}>
              {title}
            </h2>
            <p id={`${id}-help`} className="sr-only">
              {description}
            </p>
          </>,
        )}
        {close}
      </div>
    );
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          ref={panel}
          className="dialog dialog-drawer w-full! max-w-[480px] border-l border-console-line outline-none! transition-transform duration-200 ease-out starting:translate-x-full"
          onEscapeKeyDown={(event) => {
            // The first Escape closes only an open list of choices.
            const target = event.target as Element | null;
            if (target?.matches?.('[role="combobox"][aria-expanded="true"]'))
              event.preventDefault();
          }}
          onOpenAutoFocus={(event) => {
            // Start at the title, not at the close button.
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onClosed();
          }}
        >
          {content(
            <>
              <Dialog.Title aria-label={label} className={headline}>
                {title}
              </Dialog.Title>
              <Dialog.Description className="sr-only">{description}</Dialog.Description>
            </>,
          )}
          <Dialog.Close asChild>{close}</Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[92px_minmax(0,1fr)] gap-x-3 py-0.5">
      <dt className="text-xs leading-5 text-muted">{label}</dt>
      <dd className="min-w-0 text-[13px] leading-5 wrap-anywhere text-ink">{children}</dd>
    </div>
  );
}

export function AuditLink({ target, children }: { target: string; children: ReactNode }) {
  const state: AuditJump = { audit: { target_id: target } };
  return (
    <Link to="/admin/audit" state={state} className="font-medium text-console-accent-strong">
      {children}
    </Link>
  );
}

export function Notes({
  id,
  label,
  hint,
  value,
  max,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: string;
  max: number;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] leading-5 font-medium text-ink">
        {label}
      </label>
      <textarea
        id={id}
        rows={3}
        maxLength={max}
        value={value}
        placeholder={placeholder}
        aria-describedby={`${id}-hint`}
        onChange={(event) => onChange(event.target.value)}
        className="control min-h-[76px]! px-3! py-2! text-[13px]! leading-5 pointer-coarse:text-base!"
      />
      <p
        id={`${id}-hint`}
        className="mt-1 flex justify-between gap-3 text-[11px] leading-4 text-muted tabular-nums"
      >
        <span>{hint}</span>
        <span className="shrink-0">
          {value.length} / {max}
        </span>
      </p>
    </div>
  );
}
