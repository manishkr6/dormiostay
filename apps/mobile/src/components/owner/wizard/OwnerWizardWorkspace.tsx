import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Alert, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { type Href, useNavigation, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../../lib/api-client';
import { clearGeoAutocompleteCache } from '../../../lib/geo-api';
import { usePublicMasterData } from '../../../lib/master-data-api';
import {
  createOwnerProperty,
  createOwnerRoom,
  deactivateOwnerRoom,
  getOwnerProperty,
  isPropertyEditable,
  listOwnerProperties,
  OWNER_EDITABLE_LISTING_NOTE,
  ownerPropertyQueryKeys,
  resolveDeterministicResumeStep,
  statusLabel,
  submitOwnerProperty,
  updateOwnerPropertyAmenities,
  updateOwnerPropertyBasic,
  updateOwnerPropertyLocation,
  updateOwnerPropertyRules,
  updateOwnerRoom,
  WIZARD_STEPS,
  type OwnerPropertyDetail,
  type PropertyCreatePayload,
  type PropertyHouseRulesPayload,
  type PropertyLocationPayload,
  type RoomConfigurationCreatePayload,
  type RoomConfigurationUpdatePayload,
} from '../../../lib/owner-properties-api';
import {
  beginCreatePending,
  clearCreateUncertainOnRecovery,
  getWizardSessionState,
  isAccountWideDenial,
  isOperationOwned,
  isPreDispatchLocalError,
  isUncertainWriteError,
  markCreateInterruptedOnUnmount,
  resolveCreateOutcome,
  setRoomPending,
  setRoomUncertain,
  setWizardRefused,
  useWizardSession,
} from '../../../lib/owner-wizard-session';
import { getMyProfileApi } from '../../../lib/profile-api';
import { useAuth } from '../../../providers/auth-context';
import { tokens as t } from '../../../theme';
import { Screen } from '../../screen';
import { Badge, Body, Button, Card, Skeleton } from '../../ui';
import { Step1BasicInfo } from './Step1BasicInfo';
import { Step2AddressMap } from './Step2AddressMap';
import { Step3RoomsPricing } from './Step3RoomsPricing';
import { Step4Amenities } from './Step4Amenities';
import { Step5HouseRules } from './Step5HouseRules';
import { Step6Photos } from './Step6Photos';
import { Step7ReviewSubmit } from './Step7ReviewSubmit';

export interface OwnerWizardWorkspaceProps {
  propertyId?: string | undefined;
}

export function OwnerWizardWorkspace({ propertyId: initialPropertyId }: OwnerWizardWorkspaceProps) {
  const { user, sessionGeneration } = useAuth();
  // Key by stable account + sessionGeneration so temporary status='loading'
  // foreground revalidation does not unmount active draft state.
  const stableOwnerId = user?.id ?? '';
  const workspaceKey = `${initialPropertyId ?? 'new'}:${stableOwnerId}:${sessionGeneration}`;
  return <OwnerWizardWorkspaceInner key={workspaceKey} propertyId={initialPropertyId} />;
}

function OwnerWizardWorkspaceInner({ propertyId: initialPropertyId }: OwnerWizardWorkspaceProps) {
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { status, user, sessionGeneration, credentialForUser } = useAuth();

  const isAuthAuthenticated = status === 'authenticated' && user?.role === 'owner';
  const isRevalidating = status === 'loading' && user?.role === 'owner' && Boolean(user.id);
  const ownerId = user?.role === 'owner' ? user.id : '';
  const sessionScope = `${ownerId}:${sessionGeneration}`;
  const scopeRef = useRef(sessionScope);
  const authActiveRef = useRef(isAuthAuthenticated);
  const mountedRef = useRef(true);

  const [activePropertyId, setActivePropertyId] = useState<string | undefined>(initialPropertyId);
  const [stepIndex, setStepIndex] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reconcilingCreate, setReconcilingCreate] = useState(false);
  const [recoveredListings, setRecoveredListings] = useState<OwnerPropertyDetail[] | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverFields, setServerFields] = useState<Record<string, string>>({});
  const [submittedNotice, setSubmittedNotice] = useState(false);
  const [isFocused, setIsFocused] = useState(() => {
    const navWithFocus = navigation as unknown as { isFocused?: () => boolean };
    return navWithFocus.isFocused ? navWithFocus.isFocused() : true;
  });

  const writeAbortRef = useRef<AbortController | null>(null);
  const resumeInitializedForRef = useRef<string | null>(null);
  const allowExitRef = useRef(false);
  const reconcileAbortRef = useRef<AbortController | null>(null);
  const roomReconcileAbortRef = useRef<AbortController | null>(null);
  const instanceId = useId();

  const getBearer = useCallback((): string | null => {
    if (!authActiveRef.current || !user) return null;
    return credentialForUser(user.id);
  }, [credentialForUser, user]);

  const isLiveAuthorized = useCallback((): boolean => {
    if (!authActiveRef.current || !ownerId) return false;
    if (scopeRef.current !== `${ownerId}:${sessionGeneration}`) return false;
    return !getWizardSessionState(ownerId, sessionGeneration).refusedMessage;
  }, [ownerId, sessionGeneration]);

  useEffect(() => {
    mountedRef.current = true;
    scopeRef.current = sessionScope;
    authActiveRef.current = isAuthAuthenticated;
    return () => {
      mountedRef.current = false;
      writeAbortRef.current?.abort();
      reconcileAbortRef.current?.abort();
      roomReconcileAbortRef.current?.abort();
      markCreateInterruptedOnUnmount(ownerId, sessionGeneration, instanceId);
      clearGeoAutocompleteCache(ownerId || undefined);
    };
  }, [instanceId, isAuthAuthenticated, ownerId, sessionGeneration, sessionScope]);

  useEffect(() => {
    const navAny = navigation as unknown as {
      addListener?: (event: string, cb: () => void) => () => void;
    };
    const unsubFocus = navAny.addListener?.('focus', () => setIsFocused(true));
    const unsubBlur = navAny.addListener?.('blur', () => setIsFocused(false));
    return () => {
      unsubFocus?.();
      unsubBlur?.();
    };
  }, [navigation]);

  const wizardSession = useWizardSession(ownerId, sessionGeneration);

  const profileQuery = useQuery({
    queryKey: ['owner-profile', ownerId, sessionGeneration],
    enabled: Boolean(isAuthAuthenticated && ownerId && !wizardSession.refusedMessage),
    retry: false,
    queryFn: async ({ signal }) => {
      const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
      const bearer = getBearer();
      if (!bearer) throw new ApiError('UNAUTHORIZED', 'Authentication required.', 401);
      try {
        const res = await getMyProfileApi(bearer, signal);
        if (!isOperationOwned(ownerId, sessionGeneration, capturedEpoch)) {
          throw new ApiError('UNAUTHORIZED', 'Session invalidated.', 401);
        }
        return res;
      } catch (err) {
        if (isAccountWideDenial(err)) {
          setWizardRefused(
            ownerId,
            sessionGeneration,
            err instanceof ApiError ? err.message : 'Authorization refused.',
          );
          queryClient.removeQueries({
            queryKey: ownerPropertyQueryKeys.all(ownerId, sessionGeneration),
          });
        }
        throw err;
      }
    },
  });

  const isApprovedOwner = profileQuery.data?.account.owner_application_status === 'approved';

  const masterData = usePublicMasterData(['categories', 'locations', 'amenities']);

  const propertyQuery = useQuery({
    queryKey: ownerPropertyQueryKeys.detail(ownerId, sessionGeneration, activePropertyId ?? ''),
    enabled: Boolean(
      activePropertyId &&
      isAuthAuthenticated &&
      ownerId &&
      isApprovedOwner &&
      !wizardSession.refusedMessage,
    ),
    retry: false,
    queryFn: async ({ signal }) => {
      const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
      const bearer = getBearer();
      if (!bearer) throw new ApiError('UNAUTHORIZED', 'Authentication required.', 401);
      try {
        const detail = await getOwnerProperty(bearer, activePropertyId!, signal);
        if (!isOperationOwned(ownerId, sessionGeneration, capturedEpoch)) {
          throw new ApiError('UNAUTHORIZED', 'Session invalidated.', 401);
        }
        return detail;
      } catch (err) {
        if (isAccountWideDenial(err)) {
          setWizardRefused(
            ownerId,
            sessionGeneration,
            err instanceof ApiError ? err.message : 'Authorization refused.',
          );
          queryClient.removeQueries({
            queryKey: ownerPropertyQueryKeys.all(ownerId, sessionGeneration),
          });
        }
        throw err;
      }
    },
  });

  const property = propertyQuery.data ?? null;

  useEffect(() => {
    if (
      property &&
      initialPropertyId &&
      resumeInitializedForRef.current !== `${sessionScope}:${property.id}`
    ) {
      resumeInitializedForRef.current = `${sessionScope}:${property.id}`;
      setStepIndex(resolveDeterministicResumeStep(property));
    }
  }, [initialPropertyId, property, sessionScope]);

  const confirmLeaveIfDirty = useCallback(
    (onProceed: () => void) => {
      if (!dirty) {
        onProceed();
        return;
      }
      Alert.alert(
        'Discard unsaved changes?',
        'You have unsaved changes on this step. Leaving now will discard them.',
        [
          { text: 'Keep editing', style: 'cancel' },
          {
            text: 'Discard & leave',
            style: 'destructive',
            onPress: () => {
              setDirty(false);
              onProceed();
            },
          },
        ],
      );
    },
    [dirty],
  );

  const handleBackNavigation = useCallback(() => {
    confirmLeaveIfDirty(() => {
      allowExitRef.current = true;
      router.replace('/owner/properties');
    });
    return true;
  }, [confirmLeaveIfDirty, router]);

  useEffect(() => {
    if (!isFocused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', handleBackNavigation);
    return () => sub.remove();
  }, [handleBackNavigation, isFocused]);

  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (event) => {
      if (!dirty || allowExitRef.current) return;
      event.preventDefault();
      confirmLeaveIfDirty(() => {
        allowExitRef.current = true;
        navigation.dispatch(event.data.action);
      });
    });
    return unsubscribe;
  }, [confirmLeaveIfDirty, dirty, navigation]);

  const handleAuthRefused = useCallback(
    (message: string) => {
      if (ownerId) {
        setWizardRefused(ownerId, sessionGeneration, message);
      }
      if (mountedRef.current) {
        setServerError(message);
      }
      queryClient.removeQueries({
        queryKey: ownerPropertyQueryKeys.all(ownerId, sessionGeneration),
      });
    },
    [ownerId, queryClient, sessionGeneration],
  );

  const handleRefreshPhotos = useCallback(async (): Promise<OwnerPropertyDetail | null> => {
    if (!activePropertyId || !ownerId || !isLiveAuthorized()) return null;
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    const result = await propertyQuery.refetch();
    if (!isLiveAuthorized() || !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)) {
      return null;
    }
    return result.isSuccess ? result.data : null;
  }, [activePropertyId, isLiveAuthorized, ownerId, propertyQuery, sessionGeneration]);

  const handleReconcileRooms = useCallback(async () => {
    if (!activePropertyId || !ownerId || !isLiveAuthorized()) return;
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    const bearer = getBearer();
    if (!bearer) return;
    roomReconcileAbortRef.current?.abort();
    const controller = new AbortController();
    roomReconcileAbortRef.current = controller;
    setServerError(null);
    try {
      const fresh = await getOwnerProperty(bearer, activePropertyId, controller.signal);
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        !isLiveAuthorized() ||
        !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)
      ) {
        return;
      }
      if (fresh.id === activePropertyId) {
        queryClient.setQueryData(
          ownerPropertyQueryKeys.detail(ownerId, sessionGeneration, activePropertyId),
          fresh,
        );
        setRoomUncertain(ownerId, sessionGeneration, activePropertyId, null);
      }
    } catch (err) {
      if (isAccountWideDenial(err)) {
        setWizardRefused(
          ownerId,
          sessionGeneration,
          err instanceof ApiError ? err.message : 'Authorization refused.',
        );
        queryClient.removeQueries({
          queryKey: ownerPropertyQueryKeys.all(ownerId, sessionGeneration),
        });
        return;
      }
      if (mountedRef.current && !controller.signal.aborted) {
        setServerError(
          err instanceof Error
            ? err.message
            : 'Could not refresh rooms from the server. Try again.',
        );
      }
    }
  }, [activePropertyId, getBearer, isLiveAuthorized, ownerId, queryClient, sessionGeneration]);

  const syncPropertyDetail = useCallback(
    (next: OwnerPropertyDetail, capturedEpoch: number) => {
      if (!isLiveAuthorized() || !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)) {
        return;
      }
      queryClient.setQueryData(
        ownerPropertyQueryKeys.detail(ownerId, sessionGeneration, next.id),
        next,
      );
      void queryClient.invalidateQueries({
        queryKey: ownerPropertyQueryKeys.list(ownerId, sessionGeneration),
      });
    },
    [isLiveAuthorized, ownerId, queryClient, sessionGeneration],
  );

  const runWrite = useCallback(
    async <T,>(
      fn: (bearer: string, signal: AbortSignal) => Promise<T>,
      capturedEpoch: number,
    ): Promise<{ ok: true; data: T } | { ok: false; uncertain: boolean }> => {
      if (!isLiveAuthorized() || !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)) {
        return { ok: false, uncertain: false };
      }
      const bearer = getBearer();
      if (!bearer) return { ok: false, uncertain: false };
      if (!onlineManager.isOnline()) {
        setServerError('You are offline. Reconnect before saving changes.');
        return { ok: false, uncertain: false };
      }
      const boundScope = scopeRef.current;
      writeAbortRef.current?.abort();
      const controller = new AbortController();
      writeAbortRef.current = controller;
      setSaving(true);
      setServerError(null);
      setServerFields({});

      try {
        const res = await fn(bearer, controller.signal);
        if (
          !mountedRef.current ||
          scopeRef.current !== boundScope ||
          !authActiveRef.current ||
          controller.signal.aborted ||
          !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)
        ) {
          return { ok: false, uncertain: true };
        }
        return { ok: true, data: res };
      } catch (err) {
        if (isAccountWideDenial(err)) {
          handleAuthRefused(
            err instanceof ApiError
              ? err.message
              : 'You do not have permission to edit this listing.',
          );
          return { ok: false, uncertain: false };
        }
        if (
          !mountedRef.current ||
          scopeRef.current !== boundScope ||
          !authActiveRef.current ||
          !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)
        ) {
          return { ok: false, uncertain: !isPreDispatchLocalError(err) };
        }
        if (controller.signal.aborted) {
          return { ok: false, uncertain: true };
        }
        if (err instanceof ApiError) {
          setServerError(err.message);
          setServerFields(err.fields);
        } else {
          setServerError('Could not save changes. Please try again.');
        }
        return { ok: false, uncertain: isUncertainWriteError(err) };
      } finally {
        if (mountedRef.current && scopeRef.current === boundScope) {
          setSaving(false);
        }
      }
    },
    [getBearer, handleAuthRefused, isLiveAuthorized, ownerId, sessionGeneration],
  );

  const handleSaveBasic = async (payload: PropertyCreatePayload): Promise<boolean> => {
    if (!ownerId || !isLiveAuthorized()) return false;
    if (!activePropertyId) {
      if (wizardSession.createPending || wizardSession.createUncertain) return false;
      const capturedEpoch = beginCreatePending(ownerId, sessionGeneration, instanceId);
      const outcome = await runWrite(
        (bearer, signal) => createOwnerProperty(bearer, payload, signal),
        capturedEpoch,
      );
      if (!outcome.ok) {
        if (outcome.uncertain) {
          resolveCreateOutcome(ownerId, sessionGeneration, {
            status: 'uncertain',
            errorMessage:
              'Draft creation outcome could not be confirmed. Review your listings before creating another draft so duplicates are not created.',
          });
        } else {
          resolveCreateOutcome(ownerId, sessionGeneration, {
            status: 'rejected',
            errorMessage: 'Create did not complete.',
          });
        }
        return false;
      }

      const created = outcome.data;
      const isValidUuid =
        typeof created?.id === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(created.id);
      if (!created || !isValidUuid || created.owner_id !== ownerId) {
        resolveCreateOutcome(ownerId, sessionGeneration, {
          status: 'uncertain',
          errorMessage:
            'Server returned an inconsistent draft identity. Reconcile your listings before creating another draft.',
        });
        return false;
      }

      resolveCreateOutcome(ownerId, sessionGeneration, { status: 'confirmed' });
      setActivePropertyId(created.id);
      syncPropertyDetail(created, capturedEpoch);
      setStepIndex(1);
      return true;
    }

    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    const outcome = await runWrite(
      (bearer, signal) => updateOwnerPropertyBasic(bearer, activePropertyId, payload, signal),
      capturedEpoch,
    );
    if (!outcome.ok) return false;
    syncPropertyDetail(outcome.data, capturedEpoch);
    setStepIndex(1);
    return true;
  };

  const handleReconcileUncertainCreate = async () => {
    if (!ownerId || !isLiveAuthorized() || reconcilingCreate) return;
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    const bearer = getBearer();
    if (!bearer) return;
    if (!onlineManager.isOnline()) {
      setServerError('You are offline. Reconnect to load your listings.');
      return;
    }
    reconcileAbortRef.current?.abort();
    const controller = new AbortController();
    reconcileAbortRef.current = controller;
    setReconcilingCreate(true);
    setServerError(null);
    try {
      const items = await listOwnerProperties(bearer, controller.signal);
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        !isLiveAuthorized() ||
        !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)
      ) {
        return;
      }
      queryClient.setQueryData(ownerPropertyQueryKeys.list(ownerId, sessionGeneration), items);
      setRecoveredListings(items);
    } catch (err) {
      if (isAccountWideDenial(err)) {
        handleAuthRefused(err instanceof Error ? err.message : 'Authorization refused.');
        return;
      }
      if (mountedRef.current && !controller.signal.aborted) {
        setServerError(err instanceof Error ? err.message : 'Could not load listings from server.');
      }
    } finally {
      if (mountedRef.current) {
        setReconcilingCreate(false);
      }
    }
  };

  const handleSaveLocation = async (payload: PropertyLocationPayload): Promise<boolean> => {
    if (!activePropertyId || !isLiveAuthorized()) return false;
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    const outcome = await runWrite(
      (bearer, signal) => updateOwnerPropertyLocation(bearer, activePropertyId, payload, signal),
      capturedEpoch,
    );
    if (!outcome.ok) return false;
    syncPropertyDetail(outcome.data, capturedEpoch);
    setStepIndex(2);
    return true;
  };

  const handleCreateRoom = async (payload: RoomConfigurationCreatePayload): Promise<boolean> => {
    if (!activePropertyId || !ownerId || !isLiveAuthorized()) return false;
    if (
      wizardSession.roomPendingByProperty[activePropertyId] ||
      wizardSession.roomUncertainByProperty[activePropertyId]
    ) {
      return false;
    }
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    setRoomPending(ownerId, sessionGeneration, activePropertyId, true);
    const outcome = await runWrite(
      (bearer, signal) => createOwnerRoom(bearer, activePropertyId, payload, signal),
      capturedEpoch,
    );
    if (!outcome.ok) {
      if (outcome.uncertain) {
        setRoomUncertain(
          ownerId,
          sessionGeneration,
          activePropertyId,
          'Room creation outcome is uncertain. Refresh rooms from the server before retrying.',
        );
      } else {
        setRoomPending(ownerId, sessionGeneration, activePropertyId, false);
      }
      return false;
    }
    setRoomPending(ownerId, sessionGeneration, activePropertyId, false);
    const result = await propertyQuery.refetch();
    if (
      isLiveAuthorized() &&
      isOperationOwned(ownerId, sessionGeneration, capturedEpoch) &&
      result.isSuccess &&
      result.data?.id === activePropertyId
    ) {
      setRoomUncertain(ownerId, sessionGeneration, activePropertyId, null);
    }
    return true;
  };

  const handleUpdateRoom = async (
    roomId: string,
    payload: RoomConfigurationUpdatePayload,
  ): Promise<boolean> => {
    if (!activePropertyId || !ownerId || !isLiveAuthorized()) return false;
    if (
      wizardSession.roomPendingByProperty[activePropertyId] ||
      wizardSession.roomUncertainByProperty[activePropertyId]
    ) {
      return false;
    }
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    setRoomPending(ownerId, sessionGeneration, activePropertyId, true);
    const outcome = await runWrite(
      (bearer, signal) => updateOwnerRoom(bearer, activePropertyId, roomId, payload, signal),
      capturedEpoch,
    );
    if (!outcome.ok) {
      if (outcome.uncertain) {
        setRoomUncertain(
          ownerId,
          sessionGeneration,
          activePropertyId,
          'Room update outcome is uncertain. Refresh rooms from the server before retrying.',
        );
      } else {
        setRoomPending(ownerId, sessionGeneration, activePropertyId, false);
      }
      return false;
    }
    setRoomPending(ownerId, sessionGeneration, activePropertyId, false);
    const result = await propertyQuery.refetch();
    if (
      isLiveAuthorized() &&
      isOperationOwned(ownerId, sessionGeneration, capturedEpoch) &&
      result.isSuccess &&
      result.data?.id === activePropertyId
    ) {
      setRoomUncertain(ownerId, sessionGeneration, activePropertyId, null);
    }
    return true;
  };

  const handleDeactivateRoom = async (roomId: string): Promise<boolean> => {
    if (!activePropertyId || !ownerId || !isLiveAuthorized()) return false;
    if (
      wizardSession.roomPendingByProperty[activePropertyId] ||
      wizardSession.roomUncertainByProperty[activePropertyId]
    ) {
      return false;
    }
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    setRoomPending(ownerId, sessionGeneration, activePropertyId, true);
    const outcome = await runWrite(
      (bearer, signal) => deactivateOwnerRoom(bearer, activePropertyId, roomId, signal),
      capturedEpoch,
    );
    if (!outcome.ok) {
      if (outcome.uncertain) {
        setRoomUncertain(
          ownerId,
          sessionGeneration,
          activePropertyId,
          'Room deactivation outcome is uncertain. Refresh rooms from the server before retrying.',
        );
      } else {
        setRoomPending(ownerId, sessionGeneration, activePropertyId, false);
      }
      return false;
    }
    setRoomPending(ownerId, sessionGeneration, activePropertyId, false);
    const result = await propertyQuery.refetch();
    if (
      isLiveAuthorized() &&
      isOperationOwned(ownerId, sessionGeneration, capturedEpoch) &&
      result.isSuccess &&
      result.data?.id === activePropertyId
    ) {
      setRoomUncertain(ownerId, sessionGeneration, activePropertyId, null);
    }
    return true;
  };

  const handleSaveAmenities = async (amenityIds: string[]): Promise<boolean> => {
    if (!activePropertyId || !isLiveAuthorized()) return false;
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    const outcome = await runWrite(
      (bearer, signal) =>
        updateOwnerPropertyAmenities(bearer, activePropertyId, amenityIds, signal),
      capturedEpoch,
    );
    if (!outcome.ok) return false;
    syncPropertyDetail(outcome.data, capturedEpoch);
    setStepIndex(4);
    return true;
  };

  const handleSaveRules = async (payload: PropertyHouseRulesPayload): Promise<boolean> => {
    if (!activePropertyId || !isLiveAuthorized()) return false;
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    const outcome = await runWrite(
      (bearer, signal) => updateOwnerPropertyRules(bearer, activePropertyId, payload, signal),
      capturedEpoch,
    );
    if (!outcome.ok) return false;
    syncPropertyDetail(outcome.data, capturedEpoch);
    setStepIndex(5);
    return true;
  };

  const handleSubmitListing = async () => {
    if (!activePropertyId || submitting || !isLiveAuthorized()) return;
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    const bearer = getBearer();
    if (!bearer) return;
    if (!onlineManager.isOnline()) {
      setServerError('You are offline. Reconnect before submitting.');
      return;
    }
    const boundScope = scopeRef.current;
    setSubmitting(true);
    setServerError(null);
    try {
      const updated = await submitOwnerProperty(bearer, activePropertyId);
      if (
        !mountedRef.current ||
        scopeRef.current !== boundScope ||
        !authActiveRef.current ||
        !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)
      ) {
        return;
      }
      syncPropertyDetail(updated, capturedEpoch);
      setSubmittedNotice(true);
      setDirty(false);
    } catch (err) {
      if (isAccountWideDenial(err)) {
        handleAuthRefused(err instanceof ApiError ? err.message : 'Submission refused.');
        return;
      }
      if (
        !mountedRef.current ||
        scopeRef.current !== boundScope ||
        !authActiveRef.current ||
        !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)
      ) {
        return;
      }
      setServerError(err instanceof Error ? err.message : 'Could not submit property for review.');
    } finally {
      if (mountedRef.current && scopeRef.current === boundScope) {
        setSubmitting(false);
      }
    }
  };

  const handleSwitchStep = (targetIndex: number) => {
    if (targetIndex === stepIndex) return;
    confirmLeaveIfDirty(() => {
      setServerError(null);
      setStepIndex(targetIndex);
    });
  };

  if (!isAuthAuthenticated && !isRevalidating) {
    return (
      <Screen title="Property Wizard" subtitle="Checking session">
        <Skeleton />
      </Screen>
    );
  }

  if (wizardSession.refusedMessage) {
    return (
      <Screen title="Property Wizard" subtitle="Access restricted">
        <Badge label={wizardSession.refusedMessage} tone="error" />
        <Button
          label="Back to properties"
          variant="secondary"
          onPress={() => {
            allowExitRef.current = true;
            router.replace('/owner/properties');
          }}
        />
      </Screen>
    );
  }

  if (profileQuery.isLoading && !profileQuery.data && !isRevalidating) {
    return (
      <Screen title="Property Wizard" subtitle="Checking owner approval">
        <Skeleton />
      </Screen>
    );
  }

  if (profileQuery.isError && !isRevalidating) {
    return (
      <Screen title="Property Wizard" subtitle="Could not verify owner status">
        <Badge
          label={
            profileQuery.error instanceof Error
              ? profileQuery.error.message
              : 'Failed to load profile.'
          }
          tone="error"
        />
        <Button label="Retry" onPress={() => void profileQuery.refetch()} />
      </Screen>
    );
  }

  if (profileQuery.data && !isApprovedOwner && !isRevalidating) {
    return (
      <Screen title="Property Wizard" subtitle="Owner approval required">
        <Card>
          <View style={styles.section}>
            <Badge
              label="Only approved Owners can create or edit property listings."
              tone="warning"
            />
            <Button
              label="Go to Owner application"
              onPress={() => router.replace('/owner/application')}
            />
          </View>
        </Card>
      </Screen>
    );
  }

  if (activePropertyId && propertyQuery.isLoading && !property && !isRevalidating) {
    return (
      <Screen title="Property Wizard" subtitle="Loading listing draft">
        <Skeleton />
      </Screen>
    );
  }

  if (activePropertyId && propertyQuery.isError && !property && !isRevalidating) {
    return (
      <Screen title="Property Wizard" subtitle="Could not load listing">
        <Badge
          label={
            propertyQuery.error instanceof Error
              ? propertyQuery.error.message
              : 'Failed to load property.'
          }
          tone="error"
        />
        <Button label="Retry" onPress={() => void propertyQuery.refetch()} />
        <Button
          label="Back to properties"
          variant="secondary"
          onPress={() => {
            allowExitRef.current = true;
            router.replace('/owner/properties');
          }}
        />
      </Screen>
    );
  }

  if (property && !isPropertyEditable(property.status) && !isRevalidating) {
    return (
      <Screen title={property.name} subtitle={statusLabel(property.status)}>
        <Card>
          <View style={styles.section}>
            <Badge label={OWNER_EDITABLE_LISTING_NOTE} tone="info" />
            {submittedNotice ? (
              <Badge
                label="Submitted for moderation review. Check listing status here for moderation updates."
                tone="success"
              />
            ) : null}
            <Body muted>Current status: {statusLabel(property.status)}</Body>
            {property.review_notes ? (
              <Badge label={`Reviewer note: ${property.review_notes}`} tone="warning" />
            ) : null}
            {property.rejection_reason ? (
              <Badge label={`Rejection reason: ${property.rejection_reason}`} tone="error" />
            ) : null}
            {property.suspension_reason ? (
              <Badge label={`Suspension reason: ${property.suspension_reason}`} tone="error" />
            ) : null}
            <Button
              label="Back to properties"
              variant="secondary"
              onPress={() => {
                allowExitRef.current = true;
                router.replace('/owner/properties');
              }}
            />
          </View>
        </Card>
      </Screen>
    );
  }

  const currentStep = WIZARD_STEPS[stepIndex] ?? WIZARD_STEPS[0];
  const roomPending = activePropertyId
    ? Boolean(wizardSession.roomPendingByProperty[activePropertyId])
    : false;
  const roomUncertainMessage = activePropertyId
    ? (wizardSession.roomUncertainByProperty[activePropertyId] ?? null)
    : null;

  const categories = masterData.categories.data ?? [];
  const locations = masterData.locations.data ?? [];
  const catalogsLoading = masterData.categories.isLoading || masterData.locations.isLoading;
  const catalogsError = masterData.categories.isError || masterData.locations.isError;
  const hasActiveCategory = property
    ? !masterData.categories.isLoading &&
      !masterData.categories.isError &&
      categories.some((c) => c.id === property.category_id)
    : false;
  const hasActiveLocation =
    property?.location != null
      ? !masterData.locations.isLoading &&
        !masterData.locations.isError &&
        locations.some((l) => l.id === property.location?.location_id)
      : false;

  const content = (
    <Screen
      title={property ? property.name : 'New Property'}
      subtitle={`Step ${stepIndex + 1} of ${WIZARD_STEPS.length} · ${currentStep.label}`}
    >
      <View style={styles.stepStrip}>
        {WIZARD_STEPS.map((s, idx) => {
          const lockedBeforeCreate = !property && idx > 0;
          const active = idx === stepIndex;
          return (
            <Pressable
              key={s.key}
              accessibilityRole="tab"
              accessibilityLabel={`Step ${idx + 1}: ${s.label}`}
              accessibilityState={{ selected: active, disabled: lockedBeforeCreate }}
              disabled={lockedBeforeCreate || saving || submitting}
              onPress={() => handleSwitchStep(idx)}
              style={[
                styles.stepChip,
                active && styles.stepChipActive,
                lockedBeforeCreate && styles.stepChipDisabled,
              ]}
            >
              <Text style={[styles.stepChipText, active && styles.stepChipTextActive]}>
                {idx + 1}. {s.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {(wizardSession.createUncertain || (wizardSession.createPending && !saving)) &&
      !activePropertyId ? (
        <Card>
          <View style={styles.section}>
            <Badge
              label={
                wizardSession.createError ??
                'Draft creation outcome is uncertain or still pending. Load your listings to inspect whether your draft was created.'
              }
              tone="warning"
            />
            <Button
              label={reconcilingCreate ? 'Loading listings...' : 'Reconcile listings'}
              onPress={() => void handleReconcileUncertainCreate()}
              loading={reconcilingCreate}
              disabled={reconcilingCreate}
            />
            {recoveredListings !== null ? (
              <View style={styles.section}>
                <Body>
                  {recoveredListings.length === 0
                    ? 'No existing listings found on the server.'
                    : `Select your draft below (${recoveredListings.length} found) or confirm it was not created:`}
                </Body>
                {recoveredListings.map((item) => (
                  <Button
                    key={item.id}
                    label={`Open "${item.name}" (${statusLabel(item.status)})`}
                    variant="secondary"
                    onPress={() => {
                      clearCreateUncertainOnRecovery(ownerId, sessionGeneration);
                      allowExitRef.current = true;
                      router.replace(`/owner/properties/${item.id}/edit` as Href);
                    }}
                  />
                ))}
                {!wizardSession.createPending ? (
                  <Button
                    label="My draft was not created — start a new draft"
                    variant="ghost"
                    onPress={() => {
                      clearCreateUncertainOnRecovery(ownerId, sessionGeneration);
                      setRecoveredListings(null);
                    }}
                  />
                ) : (
                  <Badge
                    label="Another creation request is still in flight. Wait for it to finish before starting a new draft."
                    tone="info"
                  />
                )}
              </View>
            ) : null}
          </View>
        </Card>
      ) : null}

      {stepIndex === 0 ? (
        <Step1BasicInfo
          key={`${property?.id ?? 'new'}:${property?.updated_at ?? '0'}`}
          property={property}
          categories={categories}
          saving={saving || wizardSession.createPending}
          disabled={
            wizardSession.createPending ||
            Boolean(wizardSession.createUncertain && !activePropertyId)
          }
          serverError={serverError}
          serverFields={serverFields}
          onDirtyChange={setDirty}
          onSave={handleSaveBasic}
        />
      ) : null}

      {stepIndex === 1 && property ? (
        <Step2AddressMap
          key={`${ownerId}:${sessionGeneration}:${property.id}:${property.updated_at}`}
          property={property}
          locations={locations}
          accountScope={`${ownerId}:${sessionGeneration}`}
          getBearer={getBearer}
          saving={saving}
          disabled={false}
          serverError={serverError}
          serverFields={serverFields}
          onDirtyChange={setDirty}
          onSave={handleSaveLocation}
        />
      ) : null}

      {stepIndex === 2 && property ? (
        <Step3RoomsPricing
          property={property}
          saving={saving}
          disabled={false}
          roomPending={roomPending}
          roomUncertainMessage={roomUncertainMessage}
          serverError={serverError}
          onDirtyChange={setDirty}
          onCreateRoom={handleCreateRoom}
          onUpdateRoom={handleUpdateRoom}
          onDeactivateRoom={handleDeactivateRoom}
          onRefreshProperty={handleReconcileRooms}
          onContinue={() => handleSwitchStep(3)}
        />
      ) : null}

      {stepIndex === 3 && property ? (
        <Step4Amenities
          key={`${property.id}:${property.updated_at}`}
          property={property}
          amenities={masterData.amenities.data ?? []}
          saving={saving}
          disabled={false}
          serverError={serverError}
          onDirtyChange={setDirty}
          onSave={handleSaveAmenities}
        />
      ) : null}

      {stepIndex === 4 && property ? (
        <Step5HouseRules
          key={`${property.id}:${property.updated_at}`}
          property={property}
          saving={saving}
          disabled={false}
          serverError={serverError}
          serverFields={serverFields}
          onDirtyChange={setDirty}
          onSave={handleSaveRules}
        />
      ) : null}

      {stepIndex === 5 && property ? (
        <Step6Photos
          key={`${ownerId}:${sessionGeneration}:${property.id}`}
          property={property}
          ownerId={ownerId}
          sessionGeneration={sessionGeneration}
          isLiveAuthorized={isLiveAuthorized}
          getBearer={getBearer}
          disabled={false}
          onRefreshPhotos={handleRefreshPhotos}
          onAuthRefused={handleAuthRefused}
          onDirtyChange={setDirty}
          onContinue={() => handleSwitchStep(6)}
        />
      ) : null}

      {stepIndex === 6 && property ? (
        <Step7ReviewSubmit
          property={property}
          hasActiveCategory={hasActiveCategory}
          hasActiveLocation={hasActiveLocation}
          catalogsLoading={catalogsLoading}
          catalogsError={catalogsError}
          onRetryCatalogs={() => {
            void masterData.categories.refetch();
            void masterData.locations.refetch();
          }}
          submitting={submitting}
          disabled={false}
          serverError={serverError}
          onJumpToStep={(idx) => handleSwitchStep(idx)}
          onSubmit={handleSubmitListing}
        />
      ) : null}

      <View style={[styles.footerBar, { paddingBottom: Math.max(insets.bottom, t.spacing.md) }]}>
        <Button
          label="Back to properties"
          variant="ghost"
          onPress={handleBackNavigation}
          disabled={saving || submitting}
        />
        {stepIndex > 0 ? (
          <Button
            label="Previous step"
            variant="secondary"
            onPress={() => handleSwitchStep(Math.max(0, stepIndex - 1))}
            disabled={saving || submitting}
          />
        ) : null}
      </View>
    </Screen>
  );

  return (
    <>
      {isRevalidating ? (
        <Screen title="Property Wizard" subtitle="Revalidating session">
          <Skeleton />
        </Screen>
      ) : null}
      <View
        pointerEvents={isRevalidating ? 'none' : 'auto'}
        accessibilityElementsHidden={isRevalidating}
        importantForAccessibility={isRevalidating ? 'no-hide-descendants' : 'auto'}
        style={isRevalidating ? styles.hiddenContainer : styles.visibleContainer}
      >
        {content}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  section: { gap: t.spacing.md },
  visibleContainer: { flex: 1 },
  hiddenContainer: { display: 'none' },
  stepStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: t.spacing.sm,
  },
  stepChip: {
    paddingHorizontal: t.spacing.md,
    paddingVertical: t.spacing.sm,
    borderRadius: t.radius.full,
    borderWidth: 1,
    borderColor: t.colors.borderStrong,
    backgroundColor: t.colors.surface,
  },
  stepChipActive: {
    backgroundColor: t.colors.lavender,
    borderColor: t.colors.violet,
  },
  stepChipDisabled: {
    opacity: 0.45,
  },
  stepChipText: {
    fontFamily: t.fonts.medium,
    fontSize: 13,
    color: t.colors.charcoal,
  },
  stepChipTextActive: {
    color: t.colors.indigo,
  },
  footerBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: t.spacing.sm,
    paddingTop: t.spacing.sm,
  },
});
