import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { auditLabel, type AuditAccount, type AuditLogItem } from '../../lib/admin-overview-api';
import {
  auditChanges,
  auditExactTime,
  auditTitle,
  auditUtcTime,
  targetName,
} from '../../lib/audit-format';
import {
  Avatar,
  CategoryIcon,
  CategoryLabel,
  ChangeValue,
  CopyId,
  PhoneNumber,
} from './audit-parts';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="border-t border-border px-5 py-4 sm:px-6">
      <h3 className="mb-3 text-[11px]! leading-4! font-semibold tracking-wider text-muted uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-1 py-1.5 sm:grid-cols-[96px_minmax(0,1fr)] sm:items-center">
      <dt className="text-xs leading-4 text-muted">{label}</dt>
      <dd className="min-w-0 text-sm leading-5 break-words text-ink">{children}</dd>
    </div>
  );
}

function Account({ account, children }: { account: AuditAccount; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <Avatar account={account} large />
      <div className="min-w-0 space-y-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-5">
          <span className="min-w-0 text-sm font-semibold wrap-anywhere text-ink">
            {account.display_name}
          </span>
          <Badge className="px-2 py-0.5 leading-4">{auditLabel(account.role)}</Badge>
        </p>
        {account.email && account.email !== account.display_name && (
          <p className="text-sm leading-5 wrap-anywhere text-muted">{account.email}</p>
        )}
        {children}
      </div>
    </div>
  );
}

function Details({
  entry,
  onOnlyActor,
}: {
  entry: AuditLogItem;
  onOnlyActor?: (() => void) | undefined;
}) {
  const { actor, target_user: target } = entry;
  const changes = auditChanges(entry);
  const name = target ? null : targetName(entry);
  return (
    <>
      <header className="flex items-start gap-3 px-5 pt-5 pr-16 pb-4 sm:px-6 sm:pt-6 sm:pr-16">
        <CategoryIcon entry={entry} />
        <div className="min-w-0 space-y-1">
          <Dialog.Title className="font-sans text-lg! leading-6! font-semibold break-words text-primary-900">
            {auditTitle(entry.action)}
          </Dialog.Title>
          <CategoryLabel entry={entry} />
          <Dialog.Description className="text-xs leading-5 text-muted tabular-nums">
            <span className="block">{auditExactTime(entry.created_at)}</span>
            <span className="block">{auditUtcTime(entry.created_at)}</span>
          </Dialog.Description>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        <Section title="Actor">
          {actor ? (
            <div className="space-y-4">
              <Account account={actor}>
                {actor.phone && <PhoneNumber phone={actor.phone} name={actor.display_name} />}
              </Account>
              {onOnlyActor && (
                <Button size="small" onClick={onOnlyActor}>
                  Filter by this actor
                </Button>
              )}
            </div>
          ) : (
            <p className="text-sm leading-5 text-ink">
              System. This event was automated; no account acted.
            </p>
          )}
        </Section>
        <Section title="Details">
          {entry.reason || changes.length > 0 ? (
            <dl className="divide-y divide-border">
              {entry.reason && (
                <Field label="Reason">
                  <span className="whitespace-pre-wrap">{entry.reason}</span>
                </Field>
              )}
              {changes.map((change) => (
                <Field key={change.field} label={change.label}>
                  <ChangeValue change={change} />
                </Field>
              ))}
            </dl>
          ) : (
            <p className="text-sm leading-5 text-muted">No further details were recorded.</p>
          )}
        </Section>
        <Section title="Target">
          {target && (
            <div className="mb-3">
              <Account account={target} />
            </div>
          )}
          <dl className="divide-y divide-border">
            <Field label="Type">{auditLabel(entry.target_type)}</Field>
            {name && <Field label="Name">{name}</Field>}
            <Field label="Target ID">
              {entry.target_id ? <CopyId id={entry.target_id} what="target ID" full /> : 'No ID'}
            </Field>
            <Field label="Event ID">
              <CopyId id={entry.id} what="event ID" full />
            </Field>
          </dl>
        </Section>
      </div>
    </>
  );
}

/** Read-only details of one entry. It uses only what the list already holds. */
export function AuditDrawer({
  entry,
  onClose,
  onClosed,
  onOnlyActor,
}: {
  entry: AuditLogItem | null;
  onClose: () => void;
  /** Runs after closing, to put the focus back. */
  onClosed: () => void;
  onOnlyActor?: (() => void) | undefined;
}) {
  return (
    <Dialog.Root open={entry !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className="dialog dialog-drawer w-full! max-w-[480px] border-l border-border outline-none! transition-transform duration-200 ease-out starting:translate-x-full"
          onOpenAutoFocus={(event) => {
            // Start at the title, not at the button that reveals a phone number.
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onClosed();
          }}
        >
          {entry && <Details key={entry.id} entry={entry} onOnlyActor={onOnlyActor} />}
          <Dialog.Close asChild>
            <Button variant="icon" className="dialog-close" aria-label="Close details">
              <X aria-hidden="true" />
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
