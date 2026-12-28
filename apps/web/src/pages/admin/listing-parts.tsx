import { ImageOff } from 'lucide-react';
import { useState } from 'react';
import type { AdminPropertyDetail } from '../../lib/admin-properties-api';
import { cloudinaryDisplayUrl } from '../../lib/property-detail-api';
import type { PropertyImageRecord } from '../../lib/property-images-api';
import { cn } from '../../lib/utils';

/** A photo of a listing, or a neutral tile when there is none or it cannot be loaded. */
export function ListingPhoto({
  image,
  width,
  alt,
  className,
}: {
  image: PropertyImageRecord | undefined;
  /** How wide it is shown at most, so that no larger file is loaded. */
  width: number;
  alt: string;
  className: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!image || failed === image.url)
    return (
      <span
        aria-hidden="true"
        className={cn(
          'flex items-center justify-center border border-console-line bg-[#f1f0f8] text-console-muted',
          className,
        )}
      >
        <ImageOff className="h-4 w-4" />
      </span>
    );
  return (
    <img
      src={cloudinaryDisplayUrl(image.url, width)}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(image.url)}
      className={cn('border border-console-line bg-[#f1f0f8] object-cover', className)}
    />
  );
}

/** Never colour alone: the photo that students see first carries a word. */
export function ListingPhotos({ images }: { images: AdminPropertyDetail['images'] }) {
  const [chosenId, setChosenId] = useState<string | null>(null);
  const cover = images.find((image) => image.is_cover) ?? images[0];
  const shown = images.find((image) => image.id === chosenId) ?? cover;
  return (
    <section aria-label={`Photos (${images.length})`} className="space-y-2">
      <div className="relative">
        <ListingPhoto
          image={shown}
          width={960}
          alt={shown?.alt_text ?? ''}
          className={cn('w-full rounded-xl', shown ? 'h-28' : 'h-14')}
        />
        <span
          title={shown?.alt_text}
          className="absolute bottom-2 left-2 max-w-[calc(100%-16px)] truncate rounded-full bg-white/95 px-2 py-0.5 text-[11px] leading-4 font-medium text-console-ink shadow-sm"
        >
          {shown
            ? `${images.indexOf(shown) + 1} of ${images.length}${shown.is_cover ? ' · Cover' : ''} · ${shown.alt_text}`
            : 'No photos'}
        </span>
      </div>
      {images.length > 1 && (
        <ul className="flex list-none gap-1.5 overflow-x-auto p-0.5">
          {images.map((image) => (
            <li key={image.id} className="shrink-0">
              <button
                type="button"
                aria-label={`Show photo: ${image.alt_text}`}
                aria-pressed={image === shown}
                onClick={() => setChosenId(image.id)}
                className={cn(
                  'block rounded-lg',
                  image === shown && 'ring-2 ring-console-accent ring-offset-1',
                )}
              >
                <ListingPhoto image={image} width={120} alt="" className="h-9 w-12 rounded-lg" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
