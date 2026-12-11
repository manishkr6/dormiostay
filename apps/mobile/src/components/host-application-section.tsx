import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
import { AlertCircle, CheckCircle2, FileText, ShieldCheck, Upload } from 'lucide-react-native';
import { ApiError } from '../lib/api-client';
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
import { Badge, Body, Button, Card, Heading, Input } from './ui';

type UploadStage =
  'idle' | 'preparing' | 'uploading' | 'confirming' | 'completed' | 'failed' | 'cancelled';

const STATUS_META: Record<
  HostApplicationStatus | 'not_started',
  {
    label: string;
    tone: 'info' | 'warning' | 'success' | 'error';
    hint: string;
  }
> = {
  not_started: {
    label: 'Not started',
    tone: 'info',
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

const DOC_TYPES: { key: DocumentType; label: string }[] = [
  { key: 'property_proof', label: 'Property proof' },
  { key: 'government_id', label: 'Government ID (masked)' },
  { key: 'business_license', label: 'Trade license' },
  { key: 'other', label: 'Other' },
];

const STEPS: { key: HostApplicationStatus; label: string }[] = [
  { key: 'draft', label: 'Draft' },
  { key: 'submitted', label: 'Submitted' },
  { key: 'needs_info', label: 'Needs info' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
];

const UPLOAD_LABELS: Record<UploadStage, string> = {
  idle: '',
  preparing: 'Preparing secure upload…',
  uploading: 'Uploading encrypted document…',
  confirming: 'Verifying uploaded document…',
  completed: 'Verification document uploaded securely.',
  failed: 'Document upload failed.',
  cancelled: 'Document selection cancelled.',
};

export function HostApplicationSection() {
  const { user, sessionGeneration } = useAuth();
  if (!user || user.role !== 'owner' || !user.email_verified) return null;
  return (
    <OwnerForm
      key={user.id + ':' + sessionGeneration}
      userId={user.id}
      sessionGeneration={sessionGeneration}
    />
  );
}

function OwnerForm({ userId, sessionGeneration }: { userId: string; sessionGeneration: number }) {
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
  const [saving, setSaving] = useState(false);
  const errorSummary = useRef<View>(null);
  const currentSessionKey = `${userId ?? ''}:${sessionGeneration}`;
  const [draftState, setDraftState] = useState<{
    sessionKey: string;
    legalName?: string;
    businessName?: string;
    contactPhone?: string;
    propertyAddress?: string;
    cityLocationId?: string;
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
  const cityLocationId = edits.cityLocationId ?? app?.city_location_id ?? '';
  const notes = edits.notes ?? app?.notes ?? '';

  const statusMeta = STATUS_META[currentStatus];
  const isUploading =
    uploadStage === 'preparing' || uploadStage === 'uploading' || uploadStage === 'confirming';
  const isBusy = isUploading || saving;

  const activeLocations = (locations.data ?? []).filter(
    (l) => l.type === 'city' || l.type === 'neighbourhood',
  );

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
      city_location_id: cityLocationId || null,
      notes: notes.trim() || null,
    };
  }

  function validateForm(action: 'draft' | 'submit'): string | null {
    if (legalName.trim().length < 2) {
      return 'Enter your full legal name (at least 2 characters).';
    }
    if (contactPhone.trim().length < 7) {
      return 'Enter a valid contact phone number.';
    }
    if (propertyAddress.trim().length < 5) {
      return 'Enter the property address (at least 5 characters).';
    }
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

  async function handleSave(action: 'draft' | 'submit') {
    if (isBusy || isLocked) return;
    patchDraft({ formError: null, formSuccess: null, docError: null });

    const err = validateForm(action);
    if (err) {
      patchDraft({ formError: err });
      return;
    }

    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setSaving(true);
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
      if (!controller.signal.aborted) setSaving(false);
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
          patchDraft({ uploadStage: 'failed', docError: err });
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
              ? error.message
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
      <Card>
        <View style={styles.centerRow} accessibilityLiveRegion="polite">
          <ActivityIndicator
            accessibilityLabel="Loading host application"
            color={t.colors.violet}
          />
          <Body muted>Loading your host application…</Body>
        </View>
      </Card>
    );
  }

  if (appQuery.isError) {
    return (
      <Card>
        <Heading>Unable to load host application</Heading>
        <Body muted>
          {appQuery.error instanceof Error
            ? appQuery.error.message
            : 'Check your connection and try again.'}
        </Body>
        <Button label="Retry" variant="secondary" onPress={() => void appQuery.refetch()} />
      </Card>
    );
  }

  return (
    <View style={styles.container}>
      <Card>
        <View style={styles.headerRow}>
          <Heading>Host Verification Status</Heading>
          <Badge label={statusMeta.label} tone={statusMeta.tone} />
        </View>
        <Body muted>{statusMeta.hint}</Body>

        <View
          style={styles.stepsGrid}
          accessibilityRole="list"
          accessibilityLabel="Application status tracker"
        >
          {STEPS.map((step) => {
            const active = currentStatus === step.key;
            return (
              <View
                key={step.key}
                accessibilityRole="text"
                accessibilityState={{ selected: active }}
                style={[styles.stepPill, active && styles.stepPillActive]}
              >
                <Text style={[styles.stepText, active && styles.stepTextActive]}>{step.label}</Text>
              </View>
            );
          })}
        </View>

        {app?.review_notes ? (
          <View
            style={styles.feedbackBox}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            <AlertCircle size={18} color={t.colors.warningText} accessible={false} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.feedbackTitle}>Reviewer feedback</Text>
              <Text style={styles.feedbackBody}>{app.review_notes}</Text>
            </View>
          </View>
        ) : null}
      </Card>

      <Card>
        <View style={styles.privacyBox}>
          <ShieldCheck size={18} color={t.colors.violet} accessible={false} />
          <Text style={styles.privacyText}>
            We collect only the minimum details needed to verify property ownership. Do not enter
            full 12-digit Aadhaar numbers. Documents are stored privately without permanent public
            links.
          </Text>
        </View>

        <Input
          label="Legal full name"
          value={legalName}
          editable={!isLocked && !isBusy}
          onChangeText={(v) => patchDraft({ legalName: v })}
          placeholder="e.g. Karma Bhutia"
          autoCapitalize="words"
        />
        <Input
          label="PG / Hostel name (optional)"
          value={businessName}
          editable={!isLocked && !isBusy}
          onChangeText={(v) => patchDraft({ businessName: v })}
          placeholder="e.g. Sikkim Student Stay"
        />
        <Input
          label="Contact phone"
          value={contactPhone}
          editable={!isLocked && !isBusy}
          onChangeText={(v) => patchDraft({ contactPhone: v })}
          placeholder="+91 98765 43210"
          keyboardType="phone-pad"
        />

        <View style={styles.sectionBlock}>
          <Text style={styles.label}>Locality / City (optional)</Text>
          <View style={styles.chipsWrap}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="No locality selected"
              accessibilityState={{ selected: cityLocationId === '', disabled: isLocked || isBusy }}
              disabled={isLocked || isBusy}
              onPress={() => patchDraft({ cityLocationId: '' })}
              style={[styles.chip, cityLocationId === '' && styles.chipActive]}
            >
              <Text style={[styles.chipText, cityLocationId === '' && styles.chipTextActive]}>
                Unspecified
              </Text>
            </Pressable>
            {activeLocations.map((loc) => {
              const selected = cityLocationId === loc.id;
              return (
                <Pressable
                  key={loc.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Select locality ${loc.name}`}
                  accessibilityState={{ selected, disabled: isLocked || isBusy }}
                  disabled={isLocked || isBusy}
                  onPress={() => patchDraft({ cityLocationId: loc.id })}
                  style={[styles.chip, selected && styles.chipActive]}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                    {loc.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <Input
          label="Property address"
          value={propertyAddress}
          editable={!isLocked && !isBusy}
          onChangeText={(v) => patchDraft({ propertyAddress: v })}
          placeholder="Street / landmark near campus (never enter Aadhaar)"
          multiline
        />
        <Input
          label="Additional notes (optional)"
          value={notes}
          editable={!isLocked && !isBusy}
          onChangeText={(v) => patchDraft({ notes: v })}
          placeholder="Brief summary of rooms or ownership proof"
          multiline
        />

        {formError ? (
          <View
            ref={errorSummary}
            accessible
            style={styles.statusRow}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            <AlertCircle size={16} color={t.colors.errorText} accessible={false} />
            <Text style={styles.errorText}>{formError}</Text>
          </View>
        ) : null}

        {formSuccess ? (
          <View style={styles.statusRow} accessibilityLiveRegion="polite">
            <CheckCircle2 size={16} color={t.colors.successText} accessible={false} />
            <Text style={styles.successText}>{formSuccess}</Text>
          </View>
        ) : null}

        {!isLocked ? (
          <View style={styles.actionsRow}>
            <Button
              label={saving ? 'Saving…' : 'Save draft'}
              variant="secondary"
              disabled={isBusy}
              loading={saving}
              onPress={() => void handleSave('draft')}
            />
            <Button
              label={
                currentStatus === 'needs_info' || currentStatus === 'rejected'
                  ? 'Resubmit application'
                  : 'Submit application'
              }
              variant="primary"
              disabled={isBusy}
              loading={saving}
              onPress={() => void handleSave('submit')}
            />
          </View>
        ) : null}
      </Card>

      <Card>
        <Heading>Private Verification Documents</Heading>
        <Body muted>
          Allowed formats: PDF, JPG, or PNG up to 5 MB. Files upload directly to private storage
          with a 5-minute single-use signed link.
        </Body>

        {!isLocked ? (
          <View style={styles.sectionBlock}>
            <Text style={styles.label}>Document type</Text>
            <View style={styles.chipsWrap}>
              {DOC_TYPES.map((item) => {
                const selected = docType === item.key;
                return (
                  <Pressable
                    key={item.key}
                    accessibilityRole="button"
                    accessibilityLabel={`Document type ${item.label}`}
                    accessibilityState={{ selected, disabled: isBusy }}
                    disabled={isBusy}
                    onPress={() => setDocType(item.key)}
                    style={[styles.chip, selected && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={{ marginTop: 8 }}>
              <Button
                label={isUploading ? UPLOAD_LABELS[uploadStage] : 'Choose & upload file'}
                variant="secondary"
                disabled={isBusy}
                loading={isUploading}
                icon={<Upload size={18} color={t.colors.indigo} accessible={false} />}
                onPress={() => void handlePickAndUpload()}
              />
            </View>
          </View>
        ) : null}

        {uploadStage !== 'idle' && !isUploading && !docError ? (
          <View style={styles.statusRow} accessibilityLiveRegion="polite">
            <CheckCircle2 size={16} color={t.colors.successText} accessible={false} />
            <Text style={styles.successText}>{UPLOAD_LABELS[uploadStage]}</Text>
          </View>
        ) : null}

        {docError ? (
          <View
            ref={errorSummary}
            accessible
            style={styles.statusRow}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            <AlertCircle size={16} color={t.colors.errorText} accessible={false} />
            <Text style={styles.errorText}>{docError}</Text>
          </View>
        ) : null}

        <View
          style={styles.docsList}
          accessibilityLabel="Uploaded verification documents"
          accessibilityRole="list"
        >
          {(app?.documents ?? []).length === 0 ? (
            <Body muted>No verification documents uploaded yet.</Body>
          ) : (
            (app?.documents ?? []).map((doc) => (
              <View key={doc.id} style={styles.docRow} accessibilityRole="text">
                <View style={styles.docMeta}>
                  <FileText size={16} color={t.colors.violet} accessible={false} />
                  <Text style={styles.docTitle}>
                    {doc.doc_type} ({doc.content_type},{' '}
                    {Math.max(1, Math.round(doc.size_bytes / 1024))} KB)
                  </Text>
                </View>
                <Badge label={doc.status} tone="success" />
              </View>
            ))
          )}
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 16 },
  centerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stepsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  stepPill: {
    borderWidth: 1,
    borderColor: t.colors.border,
    backgroundColor: t.colors.surface,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  stepPillActive: {
    borderColor: t.colors.violet,
    backgroundColor: t.colors.lavender,
  },
  stepText: { fontFamily: t.fonts.medium, fontSize: 12, color: t.colors.slate },
  stepTextActive: { color: t.colors.violet },
  feedbackBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: t.colors.warningBg,
    borderWidth: 1,
    borderColor: t.colors.warningText,
  },
  feedbackTitle: { fontFamily: t.fonts.bold, fontSize: 13, color: t.colors.warningText },
  feedbackBody: { fontFamily: t.fonts.body, fontSize: 13, color: t.colors.charcoal },
  privacyBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: t.colors.surfaceMuted,
    borderWidth: 1,
    borderColor: t.colors.border,
  },
  privacyText: { flex: 1, fontFamily: t.fonts.body, fontSize: 12, color: t.colors.slate },
  sectionBlock: { gap: 8 },
  label: { fontFamily: t.fonts.medium, fontSize: 13, color: t.colors.charcoal },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 48,
    minWidth: 48,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: t.colors.borderStrong,
    backgroundColor: t.colors.surface,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipActive: { borderColor: t.colors.violet, backgroundColor: t.colors.lavender },
  chipText: { fontFamily: t.fonts.medium, fontSize: 13, color: t.colors.charcoal },
  chipTextActive: { color: t.colors.violet },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  errorText: { flex: 1, fontFamily: t.fonts.medium, fontSize: 13, color: t.colors.errorText },
  successText: { flex: 1, fontFamily: t.fonts.medium, fontSize: 13, color: t.colors.successText },
  actionsRow: { gap: 10, marginTop: 4 },
  docsList: { gap: 8, marginTop: 4 },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: t.colors.border,
  },
  docMeta: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  docTitle: { flex: 1, fontFamily: t.fonts.medium, fontSize: 13, color: t.colors.charcoal },
});
