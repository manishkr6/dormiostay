import { AlertTriangle, Check, Minus, Plus, RefreshCw } from 'lucide-react';
import { useRef, useState } from 'react';
import type { OwnerAvailabilitySession, RoomWrite } from '../../lib/owner-availability-session';
import type { OwnerDashboardRoomItem } from '../../lib/owner-dashboard-api';
import type { SharingType } from '../../lib/properties-api';
import { cn } from '../../lib/utils';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

const SHARING_LABELS: Record<SharingType, string> = {
  single: 'Single sharing',
  double: 'Double sharing',
  triple: 'Triple sharing',
  four: 'Four sharing',
};

interface RoomAvailabilityEditorProps {
  propertyName: string;
  room: OwnerDashboardRoomItem;
  editable: boolean;
  savedNotice: string | null;
  /** This room's outstanding or failed write. Kept by the session so it outlives remounts. */
  write: RoomWrite | undefined;
  session: OwnerAvailabilitySession;
}

export function RoomAvailabilityEditor({
  propertyName,
  room,
  editable,
  savedNotice,
  write,
  session,
}: RoomAvailabilityEditorProps) {
  const [draftBeds, setDraftBeds] = useState<number>(
    write?.expectedUpdatedAt === room.updated_at ? write.beds : room.available_beds,
  );
  const [refreshing, setRefreshing] = useState(false);
  const groupRef = useRef<HTMLDivElement | null>(null);

  // A new server version of this room (our own save, or a refetch) replaces the local draft.
  const [version, setVersion] = useState(room.updated_at);
  if (version !== room.updated_at) {
    setVersion(room.updated_at);
    setDraftBeds(room.available_beds);
  }

  const problem = write?.problem ?? null;
  const pending = write !== undefined && problem === null;

  function submit(beds: number) {
    void session.save(propertyName, room, beds);
  }

  async function refresh() {
    setRefreshing(true);
    const unlocked = await session.refresh(room.id);
    setRefreshing(false);
    if (unlocked) groupRef.current?.focus();
  }

  const hasUnsavedChange = draftBeds !== room.available_beds;
  const isCurrentlyFull = room.available_beds === 0;
  const isDraftFull = draftBeds === 0;
  const controlsDisabled = !editable || pending || problem?.locked === true;
  const sharingLabel = SHARING_LABELS[room.sharing_type];
  const draftOccupied = Math.max(0, room.total_beds - draftBeds);
  const draftOpenPct =
    room.total_beds > 0 ? Math.max(0, Math.min(100, (draftBeds / room.total_beds) * 100)) : 0;

  function adjustBeds(delta: number) {
    session.dismiss(room.id);
    setDraftBeds((prev) => Math.max(0, Math.min(room.total_beds, prev + delta)));
  }

  return (
    <div
      className={cn(
        'rounded-xl border border-l-[4px] p-3.5 transition-all sm:px-4 sm:py-3.5',
        hasUnsavedChange
          ? 'border-[#C4B5FD] border-l-[#6D4AFF] bg-[#F7F5FF] shadow-xs'
          : isCurrentlyFull
            ? 'border-[#FECDD3] border-l-[#E11D48] bg-[#FFF5F6]'
            : 'border-[#E6E3F0] border-l-[#0D9488] bg-white hover:border-[#C7D2FE]',
      )}
      data-testid={`room-availability-${room.id}`}
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="text-sm font-semibold text-[#1E1B4B]">{sharingLabel}</span>
            <span className="rounded-full bg-[#EEF2FF] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#4338CA] sm:px-2.5 sm:text-[11px]">
              ₹{room.monthly_rent.toLocaleString('en-IN')}/mo
            </span>
            {isCurrentlyFull ? (
              <Badge tone="error" className="px-2! text-[10.5px]! sm:px-2.5! sm:text-[11px]!">
                Currently full
              </Badge>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#CCFBF1] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#0F766E] sm:px-2.5 sm:text-[11px]">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#0D9488]" />
                {room.available_beds} of {room.total_beds} beds available
              </span>
            )}
            {hasUnsavedChange ? (
              <Badge tone="brand">
                Unsaved: {room.available_beds} → {draftBeds}
              </Badge>
            ) : null}
          </div>

          {/* Live visual bed slots (<= 12 beds) or segmented bar responding immediately to − / + */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {room.total_beds > 0 && room.total_beds <= 12 ? (
              <div className="flex flex-wrap items-center gap-1" aria-hidden="true">
                {Array.from({ length: room.total_beds }, (_, idx) => {
                  const isOpenSlot = idx < draftBeds;
                  return (
                    <span
                      key={idx}
                      className={cn(
                        'h-2.5 w-5 rounded-[4px] transition-colors duration-200',
                        isOpenSlot
                          ? hasUnsavedChange
                            ? 'bg-[#6D4AFF]'
                            : 'bg-[#0D9488]'
                          : isDraftFull
                            ? 'bg-[#FDA4AF]'
                            : 'bg-[#CBD5E1]',
                      )}
                    />
                  );
                })}
              </div>
            ) : (
              <div
                className="flex h-2 w-40 overflow-hidden rounded-full bg-[#E2E8F0]"
                aria-hidden="true"
              >
                <div
                  className={cn(
                    'h-full transition-all duration-300',
                    hasUnsavedChange
                      ? 'bg-[#6D4AFF]'
                      : isDraftFull
                        ? 'bg-[#E11D48]'
                        : 'bg-[#0D9488]',
                  )}
                  style={{ width: `${draftOpenPct}%` }}
                />
              </div>
            )}
            <span className="text-[11px] font-medium tabular-nums text-[#64748B]">
              <span
                className={cn(
                  'font-semibold',
                  hasUnsavedChange
                    ? 'text-[#5B3FF6]'
                    : isDraftFull
                      ? 'text-[#BE123C]'
                      : 'text-[#0F766E]',
                )}
              >
                {draftBeds} open
              </span>
              <span aria-hidden="true" className="mx-1.5 text-[#CBD5E1]">
                |
              </span>
              <span>{draftOccupied} occupied</span>
            </span>
          </div>

          {savedNotice && !hasUnsavedChange ? (
            <p className="flex items-center gap-1 text-xs font-semibold text-[#0F766E]">
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              {savedNotice}
            </p>
          ) : null}
        </div>

        {editable ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-nowrap">
            <div
              className="inline-flex flex-1 items-center justify-between rounded-xl border border-[#D4D0E5] bg-white shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] sm:flex-initial sm:justify-start"
              ref={groupRef}
              role="group"
              tabIndex={-1}
              aria-label={`${propertyName} ${sharingLabel} available beds`}
            >
              <button
                type="button"
                onClick={() => adjustBeds(-1)}
                disabled={controlsDisabled || draftBeds <= 0}
                aria-label={`Decrease available beds for ${propertyName} ${sharingLabel}`}
                className="inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-l-xl text-[#231E5C] transition-colors hover:bg-[#EFEAFE] hover:text-[#5B3FF6] disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] sm:min-h-[40px] sm:min-w-[40px]"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span
                className="min-w-[3.5rem] px-2 text-center text-sm font-bold tabular-nums text-[#1E1B4B]"
                aria-live="polite"
              >
                {draftBeds} / {room.total_beds}
              </span>
              <button
                type="button"
                onClick={() => adjustBeds(1)}
                disabled={controlsDisabled || draftBeds >= room.total_beds}
                aria-label={`Increase available beds for ${propertyName} ${sharingLabel}`}
                className="inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-r-xl text-[#231E5C] transition-colors hover:bg-[#EFEAFE] hover:text-[#5B3FF6] disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] sm:min-h-[40px] sm:min-w-[40px]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {draftBeds > 0 ? (
              <Button
                variant="secondary"
                size="small"
                disabled={controlsDisabled}
                onClick={() => {
                  session.dismiss(room.id);
                  setDraftBeds(0);
                }}
                aria-label={`Mark ${propertyName} ${sharingLabel} as full`}
                className="min-h-[42px] shrink-0 rounded-xl border-[#E2E0EC] bg-white px-3.5 text-xs font-semibold text-[#475569] hover:border-[#FDA4AF] hover:bg-[#FFF1F2] hover:text-[#BE123C] sm:min-h-[40px]"
              >
                Mark full
              </Button>
            ) : null}

            {hasUnsavedChange ? (
              <Button
                variant="primary"
                size="small"
                loading={pending}
                disabled={controlsDisabled}
                onClick={() => submit(draftBeds)}
                aria-label={`Save available beds for ${propertyName} ${sharingLabel}`}
                className="min-h-[42px] w-full justify-center rounded-xl bg-gradient-to-r from-[#5B3FF6] to-[#7C3AED] px-4 text-xs font-semibold text-white shadow-[0_6px_14px_-6px_rgba(91,63,246,0.55)] hover:brightness-105 sm:min-h-[40px] sm:w-auto"
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                Save
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="small"
                loading={pending}
                disabled={controlsDisabled}
                onClick={() => submit(room.available_beds)}
                aria-label={`Confirm availability still accurate for ${propertyName} ${sharingLabel}`}
                className="min-h-[42px] w-full justify-center rounded-xl border-[#D6D3E5] bg-white px-4 text-xs font-semibold text-[#231E5C] hover:border-[#0D9488] hover:bg-[#F0FDFA] hover:text-[#0F766E] sm:min-h-[40px] sm:w-auto"
              >
                Confirm still accurate
              </Button>
            )}
          </div>
        ) : (
          <span className="rounded-full bg-[#F1F5F9] px-3 py-1 text-xs font-medium text-[#64748B]">
            Availability locked in current listing status
          </span>
        )}
      </div>

      {problem ? (
        <div
          role="alert"
          className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
            problem.tone === 'conflict'
              ? 'border-amber-300 bg-[#FEF3C7] text-[#92400E]'
              : 'border-red-200 bg-[#FEE2E2] text-[#DC2626]'
          }`}
        >
          <span className="flex items-start gap-1.5">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {problem.message}
              {write?.refreshFailed
                ? ' The latest state could not be loaded. Check your connection and refresh again.'
                : null}
            </span>
          </span>
          {problem.locked ? (
            <Button
              variant="secondary"
              size="small"
              loading={refreshing}
              disabled={refreshing}
              onClick={() => void refresh()}
              aria-label={`Refresh availability for ${propertyName} ${sharingLabel}`}
              className="min-h-[42px] rounded-xl"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
