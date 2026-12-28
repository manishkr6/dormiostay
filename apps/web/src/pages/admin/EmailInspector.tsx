import * as Dialog from '@radix-ui/react-dialog';
import { ShieldCheck, X } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { Button } from '../../components/ui/button';
import { EMAIL_CATEGORIES, type EmailStatusItem } from '../../lib/email-status-api';
import { timeline, utcTime, type TimelineStep } from '../../lib/email-status-format';
import { cn } from '../../lib/utils';
import { RecipientAvatar, StatusChip } from './email-status-parts';
import { MICRO } from './email-status-styles';

const ROLES = { tenant: 'Tenant', owner: 'Owner', admin: 'Admin' } as const;
const MARKERS: Record<TimelineStep['state'], string> = {
  done: 'border-[#6D4AFF] bg-[#6D4AFF]',
  current: 'border-[#D97706] bg-[#D97706]',
  failed: 'border-[#BE123C] bg-[#BE123C]',
  pending: 'border-[#CFC8DE] bg-white',
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs leading-4 text-muted">{label}</dt>
      <dd className="mt-1 text-[13px] leading-5 text-[#1B1638] tabular-nums">{children}</dd>
    </div>
  );
}

/** Read-only. It shows only what the list already holds. */
export function EmailInspector({
  item,
  now,
  heading,
}: {
  item: EmailStatusItem;
  now: number;
  heading: ReactNode;
}) {
  const { recipient } = item;
  const steps = timeline(item, now);
  return (
    <>
      <header className="space-y-2 border-b border-[#EAE6F2] px-5 py-4">
        {heading}
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-[#F5F3FF] px-2.5 py-1 text-xs leading-4 font-medium text-[#43309F]">
            {item.event_label}
          </span>
          <StatusChip status={item.status} />
        </div>
      </header>
      <div className="flex items-start gap-3 px-5 py-4">
        <RecipientAvatar recipient={recipient} large />
        <div className="min-w-0 space-y-1">
          {recipient.full_name && (
            <p className="text-sm leading-5 font-semibold wrap-anywhere text-[#1B1638]">
              {recipient.full_name}
            </p>
          )}
          <p
            className={cn(
              'text-[13px] leading-5 wrap-anywhere',
              recipient.full_name ? 'text-muted' : 'font-semibold text-[#1B1638]',
            )}
          >
            {recipient.email}
          </p>
          <span className="inline-block rounded-full border border-[#EAE6F2] px-2 py-0.5 text-[11px] leading-4 text-muted">
            {recipient.role ? ROLES[recipient.role] : 'No account'}
          </span>
        </div>
      </div>
      <ol aria-label="Delivery timeline" className="border-t border-[#EAE6F2] px-5 pt-4">
        {steps.map((step, index) => (
          <li key={step.label} className="relative flex gap-3 pb-4">
            {index < steps.length - 1 && (
              <span
                aria-hidden="true"
                className="absolute top-3 -bottom-1 left-[4.5px] w-px bg-[#EAE6F2]"
              />
            )}
            <span
              aria-hidden="true"
              className={cn(
                'relative mt-[5px] h-2.5 w-2.5 shrink-0 rounded-full border-[1.5px]',
                MARKERS[step.state],
              )}
            />
            <div className="min-w-0">
              <p
                className={cn(
                  'text-[13px] leading-5 font-medium',
                  step.state === 'pending' ? 'text-muted' : 'text-[#1B1638]',
                )}
              >
                {step.label}
              </p>
              <p className="text-xs leading-4 text-muted tabular-nums">{step.detail}</p>
            </div>
          </li>
        ))}
      </ol>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-[#EAE6F2] px-5 py-4">
        <Field label="Attempts">
          {item.attempts} of {item.max_attempts}
        </Field>
        <Field label="Category">{EMAIL_CATEGORIES[item.category]}</Field>
        <Field label="Created (UTC)">{utcTime(item.created_at)}</Field>
        <Field label="Error code">
          {item.error_code ? (
            <code className="inline-block rounded-lg border border-[#EAE6F2] bg-[#FAF8F5] px-1.5 py-0.5 font-mono text-[11px] leading-4 wrap-anywhere">
              {/* A long code breaks after an underscore, not inside a word. */}
              {item.error_code.split('_').map((word, index) => (
                <Fragment key={word}>
                  {index > 0 && (
                    <>
                      _<wbr />
                    </>
                  )}
                  {word}
                </Fragment>
              ))}
            </code>
          ) : (
            'None'
          )}
        </Field>
      </dl>
      <p className="flex max-w-none! items-center gap-2 border-t border-[#EAE6F2] px-5 py-3 text-xs leading-4 text-muted">
        <ShieldCheck aria-hidden="true" className="h-4 w-4" />
        Body, links, tokens, and raw errors hidden.
      </p>
    </>
  );
}

/** The same inspector below the desktop width. Radix closes it on Escape and traps the focus. */
export function EmailInspectorDrawer({
  item,
  now,
  onClose,
  onClosed,
}: {
  item: EmailStatusItem | null;
  now: number;
  onClose: () => void;
  /** Runs after closing, to put the focus back. */
  onClosed: () => void;
}) {
  return (
    <Dialog.Root open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          aria-describedby={undefined}
          className="dialog dialog-drawer w-full! max-w-[420px] overflow-y-auto border-l border-[#EAE6F2] outline-none! transition-transform duration-200 ease-out starting:translate-x-full"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onClosed();
          }}
        >
          {item && (
            <EmailInspector
              item={item}
              now={now}
              heading={
                <Dialog.Title className={cn(MICRO, 'pr-12')}>Delivery inspector</Dialog.Title>
              }
            />
          )}
          <Dialog.Close asChild>
            <Button variant="icon" className="dialog-close top-1!" aria-label="Close inspector">
              <X aria-hidden="true" />
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
