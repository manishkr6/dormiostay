import { useEffect, useLayoutEffect, useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, RefreshCw, Star, Trash2, UploadCloud } from 'lucide-react';
import { ApiError } from '../../lib/api-client';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { EmptyState } from '../ui/empty-state';
import { Input } from '../ui/input';
import {
  confirmPropertyImage,
  deletePropertyImage,
  MAX_PROPERTY_IMAGES,
  PROPERTY_IMAGE_ACCEPT,
  reorderPropertyImages,
  resolvePropertyImageContentType,
  signPropertyImageUpload,
  updatePropertyImage,
  uploadToCloudinary,
  validatePropertyImageFile,
  type CloudinaryUploadResult,
  type PropertyImageRecord,
  type PropertyImageSignResponse,
} from '../../lib/property-images-api';

export interface PropertyPhotoUploaderProps {
  propertyId: string;
  images: PropertyImageRecord[];
  onImagesChange: (nextImages: PropertyImageRecord[]) => void;
  accountKey: string;
  disabled?: boolean;
  onPendingWorkChange?: (pending: boolean) => void;
}

type QueueStatus =
  'validation_error' | 'uploading' | 'confirming' | 'upload_failed' | 'confirm_failed';

interface UploadQueueItem {
  localId: string;
  file: File;
  previewUrl: string;
  altText: string;
  status: QueueStatus;
  progress: number;
  errorMessage: string | null;
  signData: PropertyImageSignResponse | null;
  uploadResult: CloudinaryUploadResult | null;
}

function defaultAltTextFromFilename(filename: string): string {
  const stem = filename
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (stem.length >= 3) {
    return stem.slice(0, 200);
  }
  return 'Property room photo';
}

export function PropertyPhotoUploader({
  propertyId,
  images,
  onImagesChange,
  accountKey,
  disabled = false,
  onPendingWorkChange,
}: PropertyPhotoUploaderProps) {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyImageId, setBusyImageId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [altDrafts, setAltDrafts] = useState<Record<string, string>>({});

  const contextTokenRef = useRef(0);
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const previewUrlsRef = useRef<Set<string>>(new Set());
  const imagesRef = useRef<PropertyImageRecord[]>(images);
  imagesRef.current = images;

  useLayoutEffect(() => {
    const controllers = abortControllersRef.current;
    const urls = previewUrlsRef.current;
    setQueue([]);
    setActionError(null);
    setConfirmDeleteId(null);
    setBusyImageId(null);
    return () => {
      contextTokenRef.current += 1;
      for (const controller of controllers.values()) controller.abort();
      controllers.clear();
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, [propertyId, accountKey]);

  useEffect(() => {
    const drafts: Record<string, string> = {};
    for (const img of images) {
      drafts[img.id] = img.alt_text;
    }
    setAltDrafts(drafts);
  }, [images]);

  const activeUploads = queue.filter(
    (item) => item.status === 'uploading' || item.status === 'confirming',
  ).length;
  const galleryBusy = busyImageId !== null || activeUploads > 0;
  const hasUnsavedAltText = images.some(
    (img) => (altDrafts[img.id] ?? img.alt_text) !== img.alt_text,
  );

  useEffect(() => {
    onPendingWorkChange?.(galleryBusy || hasUnsavedAltText || queue.length > 0);
    return () => onPendingWorkChange?.(false);
  }, [galleryBusy, hasUnsavedAltText, onPendingWorkChange, queue.length]);
  const remainingSlots = Math.max(0, MAX_PROPERTY_IMAGES - images.length - activeUploads);

  const removeQueueItem = (localId: string) => {
    abortControllersRef.current.get(localId)?.abort();
    abortControllersRef.current.delete(localId);
    setQueue((prev) => {
      const target = prev.find((item) => item.localId === localId);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        previewUrlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((item) => item.localId !== localId);
    });
  };

  const runConfirmOnly = async (
    localId: string,
    signData: PropertyImageSignResponse,
    uploadResult: CloudinaryUploadResult,
    altText: string,
    tokenAtStart: number,
  ) => {
    if (
      disabled ||
      busyImageId !== null ||
      abortControllersRef.current.has(localId) ||
      imagesRef.current.length + abortControllersRef.current.size >= MAX_PROPERTY_IMAGES
    )
      return;
    const trimmedAlt = altText.trim();
    if (trimmedAlt.length < 3) {
      setQueue((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? {
                ...item,
                status: 'confirm_failed',
                errorMessage: 'Alt text must be at least 3 characters.',
              }
            : item,
        ),
      );
      return;
    }

    const controller = new AbortController();
    abortControllersRef.current.set(localId, controller);
    setQueue((prev) =>
      prev.map((item) =>
        item.localId === localId
          ? { ...item, status: 'confirming', progress: 100, errorMessage: null }
          : item,
      ),
    );

    try {
      const saved = await confirmPropertyImage(
        propertyId,
        {
          upload_token: signData.upload_token,
          alt_text: trimmedAlt,
          is_cover: false,
          public_id: uploadResult.public_id,
          secure_url: uploadResult.secure_url,
        },
        controller.signal,
      );
      if (contextTokenRef.current !== tokenAtStart || controller.signal.aborted) {
        return;
      }
      const next = [...imagesRef.current.filter((img) => img.id !== saved.id), saved].sort(
        (a, b) => a.sort_order - b.sort_order,
      );
      imagesRef.current = next;
      onImagesChange(next);
      removeQueueItem(localId);
    } catch (err) {
      if (contextTokenRef.current !== tokenAtStart || controller.signal.aborted) {
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      const msg =
        err instanceof Error && err.message ? err.message : "That photo couldn't be saved.";
      setQueue((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? {
                ...item,
                status:
                  err instanceof ApiError &&
                  ['UPLOAD_TOKEN_EXPIRED', 'CLOUDINARY_ASSET_NOT_FOUND'].includes(err.code)
                    ? 'upload_failed'
                    : 'confirm_failed',
                errorMessage: msg,
              }
            : item,
        ),
      );
    } finally {
      abortControllersRef.current.delete(localId);
    }
  };

  const runFullUpload = async (item: UploadQueueItem, tokenAtStart: number) => {
    if (
      disabled ||
      busyImageId !== null ||
      abortControllersRef.current.has(item.localId) ||
      imagesRef.current.length + abortControllersRef.current.size >= MAX_PROPERTY_IMAGES
    )
      return;
    const controller = new AbortController();
    abortControllersRef.current.set(item.localId, controller);
    setQueue((prev) =>
      prev.map((entry) =>
        entry.localId === item.localId
          ? { ...entry, status: 'uploading', progress: 0, errorMessage: null }
          : entry,
      ),
    );

    let signData: PropertyImageSignResponse;
    let uploadResult: CloudinaryUploadResult;
    try {
      const contentType = resolvePropertyImageContentType(item.file);
      if (!contentType) {
        setQueue((prev) =>
          prev.map((entry) =>
            entry.localId === item.localId
              ? {
                  ...entry,
                  status: 'validation_error',
                  errorMessage: 'Please choose a regular photo file (not a video, PDF, or SVG).',
                }
              : entry,
          ),
        );
        abortControllersRef.current.delete(item.localId);
        return;
      }
      signData = await signPropertyImageUpload(
        propertyId,
        {
          content_type: contentType,
          size_bytes: item.file.size,
        },
        controller.signal,
      );
      if (contextTokenRef.current !== tokenAtStart || controller.signal.aborted) {
        return;
      }
      uploadResult = await uploadToCloudinary(signData, item.file, {
        signal: controller.signal,
        onProgress: (percent) => {
          if (contextTokenRef.current !== tokenAtStart || controller.signal.aborted) {
            return;
          }
          setQueue((prev) =>
            prev.map((entry) =>
              entry.localId === item.localId ? { ...entry, progress: percent } : entry,
            ),
          );
        },
      });
    } catch (err) {
      if (contextTokenRef.current !== tokenAtStart || controller.signal.aborted) {
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setQueue((prev) =>
        prev.map((entry) =>
          entry.localId === item.localId
            ? {
                ...entry,
                status: 'upload_failed',
                errorMessage:
                  err instanceof Error && err.message
                    ? err.message
                    : "That file couldn't be uploaded.",
              }
            : entry,
        ),
      );
      abortControllersRef.current.delete(item.localId);
      return;
    }

    if (contextTokenRef.current !== tokenAtStart || controller.signal.aborted) {
      return;
    }

    setQueue((prev) =>
      prev.map((entry) =>
        entry.localId === item.localId
          ? { ...entry, signData, uploadResult, status: 'confirming', progress: 100 }
          : entry,
      ),
    );
    abortControllersRef.current.delete(item.localId);
    await runConfirmOnly(item.localId, signData, uploadResult, item.altText, tokenAtStart);
  };

  const handleFilesSelected = (fileList: FileList | File[]) => {
    if (disabled || abortControllersRef.current.has('gallery')) {
      return;
    }
    const files = Array.from(fileList);
    if (files.length === 0) {
      return;
    }
    setActionError(null);
    const tokenAtStart = contextTokenRef.current;

    let available = Math.max(
      0,
      MAX_PROPERTY_IMAGES - imagesRef.current.length - abortControllersRef.current.size,
    );

    const newItems: UploadQueueItem[] = [];
    for (const file of files) {
      const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const previewUrl = URL.createObjectURL(file);
      previewUrlsRef.current.add(previewUrl);
      const validationErr = validatePropertyImageFile(file);

      if (validationErr) {
        newItems.push({
          localId,
          file,
          previewUrl,
          altText: defaultAltTextFromFilename(file.name),
          status: 'validation_error',
          progress: 0,
          errorMessage: validationErr,
          signData: null,
          uploadResult: null,
        });
        continue;
      }

      if (available <= 0) {
        newItems.push({
          localId,
          file,
          previewUrl,
          altText: defaultAltTextFromFilename(file.name),
          status: 'validation_error',
          progress: 0,
          errorMessage: `Maximum ${MAX_PROPERTY_IMAGES} photos per property reached.`,
          signData: null,
          uploadResult: null,
        });
        continue;
      }

      available -= 1;
      newItems.push({
        localId,
        file,
        previewUrl,
        altText: defaultAltTextFromFilename(file.name),
        status: 'uploading',
        progress: 0,
        errorMessage: null,
        signData: null,
        uploadResult: null,
      });
    }

    setQueue((prev) => [...prev, ...newItems]);
    for (const item of newItems) {
      if (item.status === 'uploading') {
        void runFullUpload(item, tokenAtStart);
      }
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= images.length || busyImageId !== null) {
      return;
    }
    const nextOrder = [...images];
    const [moved] = nextOrder.splice(index, 1);
    if (!moved) {
      return;
    }
    nextOrder.splice(targetIndex, 0, moved);
    if (disabled || abortControllersRef.current.size) return;
    setBusyImageId(moved.id);
    const token = contextTokenRef.current;
    const controller = new AbortController();
    abortControllersRef.current.set('gallery', controller);
    setActionError(null);
    try {
      const updated = await reorderPropertyImages(
        propertyId,
        nextOrder.map((img) => img.id),
        controller.signal,
      );
      if (token !== contextTokenRef.current) return;
      onImagesChange(updated);
    } catch (err) {
      if (token !== contextTokenRef.current) return;
      setActionError(err instanceof Error ? err.message : 'Could not reorder photos.');
    } finally {
      if (token === contextTokenRef.current) {
        abortControllersRef.current.delete('gallery');
        setBusyImageId(null);
      }
    }
  };

  const handleSetCover = async (imageId: string) => {
    if (busyImageId !== null) {
      return;
    }
    if (disabled || abortControllersRef.current.size) return;
    setBusyImageId(imageId);
    const token = contextTokenRef.current;
    const controller = new AbortController();
    abortControllersRef.current.set('gallery', controller);
    setActionError(null);
    try {
      const updated = await updatePropertyImage(
        propertyId,
        imageId,
        { is_cover: true },
        controller.signal,
      );
      if (token !== contextTokenRef.current) return;
      onImagesChange(
        images.map((img) => (img.id === updated.id ? updated : { ...img, is_cover: false })),
      );
    } catch (err) {
      if (token !== contextTokenRef.current) return;
      setActionError(err instanceof Error ? err.message : 'Could not update cover photo.');
    } finally {
      if (token === contextTokenRef.current) {
        abortControllersRef.current.delete('gallery');
        setBusyImageId(null);
      }
    }
  };

  const handleSaveAltText = async (imageId: string) => {
    const nextAlt = (altDrafts[imageId] ?? '').trim();
    if (nextAlt.length < 3) {
      setActionError('Alt text must be at least 3 characters.');
      return;
    }
    if (disabled || abortControllersRef.current.size) return;
    setBusyImageId(imageId);
    const token = contextTokenRef.current;
    const controller = new AbortController();
    abortControllersRef.current.set('gallery', controller);
    setActionError(null);
    try {
      const updated = await updatePropertyImage(
        propertyId,
        imageId,
        { alt_text: nextAlt },
        controller.signal,
      );
      if (token !== contextTokenRef.current) return;
      onImagesChange(images.map((img) => (img.id === updated.id ? updated : img)));
    } catch (err) {
      if (token !== contextTokenRef.current) return;
      setActionError(err instanceof Error ? err.message : 'Could not save alt text.');
    } finally {
      if (token === contextTokenRef.current) {
        abortControllersRef.current.delete('gallery');
        setBusyImageId(null);
      }
    }
  };

  const handleConfirmDelete = async (imageId: string) => {
    if (disabled || abortControllersRef.current.size) return;
    setBusyImageId(imageId);
    const token = contextTokenRef.current;
    const controller = new AbortController();
    abortControllersRef.current.set('gallery', controller);
    setActionError(null);
    try {
      const remaining = await deletePropertyImage(propertyId, imageId, controller.signal);
      if (token !== contextTokenRef.current) return;
      setConfirmDeleteId(null);
      onImagesChange(remaining);
    } catch (err) {
      if (token !== contextTokenRef.current) return;
      setActionError(err instanceof Error ? err.message : 'Could not delete photo.');
    } finally {
      if (token === contextTokenRef.current) {
        abortControllersRef.current.delete('gallery');
        setBusyImageId(null);
      }
    }
  };

  return (
    <section aria-labelledby={`${inputId}-heading`} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id={`${inputId}-heading`}
            className="font-serif text-xl font-semibold text-indigo-950"
          >
            Property photos
          </h2>
          <p className="text-sm text-slate-600">
            Add any room or building photo (up to 10 MB each, max 12 photos).
          </p>
        </div>
        <Badge tone="neutral">
          {images.length} of {MAX_PROPERTY_IMAGES} photos · {remainingSlots} remaining
        </Badge>
      </div>

      <Card
        className={`border-2 border-dashed p-6 text-center transition-colors ${
          isDragging ? 'border-violet-600 bg-violet-50/60' : 'border-slate-300 bg-[#FAF9F6]'
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) {
            setIsDragging(true);
          }
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (!disabled && e.dataTransfer.files.length > 0) {
            handleFilesSelected(e.dataTransfer.files);
          }
        }}
      >
        <div className="mx-auto flex max-w-md flex-col items-center gap-3">
          <UploadCloud className="h-8 w-8 text-[#6D4AFF]" aria-hidden="true" />
          <p className="text-sm font-medium text-[#312E81]">
            Drag and drop property photos here, or select files from your device.
          </p>
          <input
            ref={fileInputRef}
            id={inputId}
            type="file"
            tabIndex={-1}
            accept={PROPERTY_IMAGE_ACCEPT}
            multiple
            disabled={disabled || remainingSlots === 0}
            className="sr-only"
            aria-label="Select property photos"
            onChange={(e) => {
              if (e.target.files) {
                handleFilesSelected(e.target.files);
              }
              e.target.value = '';
            }}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={disabled || remainingSlots === 0}
            onClick={() => fileInputRef.current?.click()}
          >
            <ImagePlus className="mr-2 h-4 w-4" aria-hidden="true" />
            Select photos
          </Button>
        </div>
      </Card>

      {actionError ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {actionError}
        </p>
      ) : null}

      {queue.length > 0 ? (
        <div className="space-y-3" aria-label="Uploading photos">
          {queue.map((item) => (
            <Card
              key={item.localId}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center"
            >
              <img
                src={item.previewUrl}
                alt={item.altText}
                className="h-20 w-24 rounded-md object-cover"
              />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-medium text-slate-900">{item.file.name}</p>
                  <span className="text-xs text-slate-600">
                    {item.status === 'uploading'
                      ? `Uploading ${item.progress}%`
                      : item.status === 'confirming'
                        ? 'Saving to property…'
                        : item.status === 'confirm_failed'
                          ? 'Save failed'
                          : item.status === 'upload_failed'
                            ? 'Upload failed'
                            : 'Invalid file'}
                  </span>
                </div>

                {item.status === 'uploading' || item.status === 'confirming' ? (
                  <div
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={item.progress}
                    className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
                  >
                    <div
                      className="h-full bg-[#6D4AFF] transition-all"
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                ) : null}

                <Input
                  label={`Alt text for ${item.file.name}`}
                  aria-label={`Alt text for ${item.file.name}`}
                  value={item.altText}
                  disabled={item.status === 'uploading' || item.status === 'confirming'}
                  onChange={(e) => {
                    const nextAlt = e.target.value;
                    setQueue((prev) =>
                      prev.map((q) =>
                        q.localId === item.localId ? { ...q, altText: nextAlt } : q,
                      ),
                    );
                  }}
                  placeholder="Describe this photo (minimum 3 characters)"
                />

                {item.errorMessage ? (
                  <p role="alert" className="text-xs text-red-700">
                    {item.errorMessage}
                  </p>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                {item.status === 'upload_failed' ? (
                  <Button
                    type="button"
                    size="small"
                    variant="secondary"
                    disabled={disabled || remainingSlots === 0 || busyImageId !== null}
                    onClick={() => void runFullUpload(item, contextTokenRef.current)}
                  >
                    <RefreshCw className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                    Retry upload
                  </Button>
                ) : null}
                {item.status === 'confirm_failed' && item.signData && item.uploadResult ? (
                  <Button
                    type="button"
                    size="small"
                    variant="secondary"
                    disabled={disabled || remainingSlots === 0 || busyImageId !== null}
                    onClick={() =>
                      void runConfirmOnly(
                        item.localId,
                        item.signData!,
                        item.uploadResult!,
                        item.altText,
                        contextTokenRef.current,
                      )
                    }
                  >
                    <RefreshCw className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                    Retry save
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="small"
                  variant="ghost"
                  aria-label={`Dismiss ${item.file.name}`}
                  onClick={() => removeQueueItem(item.localId)}
                >
                  Dismiss
                </Button>
              </div>
            </Card>
          ))}
        </div>
      ) : null}

      {images.length === 0 ? (
        <EmptyState
          title="No property photos yet"
          description="Upload at least one clear photo of your building or rooms."
          action={null}
        />
      ) : (
        <ul className="space-y-3" aria-label="Saved property photos">
          {images.map((img, index) => (
            <li key={img.id}>
              <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <img
                  src={img.url}
                  alt={img.alt_text}
                  className="h-24 w-32 rounded-md object-cover"
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-slate-500">Photo {index + 1}</span>
                    {img.is_cover ? <Badge tone="success">Cover photo</Badge> : null}
                  </div>
                  <div className="flex gap-2">
                    <Input
                      label={`Alt text for photo ${index + 1}`}
                      aria-label={`Alt text for photo ${index + 1}`}
                      value={altDrafts[img.id] ?? img.alt_text}
                      disabled={disabled || galleryBusy}
                      onChange={(e) =>
                        setAltDrafts((prev) => ({ ...prev, [img.id]: e.target.value }))
                      }
                    />
                    <Button
                      type="button"
                      size="small"
                      variant="secondary"
                      disabled={disabled || galleryBusy}
                      onClick={() => void handleSaveAltText(img.id)}
                    >
                      Save alt text
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="small"
                    variant="ghost"
                    aria-label={`Move photo ${index + 1} up`}
                    disabled={disabled || index === 0 || galleryBusy}
                    onClick={() => void handleMove(index, -1)}
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="small"
                    variant="ghost"
                    aria-label={`Move photo ${index + 1} down`}
                    disabled={disabled || index === images.length - 1 || galleryBusy}
                    onClick={() => void handleMove(index, 1)}
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  {!img.is_cover ? (
                    <Button
                      type="button"
                      size="small"
                      variant="secondary"
                      disabled={disabled || galleryBusy}
                      onClick={() => void handleSetCover(img.id)}
                    >
                      <Star className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                      Set as cover
                    </Button>
                  ) : null}
                  {confirmDeleteId === img.id ? (
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="small"
                        variant="destructive"
                        disabled={disabled || galleryBusy}
                        onClick={() => void handleConfirmDelete(img.id)}
                      >
                        Confirm remove
                      </Button>
                      <Button
                        type="button"
                        size="small"
                        variant="ghost"
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      size="small"
                      variant="ghost"
                      aria-label={`Remove photo ${index + 1}`}
                      disabled={disabled || galleryBusy}
                      onClick={() => setConfirmDeleteId(img.id)}
                    >
                      <Trash2 className="h-4 w-4 text-red-600" aria-hidden="true" />
                    </Button>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
