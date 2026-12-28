import * as Dialog from '@radix-ui/react-dialog';
import { CircleAlert, Download, Eye, FileText, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '../../components/ui/button';
import { getAdminDocumentViewLink } from '../../lib/admin-hosts-api';
import type { VerificationDocument } from '../../lib/host-application-api';
import { HUES } from '../../lib/console-colors';
import { cn } from '../../lib/utils';
import { DOCUMENT, DOCUMENT_TYPES } from './host-styles';

const FORMATS: Record<VerificationDocument['content_type'], string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPG',
  'image/png': 'PNG',
};
const ZOOMS = [1, 1.5, 2, 3];

/** Held in memory only, and dropped when it expires or when the review closes. */
interface PrivateLink {
  id: string;
  url: string;
  minutes: number;
  lifetimeMs: number;
}

/** Accepts nothing but the private storage that the API signs links for. */
function storageUrl(value: string): string {
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !/^[a-z0-9-]+\.r2\.cloudflarestorage\.com$/.test(url.hostname)
  )
    throw new Error('Unexpected document destination.');
  return url.href;
}

function ZoomDialog({
  url,
  name,
  onClose,
  onClosed,
}: {
  url: string;
  name: string;
  onClose: () => void;
  onClosed: () => void;
}) {
  const [level, setLevel] = useState(0);
  const zoom = ZOOMS[level]!;
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className="dialog inset-2 max-h-none! overflow-hidden rounded-2xl sm:inset-6"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onClosed();
          }}
        >
          <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border py-3 pr-16 pl-5">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="font-sans text-base! leading-6! font-semibold text-ink">
                {name}
              </Dialog.Title>
              <Dialog.Description className="text-xs leading-4 text-muted">
                Private verification document
              </Dialog.Description>
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="icon"
                aria-label="Zoom out"
                disabled={level === 0}
                onClick={() => setLevel(level - 1)}
              >
                <ZoomOut aria-hidden="true" />
              </Button>
              <span role="status" className="w-12 text-center text-sm text-ink tabular-nums">
                {zoom * 100}%
              </span>
              <Button
                variant="icon"
                aria-label="Zoom in"
                disabled={level === ZOOMS.length - 1}
                onClick={() => setLevel(level + 1)}
              >
                <ZoomIn aria-hidden="true" />
              </Button>
            </div>
          </header>
          <div
            role="region"
            aria-label="Enlarged document"
            tabIndex={0}
            className="min-h-0 flex-1 overflow-auto bg-surface-muted p-3 focus-visible:-outline-offset-2"
          >
            <img
              src={url}
              alt={name}
              referrerPolicy="no-referrer"
              className={cn('mx-auto block', zoom === 1 && 'max-h-full object-contain')}
              style={{ width: zoom === 1 ? 'auto' : `${zoom * 100}%`, maxWidth: `${zoom * 100}%` }}
            />
          </div>
          <Dialog.Close asChild>
            <Button variant="icon" className="absolute top-3 right-3" aria-label="Close preview">
              <X aria-hidden="true" />
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A short amber bar for a document that cannot be shown, with the ways to go on. */
function DocumentProblem({
  role,
  text,
  onRetry,
  children,
}: {
  role: 'alert' | 'status';
  text: string;
  onRetry: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-amber-300 bg-amber-100 px-3 py-1.5 text-xs leading-5 text-amber-900">
      <CircleAlert aria-hidden="true" className="h-4 w-4" />
      <span role={role} className="min-w-28 flex-1">
        {text}
      </span>
      <span className="flex gap-3">
        <button type="button" onClick={onRetry} className={BAR_ACTION}>
          Get new link
        </button>
        {children}
      </span>
    </div>
  );
}
const BAR_ACTION =
  'inline-flex min-h-8 items-center gap-1 font-semibold text-amber-900 underline underline-offset-2 pointer-coarse:min-h-11';

function DownloadLink({ url, className }: { url: string; className: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
      aria-label="Download private document"
      className={className}
    >
      <Download aria-hidden="true" className="h-3.5 w-3.5" />
      Download
    </a>
  );
}

/** The document that was opened last. The API returns no file name, so its type names it. */
function DocumentPreview({
  document,
  name,
  link,
  onRetry,
}: {
  document: VerificationDocument;
  name: string;
  link: PrivateLink;
  onRetry: () => void;
}) {
  const isImage = document.content_type !== 'application/pdf';
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [zoomed, setZoomed] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (isImage && state === 'failed')
    return (
      <DocumentProblem role="status" text="Preview unavailable." onRetry={onRetry}>
        <DownloadLink url={link.url} className={BAR_ACTION} />
      </DocumentProblem>
    );
  const life = `Link works for ${link.minutes} ${link.minutes === 1 ? 'minute' : 'minutes'}`;
  return (
    <div
      role="group"
      aria-label="Selected document"
      className="flex items-center gap-3 rounded-xl border border-violet-200 bg-console-canvas p-2.5"
    >
      <span className="relative inline-flex h-16 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-console-line bg-surface text-violet-700">
        {isImage ? (
          <>
            {state === 'loading' && (
              <span
                role="status"
                aria-label="Loading preview"
                className="host-shimmer absolute inset-0"
              />
            )}
            <img
              src={link.url}
              alt={`Preview of ${name}`}
              referrerPolicy="no-referrer"
              onLoad={() => setState('ready')}
              onError={() => setState('failed')}
              className={cn('h-full w-full object-cover', state === 'loading' && 'opacity-0')}
            />
          </>
        ) : (
          <FileText aria-hidden="true" className="h-6 w-6" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] leading-5 font-semibold text-console-ink">{name}</p>
        <p className="text-xs leading-4 text-muted">
          {isImage ? life : `PDF opens as a download · ${life}`}
        </p>
        <span className="mt-1 flex flex-wrap gap-x-4">
          {isImage && (
            <button
              ref={button}
              type="button"
              disabled={state !== 'ready'}
              onClick={() => setZoomed(true)}
              className={cn(ROW_ACTION, 'disabled:opacity-50')}
            >
              <ZoomIn aria-hidden="true" className="h-3.5 w-3.5" />
              Open zoom preview
            </button>
          )}
          <DownloadLink url={link.url} className={ROW_ACTION} />
        </span>
      </div>
      {zoomed && (
        <ZoomDialog
          url={link.url}
          name={name}
          onClose={() => setZoomed(false)}
          onClosed={() => button.current?.focus()}
        />
      )}
    </div>
  );
}

const ROW_ACTION =
  'inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md text-xs leading-4 font-semibold text-console-accent-strong underline-offset-2 hover:underline pointer-coarse:min-h-11';

export function HostDocuments({
  documents,
  available,
  disabled,
  onError,
}: {
  documents: VerificationDocument[];
  /** The API issues links only while the application is under review. */
  available: boolean;
  disabled: boolean;
  onError: (error: unknown) => string;
}) {
  const [link, setLink] = useState<PrivateLink | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ id: string; message: string } | null>(null);
  const [expired, setExpired] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!link) return;
    const timer = window.setTimeout(() => {
      setLink(null);
      setExpired(link.id);
    }, link.lifetimeMs);
    return () => window.clearTimeout(timer);
  }, [link]);

  async function open(id: string) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLink(null);
    setProblem(null);
    setExpired(null);
    setOpening(id);
    try {
      const issued = await getAdminDocumentViewLink(id, controller.signal);
      if (controller.signal.aborted) return;
      setLink({
        id,
        url: storageUrl(issued.url),
        minutes: Math.max(1, Math.round(issued.expires_in / 60)),
        lifetimeMs: issued.expires_in * 1000,
      });
    } catch (error) {
      if (!controller.signal.aborted) setProblem({ id, message: onError(error) });
    } finally {
      if (request.current === controller) {
        request.current = null;
        setOpening(null);
      }
    }
  }

  if (documents.length === 0)
    return <p className="text-sm leading-5 text-muted">No verification documents uploaded.</p>;
  const nameOf = (document: VerificationDocument) =>
    DOCUMENT_TYPES[document.doc_type] ?? 'Document';
  const chosen = available && documents.find((document) => document.id === link?.id);
  return (
    <div className="space-y-2">
      <ul
        aria-label="Uploaded documents"
        className="list-none divide-y divide-console-line rounded-xl border border-console-line p-0"
      >
        {documents.map((document) => {
          const state = DOCUMENT[document.status];
          const Icon = state?.icon ?? FileText;
          return (
            <li key={document.id} className="flex items-center gap-2.5 px-3 py-1.5">
              <span
                aria-hidden="true"
                className={cn(
                  'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border',
                  HUES[state?.hue ?? 'slate'].soft,
                )}
              >
                <Icon className="h-3.5 w-3.5" />
              </span>
              <div id={`document-${document.id}`} className="min-w-0 flex-1">
                <p className="text-[13px] leading-5 font-medium text-console-ink">
                  {nameOf(document)}
                </p>
                <p className="text-[11px] leading-4 text-muted tabular-nums">
                  {FORMATS[document.content_type] ?? 'File'} ·{' '}
                  {Math.max(1, Math.round(document.size_bytes / 1024))} KB
                  {state && ` · ${state.label}`}
                </p>
              </div>
              {available && (
                <button
                  type="button"
                  aria-describedby={`document-${document.id}`}
                  // Not the pressed button itself: disabling it would drop the keyboard focus.
                  disabled={disabled || (opening !== null && opening !== document.id)}
                  aria-busy={opening === document.id}
                  onClick={() => void open(document.id)}
                  className={cn(ROW_ACTION, 'disabled:opacity-50')}
                >
                  <Eye aria-hidden="true" className="h-3.5 w-3.5" />
                  {opening === document.id ? 'Opening…' : 'View file'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {chosen && link && (
        <DocumentPreview
          key={link.url}
          document={chosen}
          name={nameOf(chosen)}
          link={link}
          onRetry={() => void open(chosen.id)}
        />
      )}
      {available && problem && (
        <DocumentProblem
          role="alert"
          text={problem.message}
          onRetry={() => void open(problem.id)}
        />
      )}
      {available && expired && (
        <DocumentProblem
          role="status"
          text="The link expired."
          onRetry={() => void open(expired)}
        />
      )}
      <p className="text-[11px] leading-4 text-muted">
        {available
          ? 'Each opened document is recorded in the audit log.'
          : 'Documents can be opened only while an application is submitted or needs info.'}
      </p>
    </div>
  );
}
