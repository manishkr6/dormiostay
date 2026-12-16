// T-27 property photo gallery: desktop immersive hero with a thumbnail rail, mobile swipeable
// carousel, and a full-screen lightbox built on the shared Modal (Radix Dialog) infrastructure.
// Only real listing photographs are shown; missing or failed photos get an honest fallback.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ChevronLeft, ChevronRight, Home, Images } from 'lucide-react';
import { Modal } from '../../ui/modal';
import { cn } from '../../../lib/utils';
import {
  cloudinaryDisplayUrl,
  type PublicPropertyDetailImage,
} from '../../../lib/property-detail-api';
import { orderGalleryPhotos, type GalleryPhoto } from '../../../lib/property-detail-format';

function PhotoFallback({
  name,
  failed,
  className,
}: {
  name: string;
  failed?: boolean;
  className?: string | undefined;
}) {
  return (
    <div
      role="img"
      aria-label={failed ? `Photo could not be loaded for ${name}` : `No photos yet for ${name}`}
      className={cn(
        'flex h-full w-full flex-col items-center justify-center gap-2 bg-surface-muted p-6 text-center text-muted',
        className,
      )}
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary-100 text-primary-700">
        <Home className="h-6 w-6" aria-hidden="true" />
      </span>
      <span className="text-sm font-semibold text-ink">
        {failed ? 'Photo couldn’t load' : 'No photos yet'}
      </span>
      {!failed && <span className="text-xs">The owner hasn’t added photographs.</span>}
    </div>
  );
}

function GalleryImage({
  photo,
  width,
  name,
  eager = false,
  className,
  failed,
  onFailed,
  fit = 'cover',
}: {
  fit?: 'cover' | 'contain';
  photo: GalleryPhoto;
  width: number;
  name: string;
  eager?: boolean;
  className?: string;
  failed: boolean;
  onFailed: (id: string) => void;
}) {
  if (failed) return <PhotoFallback name={name} failed className={className} />;
  return (
    <img
      src={cloudinaryDisplayUrl(photo.url, width)}
      alt={photo.alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      {...(eager ? { fetchPriority: 'high' as const } : {})}
      onError={() => onFailed(photo.id)}
      className={cn(
        'h-full w-full',
        fit === 'contain' ? 'object-contain' : 'object-cover',
        className,
      )}
    />
  );
}

export interface PropertyGalleryProps {
  images: readonly PublicPropertyDetailImage[];
  propertyName: string;
  layout: 'desktop' | 'mobile';
}

export function PropertyGallery({ images, propertyName, layout }: PropertyGalleryProps) {
  const photos = orderGalleryPhotos(images, propertyName);
  const [selected, setSelected] = useState(0);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const originRef = useRef<HTMLElement | null>(null);
  const markFailed = useCallback(
    (id: string) => setFailed((prev) => (prev.has(id) ? prev : new Set(prev).add(id))),
    [],
  );
  const current = Math.min(selected, Math.max(0, photos.length - 1));

  const openLightbox = (index: number, origin: HTMLElement | null) => {
    originRef.current = origin;
    setLightboxIndex(index);
  };

  if (photos.length === 0) {
    return (
      <div
        className={cn(
          'overflow-hidden bg-surface-muted',
          layout === 'desktop' ? 'aspect-[16/7] rounded-[28px]' : 'aspect-[4/3]',
        )}
      >
        <PhotoFallback name={propertyName} />
      </div>
    );
  }

  const countLabel = `${photos.length} ${photos.length === 1 ? 'photo' : 'photos'}`;
  const lightbox = (
    <PhotoLightbox
      photos={photos}
      index={lightboxIndex}
      propertyName={propertyName}
      failed={failed}
      onFailed={markFailed}
      onIndexChange={setLightboxIndex}
      originRef={originRef}
    />
  );

  if (layout === 'mobile') {
    return (
      <>
        <MobileCarousel
          photos={photos}
          propertyName={propertyName}
          failed={failed}
          onFailed={markFailed}
          onOpen={openLightbox}
          countLabel={countLabel}
        />
        {lightbox}
      </>
    );
  }

  const featured = photos[current] as GalleryPhoto;
  const rail = photos.slice(0, 4);
  const hidden = photos.length - rail.length;
  return (
    <section aria-label="Property photos" className="relative">
      <div className="relative aspect-[16/7] overflow-hidden rounded-[28px] bg-surface-muted shadow-card">
        <GalleryImage
          key={featured.id}
          photo={featured}
          width={1600}
          name={propertyName}
          eager
          failed={failed.has(featured.id)}
          onFailed={markFailed}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-primary-950/45 to-transparent"
        />
        {photos.length > 1 && (
          <ul
            aria-label="Choose a photo"
            className="absolute top-5 bottom-5 left-5 flex w-[min(19%,168px)] flex-col gap-3"
          >
            {rail.map((photo, index) => {
              const isCurrent = index === current;
              const isLast = index === rail.length - 1 && hidden > 0;
              return (
                <li key={photo.id} className="min-h-0 flex-1">
                  <button
                    type="button"
                    aria-label={
                      isLast
                        ? `Show photo ${index + 1} of ${photos.length}; ${hidden} more in the photo viewer`
                        : `Show photo ${index + 1} of ${photos.length}: ${photo.alt}`
                    }
                    aria-pressed={isCurrent}
                    onClick={() => setSelected(index)}
                    className={cn(
                      'relative block h-full w-full overflow-hidden rounded-2xl border-2 bg-surface-muted shadow-sm transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/90',
                      isCurrent
                        ? 'border-white ring-2 ring-primary-600'
                        : 'border-white/70 opacity-90 hover:opacity-100',
                    )}
                  >
                    <GalleryImage
                      photo={photo}
                      width={400}
                      name={propertyName}
                      failed={failed.has(photo.id)}
                      onFailed={markFailed}
                    />
                    {isLast && (
                      <span className="absolute inset-0 flex items-center justify-center bg-primary-950/55 text-sm font-semibold text-white">
                        +{hidden}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="absolute bottom-6 left-[calc(min(19%,168px)+44px)] flex flex-wrap gap-2">
          <button
            type="button"
            onClick={(event) => openLightbox(current, event.currentTarget)}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white/95 px-5 text-sm font-semibold text-primary-900 shadow-card backdrop-blur transition hover:bg-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary-600/60"
          >
            <Images className="h-4 w-4" aria-hidden="true" />
            View photos <span className="font-normal text-muted">({countLabel})</span>
          </button>
        </div>
      </div>
      {lightbox}
    </section>
  );
}

function MobileCarousel({
  photos,
  propertyName,
  failed,
  onFailed,
  onOpen,
  countLabel,
}: {
  photos: GalleryPhoto[];
  propertyName: string;
  failed: ReadonlySet<string>;
  onFailed: (id: string) => void;
  onOpen: (index: number, origin: HTMLElement | null) => void;
  countLabel: string;
}) {
  const trackRef = useRef<HTMLUListElement | null>(null);
  const [active, setActive] = useState(0);
  const onScroll = () => {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0) return;
    setActive(
      Math.max(0, Math.min(photos.length - 1, Math.round(track.scrollLeft / track.clientWidth))),
    );
  };
  return (
    <section aria-label="Property photos" className="relative">
      <ul
        ref={trackRef}
        onScroll={onScroll}
        aria-label={`Photos, swipe to browse (${countLabel})`}
        className="flex aspect-[4/3] snap-x snap-mandatory overflow-x-auto overscroll-x-contain bg-surface-muted [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {photos.map((photo, index) => (
          <li key={photo.id} className="relative h-full w-full shrink-0 snap-center">
            <button
              type="button"
              className="block h-full w-full focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-primary-600"
              aria-label={`Open photo ${index + 1} of ${photos.length} full screen: ${photo.alt}`}
              onClick={(event) => onOpen(index, event.currentTarget)}
            >
              <GalleryImage
                photo={photo}
                width={800}
                name={propertyName}
                eager={index === 0}
                failed={failed.has(photo.id)}
                onFailed={onFailed}
              />
            </button>
          </li>
        ))}
      </ul>
      <p
        aria-live="polite"
        className="pointer-events-none absolute right-3 bottom-3 rounded-full bg-primary-950/75 px-3 py-1 text-xs font-semibold text-white"
      >
        {active + 1} / {photos.length}
      </p>
      <button
        type="button"
        onClick={(event) => onOpen(active, event.currentTarget)}
        className="absolute bottom-3 left-3 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white/95 px-4 text-xs font-semibold text-primary-900 shadow-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary-600/60"
      >
        <Images className="h-4 w-4" aria-hidden="true" />
        View photos
      </button>
    </section>
  );
}

function useArrowKeys(active: boolean, onPrev: () => void, onNext: () => void) {
  useEffect(() => {
    if (!active) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        onPrev();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        onNext();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [active, onPrev, onNext]);
}

function PhotoLightbox({
  photos,
  index,
  propertyName,
  failed,
  onFailed,
  onIndexChange,
  originRef,
}: {
  photos: GalleryPhoto[];
  index: number | null;
  propertyName: string;
  failed: ReadonlySet<string>;
  onFailed: (id: string) => void;
  onIndexChange: (index: number | null) => void;
  originRef: RefObject<HTMLElement | null>;
}) {
  const open = index !== null;
  const total = photos.length;
  const position = index ?? 0;
  const photo = photos[position];
  const touchStart = useRef<number | null>(null);
  const prev = useCallback(
    () => onIndexChange(index === null ? null : (index - 1 + total) % total),
    [index, total, onIndexChange],
  );
  const next = useCallback(
    () => onIndexChange(index === null ? null : (index + 1) % total),
    [index, total, onIndexChange],
  );
  useArrowKeys(open && total > 1, prev, next);

  return (
    <Modal
      variant="lightbox"
      open={open}
      onOpenChange={(value) => {
        if (!value) onIndexChange(null);
      }}
      onCloseAutoFocus={(event) => {
        // Return focus to the control that opened the viewer, not the hidden trigger.
        event.preventDefault();
        originRef.current?.focus();
      }}
      trigger={<span className="hidden" aria-hidden="true" />}
      title={`${propertyName} photos`}
      description={`Photo ${position + 1} of ${total}${total > 1 ? '. Use the arrow keys or swipe to browse.' : ''}`}
    >
      {photo && (
        <div className="lightbox-stage">
          <figure
            className="lightbox-figure"
            onTouchStart={(event) => {
              touchStart.current = event.touches[0]?.clientX ?? null;
            }}
            onTouchEnd={(event) => {
              const start = touchStart.current;
              const end = event.changedTouches[0]?.clientX;
              touchStart.current = null;
              if (start === null || end === undefined || total < 2) return;
              if (end - start > 50) prev();
              else if (start - end > 50) next();
            }}
          >
            <GalleryImage
              key={photo.id}
              photo={photo}
              width={1600}
              name={propertyName}
              eager
              failed={failed.has(photo.id)}
              onFailed={onFailed}
              className="lightbox-image"
              fit="contain"
            />
            <figcaption className="lightbox-caption">
              <span>{photo.alt}</span>
              <span aria-hidden="true">
                {position + 1} / {total}
              </span>
            </figcaption>
          </figure>
          {total > 1 && (
            <>
              <button
                type="button"
                className="lightbox-nav lightbox-prev"
                aria-label={`Previous photo (${((position - 1 + total) % total) + 1} of ${total})`}
                onClick={prev}
              >
                <ChevronLeft aria-hidden="true" />
              </button>
              <button
                type="button"
                className="lightbox-nav lightbox-next"
                aria-label={`Next photo (${((position + 1) % total) + 1} of ${total})`}
                onClick={next}
              >
                <ChevronRight aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
