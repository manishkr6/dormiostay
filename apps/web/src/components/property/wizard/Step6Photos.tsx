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
      <div className="flex items-start gap-3 rounded-[14px] border border-[#E5E2DA] bg-[#FAF9F6] px-4 py-3 text-xs leading-relaxed text-[#64748B]">
        <Camera className="mt-0.5 h-4 w-4 shrink-0 text-[#312E81]" aria-hidden="true" />
        <p>
          Upload clear, well-lit photos of your building exterior, rooms, and common areas. Add
          descriptive alt text for screen-reader accessibility and choose your cover photo.
        </p>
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
