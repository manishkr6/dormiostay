import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Dialog from '@radix-ui/react-dialog';
import { Film, Image as ImageIcon, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Switch } from '../../components/ui/switch';
import { ApiError } from '../../lib/api-client';
import { useOptionalAuth } from '../../lib/auth-store';
import { useSessionCheck } from '../../lib/admin-console';
import {
  deleteAdminHomeHeroTheme,
  formatIstDateTime,
  listAdminHomeHeroThemes,
  updateAdminHomeHeroTheme,
  type AdminHomeHeroTheme,
  type HomeHeroTargetPlatform,
  type HomeHeroThemeStatus,
} from '../../lib/home-hero-api';
import { useToast } from '../../lib/toast-context';
import { cn } from '../../lib/utils';
import { GradientDot, LoadingRows, Problem } from './console-parts';
import { HomeHeroThemeForm } from './HomeHeroThemeForm';

const STATUS_META: Record<HomeHeroThemeStatus, { label: string; className: string }> = {
  active_now: {
    label: 'Active now',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  scheduled: { label: 'Scheduled', className: 'bg-blue-50 text-blue-800 border-blue-200' },
  expired: { label: 'Expired', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  inactive: { label: 'Inactive', className: 'bg-slate-100 text-slate-700 border-slate-200' },
};

const PLATFORM_LABEL: Record<HomeHeroTargetPlatform, string> = {
  all: 'All',
  web: 'Web',
  mobile: 'Mobile',
};

export function AdminHomeHeroPage() {
  const adminId = useOptionalAuth()?.user?.id;
  const queryClient = useQueryClient();
  const toast = useToast();

  const [formOpen, setFormOpen] = useState(false);
  const [editingTheme, setEditingTheme] = useState<AdminHomeHeroTheme | null>(null);
  const [formSessionKey, setFormSessionKey] = useState(0);
  const [deletingTheme, setDeletingTheme] = useState<AdminHomeHeroTheme | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const themesQuery = useQuery({
    queryKey: ['admin', adminId, 'home-hero-themes'],
    queryFn: ({ signal }) => listAdminHomeHeroThemes(signal),
    enabled: Boolean(adminId),
  });
  useSessionCheck(themesQuery.error);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin', adminId, 'home-hero-themes'] });
    void queryClient.invalidateQueries({ queryKey: ['public', 'home-hero'] });
  };

  const openCreate = () => {
    setEditingTheme(null);
    setFormSessionKey((k) => k + 1);
    setFormOpen(true);
  };

  const openEdit = (theme: AdminHomeHeroTheme) => {
    setEditingTheme(theme);
    setFormSessionKey((k) => k + 1);
    setFormOpen(true);
  };

  const handleToggleActive = async (theme: AdminHomeHeroTheme, checked: boolean) => {
    setTogglingId(theme.id);
    try {
      await updateAdminHomeHeroTheme(theme.id, { is_active: checked });
      toast({
        message: checked ? `“${theme.title}” activated.` : `“${theme.title}” paused.`,
        tone: 'success',
      });
      invalidate();
    } catch (err) {
      toast({
        message: err instanceof ApiError ? err.message : 'Could not update theme status.',
        tone: 'error',
      });
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingTheme) return;
    setDeletingBusy(true);
    try {
      await deleteAdminHomeHeroTheme(deletingTheme.id);
      toast({ message: `Deleted “${deletingTheme.title}”.`, tone: 'success' });
      setDeletingTheme(null);
      invalidate();
    } catch (err) {
      toast({
        message: err instanceof ApiError ? err.message : 'Could not delete theme.',
        tone: 'error',
      });
    } finally {
      setDeletingBusy(false);
    }
  };

  const items = themesQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-console-ink">
            Home Hero
            <GradientDot />
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-console-muted">
            Schedule seasonal photos or muted looping videos for the Web and Mobile Home hero. All
            schedules are entered and displayed in IST.
          </p>
        </div>
        <Button
          type="button"
          onClick={openCreate}
          className="bg-[#6D4AFF] text-white hover:bg-[#5B38F5]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>New theme</span>
        </Button>
      </header>

      {themesQuery.isError ? (
        <Problem
          title="Could not load Home Hero themes."
          message={
            themesQuery.error instanceof ApiError ? themesQuery.error.message : 'Please try again.'
          }
          onRetry={() => void themesQuery.refetch()}
        />
      ) : null}

      <section className="overflow-hidden rounded-2xl border border-console-line bg-surface shadow-sm">
        {themesQuery.isLoading ? (
          <LoadingRows label="Loading Home Hero themes" />
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-50 text-violet-600">
              <ImageIcon className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-semibold text-console-ink">No seasonal themes yet</h2>
              <p className="mt-1 max-w-md text-sm text-console-muted">
                The default DormioStay hero background is currently shown on Web and Mobile. Create
                a theme to swap it for festivals, admissions, or seasonal moments.
              </p>
            </div>
            <Button
              type="button"
              onClick={openCreate}
              className="mt-1 bg-[#6D4AFF] text-white hover:bg-[#5B38F5]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Create first theme</span>
            </Button>
          </div>
        ) : (
          <ul className="m-0 list-none divide-y divide-console-line p-0">
            {items.map((item) => {
              const statusMeta = STATUS_META[item.status];
              const thumbUrl = item.poster_url || item.media_url;
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3.5">
                    <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-xl border border-console-line bg-[#141210]">
                      {thumbUrl ? (
                        <img src={thumbUrl} alt="" className="h-full w-full object-cover" />
                      ) : null}
                      {item.media_type === 'video' ? (
                        <span
                          aria-label="Video theme"
                          className="absolute right-1.5 bottom-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white"
                        >
                          <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                        </span>
                      ) : null}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-sm font-semibold text-console-ink">
                          {item.title}
                        </h2>
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold',
                            statusMeta.className,
                          )}
                        >
                          {statusMeta.label}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          {item.media_type === 'video' ? (
                            <Film className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <ImageIcon className="h-3 w-3" aria-hidden="true" />
                          )}
                          {item.media_type === 'video' ? 'Video' : 'Photo'}
                        </span>
                        <span className="inline-flex items-center rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-800">
                          {PLATFORM_LABEL[item.target_platform]}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-console-muted">
                        <span className="tabular-nums">Priority: {item.priority}</span>
                        <span>Starts: {formatIstDateTime(item.starts_at)}</span>
                        <span>Ends: {formatIstDateTime(item.ends_at)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 sm:shrink-0">
                    <Switch
                      id={`active-${item.id}`}
                      label="Active"
                      checked={item.is_active}
                      disabled={togglingId === item.id}
                      onCheckedChange={(checked) => void handleToggleActive(item, checked)}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="small"
                      aria-label={`Edit ${item.title}`}
                      onClick={() => openEdit(item)}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="small"
                      aria-label={`Delete ${item.title}`}
                      className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                      onClick={() => setDeletingTheme(item)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Delete</span>
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {formOpen ? (
        <HomeHeroThemeForm
          key={formSessionKey}
          open={formOpen}
          theme={editingTheme}
          onClose={() => setFormOpen(false)}
          onSaved={(saved, mode) => {
            setFormOpen(false);
            toast({
              message:
                mode === 'created'
                  ? `Created theme “${saved.title}”.`
                  : `Saved changes to “${saved.title}”.`,
              tone: 'success',
            });
            invalidate();
          }}
        />
      ) : null}

      <Dialog.Root
        open={deletingTheme !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setDeletingTheme(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content className="dialog dialog-modal !max-w-md">
            <header className="dialog-header">
              <Dialog.Title>Delete hero theme?</Dialog.Title>
              <Dialog.Description>
                {deletingTheme
                  ? `“${deletingTheme.title}” will be removed from the Home Hero rotation. If no other theme is active, the default hero background will show automatically.`
                  : ''}
              </Dialog.Description>
            </header>
            <footer className="dialog-footer">
              <Button
                type="button"
                variant="secondary"
                disabled={deletingBusy}
                onClick={() => setDeletingTheme(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={deletingBusy}
                onClick={() => void handleConfirmDelete()}
                className="bg-rose-600 text-white hover:bg-rose-700"
              >
                {deletingBusy ? 'Deleting…' : 'Confirm delete'}
              </Button>
            </footer>
            <Dialog.Close asChild>
              <Button variant="icon" className="dialog-close" aria-label="Close dialog">
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
