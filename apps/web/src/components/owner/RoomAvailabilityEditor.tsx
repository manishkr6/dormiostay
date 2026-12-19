import { AlertTriangle, Check, Minus, Plus, RefreshCw } from 'lucide-react';
import { useRef, useState } from 'react';
import type { OwnerAvailabilitySession, RoomWrite } from '../../lib/owner-availability-session';
import type { OwnerDashboardRoomItem } from '../../lib/owner-dashboard-api';
import type { SharingType } from '../../lib/properties-api';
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
  const controlsDisabled = !editable || pending || problem?.locked === true;
  const sharingLabel = SHARING_LABELS[room.sharing_type];

  function adjustBeds(delta: number) {
    session.dismiss(room.id);
    setDraftBeds((prev) => Math.max(0, Math.min(room.total_beds, prev + delta)));
  }

  return (
    <div
      className="rounded-xl border border-[#E5E2DA] bg-[#FAF9F6] p-3.5"
      data-testid={`room-availability-${room.id}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-[#312E81]">{sharingLabel}</span>
            <span className="text-xs text-[#64748B]">
              ₹{room.monthly_rent.toLocaleString('en-IN')}/mo
            </span>
            {isCurrentlyFull ? (
              <Badge tone="warning">Currently full</Badge>
            ) : (
              <Badge tone="success">
                {room.available_beds} of {room.total_beds} beds available
              </Badge>
            )}
            {hasUnsavedChange ? (
              <Badge tone="brand">
                Unsaved: {room.available_beds} → {draftBeds}
              </Badge>
            ) : null}
          </div>
          {savedNotice && !hasUnsavedChange ? (
            <p className="text-xs font-medium text-[#16865B]">{savedNotice}</p>
          ) : null}
        </div>

        {editable ? (
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center rounded-xl border border-[#CFCABD] bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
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
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-l-xl text-[#312E81] transition-colors hover:bg-[#EDE9FE] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span
                className="min-w-[3.25rem] px-2 text-center text-sm font-semibold text-[#171923]"
                aria-live="polite"
              >
                {draftBeds} / {room.total_beds}
              </span>
              <button
                type="button"
                onClick={() => adjustBeds(1)}
                disabled={controlsDisabled || draftBeds >= room.total_beds}
                aria-label={`Increase available beds for ${propertyName} ${sharingLabel}`}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-r-xl text-[#312E81] transition-colors hover:bg-[#EDE9FE] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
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
                className="min-h-[44px]"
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
                className="min-h-[44px]"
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
                className="min-h-[44px]"
              >
                Confirm still accurate
              </Button>
            )}
          </div>
        ) : (
          <span className="text-xs text-[#64748B]">
            Availability locked in current listing status
          </span>
        )}
      </div>

      {problem ? (
        <div
          role="alert"
          className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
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
              className="min-h-[44px]"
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
