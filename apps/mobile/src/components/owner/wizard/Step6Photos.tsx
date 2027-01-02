import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Camera,
  FileText,
  ImagePlus,
  RefreshCw,
  Save,
  Star,
  Sun,
  Trash2,
  Type,
  X,
} from 'lucide-react-native';
import { onlineManager } from '@tanstack/react-query';
import { pickPropertyPhotos } from '../../../lib/image-picker';
import type { OwnerPropertyDetail, PropertyImageRecord } from '../../../lib/owner-properties-api';
import {
  getWizardSessionState,
  isAccountWideDenial,
  isOperationOwned,
  releasePhotoSlots,
  reservePhotoSlots,
  setPropertyPhotoQueue,
  useWizardSession,
  type PersistedPhotoQueueItem,
} from '../../../lib/owner-wizard-session';
import {
  checkConfirmedPhoto,
  classifyPhotoApiError,
  confirmPropertyImage,
  deletePropertyImage,
  isUploadedPhoto,
  MAX_PROPERTY_IMAGES,
  reorderPropertyImages,
  signPropertyImage,
  updatePropertyImage,
  uploadToCloudinary,
  validateSelectedPhoto,
} from '../../../lib/property-images-api';
import { canonicalId, isSameId } from '../../../lib/response-validation';
import { tokens as t } from '../../../theme';
import { StyledPressable } from '../../styled-pressable';
import {
  WizardActionButton,
  WizardBanner,
  WizardCard,
  WizardInput,
  WizardSectionHeader,
} from './wizard-ui';

export interface Step6PhotosProps {
  property: OwnerPropertyDetail;
  ownerId: string;
  sessionGeneration: number;
  isLiveAuthorized: () => boolean;
  /** Resolves when no session check is running, or when the wizard closes. It proves nothing. */
  whenSessionSettled?: (() => Promise<void>) | undefined;
  getBearer: () => string | null;
  disabled: boolean;
  onRefreshPhotos: () => Promise<OwnerPropertyDetail | null>;
  onAuthRefused: (message: string, code: string | null) => void;
  onDirtyChange: (dirty: boolean) => void;
  onContinue: () => void;
}

interface ConfirmArgs {
  upload_token: string;
  public_id: string;
  secure_url: string;
  alt_text: string;
  is_cover: boolean;
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof Error && err.name === 'AbortError') ||
    (err instanceof Error && err.message === 'Upload cancelled')
  );
}

export function Step6Photos({
  property,
  ownerId,
  sessionGeneration,
  isLiveAuthorized,
  whenSessionSettled,
  getBearer,
  disabled,
  onRefreshPhotos,
  onAuthRefused,
  onDirtyChange,
  onContinue,
}: Step6PhotosProps) {
  const wizardSession = useWizardSession(ownerId, sessionGeneration);
  const listingKey = canonicalId(property.id);
  const queue = useMemo(
    () => wizardSession.photoQueueByProperty[listingKey] ?? [],
    [listingKey, wizardSession.photoQueueByProperty],
  );
  const reservedSlots = wizardSession.reservedSlotsByProperty[listingKey] ?? 0;

  const [actionError, setActionError] = useState<string | null>(null);
  const [mutatingImageId, setMutatingImageId] = useState<string | null>(null);
  const [altEdits, setAltEdits] = useState<Record<string, string>>({});

  const contextToken = `${ownerId}:${sessionGeneration}:${property.id}`;
  const contextTokenRef = useRef(contextToken);
  const activeImages = useMemo(
    () => property.images.filter((img) => img.is_active),
    [property.images],
  );
  const mountedRef = useRef(true);
  const activeImagesRef = useRef(activeImages);
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const localCounterRef = useRef(0);

  useEffect(() => {
    activeImagesRef.current = activeImages;
  }, [activeImages]);

  const activeQueueSlots = queue.filter((q) => q.status !== 'validation_error').length;
  const unfilledSlots = Math.max(0, MAX_PROPERTY_IMAGES - activeImages.length - activeQueueSlots);
  const remainingSlots = Math.max(0, unfilledSlots - reservedSlots);
  // An open picker holds every free slot, so "none remaining" does not mean the listing is full.
  const isPicking = remainingSlots === 0 && unfilledSlots > 0;

  useEffect(() => {
    mountedRef.current = true;
    contextTokenRef.current = contextToken;
    const controllers = abortControllersRef.current;
    return () => {
      mountedRef.current = false;
      for (const ctrl of controllers.values()) {
        ctrl.abort();
      }
      controllers.clear();
    };
  }, [contextToken]);

  useEffect(() => {
    const hasUnsavedAlt = Object.entries(altEdits).some(([imgId, val]) => {
      const original = activeImages.find((i) => i.id === imgId)?.alt_text ?? '';
      return val !== original;
    });
    const hasInFlight = queue.some((q) => q.status === 'uploading' || q.status === 'confirming');
    onDirtyChange(hasUnsavedAlt || hasInFlight);
  }, [activeImages, altEdits, onDirtyChange, queue]);

  const updateQueue = useCallback(
    (updater: (prev: PersistedPhotoQueueItem[]) => PersistedPhotoQueueItem[]) => {
      setPropertyPhotoQueue(ownerId, sessionGeneration, property.id, updater);
    },
    [ownerId, property.id, sessionGeneration],
  );

  const markConfirmUncertain = useCallback(
    (
      localId: string,
      error = 'Confirmation finished while session was revalidating. Refresh the listing to verify.',
    ) => {
      updateQueue((prev) =>
        prev.map((q) => (q.localId === localId ? { ...q, status: 'confirm_uncertain', error } : q)),
      );
    },
    [updateQueue],
  );

  const reconcileWithFreshDetail = useCallback(
    (fresh: OwnerPropertyDetail | null) => {
      if (!fresh || !isSameId(fresh.id, property.id)) return;
      updateQueue((prev) =>
        prev.filter((q) => {
          const publicId = q.confirmPayload?.public_id;
          return !(
            (q.status === 'confirm_uncertain' || q.status === 'confirm_failed') &&
            publicId &&
            fresh.images.some((image) => isUploadedPhoto(image, property.id, publicId))
          );
        }),
      );
    },
    [property.id, updateQueue],
  );

  const handleRefreshAndReconcile = useCallback(async () => {
    if (!isLiveAuthorized()) return;
    const fresh = await onRefreshPhotos();
    if (!mountedRef.current || !isLiveAuthorized()) return;
    reconcileWithFreshDetail(fresh);
  }, [isLiveAuthorized, onRefreshPhotos, reconcileWithFreshDetail]);

  /**
   * Confirms one finished upload. It leaves the queue only when the answer is that upload as a
   * photo of this listing, and a fresh read of the listing shows it. Failures are thrown.
   */
  const confirmAndSettle = useCallback(
    async (
      localId: string,
      confirmArgs: ConfirmArgs,
      {
        bearer,
        signal,
        isCurrent,
      }: { bearer: string; signal: AbortSignal; isCurrent: () => boolean },
    ) => {
      const confirmed = await confirmPropertyImage(bearer, property.id, confirmArgs, signal);
      checkConfirmedPhoto(confirmed, property.id, confirmArgs.public_id);
      if (!isCurrent()) return;
      if (!isLiveAuthorized()) {
        markConfirmUncertain(localId);
        return;
      }
      const fresh = await onRefreshPhotos();
      if (!isCurrent()) return;
      if (!mountedRef.current || !isLiveAuthorized() || !fresh) {
        markConfirmUncertain(localId);
        return;
      }
      // Uncertain until the fresh listing shows it, which the next line checks.
      markConfirmUncertain(
        localId,
        'The listing does not show this photo yet. Refresh the listing to check again.',
      );
      reconcileWithFreshDetail(fresh);
    },
    [
      isLiveAuthorized,
      markConfirmUncertain,
      onRefreshPhotos,
      property.id,
      reconcileWithFreshDetail,
    ],
  );

  const handleConfirmOnly = useCallback(
    async (localId: string, confirmArgs: ConfirmArgs) => {
      const boundContext = contextTokenRef.current;
      const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
      if (!isLiveAuthorized() || !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)) {
        return;
      }
      const bearer = getBearer();
      if (!bearer) return;

      if (!onlineManager.isOnline()) {
        updateQueue((prev) =>
          prev.map((q) =>
            q.localId === localId
              ? {
                  ...q,
                  status: 'confirm_failed',
                  error: 'You are offline. Reconnect to confirm this photo.',
                }
              : q,
          ),
        );
        return;
      }

      const controller = new AbortController();
      abortControllersRef.current.set(localId, controller);
      updateQueue((prev) =>
        prev.map((q) =>
          q.localId === localId ? { ...q, status: 'confirming', error: undefined } : q,
        ),
      );

      try {
        await confirmAndSettle(localId, confirmArgs, {
          bearer,
          signal: controller.signal,
          isCurrent: () =>
            contextTokenRef.current === boundContext &&
            isOperationOwned(ownerId, sessionGeneration, capturedEpoch),
        });
      } catch (err) {
        if (
          isAccountWideDenial(err) &&
          isOperationOwned(ownerId, sessionGeneration, capturedEpoch)
        ) {
          onAuthRefused(err.message, err.code);
          return;
        }
        if (
          contextTokenRef.current !== boundContext ||
          !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)
        ) {
          return;
        }
        if (controller.signal.aborted || isAbortError(err)) {
          // Confirmation was dispatched and may have committed on the server: preserve as confirm_uncertain.
          updateQueue((prev) =>
            prev.map((q) =>
              q.localId === localId
                ? {
                    ...q,
                    status: 'confirm_uncertain',
                    error:
                      'Confirmation was interrupted. Refresh the listing before retrying so duplicate photo records are not created.',
                  }
                : q,
            ),
          );
          return;
        }
        const classified = classifyPhotoApiError(err);
        if (
          classified.kind === 'token_expired' ||
          classified.kind === 'capacity' ||
          classified.kind === 'not_found' ||
          classified.kind === 'invalid_asset'
        ) {
          updateQueue((prev) =>
            prev.map((q) =>
              q.localId === localId
                ? {
                    ...q,
                    status: 'confirm_failed',
                    terminal: true,
                    confirmPayload: undefined,
                    error: classified.message,
                  }
                : q,
            ),
          );
          return;
        }
        if (classified.kind === 'uncertain') {
          updateQueue((prev) =>
            prev.map((q) =>
              q.localId === localId
                ? {
                    ...q,
                    status: 'confirm_uncertain',
                    error: classified.message,
                  }
                : q,
            ),
          );
          return;
        }
        updateQueue((prev) =>
          prev.map((q) =>
            q.localId === localId
              ? {
                  ...q,
                  status: 'confirm_failed',
                  error: `${classified.message} Retry confirm without re-uploading.`,
                }
              : q,
          ),
        );
      } finally {
        abortControllersRef.current.delete(localId);
      }
    },
    [
      confirmAndSettle,
      getBearer,
      isLiveAuthorized,
      onAuthRefused,
      ownerId,
      sessionGeneration,
      updateQueue,
    ],
  );

  const runUploadItem = useCallback(
    async (item: PersistedPhotoQueueItem, capturedEpoch: number) => {
      const boundContext = contextTokenRef.current;
      if (!item.contentType) return;
      if (!isLiveAuthorized() || !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)) {
        return;
      }
      const bearer = getBearer();
      if (!bearer) return;

      if (!onlineManager.isOnline()) {
        updateQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? {
                  ...q,
                  status: 'upload_failed',
                  error: 'You are offline. Reconnect and retry.',
                }
              : q,
          ),
        );
        return;
      }

      const controller = new AbortController();
      abortControllersRef.current.set(item.localId, controller);

      updateQueue((prev) =>
        prev.map((q) =>
          q.localId === item.localId
            ? { ...q, status: 'uploading', progress: 0, error: undefined }
            : q,
        ),
      );

      let confirmedPayload:
        { upload_token: string; public_id: string; secure_url: string } | undefined;

      try {
        const signData = await signPropertyImage(
          bearer,
          property.id,
          {
            content_type: item.contentType,
            ...(item.sizeBytes !== undefined ? { size_bytes: item.sizeBytes } : {}),
          },
          controller.signal,
        );
        if (
          contextTokenRef.current !== boundContext ||
          !isLiveAuthorized() ||
          !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)
        ) {
          return;
        }

        const uploaded = await uploadToCloudinary(
          signData,
          {
            uri: item.asset.uri,
            name: item.fileName,
            type: item.contentType,
          },
          {
            signal: controller.signal,
            onProgress: (pct) => {
              if (contextTokenRef.current !== boundContext) return;
              updateQueue((prev) =>
                prev.map((q) => (q.localId === item.localId ? { ...q, progress: pct } : q)),
              );
            },
          },
        );
        if (
          contextTokenRef.current !== boundContext ||
          !isLiveAuthorized() ||
          !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)
        ) {
          return;
        }

        confirmedPayload = {
          upload_token: signData.upload_token,
          public_id: uploaded.public_id,
          secure_url: uploaded.secure_url,
        };
        updateQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? {
                  ...q,
                  status: 'confirming',
                  progress: 100,
                  confirmPayload: confirmedPayload,
                }
              : q,
          ),
        );

        await confirmAndSettle(
          item.localId,
          { ...confirmedPayload, alt_text: item.altText, is_cover: item.isCover },
          {
            bearer,
            signal: controller.signal,
            isCurrent: () =>
              contextTokenRef.current === boundContext &&
              isOperationOwned(ownerId, sessionGeneration, capturedEpoch),
          },
        );
      } catch (err) {
        if (
          isAccountWideDenial(err) &&
          isOperationOwned(ownerId, sessionGeneration, capturedEpoch)
        ) {
          onAuthRefused(err.message, err.code);
          return;
        }
        if (
          contextTokenRef.current !== boundContext ||
          !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)
        ) {
          if (confirmedPayload && isAbortError(err)) {
            updateQueue((prev) =>
              prev.map((q) =>
                q.localId === item.localId
                  ? {
                      ...q,
                      status: 'confirm_uncertain',
                      error: 'Confirmation was interrupted. Refresh the listing before retrying.',
                    }
                  : q,
              ),
            );
          }
          return;
        }
        if (controller.signal.aborted || isAbortError(err)) {
          if (confirmedPayload) {
            updateQueue((prev) =>
              prev.map((q) =>
                q.localId === item.localId
                  ? {
                      ...q,
                      status: 'confirm_uncertain',
                      error: 'Confirmation was interrupted. Refresh the listing before retrying.',
                    }
                  : q,
              ),
            );
          } else {
            updateQueue((prev) => prev.filter((q) => q.localId !== item.localId));
          }
          return;
        }

        const classified = classifyPhotoApiError(err);
        if (confirmedPayload) {
          if (
            classified.kind === 'token_expired' ||
            classified.kind === 'capacity' ||
            classified.kind === 'not_found' ||
            classified.kind === 'invalid_asset'
          ) {
            updateQueue((prev) =>
              prev.map((q) =>
                q.localId === item.localId
                  ? {
                      ...q,
                      status: 'confirm_failed',
                      terminal: true,
                      confirmPayload: undefined,
                      error: classified.message,
                    }
                  : q,
              ),
            );
            return;
          }
          if (classified.kind === 'uncertain') {
            updateQueue((prev) =>
              prev.map((q) =>
                q.localId === item.localId
                  ? { ...q, status: 'confirm_uncertain', error: classified.message }
                  : q,
              ),
            );
            return;
          }
          updateQueue((prev) =>
            prev.map((q) =>
              q.localId === item.localId
                ? { ...q, status: 'confirm_failed', error: classified.message }
                : q,
            ),
          );
          return;
        }

        updateQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? { ...q, status: 'upload_failed', error: classified.message }
              : q,
          ),
        );
      } finally {
        abortControllersRef.current.delete(item.localId);
      }
    },
    [
      confirmAndSettle,
      getBearer,
      isLiveAuthorized,
      onAuthRefused,
      ownerId,
      property.id,
      sessionGeneration,
      updateQueue,
    ],
  );

  const handleSelectPhotos = async () => {
    setActionError(null);
    if (!isLiveAuthorized()) return;

    const boundContext = contextTokenRef.current;
    const { granted, opEpoch } = reservePhotoSlots(
      ownerId,
      sessionGeneration,
      property.id,
      MAX_PROPERTY_IMAGES,
      MAX_PROPERTY_IMAGES,
      activeImagesRef.current.length,
    );
    if (granted <= 0) {
      setActionError(`Maximum ${MAX_PROPERTY_IMAGES} photos reached.`);
      return;
    }

    let picked;
    try {
      picked = await pickPropertyPhotos(granted);
    } catch (err) {
      releasePhotoSlots(ownerId, sessionGeneration, property.id, granted);
      if (mountedRef.current) {
        setActionError(err instanceof Error ? err.message : 'Photo picker failed unexpectedly.');
      }
      return;
    }

    // Android's picker puts the app in the background, so the session is checked again on return.
    // Hold the result, and its slots, until that check ends.
    await whenSessionSettled?.();

    // Revalidate mount lifetime, property identity, authorization, and opEpoch after picker return.
    if (
      !mountedRef.current ||
      contextTokenRef.current !== boundContext ||
      !isLiveAuthorized() ||
      !isOperationOwned(ownerId, sessionGeneration, opEpoch)
    ) {
      releasePhotoSlots(ownerId, sessionGeneration, property.id, granted);
      return;
    }

    if (picked.status === 'denied') {
      releasePhotoSlots(ownerId, sessionGeneration, property.id, granted);
      setActionError(picked.message);
      return;
    }
    if (picked.status === 'cancelled') {
      releasePhotoSlots(ownerId, sessionGeneration, property.id, granted);
      return;
    }

    // Recalculate authoritative capacity right before queuing & signing.
    const latestState = getWizardSessionState(ownerId, sessionGeneration);
    const latestQueueSlots = (latestState.photoQueueByProperty[listingKey] ?? []).filter(
      (q) => q.status !== 'validation_error',
    ).length;
    const otherReserved = Math.max(
      0,
      (latestState.reservedSlotsByProperty[listingKey] ?? 0) - granted,
    );
    const authoritativeAvailable = Math.max(
      0,
      MAX_PROPERTY_IMAGES - activeImagesRef.current.length - latestQueueSlots - otherReserved,
    );

    releasePhotoSlots(ownerId, sessionGeneration, property.id, granted);

    if (authoritativeAvailable <= 0) {
      setActionError(`Maximum ${MAX_PROPERTY_IMAGES} photos reached.`);
      return;
    }

    const allowedCount = Math.min(granted, authoritativeAvailable);
    const acceptedAssets = picked.assets.slice(0, allowedCount);
    if (picked.assets.length > allowedCount) {
      setActionError(
        `Only ${allowedCount} photo slot(s) remaining (max ${MAX_PROPERTY_IMAGES}). Extra selections were skipped.`,
      );
    }

    let validCount = 0;
    const newItems: PersistedPhotoQueueItem[] = acceptedAssets.map((asset, idx) => {
      localCounterRef.current += 1;
      const localId = `local-${Date.now()}-${localCounterRef.current}`;
      const validation = validateSelectedPhoto(asset);
      const baseAlt = `${property.name} photo ${activeImagesRef.current.length + idx + 1}`.slice(
        0,
        250,
      );
      if (!validation.ok) {
        return {
          localId,
          asset,
          fileName: asset.fileName,
          status: 'validation_error',
          progress: 0,
          error: validation.error,
          altText: baseAlt,
          isCover: false,
        };
      }
      validCount += 1;
      return {
        localId,
        asset,
        contentType: validation.contentType,
        sizeBytes: validation.sizeBytes,
        fileName: validation.fileName,
        status: 'uploading',
        progress: 0,
        altText: baseAlt,
        isCover: activeImagesRef.current.length === 0 && validCount === 1,
      };
    });

    updateQueue((prev) => [...prev, ...newItems]);

    for (const item of newItems) {
      if (item.status === 'uploading') {
        void runUploadItem(item, opEpoch);
      }
    }
  };

  const handleCancelUpload = (localId: string) => {
    const ctrl = abortControllersRef.current.get(localId);
    if (ctrl) {
      ctrl.abort();
    } else {
      updateQueue((prev) => prev.filter((q) => q.localId !== localId));
    }
  };

  const runImageMutation = async (
    imgId: string,
    offlineMessage: string,
    fn: (bearer: string) => Promise<unknown>,
  ) => {
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    if (!isLiveAuthorized() || !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)) {
      return;
    }
    const bearer = getBearer();
    if (!bearer) return;
    if (!onlineManager.isOnline()) {
      setActionError(offlineMessage);
      return;
    }
    const boundContext = contextTokenRef.current;
    setActionError(null);
    setMutatingImageId(imgId);
    try {
      await fn(bearer);
      if (
        !mountedRef.current ||
        contextTokenRef.current !== boundContext ||
        !isLiveAuthorized() ||
        !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)
      ) {
        return;
      }
      await handleRefreshAndReconcile();
    } catch (err) {
      if (isAccountWideDenial(err) && isOperationOwned(ownerId, sessionGeneration, capturedEpoch)) {
        onAuthRefused(err.message, err.code);
        return;
      }
      if (
        !mountedRef.current ||
        contextTokenRef.current !== boundContext ||
        !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)
      ) {
        return;
      }
      setActionError(classifyPhotoApiError(err).message);
    } finally {
      if (mountedRef.current && contextTokenRef.current === boundContext) {
        setMutatingImageId(null);
      }
    }
  };

  const handleSetCover = (img: PropertyImageRecord) =>
    void runImageMutation(img.id, 'You are offline. Reconnect to update cover photo.', (bearer) =>
      updatePropertyImage(bearer, property.id, img.id, { is_cover: true }),
    );

  const handleSaveAlt = (img: PropertyImageRecord) => {
    const nextAlt = (altEdits[img.id] ?? img.alt_text ?? '').trim();
    if (nextAlt.length < 3 || nextAlt.length > 250) {
      setActionError('Alt text must be between 3 and 250 characters.');
      return;
    }
    void runImageMutation(
      img.id,
      'You are offline. Reconnect to save alt text.',
      async (bearer) => {
        await updatePropertyImage(bearer, property.id, img.id, { alt_text: nextAlt });
        setAltEdits((prev) => {
          const next = { ...prev };
          delete next[img.id];
          return next;
        });
      },
    );
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= activeImages.length) return;
    const ids = activeImages.map((i) => i.id);
    const [moved] = ids.splice(index, 1);
    if (!moved) return;
    ids.splice(target, 0, moved);
    void runImageMutation(moved, 'You are offline. Reconnect to reorder photos.', (bearer) =>
      reorderPropertyImages(bearer, property.id, ids),
    );
  };

  const handleDelete = (img: PropertyImageRecord) =>
    void runImageMutation(img.id, 'You are offline. Reconnect to remove photo.', (bearer) =>
      deletePropertyImage(bearer, property.id, img.id),
    );

  const slotFillPct = Math.min(100, Math.round((activeImages.length / MAX_PROPERTY_IMAGES) * 100));
  const selectDisabled = disabled || remainingSlots <= 0;
  const selectLabel =
    remainingSlots > 0
      ? `Select photos (${remainingSlots} left)`
      : isPicking
        ? 'Choosing photos…'
        : `Maximum ${MAX_PROPERTY_IMAGES} photos reached`;

  return (
    <View style={styles.section}>
      <WizardCard>
        <WizardSectionHeader
          icon={<Camera size={18} color={t.colors.violet} accessible={false} />}
          title={`Property photos (${activeImages.length} / ${MAX_PROPERTY_IMAGES})`}
          subtitle="Clear, bright photos help students choose your stay faster."
          right={
            <View style={styles.slotPill}>
              <Text style={styles.slotPillText}>
                {activeImages.length}/{MAX_PROPERTY_IMAGES}
              </Text>
            </View>
          }
        />

        <View style={styles.slotTrack}>
          <View style={[styles.slotFill, { width: `${slotFillPct}%` }]} />
        </View>

        {actionError ? <WizardBanner tone="error" label={actionError} /> : null}

        <StyledPressable
          accessibilityRole="button"
          accessibilityLabel={selectLabel}
          accessibilityState={{ disabled: selectDisabled }}
          disabled={selectDisabled}
          onPress={() => void handleSelectPhotos()}
          style={[
            styles.dropzone,
            activeImages.length > 0 && styles.dropzoneCompact,
            selectDisabled && styles.dropzoneDisabled,
          ]}
          pressedStyle={selectDisabled ? undefined : styles.dropzonePressed}
        >
          <View style={styles.dropzoneIconWell}>
            <ImagePlus
              size={activeImages.length > 0 ? 22 : 28}
              color="#6d4aff"
              accessible={false}
            />
          </View>
          <Text style={styles.dropzoneTitle}>
            {remainingSlots <= 0
              ? isPicking
                ? 'Opening photo picker…'
                : 'Photo limit reached'
              : activeImages.length > 0
                ? 'Add more photos'
                : 'Tap to add photos'}
          </Text>
          <Text style={styles.dropzoneHint}>
            Add any room or building photo (up to 10 MB each, max 12 photos).
          </Text>
          <View
            style={[styles.dropzoneBtn, selectDisabled && styles.dropzoneBtnDisabled]}
            pointerEvents="none"
          >
            <ImagePlus size={15} color="#ffffff" accessible={false} />
            <Text style={styles.dropzoneBtnText}>{selectLabel}</Text>
          </View>
        </StyledPressable>

        {activeImages.length === 0 ? (
          <View style={styles.tipsRow}>
            <View style={styles.tipChip}>
              <Star size={12} color="#059669" accessible={false} />
              <Text style={styles.tipText}>Cover photo</Text>
            </View>
            <View style={styles.tipChip}>
              <Sun size={12} color="#d97706" accessible={false} />
              <Text style={styles.tipText}>Bright daylight</Text>
            </View>
            <View style={styles.tipChip}>
              <Type size={12} color="#2563eb" accessible={false} />
              <Text style={styles.tipText}>Add alt text</Text>
            </View>
          </View>
        ) : null}
      </WizardCard>

      {queue.map((item) => (
        <WizardCard key={item.localId}>
          <View style={styles.queueHeader}>
            <Text style={styles.queueName} numberOfLines={1}>
              {item.fileName}
            </Text>
            {item.status === 'uploading' ? (
              <View accessibilityLiveRegion="polite">
                <Text style={styles.queuePct}>Uploading: {item.progress}%</Text>
              </View>
            ) : null}
            {item.status === 'confirming' ? (
              <View accessibilityLiveRegion="polite">
                <Text style={styles.queuePct}>Confirming photo...</Text>
              </View>
            ) : null}
          </View>

          {item.status === 'uploading' || item.status === 'confirming' ? (
            <View style={styles.slotTrack}>
              <View
                style={[
                  styles.slotFill,
                  { width: `${item.status === 'confirming' ? 100 : Math.max(4, item.progress)}%` },
                ]}
              />
            </View>
          ) : null}

          {item.error ? (
            <WizardBanner
              label={item.error}
              tone={item.status === 'confirm_uncertain' ? 'warning' : 'error'}
            />
          ) : null}

          <View style={styles.rowActions}>
            {item.status === 'uploading' ? (
              <WizardActionButton
                label="Cancel upload"
                variant="secondary"
                onPress={() => handleCancelUpload(item.localId)}
                icon={(color) => <X size={14} color={color} accessible={false} />}
              />
            ) : null}
            {item.status === 'upload_failed' ? (
              <WizardActionButton
                label="Retry upload"
                variant="tint"
                onPress={() =>
                  void runUploadItem(
                    item,
                    getWizardSessionState(ownerId, sessionGeneration).opEpoch,
                  )
                }
                icon={(color) => <RefreshCw size={14} color={color} accessible={false} />}
              />
            ) : null}
            {item.status === 'confirm_failed' && !item.terminal && item.confirmPayload ? (
              <WizardActionButton
                label="Retry confirm"
                variant="tint"
                onPress={() =>
                  void handleConfirmOnly(item.localId, {
                    upload_token: item.confirmPayload!.upload_token,
                    public_id: item.confirmPayload!.public_id,
                    secure_url: item.confirmPayload!.secure_url,
                    alt_text: item.altText,
                    is_cover: item.isCover,
                  })
                }
                icon={(color) => <RefreshCw size={14} color={color} accessible={false} />}
              />
            ) : null}
            {item.status === 'confirm_uncertain' ? (
              <WizardActionButton
                label="Refresh listing to verify"
                variant="secondary"
                onPress={() => void handleRefreshAndReconcile()}
                icon={(color) => <RefreshCw size={14} color={color} accessible={false} />}
              />
            ) : null}
            {item.status === 'validation_error' ||
            item.status === 'upload_failed' ||
            item.status === 'confirm_failed' ||
            item.status === 'confirm_uncertain' ? (
              <WizardActionButton
                label="Dismiss"
                variant="ghost"
                onPress={() =>
                  updateQueue((prev) => prev.filter((q) => q.localId !== item.localId))
                }
              />
            ) : null}
          </View>
        </WizardCard>
      ))}

      {activeImages.map((img, index) => (
        <WizardCard key={img.id} style={styles.photoCard}>
          <View style={styles.previewWrap}>
            <Image
              source={{ uri: img.url }}
              style={styles.previewImage}
              contentFit="cover"
              accessibilityLabel={img.alt_text || `Property photo ${index + 1}`}
            />
            <View style={styles.previewOverlayTop}>
              {img.is_cover ? (
                <View style={styles.coverBadge}>
                  <Star size={11} color="#ffffff" fill="#ffffff" accessible={false} />
                  <Text style={styles.coverBadgeText}>Cover photo</Text>
                </View>
              ) : (
                <View />
              )}
              <View style={styles.orderBadge}>
                <Text style={styles.orderBadgeText}>Order #{index + 1}</Text>
              </View>
            </View>
          </View>

          <View style={styles.photoBody}>
            <WizardInput
              label="Photo description (alt text)"
              value={altEdits[img.id] ?? img.alt_text}
              onChangeText={(v) => setAltEdits((prev) => ({ ...prev, [img.id]: v }))}
              placeholder="e.g., Bright double room with balcony"
              icon={<FileText size={16} color="#6d4aff" accessible={false} />}
              compact
              editable={!disabled && mutatingImageId !== img.id}
            />

            <View style={styles.rowActions}>
              <WizardActionButton
                label="Save alt text"
                variant="tint"
                onPress={() => handleSaveAlt(img)}
                disabled={disabled || mutatingImageId === img.id}
                icon={(color) => <Save size={13} color={color} accessible={false} />}
              />
              {!img.is_cover ? (
                <WizardActionButton
                  label="Set cover"
                  variant="secondary"
                  onPress={() => handleSetCover(img)}
                  disabled={disabled || mutatingImageId === img.id}
                  icon={(color) => <Star size={13} color={color} accessible={false} />}
                />
              ) : null}
              <WizardActionButton
                label="Move up"
                variant="secondary"
                onPress={() => handleMove(index, -1)}
                disabled={disabled || index === 0 || mutatingImageId === img.id}
                icon={(color) => <ArrowUp size={13} color={color} accessible={false} />}
              />
              <WizardActionButton
                label="Move down"
                variant="secondary"
                onPress={() => handleMove(index, 1)}
                disabled={
                  disabled || index === activeImages.length - 1 || mutatingImageId === img.id
                }
                icon={(color) => <ArrowDown size={13} color={color} accessible={false} />}
              />
              <WizardActionButton
                label="Remove"
                variant="danger"
                onPress={() => handleDelete(img)}
                disabled={disabled || mutatingImageId === img.id}
                icon={(color) => <Trash2 size={13} color={color} accessible={false} />}
              />
            </View>
          </View>
        </WizardCard>
      ))}

      <WizardActionButton
        label={
          activeImages.length > 0
            ? 'Continue to Review & Submit'
            : 'Continue (add at least 1 photo before submit)'
        }
        variant={activeImages.length > 0 ? 'primary' : 'secondary'}
        onPress={onContinue}
        fullWidth
        iconPosition="right"
        icon={(color) => <ArrowRight size={17} color={color} accessible={false} />}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 14 },
  slotPill: {
    backgroundColor: '#ede9fe',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  slotPillText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: t.colors.violet,
  },
  slotTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: '#eef0f8',
    overflow: 'hidden',
  },
  slotFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: t.colors.violet,
  },
  dropzone: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 24,
    borderRadius: 16,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: '#a78bfa',
    backgroundColor: '#f5f3ff',
  },
  dropzoneCompact: {
    paddingVertical: 16,
  },
  dropzonePressed: {
    backgroundColor: '#ede9fe',
    borderColor: t.colors.violet,
  },
  dropzoneDisabled: {
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
    opacity: 0.7,
  },
  dropzoneIconWell: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#ede9fe',
    borderWidth: 1,
    borderColor: '#ddd6fe',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  dropzoneTitle: {
    fontFamily: t.fonts.bold,
    fontSize: 16,
    color: t.colors.navy,
    textAlign: 'center',
  },
  dropzoneHint: {
    fontFamily: t.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: t.colors.slate,
    textAlign: 'center',
  },
  dropzoneBtn: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 44,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: t.colors.violet,
    shadowColor: t.colors.violet,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
  },
  dropzoneBtnDisabled: {
    backgroundColor: '#94a3b8',
    shadowOpacity: 0,
    elevation: 0,
  },
  dropzoneBtnText: {
    fontFamily: t.fonts.bold,
    fontSize: 13.5,
    color: '#ffffff',
  },
  tipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  tipChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e8e6f2',
  },
  tipText: {
    fontFamily: t.fonts.bold,
    fontSize: 11.5,
    color: t.colors.navy,
  },
  queueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  queueName: {
    flex: 1,
    fontFamily: t.fonts.bold,
    fontSize: 13.5,
    color: t.colors.navy,
  },
  queuePct: {
    fontFamily: t.fonts.bold,
    fontSize: 12,
    color: t.colors.violet,
  },
  photoCard: {
    padding: 0,
    overflow: 'hidden',
    gap: 0,
  },
  previewWrap: {
    position: 'relative',
  },
  previewImage: {
    width: '100%',
    height: 190,
    backgroundColor: '#eef0f8',
  },
  previewOverlayTop: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  coverBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#059669',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  coverBadgeText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    color: '#ffffff',
  },
  orderBadge: {
    backgroundColor: 'rgba(15,23,42,0.72)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  orderBadgeText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    color: '#ffffff',
  },
  photoBody: {
    padding: 13,
    gap: 12,
  },
  rowActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
});
