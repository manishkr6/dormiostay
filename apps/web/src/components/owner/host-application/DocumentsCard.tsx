import { useState, type ChangeEvent, type DragEvent } from 'react';
import {
  ChevronDown,
  CircleCheck,
  CircleX,
  LoaderCircle,
  Lock,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import type {
  AllowedDocumentContentType,
  DocumentType,
  VerificationDocument,
} from '../../../lib/host-application-api';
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
  uploaded: { label: 'Uploaded', tone: 'success', Icon: CircleCheck },
  verified: { label: 'Verified', tone: 'success', Icon: CircleCheck },
  rejected: { label: 'Not accepted', tone: 'error', Icon: CircleX },
} as const;

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export function DocumentsCard({
  documents,
  docType,
  onDocTypeChange,
  onFiles,
  uploading,
  locked,
  error,
}: {
  documents: readonly VerificationDocument[];
  docType: DocumentType;
  onDocTypeChange: (type: DocumentType) => void;
  onFiles: (files: File[]) => void;
  uploading: boolean;
  locked: boolean;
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

  return (
    <StepCard
      number="02"
      id="host-documents"
      title={<RequiredLabel>Verification documents</RequiredLabel>}
      description="Add at least one document that links you to the property."
      complete={documents.some((document) => document.status !== 'rejected')}
      progress={`${documents.length} uploaded`}
    >
      <div className="space-y-4">
        <p className="flex max-w-none items-start gap-2 text-sm text-muted">
          <ShieldCheck aria-hidden="true" className="text-primary-600" />
          Stored privately — only the DormioStay review team can view your documents.
        </p>

        {locked ? (
          <p className="flex max-w-none items-center gap-2 rounded-md bg-surface-muted px-4 py-3 text-sm text-muted">
            <Lock aria-hidden="true" className="h-4 w-4" />
            Documents can’t be changed right now.
          </p>
        ) : (
          <>
            <div className="host-tone-warning rounded-md border px-4 py-3 text-sm">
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
          </>
        )}

        {error && (
          <p
            role="alert"
            className="host-tone-error max-w-none rounded-md border px-4 py-3 text-sm font-medium"
          >
            {error}
          </p>
        )}

        <ul className="space-y-2" aria-label="Uploaded verification documents">
          {documents.length === 0 ? (
            <li className="rounded-md bg-surface-muted px-4 py-3 text-center text-sm text-muted">
              No verification documents uploaded yet
            </li>
          ) : (
            documents.map((document) => {
              const { label, tone, Icon } = DOCUMENT_STATUS[document.status];
              return (
                <li
                  key={document.id}
                  className="flex flex-wrap items-center gap-3 rounded-md border border-border px-3 py-3"
                >
                  <span className="rounded-sm bg-[#ede9fe] px-2 py-2 text-xs font-bold text-primary-900">
                    {EXTENSIONS[document.content_type]}
                  </span>
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block font-medium text-ink">
                      {DOCUMENT_TYPES[document.doc_type]}
                    </span>
                    <span className="block text-xs tabular-nums text-muted">
                      {formatSize(document.size_bytes)}
                    </span>
                  </span>
                  <Pill tone={tone}>
                    <Icon aria-hidden="true" className="h-3.5 w-3.5" />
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
