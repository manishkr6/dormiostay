import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CloudOff,
  Loader2,
  Lock,
  Save,
} from 'lucide-react';
import { Link, useBlocker, useNavigate, useParams } from 'react-router';
import { BrandWordmark } from '../../components/brand/BrandWordmark';
import { PageHead } from '../../components/seo/PageHead';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { ErrorState } from '../../components/ui/error-state';
import { Skeleton } from '../../components/ui/skeleton';
import {
  Step1BasicInfo,
  type Step1BasicValues,
} from '../../components/property/wizard/Step1BasicInfo';
import {
  Step2AddressMap,
  type Step2LocationValues,
} from '../../components/property/wizard/Step2AddressMap';
import { Step3RoomsPricing } from '../../components/property/wizard/Step3RoomsPricing';
import { Step4Amenities } from '../../components/property/wizard/Step4Amenities';
import {
  Step5HouseRules,
  type Step5RulesValues,
} from '../../components/property/wizard/Step5HouseRules';
import { Step6Photos } from '../../components/property/wizard/Step6Photos';
import { Step7ReviewSubmit } from '../../components/property/wizard/Step7ReviewSubmit';
import { ApiError, isTransientError } from '../../lib/api-client';
import { useAuth } from '../../lib/auth-store';
import { clearGeoAutocompleteCache } from '../../lib/geo-api';
import { usePublicMasterData } from '../../lib/master-data-api';
import { getMyProfileApi } from '../../lib/profile-api';
import {
  WIZARD_STEPS,
  addOwnerPropertyRoom,
  basicStepSchema,
  clearWizardStepHintsForOwner,
  createOwnerPropertyDraft,
  getOwnerProperty,
  houseRulesSchema,
  isPropertyEditable,
  locationStepSchema,
  ownerPropertiesQueryKey,
  ownerPropertyDetailQueryKey,
  readWizardStepHint,
  removeOwnerPropertyRoom,
  resolveDeterministicResumeStep,
  setOwnerPropertyAmenities,
  setOwnerPropertyHouseRules,
  setOwnerPropertyLocation,
  submitOwnerProperty,
  updateOwnerPropertyBasicStep,
  updateOwnerPropertyRoom,
  writeWizardStepHint,
  type OwnerPropertyDetail,
  type WizardStepNumber,
} from '../../lib/properties-api';
import type { PropertyImageRecord } from '../../lib/property-images-api';
import { useToast } from '../../lib/toast-context';
import { cn } from '../../lib/utils';

type SaveState = 'idle' | 'unsaved' | 'saving' | 'saved' | 'error';

const propertyIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function createMayHaveSucceeded(error: unknown) {
  return (
    !(error instanceof ApiError) ||
    error.status < 400 ||
    error.status === 408 ||
    error.status >= 500
  );
}

export function OwnerPropertyWizardPage() {
  const { user, status } = useAuth();
  const { propertyId } = useParams<{ propertyId?: string }>();
  if (propertyId && !propertyIdPattern.test(propertyId))
    return (
      <Link to="/owner/properties">Invalid property identifier. Return to your properties</Link>
    );
  if (status !== 'authenticated' || user?.role !== 'owner') return null;

  return (
    <WizardWorkspace
      key={JSON.stringify([user.id, propertyId])}
      ownerId={user.id}
      userStatus={user.status}
      routePropertyId={propertyId ?? null}
    />
  );
}

function emptyStep1(prop: OwnerPropertyDetail | null): Step1BasicValues {
  return {
    name: prop?.name ?? '',
    category_id: prop?.category_id ?? '',
    description: prop?.description ?? '',
  };
}

function emptyStep2(prop: OwnerPropertyDetail | null): Step2LocationValues {
  return {
    location_id: prop?.location?.location_id ?? '',
    private_full_address: prop?.location?.private_full_address ?? '',
    public_address_text: prop?.location?.public_address_text ?? '',
    landmark: prop?.location?.landmark ?? '',
    latitude: prop?.location ? String(prop.location.latitude) : '',
    longitude: prop?.location ? String(prop.location.longitude) : '',
    show_exact_location: prop?.location?.show_exact_location ?? false,
  };
}

function emptyStep5(prop: OwnerPropertyDetail | null): Step5RulesValues {
  return {
    gender_policy: prop?.gender_policy ?? null,
    food_policy: prop?.food_policy ?? null,
    visitor_policy: prop?.visitor_policy ?? null,
    smoking_policy: prop?.smoking_policy ?? null,
    curfew_time: prop?.curfew_time ?? '',
  };
}

function WizardWorkspace({
  ownerId,
  userStatus,
  routePropertyId,
}: {
  ownerId: string;
  userStatus: string;
  routePropertyId: string | null;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const showToast = useToast();

  const lifetimeRef = useRef(new AbortController());
  const contextSeqRef = useRef(0);
  const createInFlightRef = useRef<Promise<OwnerPropertyDetail> | null>(null);
  const leavingAfterSave = useRef(false);
  const [createUncertain, setCreateUncertain] = useState(false);
  const [isSubmittingProperty, setIsSubmittingProperty] = useState(false);
  const submitInFlight = useRef(false);
  const [submitPropertyError, setSubmitPropertyError] = useState<string | null>(null);
  const [roomUncertain, setRoomUncertain] = useState(false);
  const [roomPending, setRoomPending] = useState(false);
  const stepHeadingRef = useRef<HTMLHeadingElement | null>(null);

  useLayoutEffect(() => {
    const controller = new AbortController();
    lifetimeRef.current = controller;
    contextSeqRef.current += 1;
    return () => {
      contextSeqRef.current += 1;
      controller.abort();
      clearGeoAutocompleteCache();
      clearWizardStepHintsForOwner(ownerId);
    };
  }, [ownerId]);

  const profileQuery = useQuery({
    queryKey: ['owner', ownerId, 'profile'],
    queryFn: ({ signal }) => getMyProfileApi(signal),
    retry: false,
  });
  const applicationStatus = profileQuery.data?.account.owner_application_status ?? null;
  // A failed refresh keeps the last answer, so the step that is being filled in stays open.
  const profileFailed =
    profileQuery.isError && !(profileQuery.data && isTransientError(profileQuery.error));
  const isApprovedOwner =
    userStatus === 'active' && !profileFailed && applicationStatus === 'approved';

  const masterData = usePublicMasterData(['categories', 'locations', 'amenities']);

  const propertyQuery = useQuery({
    enabled: Boolean(routePropertyId) && !profileQuery.isLoading && isApprovedOwner,
    queryKey: ownerPropertyDetailQueryKey(ownerId, routePropertyId ?? 'new'),
    queryFn: ({ signal }) => getOwnerProperty(routePropertyId!, signal),
    retry: false,
  });

  const property = routePropertyId ? (propertyQuery.data ?? null) : null;
  const activePropertyId = property?.id ?? routePropertyId;

  const [stepOverride, setStepOverride] = useState<WizardStepNumber | null>(null);
  const [step1Draft, setStep1Draft] = useState<Step1BasicValues | null>(null);
  const [step1Errors, setStep1Errors] = useState<Partial<Record<keyof Step1BasicValues, string>>>(
    {},
  );

  const [step2Draft, setStep2Draft] = useState<Step2LocationValues | null>(null);
  const [step2Errors, setStep2Errors] = useState<
    Partial<Record<keyof Step2LocationValues, string>>
  >({});

  const [amenityIdsDraft, setAmenityIdsDraft] = useState<string[] | null>(null);
  const [step3Error, setStep3Error] = useState<string | null>(null);
  const [step4Error, setStep4Error] = useState<string | null>(null);

  const [step5Draft, setStep5Draft] = useState<Step5RulesValues | null>(null);
  const [step5Errors, setStep5Errors] = useState<Partial<Record<keyof Step5RulesValues, string>>>(
    {},
  );

  const [photosPendingWork, setPhotosPendingWork] = useState(false);
  const [photosWarning, setPhotosWarning] = useState<string | null>(null);

  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);

  const step1 = step1Draft ?? emptyStep1(property);
  const step2 = step2Draft ?? emptyStep2(property);
  const amenityIds = amenityIdsDraft ?? property?.amenity_ids ?? [];
  const step5 = step5Draft ?? emptyStep5(property);
  const step: WizardStepNumber =
    property && !isPropertyEditable(property.status)
      ? 7
      : (stepOverride ??
        (property
          ? (readWizardStepHint(ownerId, property.id) ?? resolveDeterministicResumeStep(property))
          : 1));

  useEffect(() => {
    if (activePropertyId && property && isPropertyEditable(property.status)) {
      writeWizardStepHint(ownerId, activePropertyId, step);
    }
  }, [ownerId, activePropertyId, property, step]);

  function updateCachedProperty(next: OwnerPropertyDetail) {
    const queryKey = ownerPropertyDetailQueryKey(ownerId, next.id);
    // A background read that is still in flight may hold the version before this save.
    void queryClient.cancelQueries({ queryKey, exact: true });
    queryClient.setQueryData(queryKey, next);
    queryClient.setQueryData<OwnerPropertyDetail[]>(ownerPropertiesQueryKey(ownerId), (prev) => {
      if (!prev) return undefined;
      const exists = prev.some((item) => item.id === next.id);
      return exists ? prev.map((item) => (item.id === next.id ? next : item)) : [next, ...prev];
    });
  }

  async function saveCurrentStep(
    targetStep: WizardStepNumber,
    exitAfterSave = false,
  ): Promise<boolean> {
    if (property && !isPropertyEditable(property.status)) {
      return true;
    }

    if (
      (targetStep === 1 && property && !step1Draft) ||
      (targetStep === 2 && (property?.location || (exitAfterSave && property)) && !step2Draft) ||
      (targetStep === 4 && !amenityIdsDraft) ||
      (targetStep === 5 && !step5Draft)
    )
      return true;
    setSaveError(null);
    const seqAtStart = contextSeqRef.current;

    if (targetStep === 1) {
      const parsed = basicStepSchema.safeParse({
        name: step1.name,
        category_id: step1.category_id,
        description: step1.description.trim() || undefined,
      });
      if (!parsed.success) {
        const nextErr: Partial<Record<keyof Step1BasicValues, string>> = {};
        for (const issue of parsed.error.issues) {
          const k = issue.path[0] as keyof Step1BasicValues | undefined;
          if (k && !nextErr[k]) nextErr[k] = issue.message;
        }
        setStep1Errors(nextErr);
        return false;
      }
      setStep1Errors({});
      setSaveState('saving');

      try {
        let saved: OwnerPropertyDetail;
        if (!activePropertyId) {
          if (createUncertain)
            throw new Error('Check your properties before starting another draft.');
          if (!createInFlightRef.current) {
            createInFlightRef.current = createOwnerPropertyDraft(
              {
                name: parsed.data.name,
                category_id: parsed.data.category_id,
                description: parsed.data.description ?? null,
              },
              lifetimeRef.current.signal,
            ).finally(() => {
              createInFlightRef.current = null;
            });
          }
          try {
            saved = await createInFlightRef.current;
            if (!saved || !propertyIdPattern.test(saved.id) || saved.owner_id !== ownerId) {
              throw new Error('Missing draft identity in create response.');
            }
          } catch (createErr) {
            if (createMayHaveSucceeded(createErr)) {
              void queryClient.invalidateQueries({ queryKey: ownerPropertiesQueryKey(ownerId) });
              setCreateUncertain(true);
              throw new Error(
                'The server may have created this draft. Open your properties and check the saved listings before starting another.',
                { cause: createErr },
              );
            }
            throw createErr;
          }

          if (seqAtStart !== contextSeqRef.current) return false;
          updateCachedProperty(saved);
          writeWizardStepHint(ownerId, saved.id, 2);

          leavingAfterSave.current = true;
          if (!exitAfterSave) navigate(`/owner/properties/${saved.id}/edit`, { replace: true });
        } else {
          saved = await updateOwnerPropertyBasicStep(
            activePropertyId,
            {
              name: parsed.data.name,
              ...(parsed.data.category_id === property?.category_id
                ? {}
                : { category_id: parsed.data.category_id }),
              description: parsed.data.description ?? null,
            },
            lifetimeRef.current.signal,
          );
          if (seqAtStart !== contextSeqRef.current) return false;
          updateCachedProperty(saved);
          setStep1Draft(null);
        }
        setSaveState('saved');
        return true;
      } catch (err) {
        if (seqAtStart !== contextSeqRef.current) return false;
        setSaveState('error');
        if (err instanceof ApiError) setStep1Errors(err.fields);
        setSaveError(err instanceof Error ? err.message : 'Could not save basic information.');
        return false;
      }
    }

    if (!activePropertyId) {
      setSaveError('Please save Step 1 first to create your property draft.');
      return false;
    }

    if (targetStep === 2) {
      const parsed = locationStepSchema.safeParse({
        location_id: step2.location_id,
        private_full_address: step2.private_full_address,
        public_address_text: step2.public_address_text,
        landmark: step2.landmark.trim() || undefined,
        latitude: step2.latitude.trim() === '' ? Number.NaN : Number(step2.latitude),
        longitude: step2.longitude.trim() === '' ? Number.NaN : Number(step2.longitude),
        show_exact_location: step2.show_exact_location,
      });
      if (!parsed.success) {
        const nextErr: Partial<Record<keyof Step2LocationValues, string>> = {};
        for (const issue of parsed.error.issues) {
          const k = issue.path[0] as keyof Step2LocationValues | undefined;
          if (k && !nextErr[k]) nextErr[k] = issue.message;
        }
        setStep2Errors(nextErr);
        return false;
      }
      setStep2Errors({});
      setSaveState('saving');
      try {
        const saved = await setOwnerPropertyLocation(
          activePropertyId,
          {
            location_id: parsed.data.location_id,
            private_full_address: parsed.data.private_full_address,
            public_address_text: parsed.data.public_address_text,
            landmark: parsed.data.landmark ?? null,
            latitude: parsed.data.latitude,
            longitude: parsed.data.longitude,
            show_exact_location: parsed.data.show_exact_location,
          },
          lifetimeRef.current.signal,
        );
        if (seqAtStart !== contextSeqRef.current) return false;
        updateCachedProperty(saved);
        setStep2Draft(null);
        setSaveState('saved');
        return true;
      } catch (err) {
        if (seqAtStart !== contextSeqRef.current) return false;
        setSaveState('error');
        if (err instanceof ApiError) setStep2Errors(err.fields);
        setSaveError(err instanceof Error ? err.message : 'Could not save property location.');
        return false;
      }
    }

    if (targetStep === 3) {
      if (roomPending) {
        setStep3Error('Save or cancel the room form before leaving.');
        return false;
      }
      if (exitAfterSave) return true;
      const activeRooms = (property?.rooms ?? []).filter((r) => r.is_active);
      if (activeRooms.length === 0) {
        setStep3Error('Add and save at least one room configuration before continuing.');
        return false;
      }
      setStep3Error(null);
      return true;
    }

    if (targetStep === 4) {
      setStep4Error(null);
      setSaveState('saving');
      try {
        const saved = await setOwnerPropertyAmenities(
          activePropertyId,
          amenityIds,
          lifetimeRef.current.signal,
        );
        if (seqAtStart !== contextSeqRef.current) return false;
        updateCachedProperty(saved);
        setAmenityIdsDraft(null);
        setSaveState('saved');
        return true;
      } catch (err) {
        if (seqAtStart !== contextSeqRef.current) return false;
        setSaveState('error');
        const msg = err instanceof Error ? err.message : 'Could not save amenities.';
        setStep4Error(msg);
        setSaveError(msg);
        return false;
      }
    }

    if (targetStep === 5) {
      const parsed = houseRulesSchema.safeParse({
        gender_policy: step5.gender_policy,
        food_policy: step5.food_policy,
        visitor_policy: step5.visitor_policy,
        smoking_policy: step5.smoking_policy,
        curfew_time: step5.curfew_time.trim() || undefined,
      });
      if (!parsed.success) {
        const nextErr: Partial<Record<keyof Step5RulesValues, string>> = {};
        for (const issue of parsed.error.issues) {
          const k = issue.path[0] as keyof Step5RulesValues | undefined;
          if (k && !nextErr[k]) nextErr[k] = issue.message;
        }
        setStep5Errors(nextErr);
        return false;
      }
      setStep5Errors({});
      setSaveState('saving');
      try {
        const saved = await setOwnerPropertyHouseRules(
          activePropertyId,
          {
            gender_policy: parsed.data.gender_policy,
            food_policy: parsed.data.food_policy,
            visitor_policy: parsed.data.visitor_policy,
            smoking_policy: parsed.data.smoking_policy,
            curfew_time: parsed.data.curfew_time ?? null,
          },
          lifetimeRef.current.signal,
        );
        if (seqAtStart !== contextSeqRef.current) return false;
        updateCachedProperty(saved);
        setStep5Draft(null);
        setSaveState('saved');
        return true;
      } catch (err) {
        if (seqAtStart !== contextSeqRef.current) return false;
        setSaveState('error');
        if (err instanceof ApiError) setStep5Errors(err.fields);
        setSaveError(err instanceof Error ? err.message : 'Could not save house rules.');
        return false;
      }
    }

    if (targetStep === 6) {
      if (photosPendingWork) {
        setPhotosWarning(
          'Finish or dismiss active photo uploads and save any edited alt text before leaving this step.',
        );
        return false;
      }
      setPhotosWarning(null);
      return true;
    }

    return true;
  }

  async function handleNext() {
    if (step >= 7) return;
    const ok = await saveCurrentStep(step);
    if (!ok || !routePropertyId) return;
    const nextStep = (step + 1) as WizardStepNumber;
    setStepOverride(nextStep);
  }

  async function changeStep(target: WizardStepNumber) {
    if (target === step || saveState === 'saving') return;
    if (step === 3 && roomPending) {
      setStep3Error('Save or cancel the room form before leaving.');
      return;
    }
    if (
      (saveState === 'unsaved' || saveState === 'error' || (step === 6 && photosPendingWork)) &&
      !(await saveCurrentStep(step))
    )
      return;
    setStepOverride(target);
  }

  async function handleSaveAndExit() {
    const ok = await saveCurrentStep(step, true);
    if (!ok || lifetimeRef.current.signal.aborted) return;
    leavingAfterSave.current = true;
    showToast({ message: 'Property draft saved', tone: 'success' });
    navigate('/owner/properties');
  }

  async function mutateRoom(
    write: () => Promise<OwnerPropertyDetail['rooms'][number]>,
    creating = false,
  ) {
    if (!property || lifetimeRef.current.signal.aborted) return;
    const signal = lifetimeRef.current.signal;
    setSaveState('saving');
    try {
      const room = await write();
      if (signal.aborted) return;
      updateCachedProperty({
        ...property,
        rooms: [...property.rooms.filter((r) => r.id !== room.id), room],
      });
      setSaveState('saved');
      setStep3Error(null);
    } catch (err) {
      if (signal.aborted) return;
      setSaveState('error');
      if (creating && createMayHaveSucceeded(err)) {
        setRoomUncertain(true);
        const current = await getOwnerProperty(property.id, signal).catch(() => null);
        if (current && !signal.aborted) updateCachedProperty(current);
        throw new Error(
          'The room may have been saved. Reload this draft and check the saved rooms before adding another.',
          { cause: err },
        );
      }
      throw err;
    }
  }

  function handleImagesChange(nextImages: PropertyImageRecord[]) {
    if (!property) return;
    updateCachedProperty({ ...property, images: nextImages });
    setSaveState('saved');
  }

  const pending =
    roomPending ||
    photosPendingWork ||
    saveState === 'unsaved' ||
    saveState === 'saving' ||
    saveState === 'error';
  const blocker = useBlocker(() => pending && !leavingAfterSave.current && !createUncertain);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('Leave this draft? Unfinished changes on this step will be lost.'))
      blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  useEffect(() => {
    if (!pending) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);
  const hydratedStep = !!routePropertyId && !!property && !propertyQuery.isLoading;
  useLayoutEffect(() => {
    if (hydratedStep) stepHeadingRef.current?.focus();
  }, [hydratedStep, step]);
  useLayoutEffect(() => {
    const field =
      Object.keys(step1Errors)[0] ?? Object.keys(step2Errors)[0] ?? Object.keys(step5Errors)[0];
    if (field) document.getElementsByName(field)[0]?.focus();
  }, [step1Errors, step2Errors, step5Errors]);
  const currentStepMeta = WIZARD_STEPS[step - 1] ?? WIZARD_STEPS[0];
  const editable = property ? isPropertyEditable(property.status) : true;
  const notApproved = !isApprovedOwner;

  if (profileQuery.isLoading || (routePropertyId && propertyQuery.isLoading)) {
    return (
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        <PageHead
          title="Property Wizard | DormioStay"
          description="Create or edit your property."
        />
        <Skeleton label="Loading property wizard" className="h-16 w-full rounded-2xl" />
        <Skeleton label="Loading property draft" className="h-96 w-full rounded-2xl" />
      </div>
    );
  }

  if (profileFailed)
    return (
      <ErrorState
        title="Could not check host approval"
        onRetry={() => void profileQuery.refetch()}
      />
    );
  if (notApproved) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-8">
        <PageHead
          title="Host Verification Required | DormioStay"
          description="Owner verification required."
        />
        <Card className="space-y-4 border border-[#E5E2DA] bg-white p-6">
          <h1 className="font-heading text-2xl font-bold text-[#312E81]">Host approval required</h1>
          <p className="text-sm text-[#64748B]">
            Only active, approved hosts can create or edit property listings.
          </p>
          <Link
            to="/owner/application"
            className="inline-flex min-h-[44px] items-center rounded-xl bg-[#6D4AFF] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#5538D6]"
          >
            View host application
          </Link>
        </Card>
      </div>
    );
  }

  if (
    routePropertyId &&
    propertyQuery.error &&
    !(propertyQuery.data && isTransientError(propertyQuery.error))
  ) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-8">
        <PageHead title="Property Not Found | DormioStay" description="Could not load draft." />
        <ErrorState
          title="Could not open this property draft"
          description={
            propertyQuery.error instanceof Error
              ? propertyQuery.error.message
              : 'Please verify you own this draft and try again.'
          }
          onRetry={() => void propertyQuery.refetch()}
        />
      </div>
    );
  }

  const handleSubmitForReview = async () => {
    if (!property || submitInFlight.current) return;
    const signal = lifetimeRef.current.signal;
    submitInFlight.current = true;
    setSubmitPropertyError(null);
    setIsSubmittingProperty(true);
    try {
      let updated: OwnerPropertyDetail;
      try {
        updated = await submitOwnerProperty(property.id, signal);
        if (
          updated?.id !== property.id ||
          updated.owner_id !== ownerId ||
          updated.status !== 'pending_review'
        ) {
          throw new Error('Submission could not be confirmed.');
        }
      } catch (error) {
        if (
          signal.aborted ||
          (!createMayHaveSucceeded(error) && !(error instanceof ApiError && error.status === 409))
        )
          throw error;
        updated = await getOwnerProperty(property.id, signal);
        if (updated.id !== property.id || updated.owner_id !== ownerId) throw error;
        if (!signal.aborted) updateCachedProperty(updated);
        if (updated.status !== 'pending_review') throw error;
      }
      if (signal.aborted) return;
      updateCachedProperty(updated);
      await queryClient.invalidateQueries({ queryKey: ownerPropertiesQueryKey(ownerId) });
      if (!signal.aborted)
        showToast({ message: 'Listing submitted for moderation review.', tone: 'success' });
    } catch (err) {
      if (!signal.aborted)
        setSubmitPropertyError(
          err instanceof Error
            ? err.message
            : 'Could not confirm submission. Reopen the listing to check its status.',
        );
    } finally {
      submitInFlight.current = false;
      if (!signal.aborted) setIsSubmittingProperty(false);
    }
  };

  const progressPct = Math.round((step / WIZARD_STEPS.length) * 100);

  return (
    <div className="flex min-h-screen flex-col bg-[#FAF9F6]">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
      >
        Skip to content
      </a>
      <PageHead
        title={`Step ${step} of 7: ${currentStepMeta.label} | DormioStay`}
        description="Seven-step guided Owner property creation wizard."
      />

      {/* Compact Branded Wizard Header */}
      <header className="sticky top-0 z-30 border-b border-[#E5E2DA] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <BrandWordmark variant="light" size="sm" showPeriod />
            <span className="hidden text-xs font-medium text-[#64748B] sm:inline">
              · Owner Studio
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <span role="status" aria-live="polite" className="text-xs font-medium">
              {saveState === 'saving' ? (
                <Badge tone="info">
                  <Loader2 className="mr-1 h-3 w-3 animate-spin" aria-hidden="true" />
                  Saving…
                </Badge>
              ) : photosPendingWork || roomPending ? (
                <Badge tone="warning">Unsaved changes</Badge>
              ) : saveState === 'saved' ? (
                <Badge tone="success">
                  <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
                  Saved
                </Badge>
              ) : saveState === 'error' ? (
                <Badge tone="error">
                  <CloudOff className="mr-1 h-3 w-3" aria-hidden="true" />
                  Save failed
                </Badge>
              ) : saveState === 'unsaved' ? (
                <Badge tone="warning">Unsaved changes</Badge>
              ) : null}
            </span>

            <Button
              type="button"
              size="small"
              variant="secondary"
              disabled={saveState === 'saving'}
              onClick={() => void handleSaveAndExit()}
              className="min-h-[40px]"
            >
              <Save className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Save &amp; exit
            </Button>
          </div>
        </div>

        {/* Mobile / Tablet compact Step n of 7 bar */}
        <div className="border-t border-[#F1F5F9] px-4 py-2 lg:hidden">
          <div className="mx-auto flex max-w-3xl items-center justify-between text-xs font-medium text-[#312E81]">
            <span>Step {step} of 7</span>
            <span className="text-[#64748B]">{currentStepMeta.label}</span>
          </div>
          <div
            role="progressbar"
            aria-label="Property wizard progress"
            aria-valuemin={1}
            aria-valuemax={7}
            aria-valuenow={step}
            className="mx-auto mt-1.5 h-1.5 max-w-3xl overflow-hidden rounded-full bg-[#EDE9FE]"
          >
            <div
              className="h-full rounded-full bg-[#6D4AFF] transition-all motion-reduce:transition-none"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </header>

      {/* Main Responsive Workspace */}
      <div className="mx-auto grid w-full max-w-6xl flex-1 gap-6 px-3 py-5 sm:px-6 lg:grid-cols-[232px_minmax(0,1fr)] lg:gap-8 lg:py-8">
        {/* Desktop Refined 7-Step Stepper */}
        <nav aria-label="Property wizard steps" className="hidden lg:block">
          <ol className="sticky top-24 space-y-1.5">
            {WIZARD_STEPS.map((item) => {
              const isCurrent = item.step === step;
              const isCompleted = item.step < step;
              const canJump = item.step === 1 || Boolean(activePropertyId);
              return (
                <li key={item.step}>
                  <button
                    type="button"
                    disabled={!canJump || saveState === 'saving'}
                    aria-current={isCurrent ? 'step' : undefined}
                    onClick={() => void changeStep(item.step)}
                    className={cn(
                      'flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] motion-reduce:transition-none',
                      isCurrent
                        ? 'bg-[#312E81] font-semibold text-white shadow-sm'
                        : isCompleted
                          ? 'bg-white text-[#312E81] hover:bg-[#F3F0FF]'
                          : canJump
                            ? 'text-[#64748B] hover:bg-white hover:text-[#312E81]'
                            : 'cursor-not-allowed text-[#64748B]/50',
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                        isCurrent
                          ? 'bg-[#6D4AFF] text-white'
                          : isCompleted
                            ? 'bg-[#E4F5EC] text-[#116644]'
                            : 'bg-[#F3F1EC] text-[#64748B]',
                      )}
                    >
                      {isCompleted ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        item.step
                      )}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* Active Step Content Card */}
        <main id="main-content" tabIndex={-1} className="min-w-0 focus:outline-none">
          {!editable && property ? (
            <div
              role="status"
              className="mb-4 flex items-center gap-2.5 rounded-xl border border-[#E5E2DA] bg-[#F3F1EC] px-4 py-3 text-xs font-medium text-[#312E81]"
            >
              <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                This property is currently <strong>{property.status.replace(/_/g, ' ')}</strong> and
                locked for editing.
              </span>
            </div>
          ) : null}

          <Card className="border border-[#E5E2DA] bg-white p-4 shadow-[0_1px_2px_rgba(23,25,35,0.06),0_4px_12px_rgba(23,25,35,0.06)] sm:p-8">
            <div className="mb-6 space-y-1.5 border-b border-[#F1F5F9] pb-5">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#6D4AFF]">
                Step {step} of 7 · {currentStepMeta.label}
              </p>
              <h1
                ref={stepHeadingRef}
                tabIndex={-1}
                className="font-heading text-2xl font-bold text-[#312E81] focus:outline-none sm:text-3xl"
              >
                {currentStepMeta.title}
              </h1>
            </div>

            {saveError ? (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-[#DC2626]/40 bg-[#FEE2E2] px-4 py-3 text-sm font-medium text-[#B91C1C]"
              >
                {saveError}
                {createUncertain && (
                  <Link className="block underline" to="/owner/properties">
                    Open my properties
                  </Link>
                )}
              </div>
            ) : null}

            {step === 1 ? (
              <Step1BasicInfo
                values={step1}
                onChange={(next) => {
                  setStep1Draft(next);
                  setStep1Errors({});
                  setSaveState('unsaved');
                }}
                errors={step1Errors}
                categories={masterData.categories.data ?? []}
                categoriesLoading={masterData.categories.isLoading}
                categoriesError={
                  masterData.categories.error instanceof Error
                    ? masterData.categories.error.message
                    : masterData.categories.error
                      ? 'Could not load categories.'
                      : null
                }
                onRetryCategories={() => void masterData.categories.refetch()}
                disabled={!editable || saveState === 'saving'}
              />
            ) : null}

            {step === 2 ? (
              <Step2AddressMap
                accountScope={ownerId}
                values={step2}
                onChange={(next) => {
                  setStep2Draft(next);
                  setStep2Errors({});
                  setSaveState('unsaved');
                }}
                errors={step2Errors}
                locations={masterData.locations.data ?? []}
                locationsLoading={masterData.locations.isLoading}
                locationsError={
                  masterData.locations.error instanceof Error
                    ? masterData.locations.error.message
                    : masterData.locations.error
                      ? 'Could not load locations.'
                      : null
                }
                onRetryLocations={() => void masterData.locations.refetch()}
                disabled={!editable || saveState === 'saving'}
              />
            ) : null}

            {step === 3 ? (
              <Step3RoomsPricing
                rooms={property?.rooms ?? []}
                onAddRoom={(payload) =>
                  mutateRoom(
                    () =>
                      addOwnerPropertyRoom(activePropertyId!, payload, lifetimeRef.current.signal),
                    true,
                  )
                }
                onUpdateRoom={(id, payload) =>
                  mutateRoom(() =>
                    updateOwnerPropertyRoom(
                      activePropertyId!,
                      id,
                      payload,
                      lifetimeRef.current.signal,
                    ),
                  )
                }
                onRemoveRoom={(id) =>
                  mutateRoom(() =>
                    removeOwnerPropertyRoom(activePropertyId!, id, lifetimeRef.current.signal),
                  )
                }
                onPendingChange={setRoomPending}
                stepError={step3Error}
                disabled={!editable || roomUncertain}
              />
            ) : null}

            {step === 4 ? (
              <Step4Amenities
                selectedIds={amenityIds}
                onChange={(nextIds) => {
                  setAmenityIdsDraft(nextIds);
                  setSaveState('unsaved');
                }}
                amenities={masterData.amenities.data ?? []}
                amenitiesLoading={masterData.amenities.isLoading}
                amenitiesError={
                  masterData.amenities.error instanceof Error
                    ? masterData.amenities.error.message
                    : masterData.amenities.error
                      ? 'Could not load amenities.'
                      : null
                }
                onRetryAmenities={() => void masterData.amenities.refetch()}
                stepError={step4Error}
                disabled={!editable || saveState === 'saving'}
              />
            ) : null}

            {step === 5 ? (
              <Step5HouseRules
                values={step5}
                onChange={(next) => {
                  setStep5Draft(next);
                  setStep5Errors({});
                  setSaveState('unsaved');
                }}
                errors={step5Errors}
                disabled={!editable || saveState === 'saving'}
              />
            ) : null}

            {step === 6 && activePropertyId ? (
              <Step6Photos
                accountKey={ownerId}
                propertyId={activePropertyId}
                images={property?.images ?? []}
                onImagesChange={handleImagesChange}
                onPendingWorkChange={setPhotosPendingWork}
                pendingWorkWarning={photosWarning}
                disabled={!editable}
              />
            ) : null}

            {step === 7 && property ? (
              <Step7ReviewSubmit
                property={property}
                categories={masterData.categories.data ?? []}
                amenities={masterData.amenities.data ?? []}
                onGoToStep={(target) => {
                  setStepOverride(target);
                }}
                onSubmitForReview={() => void handleSubmitForReview()}
                isSubmitting={isSubmittingProperty}
                submitError={submitPropertyError}
              />
            ) : null}
          </Card>
        </main>
      </div>

      {/* Sticky Back & Next Action Bar */}
      <footer className="sticky bottom-0 z-30 border-t border-[#E5E2DA] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-6">
          <Button
            type="button"
            variant="secondary"
            disabled={!editable || step <= 1 || saveState === 'saving'}
            onClick={() => void changeStep((step - 1) as WizardStepNumber)}
            className="min-h-[44px] min-w-[96px]"
          >
            <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Back
          </Button>

          <span className="hidden text-xs text-[#64748B] sm:inline">Step {step} of 7</span>

          {step < 7 ? (
            <Button
              type="button"
              variant="primary"
              loading={saveState === 'saving'}
              onClick={() => void handleNext()}
              className="min-h-[44px] min-w-[132px]"
            >
              {editable ? 'Save & next' : 'Next'}
              <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
            </Button>
          ) : (
            <Link
              to="/owner/properties"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-[#312E81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#43309F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
            >
              Done for now
            </Link>
          )}
        </div>
      </footer>
    </div>
  );
}
