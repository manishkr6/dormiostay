import React, {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Alert, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { type Href, useNavigation, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Check, ChevronLeft } from 'lucide-react-native';
import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOwnerAccess } from '../../../hooks/use-owner-access';
import { useScreenFocus } from '../../../hooks/use-screen-focus';
import { ApiError } from '../../../lib/api-client';
import { clearGeoAutocompleteCache } from '../../../lib/geo-api';
import {
  acceptListing,
  acceptRooms,
  isListingIncomplete,
  subscribeToKnownRooms,
} from '../../../lib/known-rooms';
import { usePublicMasterData } from '../../../lib/master-data-api';
import { readOwnerData, refuseIfAccountDenied, refuseOwnerAccess } from '../../../lib/owner-access';
import { ownerDashboardQueryKeys } from '../../../lib/owner-dashboard-api';
import {
  checkOwnProperty,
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
  type RoomConfiguration,
  type RoomConfigurationCreatePayload,
  type RoomConfigurationUpdatePayload,
} from '../../../lib/owner-properties-api';
import {
  beginCreatePending,
  clearCreateUncertainOnRecovery,
  getWizardSessionState,
  isOperationOwned,
  isPreDispatchLocalError,
  isUncertainWriteError,
  markCreateInterruptedOnUnmount,
  resolveCreateOutcome,
  setRoomPending,
  setRoomUncertain,
} from '../../../lib/owner-wizard-session';
import { canonicalId } from '../../../lib/response-validation';
import { useAuth } from '../../../providers/auth-context';
import { tokens as t } from '../../../theme';
import { Screen } from '../../screen';
import { OwnerRefusal } from '../OwnerAccessNotice';
import { Badge, Body, Button, Card, Skeleton } from '../../ui';
import { WizardActionButton, WizardBanner, WizardCard } from './wizard-ui';
import { Step1BasicInfo } from './Step1BasicInfo';
import { Step2AddressMap } from './Step2AddressMap';
import { Step3RoomsPricing } from './Step3RoomsPricing';
import { Step4Amenities } from './Step4Amenities';
import { Step5HouseRules } from './Step5HouseRules';
import { Step6Photos } from './Step6Photos';
import { Step7ReviewSubmit } from './Step7ReviewSubmit';

const INCOMPLETE_LISTING =
  'The latest listing from the server is missing a room, so the last complete copy is shown. Refresh rooms from the server before saving or submitting.';

const ROOMS_STEP = WIZARD_STEPS.findIndex((step) => step.key === 'rooms');

export interface OwnerWizardWorkspaceProps {
  propertyId?: string | undefined;
}

export function OwnerWizardWorkspace({ propertyId }: OwnerWizardWorkspaceProps) {
  // A link may write the id in another case. Locks, cached data and requests use one form.
  const initialPropertyId = propertyId && canonicalId(propertyId);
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
  const [mapDragging, setMapDragging] = useState(false);
  const [isFocused, setIsFocused] = useState(() => {
    const navWithFocus = navigation as unknown as { isFocused?: () => boolean };
    return navWithFocus.isFocused ? navWithFocus.isFocused() : true;
  });

  const writeAbortRef = useRef<AbortController | null>(null);
  const resumeInitializedForRef = useRef<string | null>(null);
  const allowExitRef = useRef(false);
  const reconcileAbortRef = useRef<AbortController | null>(null);
  const roomReconcileAbortRef = useRef<AbortController | null>(null);
  const focusReadAbortRef = useRef<AbortController | null>(null);
  const stepScrollRef = useRef<ScrollView | null>(null);
  const writesInFlightRef = useRef(0);
  const completedReadsRef = useRef(0);
  const updatesBeforeWriteRef = useRef(0);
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
      focusReadAbortRef.current?.abort();
      markCreateInterruptedOnUnmount(ownerId, sessionGeneration, instanceId);
      clearGeoAutocompleteCache(ownerId || undefined);
    };
  }, [instanceId, isAuthAuthenticated, ownerId, sessionGeneration, sessionScope]);

  const revalidatingRef = useRef(isRevalidating);
  const settledWaitersRef = useRef<(() => void)[]>([]);
  /** Waits for a running session check to end. Callers must then check authorization themselves. */
  const whenSessionSettled = useCallback(
    (): Promise<void> =>
      revalidatingRef.current
        ? new Promise((resolve) => settledWaitersRef.current.push(resolve))
        : Promise.resolve(),
    [],
  );
  // Declared after the effect above, so that waiters see the outcome of the check.
  useEffect(() => {
    revalidatingRef.current = isRevalidating;
    if (!isRevalidating) settledWaitersRef.current.splice(0).forEach((resume) => resume());
  }, [isRevalidating]);
  // Another user, a sign-out or a revoked session closes this wizard: nobody may wait for it.
  useEffect(
    () => () => {
      revalidatingRef.current = false;
      settledWaitersRef.current.splice(0).forEach((resume) => resume());
    },
    [],
  );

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

  const access = useOwnerAccess();
  const { scope, session: wizardSession, profileQuery, approved: isApprovedOwner } = access;

  useEffect(() => {
    if (!isFocused || !isAuthAuthenticated || !isApprovedOwner) return undefined;
    setStatusBarStyle('light');
    return () => setStatusBarStyle('dark');
  }, [isApprovedOwner, isAuthAuthenticated, isFocused]);

  // A refusal unmounts the open step, so its unsaved flag and errors describe nothing any more.
  const [seenRefused, setSeenRefused] = useState(access.refused);
  if (seenRefused !== access.refused) {
    setSeenRefused(access.refused);
    setDirty(false);
    setServerError(null);
  }

  const masterData = usePublicMasterData(['categories', 'locations', 'amenities']);

  /** Reads the listing. An answer behind what any Owner screen already showed is unusable. */
  const readListing = useCallback(
    async (propertyId: string, signal: AbortSignal) => {
      const detail = await readOwnerData(scope, getBearer, (token) =>
        getOwnerProperty(token, ownerId, propertyId, signal),
      );
      acceptListing(scope, detail);
      return detail;
    },
    [getBearer, ownerId, scope],
  );

  const propertyQuery = useQuery({
    queryKey: ownerPropertyQueryKeys.detail(ownerId, sessionGeneration, activePropertyId ?? ''),
    enabled: Boolean(activePropertyId && isAuthAuthenticated && ownerId && isApprovedOwner),
    retry: false,
    networkMode: 'always',
    // The listing may have changed in the Availability tab or on another device.
    refetchOnMount: 'always',
    queryFn: async ({ signal }) => {
      const detail = await readListing(activePropertyId!, signal);
      completedReadsRef.current += 1;
      return detail;
    },
  });

  // A saved bed count discards a listing read that is still out, and the query then reports its
  // previous copy as a success. Join the read that replaces it, and accept only a completed one.
  const { refetch } = propertyQuery;
  const refetchProperty = useCallback(async () => {
    const completed = completedReadsRef.current;
    let result = await refetch();
    if (result.isSuccess && completedReadsRef.current === completed)
      result = await refetch({ cancelRefetch: false });
    const isSuccess = result.isSuccess && completedReadsRef.current !== completed;
    return { isSuccess, data: result.data };
  }, [refetch]);

  /** Changes whenever the loaded listing does, which shows if something overtook a request. */
  const detailUpdates = useCallback(
    () =>
      activePropertyId
        ? (queryClient.getQueryState(
            ownerPropertyQueryKeys.detail(ownerId, sessionGeneration, activePropertyId),
          )?.dataUpdateCount ?? 0)
        : 0,
    [activePropertyId, ownerId, queryClient, sessionGeneration],
  );

  const property = propertyQuery.data ?? null;

  const roomsIncomplete = useSyncExternalStore(subscribeToKnownRooms, () =>
    isListingIncomplete(scope, activePropertyId),
  );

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

  // Returning to the wizard re-reads the listing, so a room is not edited from an old copy. The
  // result is dropped if anything newer happened meanwhile, or if it would reset a step that holds
  // unsaved input. The rooms step keeps its own form, and warns when its room changed.
  const keepsInputRef = useRef(true);
  useEffect(() => {
    keepsInputRef.current = !dirty || stepIndex === ROOMS_STEP;
  }, [dirty, stepIndex]);
  useScreenFocus(() => {
    if (!activePropertyId || !isApprovedOwner || !isLiveAuthorized()) return;
    const queryKey = ownerPropertyQueryKeys.detail(ownerId, sessionGeneration, activePropertyId);
    const before = queryClient.getQueryState(queryKey);
    if (!before?.data || before.fetchStatus !== 'idle' || writesInFlightRef.current > 0) return;
    focusReadAbortRef.current?.abort();
    const controller = new AbortController();
    focusReadAbortRef.current = controller;
    readListing(activePropertyId, controller.signal).then(
      (fresh) => {
        const now = queryClient.getQueryState(queryKey);
        if (
          !controller.signal.aborted &&
          keepsInputRef.current &&
          now?.fetchStatus === 'idle' &&
          now.dataUpdateCount === before.dataUpdateCount
        )
          queryClient.setQueryData(queryKey, fresh);
      },
      () => {
        // The loaded copy stays; every save still reports its own errors.
      },
    );
  });

  const handleAuthRefused = useCallback(
    (message: string, code: string | null) => refuseOwnerAccess(scope, message, code),
    [scope],
  );

  const handleRefreshPhotos = useCallback(async (): Promise<OwnerPropertyDetail | null> => {
    if (!activePropertyId || !ownerId || !isLiveAuthorized()) return null;
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    const result = await refetchProperty();
    if (!isLiveAuthorized() || !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)) {
      return null;
    }
    return result.isSuccess ? (result.data ?? null) : null;
  }, [activePropertyId, isLiveAuthorized, ownerId, refetchProperty, sessionGeneration]);

  const handleReconcileRooms = useCallback(async () => {
    if (!activePropertyId || !ownerId || !isLiveAuthorized()) return;
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    const bearer = getBearer();
    if (!bearer) return;
    roomReconcileAbortRef.current?.abort();
    const controller = new AbortController();
    roomReconcileAbortRef.current = controller;
    setServerError(null);
    const updates = detailUpdates();
    try {
      const fresh = await getOwnerProperty(bearer, ownerId, activePropertyId, controller.signal);
      if (
        !mountedRef.current ||
        controller.signal.aborted ||
        !isLiveAuthorized() ||
        !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)
      ) {
        return;
      }
      if (detailUpdates() !== updates) {
        setServerError('This listing changed while it was loading. Refresh it again.');
        return;
      }
      acceptListing(scope, fresh);
      queryClient.setQueryData(
        ownerPropertyQueryKeys.detail(ownerId, sessionGeneration, activePropertyId),
        fresh,
      );
      setRoomUncertain(ownerId, sessionGeneration, activePropertyId, null);
    } catch (err) {
      if (refuseIfAccountDenied(scope, capturedEpoch, err)) return;
      if (mountedRef.current && !controller.signal.aborted) {
        setServerError(
          err instanceof Error
            ? err.message
            : 'Could not refresh rooms from the server. Try again.',
        );
      }
    }
  }, [
    activePropertyId,
    detailUpdates,
    getBearer,
    isLiveAuthorized,
    ownerId,
    queryClient,
    scope,
    sessionGeneration,
  ]);

  /** Marks what other Owner screens show as outdated after a write that did or may have landed. */
  const invalidateOwnerSummaries = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: ownerDashboardQueryKeys.all(ownerId, sessionGeneration),
    });
    void queryClient.invalidateQueries({
      queryKey: ownerPropertyQueryKeys.list(ownerId, sessionGeneration),
    });
  }, [ownerId, queryClient, sessionGeneration]);

  const syncPropertyDetail = useCallback(
    (next: OwnerPropertyDetail, capturedEpoch: number) => {
      if (!isLiveAuthorized() || !isOperationOwned(ownerId, sessionGeneration, capturedEpoch)) {
        return;
      }
      // These writes never change rooms. If the loaded listing changed while one was out, or the
      // answer leaves out or contradicts a known room, the loaded rooms stay.
      let overtaken = detailUpdates() !== updatesBeforeWriteRef.current;
      try {
        acceptListing(scope, next);
      } catch {
        overtaken = true;
      }
      queryClient.setQueryData<OwnerPropertyDetail>(
        ownerPropertyQueryKeys.detail(ownerId, sessionGeneration, next.id),
        (loaded) =>
          loaded && overtaken
            ? {
                ...next,
                rooms: loaded.rooms,
                last_availability_update_at: loaded.last_availability_update_at,
              }
            : next,
      );
    },
    [detailUpdates, isLiveAuthorized, ownerId, queryClient, scope, sessionGeneration],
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

      focusReadAbortRef.current?.abort();
      writesInFlightRef.current += 1;
      updatesBeforeWriteRef.current = detailUpdates();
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
        if (refuseIfAccountDenied(scope, capturedEpoch, err)) {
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
        writesInFlightRef.current -= 1;
        invalidateOwnerSummaries();
        if (mountedRef.current && scopeRef.current === boundScope) {
          setSaving(false);
        }
      }
    },
    [
      detailUpdates,
      getBearer,
      invalidateOwnerSummaries,
      isLiveAuthorized,
      ownerId,
      scope,
      sessionGeneration,
    ],
  );

  /** The answer to a listing write, only if it is the listing that was written. */
  const ownAnswer = (answer: OwnerPropertyDetail) =>
    checkOwnProperty(answer, ownerId, activePropertyId ?? '');

  /** The answer to a room change, only if no newer state of that room is known already. */
  const newestAnswer = (answer: RoomConfiguration) => {
    acceptRooms(scope, [answer]);
    return answer;
  };

  const handleSaveBasic = async (payload: PropertyCreatePayload): Promise<boolean> => {
    if (!ownerId || !isLiveAuthorized()) return false;
    if (!activePropertyId) {
      if (wizardSession.createPending || wizardSession.createUncertain) return false;
      const capturedEpoch = beginCreatePending(ownerId, sessionGeneration, instanceId);
      const outcome = await runWrite(
        (bearer, signal) => createOwnerProperty(bearer, ownerId, payload, signal),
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
      resolveCreateOutcome(ownerId, sessionGeneration, { status: 'confirmed' });
      setActivePropertyId(canonicalId(created.id));
      syncPropertyDetail(created, capturedEpoch);
      setStepIndex(1);
      return true;
    }

    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    const outcome = await runWrite(
      (bearer, signal) =>
        updateOwnerPropertyBasic(bearer, activePropertyId, payload, signal).then(ownAnswer),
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
      const items = await listOwnerProperties(bearer, ownerId, controller.signal);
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
      if (refuseIfAccountDenied(scope, capturedEpoch, err)) return;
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
      (bearer, signal) =>
        updateOwnerPropertyLocation(bearer, activePropertyId, payload, signal).then(ownAnswer),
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
      wizardSession.roomUncertainByProperty[activePropertyId] ||
      isListingIncomplete(scope, activePropertyId)
    ) {
      return false;
    }
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    setRoomPending(ownerId, sessionGeneration, activePropertyId, true);
    const outcome = await runWrite(
      (bearer, signal) =>
        createOwnerRoom(bearer, activePropertyId, payload, property?.rooms ?? [], signal).then(
          newestAnswer,
        ),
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
    const result = await refetchProperty();
    if (
      isLiveAuthorized() &&
      isOperationOwned(ownerId, sessionGeneration, capturedEpoch) &&
      result.isSuccess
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
      wizardSession.roomUncertainByProperty[activePropertyId] ||
      isListingIncomplete(scope, activePropertyId)
    ) {
      return false;
    }
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    setRoomPending(ownerId, sessionGeneration, activePropertyId, true);
    const outcome = await runWrite(
      (bearer, signal) =>
        updateOwnerRoom(bearer, activePropertyId, roomId, payload, signal).then(newestAnswer),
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
    const result = await refetchProperty();
    if (
      isLiveAuthorized() &&
      isOperationOwned(ownerId, sessionGeneration, capturedEpoch) &&
      result.isSuccess
    ) {
      setRoomUncertain(ownerId, sessionGeneration, activePropertyId, null);
    }
    return true;
  };

  const handleDeactivateRoom = async (roomId: string): Promise<boolean> => {
    if (!activePropertyId || !ownerId || !isLiveAuthorized()) return false;
    if (
      wizardSession.roomPendingByProperty[activePropertyId] ||
      wizardSession.roomUncertainByProperty[activePropertyId] ||
      isListingIncomplete(scope, activePropertyId)
    ) {
      return false;
    }
    const capturedEpoch = getWizardSessionState(ownerId, sessionGeneration).opEpoch;
    setRoomPending(ownerId, sessionGeneration, activePropertyId, true);
    const outcome = await runWrite(
      (bearer, signal) =>
        deactivateOwnerRoom(bearer, activePropertyId, roomId, signal).then(newestAnswer),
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
    const result = await refetchProperty();
    if (
      isLiveAuthorized() &&
      isOperationOwned(ownerId, sessionGeneration, capturedEpoch) &&
      result.isSuccess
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
        updateOwnerPropertyAmenities(bearer, activePropertyId, amenityIds, signal).then(ownAnswer),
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
      (bearer, signal) =>
        updateOwnerPropertyRules(bearer, activePropertyId, payload, signal).then(ownAnswer),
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
    if (isListingIncomplete(scope, activePropertyId)) {
      setServerError(`${INCOMPLETE_LISTING} You can do this in Rooms & Pricing.`);
      return;
    }
    const boundScope = scopeRef.current;
    setSubmitting(true);
    setServerError(null);
    focusReadAbortRef.current?.abort();
    writesInFlightRef.current += 1;
    updatesBeforeWriteRef.current = detailUpdates();
    try {
      const updated = ownAnswer(await submitOwnerProperty(bearer, activePropertyId));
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
      if (refuseIfAccountDenied(scope, capturedEpoch, err)) return;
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
      writesInFlightRef.current -= 1;
      invalidateOwnerSummaries();
      if (mountedRef.current && scopeRef.current === boundScope) {
        setSubmitting(false);
      }
    }
  };

  useEffect(() => {
    const offset = Math.max(0, (stepIndex - 1) * 130);
    stepScrollRef.current?.scrollTo({ x: offset, animated: true });
  }, [stepIndex]);

  const handleSwitchStep = (targetIndex: number) => {
    if (targetIndex === stepIndex) return;
    confirmLeaveIfDirty(() => {
      setMapDragging(false);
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

  if (access.refused) {
    return (
      <Screen title="Property Wizard" subtitle="Access restricted">
        <OwnerRefusal access={access} />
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
      <View style={styles.root}>
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 20) },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.hero, { paddingTop: Math.max(insets.top, 14) + 6 }]}>
            <View style={styles.heroTopRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Back to properties"
                onPress={() => {
                  allowExitRef.current = true;
                  router.replace('/owner/properties');
                }}
                style={styles.backCircle}
              >
                <ArrowLeft size={19} color="#ffffff" accessible={false} />
              </Pressable>
              <View style={styles.heroTitleCol}>
                <Text accessibilityRole="header" style={styles.heroTitle} numberOfLines={1}>
                  {property.name}
                </Text>
                <Text style={styles.heroSubtitle}>{statusLabel(property.status)}</Text>
              </View>
              <View style={styles.heroStatusPill}>
                <Text style={styles.heroStatusText}>{statusLabel(property.status)}</Text>
              </View>
            </View>
          </View>

          <View style={styles.wizardBody}>
            <WizardCard>
              <WizardBanner label={OWNER_EDITABLE_LISTING_NOTE} tone="info" />
              {submittedNotice ? (
                <WizardBanner
                  label="Submitted for moderation review. Check listing status here for moderation updates."
                  tone="success"
                />
              ) : null}
              <Body muted>Current status: {statusLabel(property.status)}</Body>
              {property.review_notes ? (
                <WizardBanner label={`Reviewer note: ${property.review_notes}`} tone="warning" />
              ) : null}
              {property.rejection_reason ? (
                <WizardBanner
                  label={`Rejection reason: ${property.rejection_reason}`}
                  tone="error"
                />
              ) : null}
              {property.suspension_reason ? (
                <WizardBanner
                  label={`Suspension reason: ${property.suspension_reason}`}
                  tone="error"
                />
              ) : null}
              <WizardActionButton
                label="Back to properties"
                variant="secondary"
                icon={(color) => <ChevronLeft size={16} color={color} accessible={false} />}
                onPress={() => {
                  allowExitRef.current = true;
                  router.replace('/owner/properties');
                }}
              />
            </WizardCard>
          </View>
        </ScrollView>
      </View>
    );
  }

  const currentStep = WIZARD_STEPS[stepIndex] ?? WIZARD_STEPS[0];
  const roomPending = activePropertyId
    ? Boolean(wizardSession.roomPendingByProperty[activePropertyId])
    : false;
  const roomUncertainMessage =
    (activePropertyId && wizardSession.roomUncertainByProperty[activePropertyId]) ||
    (roomsIncomplete ? INCOMPLETE_LISTING : null);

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

  const stepCompleted = [
    Boolean(property && property.name.trim().length >= 3),
    Boolean(property?.location),
    Boolean(property && property.rooms.some((r) => r.is_active)),
    Boolean(property && property.amenity_ids.length > 0),
    Boolean(
      property &&
      property.gender_policy !== null &&
      property.food_policy !== null &&
      property.visitor_policy !== null &&
      property.smoking_policy !== null,
    ),
    Boolean(property && property.images.some((img) => img.is_active)),
    false,
  ];
  const progressPct = Math.round(((stepIndex + 1) / WIZARD_STEPS.length) * 100);

  const content = (
    <View style={styles.root}>
      <ScrollView
        scrollEnabled={!(stepIndex === 1 && mapDragging)}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 20) },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Solid Deep Navy curved hero header (no purple glow) */}
        <View style={[styles.hero, { paddingTop: Math.max(insets.top, 14) + 6 }]}>
          <View style={styles.heroTopRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back to properties"
              disabled={saving || submitting}
              onPress={handleBackNavigation}
              style={styles.backCircle}
            >
              <ArrowLeft size={19} color="#ffffff" accessible={false} />
            </Pressable>
            <View style={styles.heroTitleCol}>
              <Text accessibilityRole="header" style={styles.heroTitle} numberOfLines={1}>
                {property ? property.name : 'New Property'}
              </Text>
              <Text style={styles.heroSubtitle}>
                Step {stepIndex + 1} of {WIZARD_STEPS.length} · {currentStep.label}
              </Text>
            </View>
            <View style={styles.heroStatusPill}>
              <Text style={styles.heroStatusText}>
                {property ? statusLabel(property.status) : 'New draft'}
              </Text>
            </View>
          </View>

          <View style={styles.heroProgressTrack}>
            <View style={[styles.heroProgressFill, { width: `${progressPct}%` }]} />
          </View>
        </View>

        {/* Scrollable horizontal step pills */}
        <ScrollView
          ref={stepScrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.stepStrip}
        >
          {WIZARD_STEPS.map((s, idx) => {
            const lockedBeforeCreate = !property && idx > 0;
            const active = idx === stepIndex;
            const done = Boolean(stepCompleted[idx]) && !active;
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
                  done && styles.stepChipDone,
                  lockedBeforeCreate && styles.stepChipDisabled,
                ]}
              >
                <View
                  style={[
                    styles.stepNum,
                    active && styles.stepNumActive,
                    done && styles.stepNumDone,
                  ]}
                >
                  {done ? (
                    <Check size={11} color="#ffffff" strokeWidth={3} accessible={false} />
                  ) : (
                    <Text style={[styles.stepNumText, active && styles.stepNumTextActive]}>
                      {idx + 1}
                    </Text>
                  )}
                </View>
                <Text
                  style={[
                    styles.stepChipText,
                    active && styles.stepChipTextActive,
                    done && styles.stepChipTextDone,
                  ]}
                >
                  {s.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.wizardBody}>
          {(wizardSession.createUncertain || (wizardSession.createPending && !saving)) &&
          !activePropertyId ? (
            <WizardCard>
              <WizardBanner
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
                    <WizardBanner
                      label="Another creation request is still in flight. Wait for it to finish before starting a new draft."
                      tone="info"
                    />
                  )}
                </View>
              ) : null}
            </WizardCard>
          ) : null}

          {stepIndex === 0 ? (
            <Step1BasicInfo
              key={`${property?.id ?? 'new'}:${property?.updated_at ?? '0'}`}
              property={property}
              categories={categories}
              categoriesLoading={masterData.categories.isLoading}
              categoriesError={masterData.categories.isError}
              onRetryCategories={() => void masterData.categories.refetch()}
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
              locationsLoading={masterData.locations.isLoading}
              locationsError={masterData.locations.isError}
              onRetryLocations={() => void masterData.locations.refetch()}
              onMapInteractionChange={setMapDragging}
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
              amenitiesLoading={masterData.amenities.isLoading}
              amenitiesError={masterData.amenities.isError}
              onRetryAmenities={() => void masterData.amenities.refetch()}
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
              whenSessionSettled={whenSessionSettled}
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

          <View style={styles.footerBar}>
            <WizardActionButton
              label="Back to properties"
              variant="ghost"
              icon={(color) => <ChevronLeft size={15} color={color} accessible={false} />}
              onPress={handleBackNavigation}
              disabled={saving || submitting}
            />
            {stepIndex > 0 ? (
              <WizardActionButton
                label="Previous step"
                variant="secondary"
                icon={(color) => <ArrowLeft size={15} color={color} accessible={false} />}
                onPress={() => handleSwitchStep(Math.max(0, stepIndex - 1))}
                disabled={saving || submitting}
              />
            ) : null}
          </View>
        </View>
      </ScrollView>
    </View>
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
  root: {
    flex: 1,
    backgroundColor: '#f6f6fb',
  },
  scrollContent: {
    paddingBottom: 24,
  },
  hero: {
    backgroundColor: t.colors.navy,
    paddingHorizontal: 14,
    paddingBottom: 18,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    gap: 14,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitleCol: {
    flex: 1,
    gap: 1,
  },
  heroTitle: {
    fontFamily: t.fonts.heading,
    fontSize: 20,
    lineHeight: 25,
    color: '#ffffff',
  },
  heroSubtitle: {
    fontFamily: t.fonts.body,
    fontSize: 12.5,
    color: 'rgba(255,255,255,0.78)',
  },
  heroStatusPill: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  heroStatusText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    color: '#ffffff',
  },
  heroProgressTrack: {
    height: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.18)',
    overflow: 'hidden',
  },
  heroProgressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: '#34d399',
  },
  wizardBody: {
    paddingHorizontal: 12,
    paddingTop: 12,
    gap: 14,
  },
  section: { gap: t.spacing.md },
  visibleContainer: { flex: 1 },
  hiddenContainer: { display: 'none' },
  stepStrip: {
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 2,
    gap: 8,
  },
  stepChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 6,
    paddingRight: 12,
    paddingVertical: 6,
    minHeight: 36,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#e8e6f2',
    backgroundColor: '#ffffff',
  },
  stepChipActive: {
    backgroundColor: t.colors.navy,
    borderColor: t.colors.navy,
  },
  stepChipDone: {
    backgroundColor: '#f0fdf4',
    borderColor: '#bbf7d0',
  },
  stepChipDisabled: {
    opacity: 0.45,
  },
  stepNum: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumActive: {
    backgroundColor: t.colors.violet,
  },
  stepNumDone: {
    backgroundColor: '#059669',
  },
  stepNumText: {
    fontFamily: t.fonts.bold,
    fontSize: 11,
    color: t.colors.navy,
  },
  stepNumTextActive: {
    color: '#ffffff',
  },
  stepChipText: {
    fontFamily: t.fonts.bold,
    fontSize: 12.5,
    color: t.colors.navy,
  },
  stepChipTextActive: {
    color: '#ffffff',
  },
  stepChipTextDone: {
    color: '#166534',
  },
  footerBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: t.spacing.sm,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e2e0ee',
  },
});
