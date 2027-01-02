import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  ActivityIndicator,
  Keyboard,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock,
  FileCheck2,
  FileText,
} from 'lucide-react-native';
import { ADDRESS_MAX_LENGTH, useLocalityDetection } from '../hooks/use-locality-detection';
import { ConnectionBadges } from './screen';
import { useRevealFocusedField } from '../hooks/use-reveal-focused-field';
import { ApiError } from '../lib/api-client';
import {
  contactPhoneError,
  showsIndianCode,
  withIndianCode,
  withoutIndianCode,
} from '../lib/contact-phone';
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
import {
  hasEntries,
  keepHostApplicationEntries,
  keptHostApplicationEntries,
  type HostApplicationEntries,
} from '../lib/host-application-draft';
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
  HostPressable,
  Notice,
  Pill,
  styles as shared,
} from './owner/host-application/parts';
import { ProgressStepper, type ApplicationStep } from './owner/host-application/ProgressStepper';
import { ReadinessCard } from './owner/host-application/ReadinessCard';
import { host, tabular, tones, type HostTone } from './owner/host-application/theme';

type UploadStage =
  'idle' | 'preparing' | 'uploading' | 'confirming' | 'completed' | 'failed' | 'cancelled';

const STATUS_META: Record<
  HostApplicationStatus | 'not_started',
  { label: string; badge: string; tone: HostTone; hint: string }
> = {
  not_started: {
    label: 'Not started',
    badge: 'In Progress',
    tone: 'neutral',
    hint: 'Save a draft at any time and come back to it later.',
  },
  draft: {
    label: 'Draft',
    badge: 'In Progress',
    tone: 'draft',
    hint: 'Your saved draft is private until you submit it.',
  },
  submitted: {
    label: 'Submitted for review',
    badge: 'Submitted',
    tone: 'submitted',
    hint: 'Your details are read-only while our team reviews them.',
  },
  needs_info: {
    label: 'More information requested',
    badge: 'Action Needed',
    tone: 'warning',
    hint: 'Update your details or upload a replacement document, then resubmit.',
  },
  approved: {
    label: 'Approved',
    badge: 'Approved',
    tone: 'success',
    hint: 'Your host verification is complete. You can submit property listings for review.',
  },
  rejected: {
    label: 'Rejected',
    badge: 'Rejected',
    tone: 'error',
    hint: 'Correct your details or documents, then resubmit.',
  },
};

/** Above this text size, a bar that stays on the screen would leave no room for the form. */
const PAGE_ACTIONS_FONT_SCALE = 1.5;

const NO_ENTRIES: HostApplicationEntries = {
  legalName: undefined,
  businessName: undefined,
  contactPhone: undefined,
  propertyAddress: undefined,
  locality: undefined,
  notes: undefined,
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
  const stepHeading = useRef<Text>(null);
  const focusedStep = useRef<ApplicationStep>(1);
  const errorSummary = useRef<View>(null);
  const currentSessionKey = `${userId ?? ''}:${sessionGeneration}`;
  const [draftState, setDraftState] = useState<
    HostApplicationEntries & {
      sessionKey: string;
      formError?: string | null;
      formSuccess?: string | null;
      docError?: string | null;
      uploadStage?: UploadStage;
    }
  >(() => ({ sessionKey: currentSessionKey, ...keptHostApplicationEntries(userId) }));

  const activeDraft =
    draftState.sessionKey === currentSessionKey ? draftState : { sessionKey: currentSessionKey };

  const patchDraft = (updates: Partial<Omit<typeof draftState, 'sessionKey'>>) => {
    setDraftState((prev) => ({
      ...(prev.sessionKey === currentSessionKey ? prev : { sessionKey: currentSessionKey }),
      // "Saved" is no longer true once anything else changes.
      formSuccess: null,
      ...updates,
    }));
  };

  // Before paint, so that nothing typed is written after a sign-out has erased it.
  useLayoutEffect(() => {
    const { legalName, businessName, contactPhone, propertyAddress, locality, notes } = draftState;
    keepHostApplicationEntries(userId, {
      legalName,
      businessName,
      contactPhone,
      propertyAddress,
      locality,
      notes,
    });
  }, [draftState, userId]);

  const [docType, setDocType] = useState<DocumentType>('property_proof');
  const largeText = useWindowDimensions().fontScale > PAGE_ACTIONS_FONT_SCALE;
  const [activeStep, setActiveStep] = useState<ApplicationStep>(1);
  const scrollView = useRef<ScrollView>(null);
  const { scrollProps, contentProps } = useRevealFocusedField(scrollView);
  const formError = activeDraft.formError ?? null;
  const formSuccess = activeDraft.formSuccess ?? null;
  const docError = activeDraft.docError ?? null;
  const uploadStage = activeDraft.uploadStage ?? 'idle';

  const app = appQuery.data ?? null;
  const currentStatus = app?.status ?? 'not_started';
  const isLocked = currentStatus === 'submitted' || currentStatus === 'approved';
  // Submitted, even if the answer to that request was lost: old entries must not come back later.
  if (isLocked && hasEntries(draftState)) setDraftState((prev) => ({ ...prev, ...NO_ENTRIES }));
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
    getBearer: requireBearer,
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
    }
  }, [docError, formError]);
  useEffect(() => {
    if (formSuccess) AccessibilityInfo.announceForAccessibility(formSuccess);
  }, [formSuccess]);
  useEffect(() => {
    if (uploadStage !== 'idle' && uploadStage !== 'failed')
      AccessibilityInfo.announceForAccessibility(UPLOAD_LABELS[uploadStage]);
  }, [uploadStage]);
  // After the render, because the heading of a step exists only while that step is shown.
  useEffect(() => {
    if (focusedStep.current === activeStep) return;
    focusedStep.current = activeStep;
    const heading = findNodeHandle(stepHeading.current);
    if (heading) AccessibilityInfo.setAccessibilityFocus(heading);
  }, [activeStep]);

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
    // The answer appears in the page, which would otherwise scroll back to the focused field.
    if (largeText) Keyboard.dismiss();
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
        // The server now has these entries, and its copy is shown from here on.
        ...NO_ENTRIES,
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
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <ConnectionBadges />
        <HostCard>
          <View style={styles.centerRow} accessibilityLiveRegion="polite">
            <ActivityIndicator accessibilityLabel="Loading host application" color={host.violet} />
            <Text style={[shared.muted, styles.grow]}>Loading your host application…</Text>
          </View>
          {children}
        </HostCard>
      </ScrollView>
    );
  }

  if (appQuery.isError) {
    return (
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <ConnectionBadges />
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
      </ScrollView>
    );
  }

  const editable = !isLocked && !isBusy;
  const returned = currentStatus === 'needs_info' || currentStatus === 'rejected';
  const currentStep: ApplicationStep = isLocked ? 3 : activeStep;
  const completedSteps: ApplicationStep[] = [
    ...(contactLeft === 0 ? ([1] as const) : []),
    ...(hasUsableDocument ? ([2] as const) : []),
    ...(isLocked ? ([3] as const) : []),
  ];

  // Submitting is the last thing the application needs, so a ready draft is not yet at 100%.
  const needed = [...contactItems.map((item) => item.ready), hasUsableDocument, isLocked];
  const percent = isLocked
    ? 100
    : Math.round((needed.filter(Boolean).length / needed.length) * 100);

  const goToStep = (step: ApplicationStep) => {
    // A late position must not fill in fields that the host can no longer see.
    detection.cancel();
    setActiveStep(step);
    scrollView.current?.scrollTo({ y: 0, animated: true });
    onScrollTo?.(0);
  };

  const indianPhone = showsIndianCode(contactPhone);

  // In the footer while it is there, and in the page once the application is locked.
  const messages = (
    <>
      {formError ? (
        <Notice tone="error" ref={errorSummary} accessibilityRole="alert">
          {formError}
        </Notice>
      ) : null}
      {formSuccess ? <Success>{formSuccess}</Success> : null}
    </>
  );

  const headerCard = (
    <View style={styles.headerCard}>
      <View style={styles.headerIconBox}>
        <FileCheck2 size={22} color={host.violet} accessible={false} />
      </View>
      <View style={styles.headerTextCol}>
        <View style={styles.headerTitleRow}>
          <Text accessibilityRole="header" style={styles.headerTitle}>
            Host Verification Application
          </Text>
          <View style={styles.statusBadge}>
            <Text style={styles.statusBadgeText}>{statusMeta.badge}</Text>
          </View>
        </View>
        <Text style={styles.headerSubtitle}>
          Complete your verification to list properties and start hosting guests on DormioStay.
        </Text>
      </View>
    </View>
  );

  const actions = isLocked ? null : (
    <View testID="host-actions" style={largeText ? styles.pageActions : styles.stickyFooter}>
      {messages}
      {currentStep !== 2 && isUploading ? (
        <Text style={shared.muted}>{UPLOAD_LABELS[uploadStage]}</Text>
      ) : null}
      {currentStep !== 2 && docError ? (
        <Notice tone="error" ref={errorSummary} accessibilityRole="alert">
          {docError}
        </Notice>
      ) : null}
      <View style={largeText ? styles.pageButtons : styles.footerButtons}>
        <HostButton
          label="Save Draft"
          variant="quiet"
          disabled={isBusy}
          loading={saving === 'draft'}
          onPress={() => void handleSave('draft')}
          {...(largeText ? {} : { style: styles.saveDraftBtn })}
        />
        {currentStep < 3 ? (
          <HostButton
            label="Continue"
            variant="primary"
            disabled={isBusy}
            icon={<ArrowRight size={18} color="#FFFFFF" accessible={false} />}
            iconPosition="right"
            onPress={() => goToStep(currentStep === 1 ? 2 : 3)}
            {...(largeText ? {} : { style: styles.continueBtn })}
          />
        ) : (
          <HostButton
            label={returned ? 'Resubmit application' : 'Submit application'}
            variant="primary"
            disabled={!editable}
            loading={saving === 'submit'}
            onPress={() => void handleSave('submit')}
            {...(largeText ? {} : { style: styles.continueBtn })}
          />
        )}
      </View>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Need help? Contact dormiostay@gmail.com"
        onPress={() => void Linking.openURL('mailto:dormiostay@gmail.com')}
        style={styles.helpLink}
      >
        <Text style={styles.helpText}>
          Need help? Contact <Text style={styles.helpEmail}>dormiostay@gmail.com</Text>
        </Text>
      </Pressable>
    </View>
  );

  return (
    <View style={styles.root}>
      <ScrollView
        ref={scrollView}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        {...scrollProps}
      >
        <View {...contentProps} style={styles.scrollContent}>
          <ConnectionBadges />
          {headerCard}

          <ProgressStepper
            activeStep={currentStep}
            completedSteps={completedSteps}
            percent={percent}
            onSelectStep={goToStep}
            locked={isLocked}
          />

          <StatusBanner status={currentStatus} feedback={app?.review_notes ?? null} />
          {isLocked ? messages : null}

          {(currentStep === 1 || isLocked) && (
            <HostCard style={styles.step1Card}>
              <View style={styles.sectionHeader}>
                <Text ref={stepHeading} accessibilityRole="header" style={styles.sectionTitle}>
                  01. Host & Property Details
                </Text>
                <Pill tone={contactLeft === 0 ? 'success' : 'neutral'}>
                  {contactLeft === 0 ? 'Complete' : `${contactLeft} required left`}
                </Pill>
              </View>

              <HostField
                label="Legal Full Name"
                accessibilityLabel="Legal full name"
                required
                value={legalName}
                editable={editable}
                onChangeText={(v) => patchDraft({ legalName: v })}
                placeholder="e.g. Karma Bhutia"
                autoCapitalize="words"
                maxLength={120}
              />
              <HostField
                label="PG / Hostel Name (Optional)"
                accessibilityLabel="PG / Hostel name (optional)"
                value={businessName}
                editable={editable}
                onChangeText={(v) => patchDraft({ businessName: v })}
                placeholder="e.g. Sikkim Student Stay"
                maxLength={160}
              />
              <HostField
                label="Contact Phone Number"
                accessibilityLabel="Contact phone"
                required
                value={withoutIndianCode(contactPhone)}
                editable={editable}
                onChangeText={(v) => patchDraft({ contactPhone: withIndianCode(v) })}
                onBlur={() => setPhoneChecked((now) => (now === 'saved' ? now : 'left'))}
                error={shownPhoneError}
                placeholder="98765 43210"
                keyboardType="phone-pad"
                textContentType="telephoneNumber"
                autoComplete="tel"
                style={tabular}
                leading={
                  indianPhone ? (
                    <View style={styles.phonePrefix}>
                      <Text style={styles.phoneFlag}>🇮🇳</Text>
                      <Text style={styles.phoneCode}>+91</Text>
                      <View style={styles.phoneDivider} />
                    </View>
                  ) : null
                }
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
                label="Property Address"
                accessibilityLabel="Property address"
                required
                value={propertyAddress}
                editable={editable}
                onChangeText={(v) => {
                  // A late answer must not replace what is being typed.
                  detection.cancel();
                  patchDraft({ propertyAddress: v });
                }}
                accessory={
                  detection.addressFilled && !isLocked ? (
                    <Pill tone="draft">Auto-filled</Pill>
                  ) : null
                }
                highlighted={detection.addressFilled}
                counter={ADDRESS_MAX_LENGTH}
                placeholder="Street name, landmark near campus (never enter full 12-digit Aadhaar)"
                multiline
              />
              <LocationCard detection={detection} locked={isLocked} busy={isBusy} />
              <HostField
                label="Additional Notes (Optional)"
                accessibilityLabel="Additional notes (optional)"
                value={notes}
                editable={editable}
                onChangeText={(v) => patchDraft({ notes: v })}
                counter={1000}
                placeholder="Brief summary of rooms, features, or ownership proof"
                multiline
              />
            </HostCard>
          )}

          {currentStep === 1 && !isLocked ? (
            <HostPressable
              testID="host-documents-peek"
              accessibilityRole="button"
              accessibilityLabel={`Verification documents, ${hasUsableDocument ? `${documents.length} uploaded` : 'Next step: Upload 1 proof'}`}
              onPress={() => goToStep(2)}
              style={styles.peekCard}
              pressedStyle={styles.peekCardPressed}
            >
              <View style={styles.peekIconBox}>
                <FileText size={20} color={host.violetPressed} accessible={false} />
              </View>
              <View style={styles.peekText}>
                <Text style={styles.peekTitle}>Verification documents</Text>
                <Text style={styles.peekSubtitle}>
                  {hasUsableDocument
                    ? `${documents.length} uploaded • Tap to view or add`
                    : 'Next step • Upload 1 proof'}
                </Text>
              </View>
              <View style={styles.peekChevron}>
                <ChevronRight size={18} color="#64748B" accessible={false} />
              </View>
            </HostPressable>
          ) : null}

          {(currentStep === 2 || isLocked) && (
            <View style={styles.stepSection}>
              {!isLocked ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Back to Host & Property Details"
                  onPress={() => goToStep(1)}
                  style={styles.backLink}
                >
                  <ArrowLeft size={16} color={host.violetText} accessible={false} />
                  <Text style={styles.backLinkText}>Back to Host & Property Details</Text>
                </Pressable>
              ) : null}
              <DocumentsCard
                onLayout={(event) => {
                  offsets.current.documents = event.nativeEvent.layout.y;
                }}
                {...(isLocked ? {} : { headingRef: stepHeading })}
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
            </View>
          )}

          {(currentStep === 3 || isLocked) && (
            <View style={styles.stepSection}>
              {!isLocked ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Back to Verification Documents"
                  onPress={() => goToStep(2)}
                  style={styles.backLink}
                >
                  <ArrowLeft size={16} color={host.violetText} accessible={false} />
                  <Text style={styles.backLinkText}>Back to Verification Documents</Text>
                </Pressable>
              ) : null}
              <ReadinessCard
                {...(isLocked ? {} : { headingRef: stepHeading })}
                status={currentStatus}
                items={[
                  ...contactItems,
                  { label: 'At least one document', ready: hasUsableDocument },
                ]}
                locality={
                  selectedLocality
                    ? { name: selectedLocality.name, fromDevice: detection.localityFilled }
                    : null
                }
              >
                {isLocked && currentStatus !== 'approved' ? (
                  <HostButton
                    label={returned ? 'Resubmit application' : 'Submit application'}
                    variant="primary"
                    disabled={!editable}
                    loading={saving === 'submit'}
                    onPress={() => void handleSave('submit')}
                  />
                ) : null}
                {isLocked ? children : null}
              </ReadinessCard>
            </View>
          )}
          {largeText ? actions : null}
          {/* An Owner needs the approval check and the policies at every step, not only once locked. */}
          {isLocked ? null : children}
        </View>
      </ScrollView>

      {largeText ? null : actions}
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
  root: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 12,
    paddingTop: 14,
    paddingBottom: 28,
    gap: 12,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  headerCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: host.card,
    borderWidth: 1,
    borderColor: host.border,
    borderRadius: 18,
    padding: 14,
    shadowColor: host.heading,
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  headerIconBox: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: host.lavenderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headerTextCol: { flex: 1, gap: 4 },
  headerTitleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 17,
    lineHeight: 22,
    color: host.heading,
    flexShrink: 1,
  },
  statusBadge: {
    backgroundColor: host.pillBg,
    borderWidth: 1,
    borderColor: host.pillBorder,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  statusBadgeText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    lineHeight: 16,
    color: host.violetText,
  },
  headerSubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: host.muted,
  },
  step1Card: {
    borderRadius: 18,
    padding: 16,
    gap: 14,
  },
  sectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 16.5,
    lineHeight: 22,
    color: host.heading,
    flexShrink: 1,
  },
  phonePrefix: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  phoneFlag: {
    fontSize: 16,
    lineHeight: 20,
  },
  phoneCode: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: host.text,
    ...tabular,
  },
  phoneDivider: {
    width: 1,
    height: 20,
    backgroundColor: host.border,
    marginLeft: 4,
  },
  peekCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: host.card,
    borderWidth: 1,
    borderColor: host.cardBorder,
    borderRadius: 16,
    padding: 14,
    shadowColor: host.heading,
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  peekCardPressed: { opacity: 0.85, backgroundColor: host.lavender },
  peekIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: host.pillBg,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  peekChevron: { flexShrink: 0 },
  peekText: { flex: 1, gap: 2 },
  peekTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 15,
    lineHeight: 20,
    color: host.heading,
  },
  peekSubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    lineHeight: 17,
    color: host.muted,
  },
  stepSection: { gap: 10 },
  backLink: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  backLinkText: {
    fontFamily: t.fonts.bold,
    fontSize: 13.5,
    lineHeight: 18,
    color: host.violetText,
  },
  stickyFooter: {
    backgroundColor: host.card,
    borderTopWidth: 1,
    borderTopColor: host.border,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 8,
    shadowColor: host.heading,
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 4,
  },
  pageActions: { gap: 12 },
  pageButtons: { gap: 10 },
  footerButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  saveDraftBtn: {
    flex: 1,
  },
  continueBtn: {
    flex: 2,
  },
  helpLink: {
    alignSelf: 'center',
    paddingVertical: 2,
  },
  helpText: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: host.muted,
    textAlign: 'center',
  },
  helpEmail: {
    fontFamily: t.fonts.medium,
    color: host.heading,
  },
  grow: { flex: 1 },
  centerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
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
  success: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  successText: {
    flex: 1,
    fontFamily: t.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: tones.success.text,
  },
});
