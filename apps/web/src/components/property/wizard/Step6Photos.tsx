import { Camera } from 'lucide-react';
import { PropertyPhotoUploader } from '../PropertyPhotoUploader';
import type { PropertyImageRecord } from '../../../lib/property-images-api';

export interface Step6PhotosProps {
  accountKey: string;
  propertyId: string;
  images: PropertyImageRecord[];
  onImagesChange: (nextImages: PropertyImageRecord[]) => void;
  onPendingWorkChange: (pending: boolean) => void;
  pendingWorkWarning: string | null;
  disabled?: boolean;
}

export function Step6Photos({
  accountKey,
  propertyId,
  images,
  onImagesChange,
  onPendingWorkChange,
  pendingWorkWarning,
  disabled = false,
}: Step6PhotosProps) {
  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-[#FBCFE8] border-l-4 border-l-[#EC4899] bg-gradient-to-r from-[#FDF2F8] via-[#FFF5F9] to-white p-4">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#EC4899] to-[#E11D48] text-white shadow-xs">
            <Camera className="h-4.5 w-4.5" aria-hidden="true" />
          </span>
          <div className="space-y-2">
            <p className="text-xs leading-relaxed text-[#475569]">
              <strong className="text-[#1E1B4B]">Great photos get more visit requests.</strong>{' '}
              Upload clear, well-lit photos of your building exterior, rooms, and common areas. Add
              descriptive alt text for screen-reader accessibility and choose your cover photo.
            </p>
            <div className="flex flex-wrap gap-1.5 text-[10.5px] font-semibold text-[#9D174D]">
              <span className="rounded-full bg-white px-2.5 py-0.5 ring-1 ring-inset ring-[#FBCFE8]">
                Exterior view
              </span>
              <span className="rounded-full bg-white px-2.5 py-0.5 ring-1 ring-inset ring-[#FBCFE8]">
                Rooms &amp; beds
              </span>
              <span className="rounded-full bg-white px-2.5 py-0.5 ring-1 ring-inset ring-[#FBCFE8]">
                Cover photo
              </span>
              <span className="rounded-full bg-white px-2.5 py-0.5 ring-1 ring-inset ring-[#FBCFE8]">
                Alt text
              </span>
            </div>
          </div>
        </div>
      </div>

      {pendingWorkWarning ? (
        <div
          role="alert"
          className="rounded-xl border border-[#F59E0B]/50 bg-[#FEF3C7] px-4 py-3 text-xs font-medium text-[#92400E]"
        >
          {pendingWorkWarning}
        </div>
      ) : null}

      <PropertyPhotoUploader
        accountKey={accountKey}
        propertyId={propertyId}
        images={images}
        onImagesChange={onImagesChange}
        onPendingWorkChange={onPendingWorkChange}
        disabled={disabled}
      />
    </div>
  );
}
