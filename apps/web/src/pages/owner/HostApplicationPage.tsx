import { useRef, useLayoutEffect, useState, type FormEvent, type MouseEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, CircleAlert, Clock, Lock } from 'lucide-react';
import { DocumentsCard } from '../../components/owner/host-application/DocumentsCard';
import { LocalityField } from '../../components/owner/host-application/LocalityField';
import { LocationCard } from '../../components/owner/host-application/LocationCard';
import { ReadinessPanel } from '../../components/owner/host-application/ReadinessPanel';
import {
  Pill,
  RequiredLabel,
  StepCard,
  type HostTone,
} from '../../components/owner/host-application/StepCard';
import { PageHead } from '../../components/seo/PageHead';
import { Button } from '../../components/ui/button';
import { ErrorState } from '../../components/ui/error-state';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import {
  ADDRESS_MAX_LENGTH,
  useLocalityDetection,
  type LocalityChoice,
} from '../../hooks/use-locality-detection';
import { ApiError, isTransientError } from '../../lib/api-client';
import { cleanPhoneInput, contactPhoneError } from '../../lib/contact-phone';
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

const FORM_ID = 'host-application-form';

const STATUS_META: Record<
  HostApplicationStatus | 'not_started',
  { label: string; tone: HostTone; hint: string }
> = {
  not_started: {
    label: 'Not started',
    tone: 'neutral',
    hint: 'Save a draft at any time and come back to it later.',
  },
  draft: {
    label: 'Draft',
    tone: 'draft',
    hint: 'Your saved draft is private until you submit it.',
  },
  submitted: {
    label: 'Submitted for review',
    tone: 'submitted',
    hint: 'Your details are read-only while our team reviews them.',
  },
  needs_info: {
    label: 'More information requested',
    tone: 'warning',
    hint: 'Update your details or upload a replacement document, then resubmit.',
  },
  approved: {
    label: 'Approved',
    tone: 'success',
    hint: 'Your host verification is complete. You can submit property listings for review.',
  },
  rejected: {
    label: 'Rejected',
    tone: 'error',
    hint: 'Correct your details or documents, then resubmit.',
  },
};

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
    <div className="space-y-1 text-center">
      <Button
        variant="ghost"
        size="medium"
        className="w-full"
        loading={checking}
        onClick={() => void check()}
      >
        Check approval status
      </Button>
      <p role="status" className="text-xs text-muted">
        {result || 'List rooms once your application is approved.'}
      </p>
    </div>
  );
}

/** The reviewer's own words, or what a submitted application is waiting for. */
function StatusBanner({
  status,
  feedback,
}: {
  status: HostApplicationStatus | 'not_started';
  feedback: string | null;
}) {
  const submitted = status === 'submitted';
  // A corrected application may be a draft again, and still needs the earlier feedback.
  if (!submitted && !feedback && status !== 'needs_info' && status !== 'rejected') return null;
  const tone = submitted ? 'submitted' : status === 'rejected' ? 'error' : 'warning';
  const accent = submitted
    ? ''
    : status === 'rejected'
      ? 'border-l-4 border-l-[#b91c1c]'
      : 'border-l-4 border-l-[#d97706]';
  const Icon = submitted ? Clock : CircleAlert;
  return (
    <div
      role="status"
      className={`host-tone-${tone} ${accent} flex items-start gap-3 rounded-lg border p-4 text-sm sm:p-5`}
    >
      <Icon aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        {submitted && (
          <>
            <p className="font-semibold">Your application is with our review team</p>
            <p>You can’t edit it until they have answered.</p>
          </>
        )}
        {!submitted && !feedback && (
          <p className="font-semibold">
            Your application needs changes. Check your details and documents, then resubmit.
          </p>
        )}
        {feedback && (
          <>
            <p className="font-semibold">Reviewer feedback</p>
            <p className="whitespace-pre-line break-words">{feedback}</p>
          </>
        )}
      </div>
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
  const lock = useOwnerLock();
  const appQuery = useOwnHostApplication(ownerId);
  const masterData = usePublicMasterData(['locations']);
  const upsertMutation = useUpsertHostApplicationMutation(ownerId);

  const [legalNameOverride, setLegalNameOverride] = useState<string | null>(null);
  const [businessNameOverride, setBusinessNameOverride] = useState<string | null>(null);
  const [contactPhoneOverride, setContactPhoneOverride] = useState<string | null>(null);
  const [propertyAddressOverride, setPropertyAddressOverride] = useState<string | null>(null);
  // An unfinished number is pointed out on leaving the field, a missing one only on saving.
  const [phoneChecked, setPhoneChecked] = useState<'no' | 'left' | 'saved'>('no');
  const [localityOverride, setLocalityOverride] = useState<LocalityChoice | null>(null);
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
  const locality = localityOverride ?? { id: app?.city_location_id ?? '', text: null };
  const notes = notesOverride ?? app?.notes ?? '';
  const currentStatus = app?.status ?? 'not_started';
  const isLocked = !verified || currentStatus === 'submitted' || currentStatus === 'approved';
  const statusMeta = STATUS_META[currentStatus];

  const activeLocations = (masterData.locations.data ?? []).filter(
    (l) => l.type === 'city' || l.type === 'neighbourhood',
  );
  const detection = useLocalityDetection({
    locations: activeLocations,
    locality,
    address: propertyAddress,
    onLocality: setLocalityOverride,
    onAddress: setPropertyAddressOverride,
  });

  // The server does not count a document that the reviewer turned down.
  const documents = app?.documents ?? [];
  const hasUsableDocument = documents.some((document) => document.status !== 'rejected');
  const phoneError = contactPhoneError(contactPhone);
  const shownPhoneError =
    !isLocked &&
    (phoneChecked === 'saved' || (phoneChecked === 'left' && contactPhone.trim() !== ''))
      ? phoneError
      : null;
  const contactReady = {
    legalName: legalName.trim().length >= 2,
    contactPhone: phoneError === null,
    propertyAddress: propertyAddress.trim().length >= 5,
  };
  // Every count and check mark on the page comes from these items.
  const contactItems = [
    { label: 'Legal full name', ready: contactReady.legalName },
    { label: 'Contact phone', ready: contactReady.contactPhone },
    { label: 'Property address', ready: contactReady.propertyAddress },
  ];
  const contactLeft = contactItems.filter((item) => !item.ready).length;
  const itemsLeft = contactLeft + (hasUsableDocument ? 0 : 1);
  const selectedLocality = activeLocations.find((location) => location.id === locality.id);

  function buildPayload(action: 'draft' | 'submit') {
    return {
      action,
      legal_name: legalName.trim(),
      business_name: businessName.trim() || null,
      contact_phone: contactPhone.trim(),
      property_address: propertyAddress.trim(),
      city_location_id: locality.id || null,
      notes: notes.trim() || null,
    };
  }

  function validateForm(action: 'draft' | 'submit'): string | null {
    if (!contactReady.legalName) return 'Enter your full legal name (at least 2 characters).';
    if (phoneError) return phoneError;
    if (!contactReady.propertyAddress) return 'Enter the property address (at least 5 characters).';
    // Only a listed locality can be stored, so typed text must not be dropped silently.
    if (!locality.id && locality.text?.trim())
      return 'Pick your locality from the list, or clear it.';
    for (const val of [legalName, businessName, propertyAddress, notes]) {
      if (containsFullAadhaarNumber(val)) {
        return 'Do not enter a full 12-digit Aadhaar number.';
      }
    }
    if (action === 'submit' && !hasUsableDocument) {
      return 'Upload at least one verification document before submitting.';
    }
    return null;
  }

  async function handleSave(action: 'draft' | 'submit', event?: FormEvent) {
    event?.preventDefault();
    // A late position must not change a form that is being saved.
    detection.cancel();
    setFormError(null);
    setPhoneChecked('saved');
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

  async function handleFiles(files: File[]) {
    const [file] = files;
    if (!file) return;

    setDocError(null);
    if (files.length > 1) {
      setDocError('Upload one file at a time.');
      return;
    }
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
      setDocError(
        error instanceof ApiError && error.status === 503
          ? 'Document uploads are temporarily unavailable (503). Your form entries are still here, and any previously saved details are safe. Please try again later.'
          : error instanceof Error
            ? error.message
            : 'Document upload failed.',
      );
      void queryClient.invalidateQueries({ queryKey: ['owner', 'host-application', ownerId] });
    } finally {
      setUploading(false);
    }
  }

  if (appQuery.isPending)
    return (
      <p role="status" className="host-theme py-16 text-center text-sm text-muted">
        Loading your application…
      </p>
    );
  // A failed refresh keeps the form that is being filled in.
  if (appQuery.isError && !(appQuery.data !== undefined && isTransientError(appQuery.error)))
    return (
      <div className="host-theme host-card mx-auto max-w-xl p-6">
        <ErrorState
          title="Unable to load your application."
          description="Check your connection and try again."
          onRetry={() => void appQuery.refetch()}
        />
      </div>
    );

  const pending = upsertMutation.isPending ? upsertMutation.variables?.payload.action : undefined;
  const busy = upsertMutation.isPending || uploading;
  const returned = currentStatus === 'needs_info' || currentStatus === 'rejected';
  const goToDocuments = (event: MouseEvent) => {
    event.preventDefault();
    const heading = document.getElementById('host-documents');
    heading?.scrollIntoView?.({ behavior: 'smooth' });
    heading?.focus({ preventScroll: true });
  };

  return (
    <div className="host-theme space-y-6 lg:space-y-8">
      <PageHead
        title="Host Verification Application"
        description="Submit your owner verification details and private documents."
      />

      <div>
        {lock.state !== 'open' && (
          <p className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-[#ede9fe] bg-[#f4f0ff] px-3 py-1 text-xs font-semibold text-primary-900">
            <Lock aria-hidden="true" className="h-3.5 w-3.5" />
            Owner onboarding · Verification required
          </p>
        )}
        <h1 className="text-[28px]! leading-9! lg:text-4xl! lg:leading-[44px]!">
          Host verification application
        </h1>
        <p className="mt-2 text-muted">
          Add your contact details and at least one verification document to submit.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
          <Pill tone={statusMeta.tone}>{statusMeta.label}</Pill>
          <p className="text-sm text-muted">{statusMeta.hint}</p>
        </div>
      </div>

      {!verified && (
        <p role="status" className="host-tone-warning rounded-lg border p-4 text-sm">
          Verify your email before editing your application or uploading documents.
        </p>
      )}
      <StatusBanner status={currentStatus} feedback={app?.review_notes ?? null} />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.86fr)_minmax(320px,1fr)] lg:gap-8">
        <div className="min-w-0 space-y-6">
          <StepCard
            number="01"
            id="host-details"
            title="Host & property details"
            description="Tell us who you are and where the property is. Fields marked * are required."
            complete={contactLeft === 0}
            progress={contactLeft === 0 ? 'Complete' : `${contactLeft} required left`}
          >
            <form id={FORM_ID} onSubmit={(e) => void handleSave('submit', e)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  id="host-legal-name"
                  label={<RequiredLabel>Legal full name</RequiredLabel>}
                  aria-required="true"
                  maxLength={120}
                  value={legalName}
                  disabled={isLocked}
                  onChange={(e) => setLegalNameOverride(e.target.value)}
                  placeholder="e.g. Karma Bhutia"
                />
                <Input
                  id="host-business-name"
                  label="PG / Hostel name (optional)"
                  maxLength={160}
                  value={businessName}
                  disabled={isLocked}
                  onChange={(e) => setBusinessNameOverride(e.target.value)}
                  placeholder="e.g. Sikkim Student Stay"
                />
              </div>

              <div className="grid items-start gap-4 sm:grid-cols-2">
                <Input
                  id="host-contact-phone"
                  label={<RequiredLabel>Contact phone</RequiredLabel>}
                  aria-required="true"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  {...(shownPhoneError ? { error: shownPhoneError } : {})}
                  className="tabular-nums"
                  value={contactPhone}
                  disabled={isLocked}
                  onChange={(e) => {
                    const input = e.target;
                    const cleaned = cleanPhoneInput(input.value);
                    if (cleaned !== input.value) {
                      // Keeps the caret in place when a character is refused mid-number.
                      const caret = cleanPhoneInput(
                        input.value.slice(0, input.selectionStart ?? undefined),
                      ).length;
                      input.value = cleaned;
                      input.setSelectionRange(caret, caret);
                    }
                    setContactPhoneOverride(cleaned);
                  }}
                  onBlur={() => setPhoneChecked((now) => (now === 'saved' ? now : 'left'))}
                  placeholder="+91 98765 43210"
                />
                <LocalityField
                  locations={activeLocations}
                  listState={
                    masterData.locations.isSuccess
                      ? 'ready'
                      : masterData.locations.isError
                        ? 'failed'
                        : 'loading'
                  }
                  onRetry={() => void masterData.locations.refetch()}
                  value={locality}
                  disabled={isLocked}
                  detection={detection}
                />
              </div>

              <div className="relative">
                <Textarea
                  id="host-property-address"
                  label={<RequiredLabel>Property address</RequiredLabel>}
                  aria-required="true"
                  maxLength={ADDRESS_MAX_LENGTH}
                  className={detection.addressFilled ? 'host-flash min-h-[72px]' : 'min-h-[72px]'}
                  value={propertyAddress}
                  disabled={isLocked}
                  onChange={(e) => {
                    // A late answer must not replace what is being typed.
                    detection.cancel();
                    setPropertyAddressOverride(e.target.value);
                  }}
                  rows={2}
                  placeholder="Street, area, and nearby landmark"
                  helper="Never enter full ID numbers here."
                />
                {detection.addressFilled && !isLocked && (
                  <span className="absolute -top-1 right-0">
                    <Pill tone="draft">Auto-filled</Pill>
                  </span>
                )}
                <LocationCard detection={detection} disabled={isLocked} />
              </div>

              <Textarea
                id="host-notes"
                label="Additional notes (optional)"
                maxLength={1000}
                className="min-h-[72px]"
                value={notes}
                disabled={isLocked}
                onChange={(e) => setNotesOverride(e.target.value)}
                rows={2}
                placeholder="Brief summary of rooms or ownership proof"
              />
            </form>
            <a
              href="#host-documents"
              onClick={goToDocuments}
              className="mt-4 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary-700 underline-offset-4 hover:underline"
            >
              Next: Verification documents
              <ArrowDown aria-hidden="true" className="h-4 w-4" />
            </a>
          </StepCard>

          <DocumentsCard
            documents={documents}
            docType={docType}
            onDocTypeChange={setDocType}
            onFiles={(files) => void handleFiles(files)}
            uploading={uploading}
            locked={isLocked}
            error={docError}
          />
        </div>

        <ReadinessPanel
          status={currentStatus}
          items={[...contactItems, { label: 'At least one document', ready: hasUsableDocument }]}
          locality={
            selectedLocality
              ? { name: selectedLocality.name, fromDevice: detection.localityFilled }
              : null
          }
        >
          {formError && (
            <p role="alert" className="host-tone-error rounded-md border p-3 text-sm font-medium">
              {formError}
            </p>
          )}
          {currentStatus !== 'approved' && (
            <Button
              type="submit"
              form={FORM_ID}
              className="host-cta w-full"
              disabled={isLocked || busy}
              loading={pending === 'submit'}
            >
              {returned ? 'Resubmit application' : 'Submit application'}
            </Button>
          )}
          {!isLocked && itemsLeft > 0 && (
            <p className="text-center text-xs text-muted">
              {itemsLeft} required {itemsLeft === 1 ? 'item' : 'items'} left before you can submit
            </p>
          )}
          {!isLocked && (
            <Button
              variant="secondary"
              className="w-full"
              disabled={busy}
              loading={pending === 'draft'}
              onClick={() => void handleSave('draft')}
            >
              Save draft
            </Button>
          )}
          <ApprovalCheck ownerId={ownerId} onChecked={() => void appQuery.refetch()} />
        </ReadinessPanel>
      </div>
    </div>
  );
}
