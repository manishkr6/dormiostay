import { Clock, Edit3, EyeOff, Lock, MapPin, ShieldAlert } from 'lucide-react';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import {
  formatRupees,
  isPropertyEditable,
  sharingLabel,
  type OwnerPropertyDetail,
  type WizardStepNumber,
} from '../../../lib/properties-api';
import type { PublicAmenity, PublicPropertyCategory } from '../../../lib/master-data-api';

export interface Step7ReviewSubmitProps {
  property: OwnerPropertyDetail;
  categories: PublicPropertyCategory[];
  amenities: PublicAmenity[];
  onGoToStep: (step: WizardStepNumber) => void;
}

function formatRuleValue(value: string | null, fallback = 'Not specified'): string {
  if (!value) return fallback;
  return value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function Step7ReviewSubmit({
  property,
  categories,
  amenities,
  onGoToStep,
}: Step7ReviewSubmitProps) {
  const activeRooms = property.rooms.filter((r) => r.is_active);
  const activeImages = property.images
    .filter((img) => img.is_active)
    .sort((a, b) =>
      a.is_cover === b.is_cover ? a.sort_order - b.sort_order : a.is_cover ? -1 : 1,
    );
  const coverImage = activeImages[0] ?? null;

  const categoryName =
    categories.find((c) => c.id === property.category_id)?.name ?? 'Selected category';

  const missingChecklist: { step: WizardStepNumber; label: string }[] = [];
  if (!property.name.trim() || !property.category_id) {
    missingChecklist.push({ step: 1, label: 'Basic information' });
  }
  if (!property.location) {
    missingChecklist.push({ step: 2, label: 'Address & map pin' });
  }
  if (activeRooms.length === 0) {
    missingChecklist.push({ step: 3, label: 'At least one room configuration' });
  }
  if (activeImages.length === 0) {
    missingChecklist.push({ step: 6, label: 'At least one property photo' });
  }

  const minRent =
    activeRooms.length > 0 ? Math.min(...activeRooms.map((r) => r.monthly_rent)) : null;

  return (
    <div className="space-y-6">
      {/* Honest Draft & Moderation Status Summary (separated from listing preview) */}
      <section
        aria-label="Draft readiness and moderation status"
        className="space-y-3 rounded-[16px] border border-[#E5E2DA] bg-[#FAF9F6] p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <EyeOff className="h-4 w-4 text-[#312E81]" aria-hidden="true" />
            <h3 className="font-heading text-base font-semibold text-[#312E81]">
              {property.status === 'approved'
                ? 'Approved listing preview'
                : 'Unpublished draft preview'}
            </h3>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge tone={missingChecklist.length === 0 ? 'success' : 'warning'}>
              {missingChecklist.length === 0 ? 'Preview sections filled' : 'Incomplete draft'}
            </Badge>
            <Badge tone="neutral">Moderation: {property.status.replace(/_/g, ' ')}</Badge>
            <Badge tone="neutral">
              {property.status === 'approved' ? 'Approved listing' : 'Publication: Not live'}
            </Badge>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-[#64748B]">
          This preview shows how your listing will appear once submitted and approved. Your private
          building address and hidden exact coordinates are excluded from this public-style view.
        </p>

        {missingChecklist.length > 0 ? (
          <div
            role="status"
            className="rounded-xl border border-[#F59E0B]/40 bg-[#FEF3C7] p-3 text-xs text-[#92400E]"
          >
            <p className="font-semibold">Complete these required sections before submission:</p>
            <ul className="mt-1.5 flex flex-wrap gap-2">
              {missingChecklist.map((item) => (
                <li key={item.step}>
                  <button
                    type="button"
                    onClick={() => onGoToStep(item.step)}
                    className="rounded-lg bg-white/80 px-2.5 py-1 font-semibold text-[#92400E] underline hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
                  >
                    {item.label} (Step {item.step})
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      {/* Public-style Property Page Preview */}
      <article
        aria-label="Unpublished public listing preview"
        className="overflow-hidden rounded-[20px] border border-[#E5E2DA] bg-white shadow-[0_1px_2px_rgba(23,25,35,0.06),0_4px_12px_rgba(23,25,35,0.06)]"
      >
        {/* Photo Gallery */}
        <div className="bg-[#F3F1EC] p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Photo gallery ({activeImages.length})
            </span>
            <Button type="button" size="small" variant="ghost" onClick={() => onGoToStep(6)}>
              <Edit3 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              Edit photos
            </Button>
          </div>
          {coverImage ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="overflow-hidden rounded-xl sm:col-span-2">
                <img
                  src={coverImage.url}
                  alt={coverImage.alt_text}
                  className="h-56 w-full object-cover sm:h-64"
                />
              </div>
              {activeImages.length > 1 ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-1">
                  {activeImages.slice(1).map((img) => (
                    <img
                      key={img.id}
                      src={img.url}
                      alt={img.alt_text}
                      className="h-28 w-full rounded-xl object-cover sm:h-[122px]"
                    />
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-[#CFCABD] text-xs text-[#64748B]">
              No active photos uploaded yet.
            </div>
          )}
        </div>

        <div className="space-y-6 break-words p-5 sm:p-6">
          {/* Header & Category */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5E2DA] pb-5">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="brand">{categoryName}</Badge>
                {property.gender_policy ? (
                  <Badge tone="info">{formatRuleValue(property.gender_policy)}</Badge>
                ) : null}
              </div>
              <h4 className="break-words font-heading text-2xl font-bold text-[#312E81]">
                {property.name}
              </h4>
              {property.location ? (
                <p className="flex items-center gap-1.5 text-sm text-[#64748B]">
                  <MapPin className="h-4 w-4 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
                  <span>
                    {property.location.public_address_text}
                    {property.location.landmark ? ` · Near ${property.location.landmark}` : ''}
                  </span>
                </p>
              ) : (
                <p className="text-sm text-[#92400E]">Public location not yet configured.</p>
              )}
            </div>

            <div className="text-left sm:text-right">
              {minRent !== null ? (
                <>
                  <p className="text-xs text-[#64748B]">Starting from</p>
                  <p className="font-heading text-2xl font-bold text-[#312E81]">
                    {formatRupees(minRent)}
                    <span className="font-sans text-xs font-normal text-[#64748B]"> / month</span>
                  </p>
                </>
              ) : null}
              <Button
                type="button"
                size="small"
                variant="ghost"
                onClick={() => onGoToStep(1)}
                className="mt-1"
              >
                <Edit3 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                Edit basic info
              </Button>
            </div>
          </div>

          {/* Description */}
          <section className="space-y-2">
            <h5 className="font-heading text-base font-semibold text-[#312E81]">About this stay</h5>
            <p className="whitespace-pre-line text-sm leading-relaxed text-[#171923]">
              {property.description?.trim() || 'No public description provided yet.'}
            </p>
          </section>

          {/* Public Location Privacy Summary */}
          <section className="space-y-2 border-t border-[#E5E2DA] pt-5">
            <div className="flex items-center justify-between gap-2">
              <h5 className="font-heading text-base font-semibold text-[#312E81]">
                Public area &amp; privacy
              </h5>
              <Button type="button" size="small" variant="ghost" onClick={() => onGoToStep(2)}>
                <Edit3 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                Edit location
              </Button>
            </div>
            {property.location ? (
              <div className="rounded-xl bg-[#FAF9F6] p-3.5 text-xs text-[#64748B]">
                <p className="font-medium text-[#171923]">
                  Public area: {property.location.public_address_text}
                </p>
                {property.location.landmark ? (
                  <p className="mt-1">Landmark: {property.location.landmark}</p>
                ) : null}
                <p className="mt-1">
                  {property.location.show_exact_location
                    ? `Exact pin shared publicly (${property.location.public_latitude}, ${property.location.public_longitude})`
                    : `Approximate area coordinates (${property.location.public_latitude}, ${property.location.public_longitude}) — exact address & coordinates kept private.`}
                </p>
              </div>
            ) : (
              <p className="text-xs text-[#64748B]">No location saved yet.</p>
            )}
          </section>

          {/* Room Configurations */}
          <section className="space-y-3 border-t border-[#E5E2DA] pt-5">
            <div className="flex items-center justify-between gap-2">
              <h5 className="font-heading text-base font-semibold text-[#312E81]">
                Room configurations ({activeRooms.length})
              </h5>
              <Button type="button" size="small" variant="ghost" onClick={() => onGoToStep(3)}>
                <Edit3 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                Edit rooms
              </Button>
            </div>
            {activeRooms.length === 0 ? (
              <p className="text-xs text-[#64748B]">No rooms added yet.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {activeRooms.map((room) => (
                  <div
                    key={room.id}
                    className="rounded-xl border border-[#E5E2DA] bg-[#FAF9F6] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#312E81]">
                        {sharingLabel(room.sharing_type)} room
                      </span>
                      <span className="text-xs font-medium text-[#64748B]">
                        {room.available_beds} / {room.total_beds} beds available
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-bold text-[#171923]">
                      {formatRupees(room.monthly_rent)} / month
                    </p>
                    <p className="text-xs text-[#64748B]">
                      Deposit: {formatRupees(room.security_deposit)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Amenities */}
          <section className="space-y-3 border-t border-[#E5E2DA] pt-5">
            <div className="flex items-center justify-between gap-2">
              <h5 className="font-heading text-base font-semibold text-[#312E81]">
                Amenities ({property.amenity_ids.length})
              </h5>
              <Button type="button" size="small" variant="ghost" onClick={() => onGoToStep(4)}>
                <Edit3 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                Edit amenities
              </Button>
            </div>
            {property.amenity_ids.length === 0 ? (
              <p className="text-xs text-[#64748B]">No amenities selected.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {property.amenity_ids.map((id) => (
                  <Badge key={id} tone="neutral">
                    {amenities.find((a) => a.id === id)?.name ??
                      'Saved amenity (catalog unavailable)'}
                  </Badge>
                ))}
              </div>
            )}
          </section>

          {/* House Rules */}
          <section className="space-y-3 border-t border-[#E5E2DA] pt-5">
            <div className="flex items-center justify-between gap-2">
              <h5 className="font-heading text-base font-semibold text-[#312E81]">House rules</h5>
              <Button type="button" size="small" variant="ghost" onClick={() => onGoToStep(5)}>
                <Edit3 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                Edit rules
              </Button>
            </div>
            <dl className="grid gap-2 text-xs sm:grid-cols-2">
              <div className="rounded-lg bg-[#FAF9F6] p-2.5">
                <dt className="text-[#64748B]">Resident policy</dt>
                <dd className="font-semibold text-[#171923]">
                  {formatRuleValue(property.gender_policy)}
                </dd>
              </div>
              <div className="rounded-lg bg-[#FAF9F6] p-2.5">
                <dt className="text-[#64748B]">Meals</dt>
                <dd className="font-semibold text-[#171923]">
                  {formatRuleValue(property.food_policy)}
                </dd>
              </div>
              <div className="rounded-lg bg-[#FAF9F6] p-2.5">
                <dt className="text-[#64748B]">Visitors</dt>
                <dd className="font-semibold text-[#171923]">
                  {formatRuleValue(property.visitor_policy)}
                </dd>
              </div>
              <div className="rounded-lg bg-[#FAF9F6] p-2.5">
                <dt className="text-[#64748B]">Smoking</dt>
                <dd className="font-semibold text-[#171923]">
                  {formatRuleValue(property.smoking_policy)}
                </dd>
              </div>
              <div className="rounded-lg bg-[#FAF9F6] p-2.5 sm:col-span-2">
                <dt className="text-[#64748B]">Curfew</dt>
                <dd className="font-semibold text-[#171923]">
                  {property.curfew_time || 'Not specified'}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </article>

      {/* Honest T-22 Submission Boundary */}
      <section
        aria-label="Submission status"
        className="space-y-3 rounded-[16px] border border-[#E5E2DA] bg-[#F3F0FF]/60 p-4 sm:p-5"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EDE9FE] text-[#312E81]">
            {isPropertyEditable(property.status) ? (
              <Clock className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Lock className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
          <div className="space-y-1">
            <h4 className="font-heading text-base font-semibold text-[#312E81]">
              {isPropertyEditable(property.status)
                ? 'Submission for moderation opens in the next release'
                : 'Property is locked for editing'}
            </h4>
            <p className="text-xs leading-relaxed text-[#64748B]">
              {isPropertyEditable(property.status)
                ? 'Your property draft is safely saved on the server. Submitting listings for Admin moderation review will be enabled once the moderation submission service is activated.'
                : `This listing currently has status "${property.status.replace(/_/g, ' ')}" and cannot be modified.`}
            </p>
          </div>
        </div>

        <div className="flex flex-col items-start gap-2.5 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
          <Button
            type="button"
            variant="primary"
            disabled
            aria-describedby="wizard-submit-unavailable-note"
            className="min-h-[44px] w-full justify-center whitespace-normal text-center sm:w-auto"
          >
            <ShieldAlert className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Submit for review (coming soon)</span>
          </Button>
          <span id="wizard-submit-unavailable-note" className="text-xs text-[#64748B]">
            Your draft remains saved and can be resumed anytime.
          </span>
        </div>
      </section>
    </div>
  );
}
