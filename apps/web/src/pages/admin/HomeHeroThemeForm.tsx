import { useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Film,
  Globe,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Monitor,
  Play,
  Search,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Switch } from '../../components/ui/switch';
import {
  HERO_BADGE_MAX,
  HERO_GREETING_MAX,
  HERO_OVERLAY_DEFAULT,
  HERO_OVERLAY_MAX,
  HERO_OVERLAY_MIN,
  HERO_TITLE_MAX,
  clampOverlayOpacity,
  createAdminHomeHeroTheme,
  istInputToUtcIso,
  requestHomeHeroUploadParams,
  updateAdminHomeHeroTheme,
  uploadHeroMediaToCloudinary,
  utcIsoToIstInput,
  validateHeroFile,
  type AdminHomeHeroTheme,
  type HomeHeroMediaType,
  type HomeHeroTargetPlatform,
  type HomeHeroThemeCreatePayload,
  type HomeHeroThemeUpdatePayload,
} from '../../lib/home-hero-api';
import { ApiError } from '../../lib/api-client';
import { cn } from '../../lib/utils';

type UploadFieldKey = 'media' | 'poster' | 'mobile_media' | 'mobile_poster';

function extractMediaLabel(url: string, mediaType: HomeHeroMediaType): string {
  try {
    const pathname = new URL(url).pathname;
    const segment = pathname.split('/').filter(Boolean).pop();
    if (segment) return decodeURIComponent(segment);
  } catch {
    // Fallback below when URL cannot be parsed
  }
  return mediaType === 'video' ? 'Uploaded video' : 'Uploaded image';
}

function SectionCard({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-4 rounded-2xl border border-[#e6e3f2] bg-white p-4 shadow-[0_1px_2px_rgba(30,27,75,0.03)] sm:p-5">
      <div className="space-y-0.5">
        <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-[#1E1B4B]">{title}</h3>
        {description ? <p className="text-xs text-console-muted">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

interface UploadZoneProps {
  id: string;
  label: string;
  mediaType: HomeHeroMediaType;
  value: string | null;
  required?: boolean;
  helperText?: string;
  allowClear?: boolean;
  busy: boolean;
  progress: number;
  error: string | null;
  onSelectFile: (file: File) => void;
  onClear?: () => void;
}

function HeroUploadZone({
  id,
  label,
  mediaType,
  value,
  required = false,
  helperText,
  allowClear = false,
  busy,
  progress,
  error,
  onSelectFile,
  onClear,
}: UploadZoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const accept =
    mediaType === 'video' ? 'video/mp4,video/webm,.mp4,.webm' : 'image/jpeg,image/png,image/webp';

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) onSelectFile(file);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-semibold text-console-ink">
          {label} {required ? <span className="text-rose-600">*</span> : null}
        </label>
        {allowClear && value && onClear ? (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Clear
          </button>
        ) : null}
      </div>

      <div
        className={cn(
          'flex flex-col gap-3 rounded-xl border p-3 transition-colors sm:flex-row sm:items-center',
          error
            ? 'border-rose-300 bg-rose-50/40'
            : value
              ? 'border-[#ddd8f3] bg-[#faf9fe]'
              : 'border-dashed border-[#cbc5e3] bg-[#f8f7fc]',
        )}
      >
        <div
          className={cn(
            'relative flex h-14 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border',
            value
              ? mediaType === 'video'
                ? 'border-[#d6cff7] bg-[#1E1B4B]'
                : 'border-[#ddd8f3] bg-white'
              : 'border-[#e3dfef] bg-white',
          )}
        >
          {value ? (
            mediaType === 'video' ? (
              <>
                <Film className="h-5 w-5 text-[#C4B5FD]" aria-hidden="true" />
                <span
                  aria-hidden="true"
                  className="absolute right-1 bottom-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-white/90 text-[#1E1B4B]"
                >
                  <Play className="h-2.5 w-2.5 fill-current" />
                </span>
              </>
            ) : (
              <img src={value} alt="" className="h-full w-full object-cover" />
            )
          ) : mediaType === 'video' ? (
            <Film className="h-5 w-5 text-[#6D4AFF]/70" aria-hidden="true" />
          ) : (
            <ImageIcon className="h-5 w-5 text-[#6D4AFF]/70" aria-hidden="true" />
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          {value ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                Uploaded
              </span>
              <p className="min-w-0 truncate text-xs font-semibold text-console-ink" title={value}>
                {extractMediaLabel(value, mediaType)}
              </p>
            </div>
          ) : (
            <p className="text-xs font-semibold text-console-ink">
              {mediaType === 'video'
                ? 'Select a muted MP4 or WebM clip'
                : 'Select a JPG, PNG, or WebP image'}
            </p>
          )}

          {busy ? (
            <div className="space-y-1 pt-0.5">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#e3dfef]">
                <div
                  className="h-full rounded-full bg-[#6D4AFF] transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="text-[11px] font-medium text-[#5B38F5]">Uploading… {progress}%</p>
            </div>
          ) : helperText ? (
            <p className="text-[11px] leading-4 text-console-muted">{helperText}</p>
          ) : null}
        </div>

        <input
          ref={inputRef}
          id={id}
          type="file"
          accept={accept}
          onChange={handleChange}
          className="sr-only"
          disabled={busy}
        />
        <Button
          type="button"
          variant="secondary"
          size="small"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="shrink-0 self-start border-[#d8d2ee] bg-white text-[#1E1B4B] hover:border-[#6D4AFF]/50 hover:bg-[#f4f1ff] sm:self-center"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#6D4AFF]" aria-hidden="true" />
          ) : (
            <Upload className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
          )}
          <span>{value ? 'Replace' : 'Upload'}</span>
        </Button>
      </div>

      {error ? (
        <p role="alert" className="text-xs font-medium text-rose-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface HomeHeroThemeFormProps {
  open: boolean;
  theme: AdminHomeHeroTheme | null;
  onClose: () => void;
  onSaved: (theme: AdminHomeHeroTheme, mode: 'created' | 'updated') => void;
}

export function HomeHeroThemeForm({ open, theme, onClose, onSaved }: HomeHeroThemeFormProps) {
  const isEditing = theme !== null;
  const [title, setTitle] = useState(theme?.title ?? '');
  const [mediaType, setMediaType] = useState<HomeHeroMediaType>(theme?.media_type ?? 'image');
  const [mediaUrl, setMediaUrl] = useState<string | null>(theme?.media_url ?? null);
  const [posterUrl, setPosterUrl] = useState<string | null>(theme?.poster_url ?? null);
  const [mobileMediaUrl, setMobileMediaUrl] = useState<string | null>(
    theme?.mobile_media_url ?? null,
  );
  const [mobilePosterUrl, setMobilePosterUrl] = useState<string | null>(
    theme?.mobile_poster_url ?? null,
  );
  const [showMobileOverrides, setShowMobileOverrides] = useState(
    Boolean(theme?.mobile_media_url || theme?.mobile_poster_url),
  );
  const [greetingPrefix, setGreetingPrefix] = useState(theme?.greeting_prefix ?? '');
  const [badgeText, setBadgeText] = useState(theme?.badge_text ?? '');
  const [overlayOpacity, setOverlayOpacity] = useState(
    clampOverlayOpacity(theme?.overlay_opacity ?? HERO_OVERLAY_DEFAULT),
  );
  const [targetPlatform, setTargetPlatform] = useState<HomeHeroTargetPlatform>(
    theme?.target_platform ?? 'all',
  );
  const [priority, setPriority] = useState(String(theme?.priority ?? 0));
  const [startsAtIst, setStartsAtIst] = useState(utcIsoToIstInput(theme?.starts_at));
  const [endsAtIst, setEndsAtIst] = useState(utcIsoToIstInput(theme?.ends_at));
  const [isActive, setIsActive] = useState(theme?.is_active ?? true);

  const [uploading, setUploading] = useState<Record<UploadFieldKey, boolean>>({
    media: false,
    poster: false,
    mobile_media: false,
    mobile_poster: false,
  });
  const [progress, setProgress] = useState<Record<UploadFieldKey, number>>({
    media: 0,
    poster: 0,
    mobile_media: 0,
    mobile_poster: 0,
  });
  const [uploadErrors, setUploadErrors] = useState<Record<UploadFieldKey, string | null>>({
    media: null,
    poster: null,
    mobile_media: null,
    mobile_poster: null,
  });
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const anyUploading = Object.values(uploading).some(Boolean);
  const hasMobileOverrides = Boolean(mobileMediaUrl || mobilePosterUrl);

  const handleUpload = async (
    field: UploadFieldKey,
    expectedType: HomeHeroMediaType,
    file: File,
    onDone: (secureUrl: string) => void,
  ) => {
    const validationErr = validateHeroFile(file, expectedType);
    if (validationErr) {
      setUploadErrors((prev) => ({ ...prev, [field]: validationErr }));
      return;
    }
    setUploadErrors((prev) => ({ ...prev, [field]: null }));
    setUploading((prev) => ({ ...prev, [field]: true }));
    setProgress((prev) => ({ ...prev, [field]: 0 }));
    try {
      const params = await requestHomeHeroUploadParams(expectedType);
      const uploaded = await uploadHeroMediaToCloudinary(params, file, {
        onProgress: (pct) => setProgress((prev) => ({ ...prev, [field]: pct })),
      });
      onDone(uploaded.secure_url);
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Upload failed. Please try again.';
      setUploadErrors((prev) => ({ ...prev, [field]: message }));
    } finally {
      setUploading((prev) => ({ ...prev, [field]: false }));
    }
  };

  const handleMediaTypeChange = (next: HomeHeroMediaType) => {
    if (next === mediaType) return;
    setMediaType(next);
    // Clear media URLs when switching resource_type so a mismatched image/video URL isn't submitted.
    setMediaUrl(null);
    setMobileMediaUrl(null);
    setUploadErrors((prev) => ({ ...prev, media: null, mobile_media: null, poster: null }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitError(null);

    const trimmedTitle = title.trim();
    if (!trimmedTitle || trimmedTitle.length > HERO_TITLE_MAX) {
      setSubmitError(`Title is required (1–${HERO_TITLE_MAX} characters).`);
      return;
    }
    if (!mediaUrl) {
      setSubmitError(`Please upload a ${mediaType === 'video' ? 'video' : 'photo'} first.`);
      return;
    }
    if (mediaType === 'video' && !posterUrl) {
      setSubmitError('A poster image is required for looping video themes.');
      return;
    }
    const parsedPriority = Number.parseInt(priority, 10);
    if (!Number.isFinite(parsedPriority) || parsedPriority < -10000 || parsedPriority > 10000) {
      setSubmitError('Priority must be an integer between -10,000 and 10,000.');
      return;
    }
    const startsUtc = istInputToUtcIso(startsAtIst);
    const endsUtc = istInputToUtcIso(endsAtIst);
    if (startsAtIst.trim() && !startsUtc) {
      setSubmitError('Invalid start date/time.');
      return;
    }
    if (endsAtIst.trim() && !endsUtc) {
      setSubmitError('Invalid end date/time.');
      return;
    }
    if (startsUtc && endsUtc && new Date(endsUtc) <= new Date(startsUtc)) {
      setSubmitError('End date/time must be later than start date/time.');
      return;
    }

    const clampedOpacity = clampOverlayOpacity(overlayOpacity);
    const cleanGreeting = greetingPrefix.trim() || null;
    const cleanBadge = badgeText.trim() || null;

    setSaving(true);
    try {
      if (isEditing && theme) {
        const patch: HomeHeroThemeUpdatePayload = {
          title: trimmedTitle,
          media_type: mediaType,
          media_url: mediaUrl,
          poster_url: mediaType === 'video' ? posterUrl : posterUrl || null,
          mobile_media_url: mobileMediaUrl || null,
          mobile_poster_url: mobilePosterUrl || null,
          greeting_prefix: cleanGreeting,
          badge_text: cleanBadge,
          overlay_opacity: clampedOpacity,
          target_platform: targetPlatform,
          starts_at: startsUtc,
          ends_at: endsUtc,
          priority: parsedPriority,
          is_active: isActive,
        };
        const updated = await updateAdminHomeHeroTheme(theme.id, patch);
        onSaved(updated, 'updated');
      } else {
        const payload: HomeHeroThemeCreatePayload = {
          title: trimmedTitle,
          media_type: mediaType,
          media_url: mediaUrl,
          poster_url: posterUrl || null,
          mobile_media_url: mobileMediaUrl || null,
          mobile_poster_url: mobilePosterUrl || null,
          greeting_prefix: cleanGreeting,
          badge_text: cleanBadge,
          overlay_opacity: clampedOpacity,
          target_platform: targetPlatform,
          starts_at: startsUtc,
          ends_at: endsUtc,
          priority: parsedPriority,
          is_active: isActive,
        };
        const created = await createAdminHomeHeroTheme(payload);
        onSaved(created, 'created');
      }
    } catch (err) {
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Could not save theme. Please try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  const previewDesktopMedia = mediaUrl || '/assets/hero-bg.webp';
  const previewDesktopPoster = posterUrl || undefined;
  const previewMobileMedia = mobileMediaUrl || mediaUrl || '/assets/hero-bg-mobile.webp';
  const previewMobilePoster = mobilePosterUrl || posterUrl || undefined;
  const previewScrim = `linear-gradient(180deg, rgba(16,14,42,${overlayOpacity.toFixed(2)}) 0%, rgba(16,14,42,${Math.min(0.82, overlayOpacity + 0.08).toFixed(2)}) 58%, rgba(16,14,42,${Math.min(0.88, overlayOpacity + 0.16).toFixed(2)}) 100%)`;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="dialog dialog-drawer w-full! max-w-[700px]! border-l border-[#e3dfef] bg-[#f6f6fb] outline-none!">
          <header className="dialog-header border-b border-[#e6e3f2] bg-linear-to-b from-[#faf9fd] to-white">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#ede9fe] text-[#6D4AFF]">
                {mediaType === 'video' ? (
                  <Film className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ImageIcon className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
              <Dialog.Title className="font-heading text-xl font-semibold text-[#1E1B4B]">
                {isEditing ? 'Edit Hero Theme' : 'New Hero Theme'}
              </Dialog.Title>
            </div>
            <Dialog.Description>
              Upload seasonal media and preview desktop and mobile framing before publishing.
            </Dialog.Description>
          </header>

          <form
            id="home-hero-theme-form"
            onSubmit={(e) => void handleSubmit(e)}
            className="dialog-body min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-[#f6f6fb] px-5 py-5 sm:px-6"
          >
            {submitError ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800 shadow-xs"
              >
                {submitError}
              </div>
            ) : null}

            {/* Live dual preview */}
            <section className="overflow-hidden rounded-2xl border border-[#e3dfef] bg-white p-4 shadow-[0_1px_2px_rgba(30,27,75,0.03)]">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-[0.08em] text-[#1E1B4B]">
                  Live preview
                </p>
                <div className="flex items-center gap-1.5">
                  <span className="rounded-full border border-[#e3dfef] bg-[#f8f7fc] px-2.5 py-0.5 text-[11px] font-medium text-console-muted tabular-nums">
                    Scrim {Math.round(overlayOpacity * 100)}%
                  </span>
                  <span className="rounded-full border border-violet-200 bg-violet-50 px-2.5 py-0.5 text-[11px] font-semibold text-violet-800">
                    {mediaType === 'video' ? 'Looping Video' : 'Photo'}
                  </span>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_172px] sm:items-center">
                {/* Desktop 16:9 */}
                <div className="space-y-1.5">
                  <div className="relative aspect-video overflow-hidden rounded-xl border border-[#d9d4eb] bg-[#141210] text-white shadow-sm">
                    {mediaType === 'video' && mediaUrl ? (
                      <video
                        src={mediaUrl}
                        poster={previewDesktopPoster}
                        autoPlay
                        muted
                        loop
                        playsInline
                        className="h-full w-full object-cover object-center"
                      />
                    ) : (
                      <img
                        src={previewDesktopMedia}
                        alt=""
                        className="h-full w-full object-cover object-center"
                      />
                    )}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0"
                      style={{ background: previewScrim }}
                    />
                    <div className="absolute inset-0 flex flex-col justify-center p-5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full border border-white/25 bg-white/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em]">
                          Sikkim Stays
                        </span>
                        {badgeText.trim() ? (
                          <span className="rounded-full border border-[#C4B5FD]/40 bg-[#6D4AFF]/45 px-2 py-0.5 text-[9px] font-semibold text-white">
                            {badgeText.trim()}
                          </span>
                        ) : null}
                      </div>
                      {greetingPrefix.trim() ? (
                        <p className="mt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#E9D5FF]">
                          {greetingPrefix.trim()}
                        </p>
                      ) : null}
                      <p className="mt-1 max-w-[260px] font-heading text-xl font-semibold leading-tight">
                        Find a place that feels like{' '}
                        <span className="italic text-[#F7C57C]">home.</span>
                      </p>
                    </div>
                  </div>
                  <p className="text-center text-[11px] font-medium text-console-muted">
                    Desktop · 16:9
                  </p>
                </div>

                {/* Mobile portrait hero straddling pill search bar */}
                <div className="mx-auto w-[172px] space-y-1.5">
                  <div className="rounded-[24px] border border-[#d6d1e8] bg-[#f6f6fb] p-1.5 shadow-sm">
                    <div className="relative h-[146px] overflow-hidden rounded-t-[18px] rounded-b-[20px] bg-[#1E1B4B] text-white">
                      {mediaType === 'video' && (mobileMediaUrl || mediaUrl) ? (
                        <video
                          src={previewMobileMedia}
                          poster={previewMobilePoster}
                          autoPlay
                          muted
                          loop
                          playsInline
                          className="h-full w-full object-cover object-center"
                        />
                      ) : (
                        <img
                          src={previewMobileMedia}
                          alt=""
                          className="h-full w-full object-cover object-center"
                        />
                      )}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0"
                        style={{ background: previewScrim }}
                      />
                      <span
                        aria-hidden="true"
                        className="absolute top-2 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-white/30"
                      />
                      <div className="absolute inset-x-0 bottom-7 px-2.5">
                        {badgeText.trim() ? (
                          <span className="inline-block rounded-full bg-[#6D4AFF]/55 px-1.5 py-0.5 text-[8px] font-semibold text-white">
                            {badgeText.trim()}
                          </span>
                        ) : null}
                        <p className="mt-0.5 truncate text-[12px] font-bold leading-tight">
                          {greetingPrefix.trim() || 'Hello there'}
                        </p>
                        <p className="truncate text-[8.5px] text-white/85">
                          Find a student stay near campus
                        </p>
                      </div>
                    </div>
                    <div className="relative z-10 mx-1.5 -mt-4 flex h-7 items-center gap-1 rounded-full border border-[#e7e5f0] bg-white px-2 shadow-sm">
                      <Search className="h-2.5 w-2.5 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
                      <span className="truncate text-[8px] text-slate-500">Search campus…</span>
                      <span className="ml-auto inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#6D4AFF]">
                        <MapPin className="h-2.5 w-2.5 text-white" aria-hidden="true" />
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-16 mx-auto rounded-full bg-[#e3dfef]" />
                  </div>
                  <p className="text-center text-[11px] font-medium text-console-muted">
                    Mobile preview
                  </p>
                </div>
              </div>
            </section>

            {/* Basics */}
            <SectionCard title="Basics">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="hero-title" className="text-xs font-semibold text-console-ink">
                    Title <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="hero-title"
                    type="text"
                    required
                    maxLength={HERO_TITLE_MAX}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., New Year 2027"
                    className="w-full rounded-xl border border-[#dcd7ec] bg-white px-3.5 py-2.5 text-sm text-console-ink placeholder:text-slate-400 focus:border-[#6D4AFF] focus:outline-none focus:ring-2 focus:ring-[#6D4AFF]/20"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-console-ink">Media type</span>
                  <div
                    role="radiogroup"
                    aria-label="Media type"
                    className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#dcd7ec] bg-[#f4f2fa] p-1"
                  >
                    {(
                      [
                        { value: 'image', label: 'Photo', icon: ImageIcon },
                        { value: 'video', label: 'Looping Video', icon: Film },
                      ] as const
                    ).map(({ value, label, icon: Icon }) => {
                      const active = mediaType === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => handleMediaTypeChange(value)}
                          className={cn(
                            'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-all',
                            active
                              ? 'bg-white text-[#1E1B4B] shadow-xs ring-1 ring-[#6D4AFF]/25'
                              : 'text-console-muted hover:text-console-ink',
                          )}
                        >
                          <Icon
                            className={cn('h-3.5 w-3.5', active ? 'text-[#6D4AFF]' : '')}
                            aria-hidden="true"
                          />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </SectionCard>

            {/* Media */}
            <SectionCard
              title="Media"
              description="Direct signed uploads to Cloudinary. Focal details should stay within the center ~60%."
            >
              <div className="space-y-4">
                <HeroUploadZone
                  id="hero-primary-upload"
                  label={mediaType === 'video' ? 'Primary video (MP4/WebM)' : 'Primary photo'}
                  mediaType={mediaType}
                  value={mediaUrl}
                  required
                  helperText="Landscape 16:9 or 3:2, keep focal details in center ~60%. Video: muted MP4/WebM, ~5–8 sec, max 15 MB."
                  busy={uploading.media}
                  progress={progress.media}
                  error={uploadErrors.media}
                  onSelectFile={(file) =>
                    void handleUpload('media', mediaType, file, (url) => setMediaUrl(url))
                  }
                />

                <HeroUploadZone
                  id="hero-poster-upload"
                  label={
                    mediaType === 'video'
                      ? 'Poster image (required for video)'
                      : 'Fallback poster image (optional)'
                  }
                  mediaType="image"
                  value={posterUrl}
                  required={mediaType === 'video'}
                  allowClear={mediaType === 'image'}
                  helperText="Static JPG/PNG/WebP (max 5 MB) shown instantly while video buffers or with reduced motion."
                  busy={uploading.poster}
                  progress={progress.poster}
                  error={uploadErrors.poster}
                  onSelectFile={(file) =>
                    void handleUpload('poster', 'image', file, (url) => setPosterUrl(url))
                  }
                  onClear={() => setPosterUrl(null)}
                />

                {/* Collapsible mobile crop override */}
                <div className="overflow-hidden rounded-xl border border-[#e3dfef] bg-[#faf9fe]">
                  <button
                    type="button"
                    aria-expanded={showMobileOverrides}
                    onClick={() => setShowMobileOverrides((v) => !v)}
                    className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-semibold text-console-ink transition-colors hover:bg-[#f2effb]"
                  >
                    <span className="flex items-center gap-2">
                      <Smartphone className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
                      <span>Optional mobile crop override</span>
                      {hasMobileOverrides ? (
                        <span className="rounded-full bg-[#ede9fe] px-2 py-0.5 text-[10px] font-semibold text-[#5B38F5]">
                          Customized
                        </span>
                      ) : null}
                    </span>
                    {showMobileOverrides ? (
                      <ChevronUp className="h-4 w-4 text-console-muted" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-console-muted" aria-hidden="true" />
                    )}
                  </button>
                  {showMobileOverrides ? (
                    <div className="space-y-3 border-t border-[#e3dfef] bg-white p-3.5">
                      <HeroUploadZone
                        id="hero-mobile-media-upload"
                        label="Mobile media override"
                        mediaType={mediaType}
                        value={mobileMediaUrl}
                        allowClear
                        helperText="Optional portrait/mobile crop served on mobile when set."
                        busy={uploading.mobile_media}
                        progress={progress.mobile_media}
                        error={uploadErrors.mobile_media}
                        onSelectFile={(file) =>
                          void handleUpload('mobile_media', mediaType, file, (url) =>
                            setMobileMediaUrl(url),
                          )
                        }
                        onClear={() => setMobileMediaUrl(null)}
                      />
                      <HeroUploadZone
                        id="hero-mobile-poster-upload"
                        label="Mobile poster override"
                        mediaType="image"
                        value={mobilePosterUrl}
                        allowClear
                        helperText="Optional JPG/PNG/WebP poster override for mobile."
                        busy={uploading.mobile_poster}
                        progress={progress.mobile_poster}
                        error={uploadErrors.mobile_poster}
                        onSelectFile={(file) =>
                          void handleUpload('mobile_poster', 'image', file, (url) =>
                            setMobilePosterUrl(url),
                          )
                        }
                        onClear={() => setMobilePosterUrl(null)}
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            </SectionCard>

            {/* Copy & Appearance */}
            <SectionCard
              title="Copy & appearance"
              description="Leave greeting or badge blank to keep the default hero headline clean."
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="hero-greeting"
                      className="text-xs font-semibold text-console-ink"
                    >
                      Greeting prefix (optional)
                    </label>
                    <span className="text-[11px] tabular-nums text-console-muted">
                      {greetingPrefix.length}/{HERO_GREETING_MAX}
                    </span>
                  </div>
                  <input
                    id="hero-greeting"
                    type="text"
                    maxLength={HERO_GREETING_MAX}
                    value={greetingPrefix}
                    onChange={(e) => setGreetingPrefix(e.target.value)}
                    placeholder="e.g., Happy New Year"
                    className="w-full rounded-xl border border-[#dcd7ec] bg-white px-3.5 py-2.5 text-sm text-console-ink placeholder:text-slate-400 focus:border-[#6D4AFF] focus:outline-none focus:ring-2 focus:ring-[#6D4AFF]/20"
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="hero-badge" className="text-xs font-semibold text-console-ink">
                      Badge text (optional)
                    </label>
                    <span className="text-[11px] tabular-nums text-console-muted">
                      {badgeText.length}/{HERO_BADGE_MAX}
                    </span>
                  </div>
                  <input
                    id="hero-badge"
                    type="text"
                    maxLength={HERO_BADGE_MAX}
                    value={badgeText}
                    onChange={(e) => setBadgeText(e.target.value)}
                    placeholder="e.g., 2027"
                    className="w-full rounded-xl border border-[#dcd7ec] bg-white px-3.5 py-2.5 text-sm text-console-ink placeholder:text-slate-400 focus:border-[#6D4AFF] focus:outline-none focus:ring-2 focus:ring-[#6D4AFF]/20"
                  />
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-[#e6e3f2] bg-[#faf9fe] px-3.5 py-3">
                <div className="flex items-center justify-between text-xs font-semibold text-console-ink">
                  <label htmlFor="hero-overlay">Overlay darkness</label>
                  <span className="rounded-full bg-[#ede9fe] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#5B38F5]">
                    {overlayOpacity.toFixed(2)}
                  </span>
                </div>
                <input
                  id="hero-overlay"
                  type="range"
                  min={HERO_OVERLAY_MIN}
                  max={HERO_OVERLAY_MAX}
                  step={0.01}
                  value={overlayOpacity}
                  onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                  className="w-full cursor-pointer accent-[#6D4AFF]"
                />
                <div className="flex justify-between text-[10px] font-medium text-console-muted">
                  <span>Light ({HERO_OVERLAY_MIN.toFixed(2)})</span>
                  <span>Balanced ({HERO_OVERLAY_DEFAULT.toFixed(2)})</span>
                  <span>Dark ({HERO_OVERLAY_MAX.toFixed(2)})</span>
                </div>
              </div>
            </SectionCard>

            {/* Targeting & Schedule */}
            <SectionCard
              title="Targeting & schedule"
              description="All start and end times are interpreted in Asia/Kolkata (IST)."
            >
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-console-ink">
                  Target platform
                </span>
                <div
                  role="radiogroup"
                  aria-label="Target platform"
                  className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#dcd7ec] bg-[#f4f2fa] p-1"
                >
                  {(
                    [
                      { value: 'all', label: 'All', icon: Globe },
                      { value: 'web', label: 'Web only', icon: Monitor },
                      { value: 'mobile', label: 'Mobile only', icon: Smartphone },
                    ] as const
                  ).map(({ value, label, icon: Icon }) => {
                    const active = targetPlatform === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setTargetPlatform(value)}
                        className={cn(
                          'inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-all',
                          active
                            ? 'bg-white text-[#1E1B4B] shadow-xs ring-1 ring-[#6D4AFF]/25'
                            : 'text-console-muted hover:text-console-ink',
                        )}
                      >
                        <Icon
                          className={cn('h-3.5 w-3.5', active ? 'text-[#6D4AFF]' : '')}
                          aria-hidden="true"
                        />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="hero-starts-at"
                    className="text-xs font-semibold text-console-ink"
                  >
                    Starts at (IST)
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      id="hero-starts-at"
                      type="datetime-local"
                      value={startsAtIst}
                      onChange={(e) => setStartsAtIst(e.target.value)}
                      className="min-w-0 flex-1 rounded-xl border border-[#dcd7ec] bg-white px-3 py-2 text-xs text-console-ink focus:border-[#6D4AFF] focus:outline-none focus:ring-2 focus:ring-[#6D4AFF]/20"
                    />
                    {startsAtIst ? (
                      <button
                        type="button"
                        aria-label="Clear start time"
                        onClick={() => setStartsAtIst('')}
                        className="rounded-lg p-2 text-console-muted transition-colors hover:bg-[#f2effb] hover:text-console-ink"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="hero-ends-at" className="text-xs font-semibold text-console-ink">
                    Ends at (IST)
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      id="hero-ends-at"
                      type="datetime-local"
                      value={endsAtIst}
                      onChange={(e) => setEndsAtIst(e.target.value)}
                      className="min-w-0 flex-1 rounded-xl border border-[#dcd7ec] bg-white px-3 py-2 text-xs text-console-ink focus:border-[#6D4AFF] focus:outline-none focus:ring-2 focus:ring-[#6D4AFF]/20"
                    />
                    {endsAtIst ? (
                      <button
                        type="button"
                        aria-label="Clear end time"
                        onClick={() => setEndsAtIst('')}
                        className="rounded-lg p-2 text-console-muted transition-colors hover:bg-[#f2effb] hover:text-console-ink"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-[160px_minmax(0,1fr)] sm:items-end">
                <div className="space-y-1.5">
                  <label htmlFor="hero-priority" className="text-xs font-semibold text-console-ink">
                    Priority
                  </label>
                  <input
                    id="hero-priority"
                    type="number"
                    step={1}
                    min={-10000}
                    max={10000}
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className="w-full rounded-xl border border-[#dcd7ec] bg-white px-3 py-2 text-sm tabular-nums text-console-ink focus:border-[#6D4AFF] focus:outline-none focus:ring-2 focus:ring-[#6D4AFF]/20"
                  />
                </div>

                <div className="rounded-xl border border-[#e6e3f2] bg-[#faf9fe] px-3.5 py-2.5">
                  <Switch
                    id="hero-active-toggle"
                    label="Active (eligible to display during its schedule window)"
                    checked={isActive}
                    onCheckedChange={setIsActive}
                  />
                </div>
              </div>
            </SectionCard>
          </form>

          <footer className="dialog-footer shrink-0 items-center justify-between border-t border-[#e6e3f2] bg-white px-5 py-3.5 sm:px-6">
            <p className="text-xs text-console-muted">
              {anyUploading
                ? 'Wait for uploads to finish before saving.'
                : 'Higher priority wins overlapping schedules.'}
            </p>
            <div className="flex items-center gap-2.5">
              <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="home-hero-theme-form"
                disabled={saving || anyUploading}
                className="bg-[#6D4AFF] text-white hover:bg-[#5B38F5]"
              >
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Saving…</span>
                  </>
                ) : isEditing ? (
                  'Save changes'
                ) : (
                  'Create theme'
                )}
              </Button>
            </div>
          </footer>

          <Dialog.Close asChild>
            <Button variant="icon" className="dialog-close" aria-label="Close dialog">
              <X aria-hidden="true" />
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
