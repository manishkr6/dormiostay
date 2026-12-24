import { useRef, useLayoutEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, FileText, ShieldCheck, Upload } from 'lucide-react';
import { PageHead } from '../../components/seo/PageHead';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { Select } from '../../components/ui/select';
import { Textarea } from '../../components/ui/textarea';
import {
  confirmOwnerDocument,
  containsFullAadhaarNumber,
  presignOwnerDocument,
  uploadDocumentDirectToR2,
  useOwnHostApplication,
  useUpsertHostApplicationMutation,
  validateVerificationFile,
  type AllowedDocumentContentType,
  type DocumentType,
  type HostApplicationStatus,
} from '../../lib/host-application-api';
import { useAuth } from '../../lib/auth-store';
import { usePublicMasterData } from '../../lib/master-data-api';
import { useOwnerLock } from '../../lib/owner-lock';
import { getMyProfileApi } from '../../lib/profile-api';
import { useToast } from '../../lib/toast-context';
import { ownerProfileQueryKey } from '../../lib/visits-session';

const STATUS_META: Record<
  HostApplicationStatus | 'not_started',
  { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'error'; hint: string }
> = {
  not_started: {
    label: 'Not started',
    tone: 'neutral',
    hint: 'Complete your contact details and upload at least one verification document to submit.',
  },
  draft: {
    label: 'Draft',
    tone: 'info',
    hint: 'Saved privately. Upload at least one verification document and submit when ready.',
  },
  submitted: {
    label: 'Submitted for review',
    tone: 'info',
    hint: 'Your application is locked while our team reviews your verification documents.',
  },
  needs_info: {
    label: 'More information requested',
    tone: 'warning',
    hint: 'Review the feedback below, update your details or upload a replacement document, and resubmit.',
  },
  approved: {
    label: 'Approved',
    tone: 'success',
    hint: 'Your host verification is complete. You can submit property listings for review.',
  },
  rejected: {
    label: 'Rejected',
    tone: 'error',
    hint: 'Review the rejection reason below, correct your details or documents, and resubmit.',
  },
};

const STEPS: { key: HostApplicationStatus; label: string }[] = [
  { key: 'draft', label: 'Draft' },
  { key: 'submitted', label: 'Submitted' },
  { key: 'needs_info', label: 'Needs info' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
];

export function HostApplicationPage() {
  const { user, status } = useAuth();
  if (status !== 'authenticated' || user?.role !== 'owner') return null;
  return <OwnerApplicationForm key={user.id} ownerId={user.id} verified={user.email_verified} />;
}

/** Lets an owner in as soon as an admin has approved them, without signing in again. */
function ApprovalCheck({ ownerId, onChecked }: { ownerId: string; onChecked: () => void }) {
  const queryClient = useQueryClient();
  const showToast = useToast();
  const { state } = useOwnerLock();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState('');
  if (state === 'open') return null;

  const check = async () => {
    setChecking(true);
    setResult('');
    try {
      // Updates the copy that the lock reads, so an approval opens the workspace at once.
      const { account } = await queryClient.fetchQuery({
        queryKey: ownerProfileQueryKey(ownerId),
        queryFn: ({ signal }) => getMyProfileApi(signal),
        staleTime: 0,
        retry: false,
        networkMode: 'always',
      });
      onChecked();
      if (account.owner_application_status === 'approved')
        showToast({ message: 'Your host application is approved.', tone: 'success' });
      else setResult('Not approved yet. The latest status is shown here.');
    } catch {
      setResult('We couldn’t check your status. Please try again.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <Button variant="secondary" loading={checking} onClick={() => void check()}>
        Check approval status
      </Button>
      <p role="status" className="text-sm text-muted">
        {result || 'The rest of DormioStay opens once we approve your host application.'}
      </p>
    </div>
  );
}

function OwnerApplicationForm({ ownerId, verified }: { ownerId: string; verified: boolean }) {
  const lifetime = useRef(new AbortController());
  useLayoutEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);
  const queryClient = useQueryClient();
  const showToast = useToast();
  const appQuery = useOwnHostApplication(ownerId);
  const masterData = usePublicMasterData(['locations']);
  const upsertMutation = useUpsertHostApplicationMutation(ownerId);

  const [legalNameOverride, setLegalNameOverride] = useState<string | null>(null);
  const [businessNameOverride, setBusinessNameOverride] = useState<string | null>(null);
  const [contactPhoneOverride, setContactPhoneOverride] = useState<string | null>(null);
  const [propertyAddressOverride, setPropertyAddressOverride] = useState<string | null>(null);
  const [cityLocationIdOverride, setCityLocationIdOverride] = useState<string | null>(null);
  const [notesOverride, setNotesOverride] = useState<string | null>(null);
  const [docType, setDocType] = useState<DocumentType>('property_proof');
  const [formError, setFormError] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const app = appQuery.data ?? null;
  const legalName = legalNameOverride ?? app?.legal_name ?? '';
  const businessName = businessNameOverride ?? app?.business_name ?? '';
  const contactPhone = contactPhoneOverride ?? app?.contact_phone ?? '';
  const propertyAddress = propertyAddressOverride ?? app?.property_address ?? '';
  const cityLocationId = cityLocationIdOverride ?? app?.city_location_id ?? '';
  const notes = notesOverride ?? app?.notes ?? '';
  const currentStatus = app?.status ?? 'not_started';
  const isLocked = !verified || currentStatus === 'submitted' || currentStatus === 'approved';
  const statusMeta = STATUS_META[currentStatus];

  const activeLocations = (masterData.locations.data ?? []).filter(
    (l) => l.type === 'city' || l.type === 'neighbourhood',
  );

  function buildPayload(action: 'draft' | 'submit') {
    return {
      action,
      legal_name: legalName.trim(),
      business_name: businessName.trim() || null,
      contact_phone: contactPhone.trim(),
      property_address: propertyAddress.trim(),
      city_location_id: cityLocationId || null,
      notes: notes.trim() || null,
    };
  }

  function validateForm(action: 'draft' | 'submit'): string | null {
    if (legalName.trim().length < 2) return 'Enter your full legal name (at least 2 characters).';
    if (contactPhone.trim().length < 7) return 'Enter a valid contact phone number.';
    if (propertyAddress.trim().length < 5)
      return 'Enter the property address (at least 5 characters).';
    for (const val of [legalName, businessName, propertyAddress, notes]) {
      if (containsFullAadhaarNumber(val)) {
        return 'Do not enter a full 12-digit Aadhaar number.';
      }
    }
    if (action === 'submit' && (app?.documents.length ?? 0) === 0) {
      return 'Upload at least one verification document before submitting.';
    }
    return null;
  }

  async function handleSave(action: 'draft' | 'submit', event?: FormEvent) {
    event?.preventDefault();
    setFormError(null);
    const err = validateForm(action);
    if (err) {
      setFormError(err);
      return;
    }
    try {
      await upsertMutation.mutateAsync({
        payload: buildPayload(action),
        signal: lifetime.current.signal,
      });
      showToast({
        message:
          action === 'submit'
            ? 'Host application submitted for review.'
            : 'Host application draft saved.',
        tone: 'success',
      });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Unable to save host application.');
    }
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setDocError(null);
    const fileErr = validateVerificationFile(file);
    if (fileErr) {
      setDocError(fileErr);
      return;
    }

    if (isLocked) {
      setDocError('Application is locked while under review or approved.');
      return;
    }

    setUploading(true);
    try {
      // Ensure a draft row exists before confirming a document
      if (!app) {
        const draftErr = validateForm('draft');
        if (draftErr) {
          setDocError(`Save your basic details first: ${draftErr}`);
          return;
        }
        await upsertMutation.mutateAsync({
          payload: buildPayload('draft'),
          signal: lifetime.current.signal,
        });
      }

      const presign = await presignOwnerDocument(
        {
          doc_type: docType,
          content_type: file.type as AllowedDocumentContentType,
          size: file.size,
        },
        lifetime.current.signal,
      );
      await uploadDocumentDirectToR2(
        presign.upload_url,
        file,
        presign.content_type,
        lifetime.current.signal,
      );
      await confirmOwnerDocument(
        {
          storage_key: presign.storage_key,
          doc_type: docType,
          upload_token: presign.upload_token,
        },
        lifetime.current.signal,
      );

      await queryClient.invalidateQueries({ queryKey: ['owner', 'host-application', ownerId] });
      showToast({ message: 'Verification document uploaded securely.', tone: 'success' });
    } catch (error) {
      if (lifetime.current.signal.aborted) return;
      setDocError(error instanceof Error ? error.message : 'Document upload failed.');
      void queryClient.invalidateQueries({ queryKey: ['owner', 'host-application', ownerId] });
    } finally {
      setUploading(false);
    }
  }

  if (appQuery.isPending) return <p role="status">Loading your application…</p>;
  if (appQuery.isError)
    return (
      <div role="alert">
        Unable to load your application.{' '}
        <Button onClick={() => void appQuery.refetch()}>Retry</Button>
      </div>
    );
  return (
    <div className="space-y-6">
      <PageHead
        title="Host Verification Application"
        description="Submit your owner verification details and private documents."
      />

      {!verified && (
        <p role="status">
          Verify your email before editing your application or uploading documents.
        </p>
      )}
      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold text-ink">Host verification application</h1>
            <p className="text-sm text-muted">{statusMeta.hint}</p>
          </div>
          <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
        </div>
        <ApprovalCheck ownerId={ownerId} onChecked={() => void appQuery.refetch()} />

        <ol
          aria-label="Application status tracker"
          className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-5"
        >
          {STEPS.map((step) => {
            const active = currentStatus === step.key;
            return (
              <li
                aria-current={active ? 'step' : undefined}
                key={step.key}
                className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                  active
                    ? 'border-violet bg-violet/10 text-violet'
                    : 'border-border bg-surface text-muted'
                }`}
              >
                {step.label}
              </li>
            );
          })}
        </ol>

        {app?.review_notes && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium">Reviewer feedback</p>
              <p>{app.review_notes}</p>
            </div>
          </div>
        )}
      </Card>

      <Card className="p-6">
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-border bg-surface p-3 text-xs text-muted">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-violet" />
          <p>
            We collect only the minimum details needed to verify property ownership. Do not enter
            full 12-digit Aadhaar numbers. Mask them in every file before upload. Your documents are
            stored in a private bucket without public links. You can add listings once your
            application is approved.
          </p>
        </div>

        <form onSubmit={(e) => void handleSave('submit', e)} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              id="host-legal-name"
              label="Legal full name"
              required
              value={legalName}
              disabled={isLocked}
              onChange={(e) => setLegalNameOverride(e.target.value)}
              placeholder="e.g. Karma Bhutia"
            />
            <Input
              id="host-business-name"
              label="PG / Hostel name (optional)"
              value={businessName}
              disabled={isLocked}
              onChange={(e) => setBusinessNameOverride(e.target.value)}
              placeholder="e.g. Sikkim Student Stay"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              id="host-contact-phone"
              label="Contact phone"
              required
              value={contactPhone}
              disabled={isLocked}
              onChange={(e) => setContactPhoneOverride(e.target.value)}
              placeholder="+91 98765 43210"
            />
            <Select
              id="host-city-location"
              label="Locality / City"
              value={cityLocationId}
              disabled={isLocked}
              onChange={(e) => setCityLocationIdOverride(e.target.value)}
            >
              <option value="">Select locality (optional)</option>
              {activeLocations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </Select>
          </div>

          <Textarea
            id="host-property-address"
            label="Property address"
            required
            value={propertyAddress}
            disabled={isLocked}
            onChange={(e) => setPropertyAddressOverride(e.target.value)}
            rows={2}
            placeholder="Street / landmark near campus (never enter Aadhaar numbers)"
          />

          <Textarea
            id="host-notes"
            label="Additional notes (optional)"
            value={notes}
            disabled={isLocked}
            onChange={(e) => setNotesOverride(e.target.value)}
            rows={2}
            placeholder="Brief summary of rooms or ownership proof"
          />

          {formError && (
            <p role="alert" className="text-sm font-medium text-danger">
              {formError}
            </p>
          )}

          {!isLocked && (
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant="secondary"
                disabled={upsertMutation.isPending || uploading}
                onClick={() => void handleSave('draft')}
              >
                {upsertMutation.isPending ? 'Saving…' : 'Save draft'}
              </Button>
              <Button type="submit" disabled={upsertMutation.isPending || uploading}>
                {currentStatus === 'needs_info' || currentStatus === 'rejected'
                  ? 'Resubmit application'
                  : 'Submit application'}
              </Button>
            </div>
          )}
        </form>
      </Card>

      <Card className="p-6">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-ink">Private verification documents</h2>
          <p className="text-sm text-muted">
            Allowed formats: PDF, JPG, or PNG up to 5 MB. Files upload directly to private storage
            with a 5-minute signed link.
          </p>
        </div>

        {!isLocked && (
          <div className="mt-4 flex flex-wrap items-end gap-4">
            <div className="min-w-[200px]">
              <Select
                id="host-doc-type"
                label="Document type"
                value={docType}
                onChange={(e) => setDocType(e.target.value as DocumentType)}
              >
                <option value="property_proof">Property ownership / lease proof</option>
                <option value="government_id">Government ID (masked)</option>
                <option value="business_license">Trade / hostel license</option>
                <option value="other">Other supporting document</option>
              </Select>
            </div>

            <div className="rounded-lg focus-within:ring-2 focus-within:ring-violet">
              <label
                htmlFor="host-doc-file"
                className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-muted/20"
              >
                <Upload className="h-4 w-4" />
                {uploading ? 'Uploading…' : 'Choose & upload file'}
              </label>
              <input
                id="host-doc-file"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                disabled={uploading}
                onChange={(e) => void handleFileSelect(e)}
                className="sr-only"
              />
            </div>
          </div>
        )}

        {docError && (
          <p role="alert" className="mt-3 text-sm font-medium text-danger">
            {docError}
          </p>
        )}

        <ul className="mt-4 space-y-2" aria-label="Uploaded verification documents">
          {(app?.documents ?? []).length === 0 ? (
            <li className="text-sm text-muted">No verification documents uploaded yet.</li>
          ) : (
            (app?.documents ?? []).map((doc) => (
              <li
                key={doc.id}
                className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm"
              >
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-violet" />
                  <span className="font-medium">{doc.doc_type}</span>
                  <span className="text-xs text-muted">
                    ({doc.content_type}, {Math.max(1, Math.round(doc.size_bytes / 1024))} KB)
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {doc.status}
                </span>
              </li>
            ))
          )}
        </ul>
      </Card>
    </div>
  );
}
