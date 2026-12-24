import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, CheckCircle2, CircleAlert, Clock } from 'lucide-react-native';
import {
  ADDRESS_MAX_LENGTH,
  useLocalityDetection,
  type LocalityChoice,
} from '../hooks/use-locality-detection';
import { ApiError } from '../lib/api-client';
import { cleanPhoneInput, contactPhoneError } from '../lib/contact-phone';
import {
  cleanupTemporaryDocumentCopy,
  pickVerificationDocument,
  readDocumentBytes,
} from '../lib/document-picker';
import {
  confirmOwnerDocument,
  containsFullAadhaarNumber,
  presignOwnerDocument,
  uploadDocumentDirectToR2,
  useOwnHostApplication,
  upsertOwnHostApplication,
  type DocumentType,
  type HostApplicationStatus,
} from '../lib/host-application-api';
import { usePublicMasterData } from '../lib/master-data-api';
import { useAuth } from '../providers/auth-context';
import { tokens as t } from '../theme';
import { DocumentsCard } from './owner/host-application/DocumentsCard';
import { LocalityField } from './owner/host-application/LocalityField';
import { LocationCard } from './owner/host-application/LocationCard';
import {
  HostButton,
  HostCard,
  HostField,
  Notice,
  Pill,
  StepCard,
  styles as shared,
} from './owner/host-application/parts';
import { ReadinessCard } from './owner/host-application/ReadinessCard';
import { host, tabular, tones, type HostTone } from './owner/host-application/theme';

type UploadStage =
  'idle' | 'preparing' | 'uploading' | 'confirming' | 'completed' | 'failed' | 'cancelled';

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

const UPLOAD_LABELS: Record<UploadStage, string> = {
  idle: '',
  preparing: 'Preparing secure upload…',
  uploading: 'Uploading encrypted document…',
  confirming: 'Verifying uploaded document…',
  completed: 'Verification document uploaded securely.',
  failed: 'Document upload failed.',
  cancelled: 'Document selection cancelled.',
};

interface SectionProps {
  /** Scrolls the screen to this height within its content. */
  onScrollTo?: ((y: number) => void) | undefined;
  /** The check for an approval, which belongs with the other actions. */
  children?: ReactNode;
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
  const tone = tones[submitted ? 'submitted' : status === 'rejected' ? 'error' : 'warning'];
  const Icon = submitted ? Clock : CircleAlert;
  const strong = [styles.bannerStrong, { color: tone.text }];
  const plain = [styles.bannerText, { color: tone.text }];
  return (
    <View
      accessible
      accessibilityLiveRegion="polite"
      style={[
        styles.banner,
        { backgroundColor: tone.background, borderColor: tone.border },
        submitted ? null : { borderLeftWidth: 4, borderLeftColor: tone.accent },
      ]}
    >
      <Icon size={20} color={tone.accent} accessible={false} />
      <View style={styles.bannerBody}>
        {submitted ? (
          <>
            <Text style={strong}>Your application is with our review team</Text>
            <Text style={plain}>You can’t edit it until they have answered.</Text>
          </>
        ) : null}
        {!submitted && !feedback ? (
          <Text style={strong}>
            Your application needs changes. Check your details and documents, then resubmit.
          </Text>
        ) : null}
        {feedback ? (
          <>
            <Text style={strong}>Reviewer feedback</Text>
            <Text style={plain}>{feedback}</Text>
          </>
        ) : null}
      </View>
    </View>
  );
}

export function HostApplicationSection({ onScrollTo, children }: SectionProps) {
  const { user, sessionGeneration } = useAuth();
  if (!user || user.role !== 'owner' || !user.email_verified) return null;
  return (
    <OwnerForm
      key={user.id + ':' + sessionGeneration}
      userId={user.id}
      sessionGeneration={sessionGeneration}
      onScrollTo={onScrollTo}
    >
      {children}
    </OwnerForm>
  );
}

function OwnerForm({
  userId,
  sessionGeneration,
  onScrollTo,
  children,
}: SectionProps & { userId: string; sessionGeneration: number }) {
  const queryClient = useQueryClient();
  const { credentialForUser, refreshSession } = useAuth();
  const getBearer = useCallback(() => credentialForUser(userId), [credentialForUser, userId]);
  const operation = useRef<AbortController | null>(null);
  const alive = useRef(false);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      operation.current?.abort();
    };
  }, []);
  async function requireBearer(signal: AbortSignal) {
    if (!alive.current || signal.aborted) throw new Error('Session changed.');
    try {
      return getBearer();
    } catch {
      // Android ACTION_OPEN_DOCUMENT resolves just before AppState transitions to active
      // and starts foreground revalidation; allow that transition to settle before failing closed.
      for (let attempt = 0; attempt < 5; attempt++) {
        const validated = await refreshSession({ silent: true });
        if (!alive.current || signal.aborted) throw new Error('Session changed.');
        if (validated?.id === userId) {
          try {
            return getBearer();
          } catch {
            // Fall through to brief yield if AppState active listener just superseded this epoch.
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 60));
        if (!alive.current || signal.aborted) throw new Error('Session changed.');
        try {
          return getBearer();
        } catch {
          // Retry while foreground revalidation settles.
        }
      }
      throw new Error('Session validation failed.');
    }
  }
  const queryKey = ['owner', 'host-application', userId, sessionGeneration];
  const appQuery = useOwnHostApplication(userId, sessionGeneration, getBearer);
  const { locations } = usePublicMasterData(['locations']);
  const [saving, setSaving] = useState<'draft' | 'submit' | null>(null);
  // An unfinished number is pointed out on leaving the field, a missing one only on saving.
  const [phoneChecked, setPhoneChecked] = useState<'no' | 'left' | 'saved'>('no');
  const offsets = useRef({ form: 0, documents: 0 });
  const documentsHeading = useRef<Text>(null);
  const errorSummary = useRef<View>(null);
  const currentSessionKey = `${userId ?? ''}:${sessionGeneration}`;
  const [draftState, setDraftState] = useState<{
    sessionKey: string;
    legalName?: string;
    businessName?: string;
    contactPhone?: string;
    propertyAddress?: string;
    locality?: LocalityChoice;
    notes?: string;
    formError?: string | null;
    formSuccess?: string | null;
    docError?: string | null;
    uploadStage?: UploadStage;
  }>({ sessionKey: currentSessionKey });

  const activeDraft =
    draftState.sessionKey === currentSessionKey ? draftState : { sessionKey: currentSessionKey };

  const patchDraft = (updates: Partial<Omit<typeof draftState, 'sessionKey'>>) => {
    setDraftState((prev) => ({
      ...(prev.sessionKey === currentSessionKey ? prev : { sessionKey: currentSessionKey }),
      ...updates,
    }));
  };

  const [docType, setDocType] = useState<DocumentType>('property_proof');
  const formError = activeDraft.formError ?? null;
  const formSuccess = activeDraft.formSuccess ?? null;
  const docError = activeDraft.docError ?? null;
  const uploadStage = activeDraft.uploadStage ?? 'idle';

  const app = appQuery.data ?? null;
  const currentStatus = app?.status ?? 'not_started';
  const isLocked = currentStatus === 'submitted' || currentStatus === 'approved';
  const edits: Partial<typeof draftState> = isLocked ? {} : activeDraft;
  const legalName = edits.legalName ?? app?.legal_name ?? '';
  const businessName = edits.businessName ?? app?.business_name ?? '';
  const contactPhone = edits.contactPhone ?? app?.contact_phone ?? '';
  const propertyAddress = edits.propertyAddress ?? app?.property_address ?? '';
  const locality = edits.locality ?? { id: app?.city_location_id ?? '', text: null };
  const notes = edits.notes ?? app?.notes ?? '';

  const statusMeta = STATUS_META[currentStatus];
  const isUploading =
    uploadStage === 'preparing' || uploadStage === 'uploading' || uploadStage === 'confirming';
  const isBusy = isUploading || saving !== null;

  const activeLocations = (locations.data ?? []).filter(
    (l) => l.type === 'city' || l.type === 'neighbourhood',
  );
  const detection = useLocalityDetection({
    locations: activeLocations,
    locality,
    address: propertyAddress,
    getBearer,
    onLocality: (choice) => patchDraft({ locality: choice }),
    onAddress: (address) => patchDraft({ propertyAddress: address }),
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
  const nameReady = legalName.trim().length >= 2;
  const addressReady = propertyAddress.trim().length >= 5;
  // Every count and check mark on the screen comes from these items.
  const contactItems = [
    { label: 'Legal full name', ready: nameReady },
    { label: 'Contact phone', ready: phoneError === null },
    { label: 'Property address', ready: addressReady },
  ];
  const contactLeft = contactItems.filter((item) => !item.ready).length;
  const selectedLocality = activeLocations.find((location) => location.id === locality.id);

  useEffect(() => {
    if (formError || docError) {
      const handle = findNodeHandle(errorSummary.current);
      if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
      AccessibilityInfo.announceForAccessibility((formError || docError)!);
    } else if (uploadStage !== 'idle' || formSuccess) {
      AccessibilityInfo.announceForAccessibility(formSuccess || UPLOAD_LABELS[uploadStage]);
    }
  }, [docError, formError, formSuccess, uploadStage]);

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
    if (!nameReady) return 'Enter your full legal name (at least 2 characters).';
    if (phoneError) return phoneError;
    if (!addressReady) return 'Enter the property address (at least 5 characters).';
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

  async function handleSave(action: 'draft' | 'submit') {
    if (isBusy || isLocked) return;
    // A late position must not change a form that is being saved.
    detection.cancel();
    setPhoneChecked('saved');
    patchDraft({ formError: null, formSuccess: null, docError: null });

    const err = validateForm(action);
    if (err) {
      patchDraft({ formError: err });
      return;
    }

    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setSaving(action);
    try {
      const bearer = await requireBearer(controller.signal);
      const result = await upsertOwnHostApplication(
        buildPayload(action),
        bearer,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      await queryClient.cancelQueries({ queryKey, exact: true });
      if (controller.signal.aborted) return;
      queryClient.setQueryData(queryKey, result);
      void queryClient.invalidateQueries({ queryKey: ['own-profile'] });
      patchDraft({
        formSuccess:
          action === 'submit'
            ? 'Host application submitted for review.'
            : 'Host application draft saved.',
      });
    } catch (error) {
      if (
        !controller.signal.aborted &&
        error instanceof ApiError &&
        error.code === 'APPLICATION_LOCKED'
      )
        await queryClient.invalidateQueries({ queryKey, exact: true });
      if (!controller.signal.aborted)
        patchDraft({
          formError: error instanceof ApiError ? error.message : 'Unable to save host application.',
        });
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setSaving(null);
    }
  }

  async function handlePickAndUpload() {
    if (isBusy || isLocked || operation.current) return;
    const controller = new AbortController();
    const signal = controller.signal;
    operation.current = controller;
    patchDraft({ docError: null, formError: null, formSuccess: null, uploadStage: 'preparing' });
    let temporaryCopy: string | null = null;
    let uploaded = false;
    try {
      const picked = await pickVerificationDocument();
      if (picked.status === 'selected' && picked.file.isCacheCopy) temporaryCopy = picked.file.uri;
      if (signal.aborted) return;
      if (picked.status === 'cancelled') {
        patchDraft({ uploadStage: 'cancelled' });
        return;
      }
      if (picked.status === 'error') {
        patchDraft({ uploadStage: 'failed', docError: picked.message });
        return;
      }
      const selected = picked.file;
      const bearer = await requireBearer(signal);
      if (!app) {
        const err = validateForm('draft');
        if (err) {
          patchDraft({
            uploadStage: 'failed',
            docError: `Save your basic details first: ${err}`,
          });
          return;
        }
        const draft = await upsertOwnHostApplication(buildPayload('draft'), bearer, signal);
        if (signal.aborted) return;
        queryClient.setQueryData(queryKey, draft);
      }
      const bytes = await readDocumentBytes(selected.uri);
      cleanupTemporaryDocumentCopy(temporaryCopy);
      temporaryCopy = null;
      const presign = await presignOwnerDocument(
        { doc_type: docType, content_type: selected.mimeType, size: bytes.byteLength },
        await requireBearer(signal),
        signal,
      );
      // The authorization may have changed while the presign response was in flight.
      await requireBearer(signal);
      patchDraft({ uploadStage: 'uploading' });
      await uploadDocumentDirectToR2(presign.upload_url, bytes, selected.mimeType, { signal });
      uploaded = true;
      if (signal.aborted) return;
      patchDraft({ uploadStage: 'confirming' });
      const payload = {
        storage_key: presign.storage_key,
        doc_type: docType,
        upload_token: presign.upload_token,
      };
      for (let attempt = 0; attempt < 2; attempt++) {
        const confirmBearer = await requireBearer(signal);
        try {
          await confirmOwnerDocument(payload, confirmBearer, signal);
          break;
        } catch (error) {
          if (error instanceof ApiError && error.code === 'DUPLICATE_DOCUMENT') break;
          if (
            attempt === 0 &&
            error instanceof ApiError &&
            ['TIMEOUT', 'NETWORK_ERROR', 'INVALID_RESPONSE'].includes(error.code)
          )
            continue;
          throw error;
        }
      }
      if (signal.aborted) return;
      await queryClient.invalidateQueries({ queryKey, exact: true });
      if (!signal.aborted) patchDraft({ uploadStage: 'completed' });
    } catch (error) {
      if (!signal.aborted) {
        patchDraft({
          uploadStage: 'failed',
          docError:
            error instanceof ApiError
              ? error.status === 503
                ? 'Document uploads are temporarily unavailable (503). Your form entries are still here, and any previously saved details are safe. Please try again later.'
                : error.message
              : 'Unable to complete document upload. Please try again.',
        });
        if (uploaded || (error instanceof ApiError && error.code === 'APPLICATION_LOCKED'))
          void queryClient.invalidateQueries({ queryKey, exact: true });
      }
    } finally {
      cleanupTemporaryDocumentCopy(temporaryCopy);
      operation.current = null;
    }
  }

  if (appQuery.isLoading) {
    return (
      <HostCard>
        <View style={styles.centerRow} accessibilityLiveRegion="polite">
          <ActivityIndicator accessibilityLabel="Loading host application" color={host.violet} />
          <Text style={[shared.muted, styles.grow]}>Loading your host application…</Text>
        </View>
        {children}
      </HostCard>
    );
  }

  if (appQuery.isError) {
    return (
      <HostCard>
        <Text accessibilityRole="header" style={shared.title}>
          Unable to load host application
        </Text>
        <Notice tone="error">
          {appQuery.error instanceof Error
            ? appQuery.error.message
            : 'Check your connection and try again.'}
        </Notice>
        <HostButton label="Retry" onPress={() => void appQuery.refetch()} />
        {children}
      </HostCard>
    );
  }

  const editable = !isLocked && !isBusy;
  const returned = currentStatus === 'needs_info' || currentStatus === 'rejected';
  const goToDocuments = () => {
    onScrollTo?.(offsets.current.form + offsets.current.documents);
    const heading = findNodeHandle(documentsHeading.current);
    if (heading) AccessibilityInfo.setAccessibilityFocus(heading);
  };

  return (
    <View
      style={styles.container}
      onLayout={(event) => {
        offsets.current.form = event.nativeEvent.layout.y;
      }}
    >
      <View style={styles.status}>
        <Pill tone={statusMeta.tone} dot>
          {statusMeta.label}
        </Pill>
        <Text style={shared.muted}>{statusMeta.hint}</Text>
      </View>
      <StatusBanner status={currentStatus} feedback={app?.review_notes ?? null} />

      <StepCard
        number="01"
        title="Host & property details"
        description="Tell us who you are and where the property is. Fields marked * are required."
        complete={contactLeft === 0}
        progress={contactLeft === 0 ? 'Complete' : `${contactLeft} required left`}
      >
        <HostField
          label="Legal full name"
          required
          value={legalName}
          editable={editable}
          onChangeText={(v) => patchDraft({ legalName: v })}
          placeholder="e.g. Karma Bhutia"
          autoCapitalize="words"
          maxLength={120}
        />
        <HostField
          label="PG / Hostel name (optional)"
          value={businessName}
          editable={editable}
          onChangeText={(v) => patchDraft({ businessName: v })}
          placeholder="e.g. Sikkim Student Stay"
          maxLength={160}
        />
        <HostField
          label="Contact phone"
          required
          value={contactPhone}
          editable={editable}
          onChangeText={(v) => patchDraft({ contactPhone: cleanPhoneInput(v) })}
          onBlur={() => setPhoneChecked((now) => (now === 'saved' ? now : 'left'))}
          error={shownPhoneError}
          placeholder="+91 98765 43210"
          keyboardType="phone-pad"
          textContentType="telephoneNumber"
          autoComplete="tel"
          style={tabular}
        />
        <LocalityField
          locations={activeLocations}
          listState={locations.data ? 'ready' : locations.error ? 'failed' : 'loading'}
          onRetry={() => void locations.refetch()}
          value={locality}
          locked={isLocked}
          busy={isBusy}
          detection={detection}
        />
        <HostField
          label="Property address"
          required
          value={propertyAddress}
          editable={editable}
          onChangeText={(v) => {
            // A late answer must not replace what is being typed.
            detection.cancel();
            patchDraft({ propertyAddress: v });
          }}
          accessory={
            detection.addressFilled && !isLocked ? <Pill tone="draft">Auto-filled</Pill> : null
          }
          highlighted={detection.addressFilled}
          counter={ADDRESS_MAX_LENGTH}
          placeholder="Street / landmark near campus (never enter full ID numbers)"
          multiline
        />
        <LocationCard detection={detection} locked={isLocked} busy={isBusy} />
        <HostField
          label="Additional notes (optional)"
          value={notes}
          editable={editable}
          onChangeText={(v) => patchDraft({ notes: v })}
          counter={1000}
          placeholder="Brief summary of rooms or ownership proof"
          multiline
        />
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Next: Verification documents"
          onPress={goToDocuments}
          style={styles.next}
        >
          <Text style={styles.nextText}>Next: Verification documents</Text>
          <ArrowDown size={16} color={host.violetText} accessible={false} />
        </Pressable>
      </StepCard>

      <DocumentsCard
        onLayout={(event) => {
          offsets.current.documents = event.nativeEvent.layout.y;
        }}
        headingRef={documentsHeading}
        documents={documents}
        docType={docType}
        onDocTypeChange={setDocType}
        onUpload={() => void handlePickAndUpload()}
        uploadLabel={isUploading ? UPLOAD_LABELS[uploadStage] : null}
        disabled={isBusy}
        locked={isLocked}
      >
        {uploadStage === 'completed' ? <Success>{UPLOAD_LABELS.completed}</Success> : null}
        {uploadStage === 'cancelled' ? (
          <Text style={shared.muted}>{UPLOAD_LABELS.cancelled}</Text>
        ) : null}
        {docError ? (
          <Notice tone="error" ref={errorSummary} accessibilityRole="alert">
            {docError}
          </Notice>
        ) : null}
      </DocumentsCard>

      <ReadinessCard
        status={currentStatus}
        items={[...contactItems, { label: 'At least one document', ready: hasUsableDocument }]}
        locality={
          selectedLocality
            ? { name: selectedLocality.name, fromDevice: detection.localityFilled }
            : null
        }
      >
        {formError ? (
          <Notice tone="error" ref={errorSummary} accessibilityRole="alert">
            {formError}
          </Notice>
        ) : null}
        {formSuccess ? <Success>{formSuccess}</Success> : null}
        {currentStatus === 'approved' ? null : (
          <HostButton
            label={returned ? 'Resubmit application' : 'Submit application'}
            variant="primary"
            disabled={!editable}
            loading={saving === 'submit'}
            onPress={() => void handleSave('submit')}
          />
        )}
        {isLocked ? null : (
          <HostButton
            label="Save draft"
            disabled={isBusy}
            loading={saving === 'draft'}
            onPress={() => void handleSave('draft')}
          />
        )}
        {children}
      </ReadinessCard>
    </View>
  );
}

function Success({ children }: { children: string }) {
  return (
    <View style={styles.success} accessibilityLiveRegion="polite">
      <CheckCircle2 size={16} color={tones.success.accent} accessible={false} />
      <Text style={styles.successText}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 16 },
  grow: { flex: 1 },
  centerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  status: { gap: 6 },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
  },
  bannerBody: { flex: 1, gap: 4 },
  bannerStrong: { fontFamily: t.fonts.bold, fontSize: 14, lineHeight: 20 },
  bannerText: { fontFamily: t.fonts.body, fontSize: 14, lineHeight: 20 },
  next: {
    alignSelf: 'flex-start',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  nextText: {
    fontFamily: t.fonts.bold,
    fontSize: 14,
    lineHeight: 20,
    color: host.violetText,
    flexShrink: 1,
  },
  success: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  successText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: tones.success.text,
  },
});
