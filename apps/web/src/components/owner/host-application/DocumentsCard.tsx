import { useState, type ChangeEvent, type DragEvent } from 'react';
import { Check, ChevronDown, CircleX, LoaderCircle, ShieldCheck, Upload } from 'lucide-react';
import type {
  AllowedDocumentContentType,
  DocumentType,
  VerificationDocument,
} from '../../../lib/host-application-api';
import { cn } from '../../../lib/utils';
import { Select } from '../../ui/select';
import { Pill, RequiredLabel, StepCard } from './StepCard';

const DOCUMENT_TYPES: Record<DocumentType, string> = {
  property_proof: 'Property ownership / lease proof',
  government_id: 'Government ID (masked)',
  business_license: 'Trade / hostel license',
  other: 'Other supporting document',
};
const EXTENSIONS: Record<AllowedDocumentContentType, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPG',
  'image/png': 'PNG',
};
const DOCUMENT_STATUS = {
  uploaded: { label: 'Uploaded', tone: 'success' },
  verified: { label: 'Verified', tone: 'success' },
  rejected: { label: 'Not accepted', tone: 'error' },
} as const;

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

function formatUploadedIst(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return (
    new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    }).format(date) + ' IST'
  );
}

export function DocumentsCard({
  documents,
  docType,
  onDocTypeChange,
  onFiles,
  uploading,
  locked,
  lockedReason,
  highlighted = false,
  error,
}: {
  documents: readonly VerificationDocument[];
  docType: DocumentType;
  onDocTypeChange: (type: DocumentType) => void;
  onFiles: (files: File[]) => void;
  uploading: boolean;
  locked: boolean;
  lockedReason?: string;
  highlighted?: boolean;
  error: string | null;
}) {
  const [dragging, setDragging] = useState(false);

  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    // Cleared, so that choosing the same file again after a failure is noticed.
    event.target.value = '';
    if (files.length > 0) onFiles(files);
  };
  const drop = (event: DragEvent) => {
    // Always prevented: the browser would otherwise leave the page and open the file.
    event.preventDefault();
    setDragging(false);
    const files = [...event.dataTransfer.files];
    if (!uploading && files.length > 0) onFiles(files);
  };

  const verifiedCount = documents.filter((d) => d.status === 'verified').length;
  const progressLabel =
    locked && verifiedCount > 0 ? `${verifiedCount} verified` : `${documents.length} uploaded`;

  if (locked) {
    return (
      <section
        aria-labelledby="host-documents"
        className={cn(
          'rounded-2xl border bg-white p-4 transition-all duration-300 sm:p-6 shadow-[0_1px_3px_rgba(35,30,92,0.04),0_12px_32px_-18px_rgba(35,30,92,0.12)]',
          highlighted ? 'border-[#5B3FF6] ring-4 ring-[#5B3FF6]/15' : 'border-[#EAE7F2]',
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="host-documents"
            tabIndex={-1}
            className="scroll-mt-[calc(var(--nav-offset)+68px)] font-heading text-[1.2rem]! font-semibold! leading-snug! text-[#231E5C] focus:outline-none sm:text-xl! sm:leading-7! lg:scroll-mt-[calc(var(--nav-offset)+16px)]"
          >
            Verification documents
          </h2>
          <Pill tone="success" className="shrink-0 whitespace-nowrap">
            <span className="tabular-nums">{progressLabel}</span>
          </Pill>
        </div>

        <ul className="mt-4 space-y-2.5" aria-label="Uploaded verification documents">
          {documents.length === 0 ? (
            <li className="rounded-xl border border-dashed border-[#E5E2DA] bg-[#FAF9F6] px-4 py-4 text-center text-sm text-muted">
              No verification documents uploaded yet
            </li>
          ) : (
            documents.map((document) => {
              const { label, tone } = DOCUMENT_STATUS[document.status];
              const uploadedAt = formatUploadedIst(document.created_at);
              return (
                <li
                  key={document.id}
                  className="flex flex-col justify-between gap-2.5 rounded-xl border border-[#E6E4F0] bg-white px-3.5 py-3.5 transition-all hover:border-[#A7F3D0] hover:shadow-sm sm:flex-row sm:items-center sm:gap-4 sm:px-4"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-xs font-bold text-[#3730A3] sm:h-11 sm:w-12">
                      {EXTENSIONS[document.content_type]}
                    </span>
                    <span className="min-w-0 flex-1 break-words text-sm">
                      <span className="block font-semibold text-[#1E1B4B]">
                        {DOCUMENT_TYPES[document.doc_type]}
                      </span>
                      <span className="mt-0.5 block text-xs leading-relaxed tabular-nums text-muted">
                        {formatSize(document.size_bytes)}
                        {uploadedAt ? `, uploaded ${uploadedAt}` : ''}
                      </span>
                    </span>
                  </div>
                  <Pill
                    tone={tone}
                    className="ml-[52px] self-start shrink-0 whitespace-nowrap border-transparent sm:ml-0 sm:self-center"
                  >
                    {document.status === 'rejected' ? (
                      <CircleX aria-hidden="true" className="h-3.5 w-3.5" />
                    ) : (
                      <Check aria-hidden="true" className="h-3.5 w-3.5 stroke-[2.5]" />
                    )}
                    {label}
                  </Pill>
                </li>
              );
            })
          )}
        </ul>

        <p className="mt-3 text-xs text-[#64748B]">
          Stored privately. Only the DormioStay review team can view your documents.{' '}
          {lockedReason ?? 'Locked while under review or approved.'}
        </p>
      </section>
    );
  }

  return (
    <StepCard
      number="02"
      id="host-documents"
      title={<RequiredLabel>Verification documents</RequiredLabel>}
      description="Add at least one document that links you to the property."
      complete={documents.some((document) => document.status !== 'rejected')}
      progress={progressLabel}
      highlighted={highlighted}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-xl border border-[#E2DCFB] bg-[#F3F1FE] px-4 py-3 text-xs font-medium text-[#4338CA]">
          <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#5B3FF6]" />
          <p className="max-w-none leading-relaxed">
            Stored privately. Only the DormioStay review team can view your documents.
          </p>
        </div>

        <div className="host-tone-warning rounded-xl border px-4 py-3 text-sm">
          <p>Privacy tip: mask full 12-digit Aadhaar numbers before uploading any ID proof.</p>
          <details className="mt-1">
            <summary className="w-fit cursor-pointer py-1 font-semibold underline underline-offset-4">
              How to mask
            </summary>
            <p className="mt-2">
              Cover the first eight digits on the image or photocopy. Leave only the last group
              readable.
            </p>
            <div
              role="img"
              aria-label="An ID number with its first two groups covered and only the last group visible"
              className="mt-3 flex flex-wrap gap-2 font-mono text-xs"
            >
              <span className="rounded-sm bg-primary-900 px-3 py-2 text-surface">XXXX</span>
              <span className="rounded-sm bg-primary-900 px-3 py-2 text-surface">XXXX</span>
              <span className="rounded-sm border border-current px-3 py-2">[visible]</span>
            </div>
          </details>
        </div>

        <div className="relative">
          <Select
            id="host-doc-type"
            label="Document type"
            className="appearance-none pr-10 text-ellipsis"
            value={docType}
            disabled={uploading}
            onChange={(event) => onDocTypeChange(event.target.value as DocumentType)}
          >
            {Object.entries(DOCUMENT_TYPES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          {/* The select is the last 50px of the field, which puts a 20px icon at its middle. */}
          <ChevronDown
            aria-hidden="true"
            className="pointer-events-none absolute right-3 bottom-[15px] text-muted"
          />
        </div>

        <div className="relative">
          <input
            id="host-doc-file"
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            disabled={uploading}
            onChange={choose}
            className="peer sr-only"
          />
          <label
            htmlFor="host-doc-file"
            data-dragging={dragging || undefined}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(!uploading);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                setDragging(false);
            }}
            onDrop={drop}
            className="host-dropzone peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary-600"
          >
            <span className="sr-only">Choose & upload file. </span>
            {uploading ? (
              <LoaderCircle aria-hidden="true" className="spin h-6 w-6 text-primary-600" />
            ) : (
              <Upload aria-hidden="true" className="h-6 w-6 text-primary-600" />
            )}
            <span className="font-semibold text-primary-900">
              {uploading ? 'Uploading…' : 'Drop your file here or click to browse'}
            </span>
            <span className="text-xs text-muted">PDF, JPG, or PNG · up to 5 MB</span>
          </label>
        </div>

        {error && (
          <p
            role="alert"
            className="host-tone-error max-w-none rounded-xl border px-4 py-3 text-sm font-medium"
          >
            {error}
          </p>
        )}

        <ul className="space-y-2.5" aria-label="Uploaded verification documents">
          {documents.length === 0 ? (
            <li className="rounded-xl border border-dashed border-[#E5E2DA] bg-[#FAF9F6] px-4 py-4 text-center text-sm text-muted">
              No verification documents uploaded yet
            </li>
          ) : (
            documents.map((document) => {
              const { label, tone } = DOCUMENT_STATUS[document.status];
              const uploadedAt = formatUploadedIst(document.created_at);
              return (
                <li
                  key={document.id}
                  className="flex flex-col justify-between gap-2.5 rounded-xl border border-[#E6E4F0] bg-white px-3.5 py-3.5 transition-all hover:border-[#A7F3D0] hover:shadow-sm sm:flex-row sm:items-center sm:gap-4 sm:px-4"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-xs font-bold text-[#3730A3] sm:h-11 sm:w-12">
                      {EXTENSIONS[document.content_type]}
                    </span>
                    <span className="min-w-0 flex-1 break-words text-sm">
                      <span className="block font-semibold text-[#1E1B4B]">
                        {DOCUMENT_TYPES[document.doc_type]}
                      </span>
                      <span className="block text-xs tabular-nums text-muted">
                        {formatSize(document.size_bytes)}
                      </span>
                      {uploadedAt && (
                        <span className="block text-[11px] tabular-nums text-muted">
                          Uploaded {uploadedAt}
                        </span>
                      )}
                    </span>
                  </div>
                  <Pill
                    tone={tone}
                    className="ml-[52px] self-start shrink-0 whitespace-nowrap border-transparent sm:ml-0 sm:self-center"
                  >
                    {document.status === 'rejected' ? (
                      <CircleX aria-hidden="true" className="h-3.5 w-3.5" />
                    ) : (
                      <Check aria-hidden="true" className="h-3.5 w-3.5 stroke-[2.5]" />
                    )}
                    {label}
                  </Pill>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </StepCard>
  );
}
