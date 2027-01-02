import { useEffect, useState } from 'react';
import {
  BedDouble,
  BedSingle,
  Check,
  Edit3,
  Plus,
  Trash2,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '../../ui/button';
import { Card } from '../../ui/card';
import { Input } from '../../ui/input';
import { Textarea } from '../../ui/textarea';
import { Badge } from '../../ui/badge';
import {
  formatRupees,
  roomFormSchema,
  sharingLabel,
  type RoomConfiguration,
  type RoomConfigurationCreatePayload,
  type RoomConfigurationUpdatePayload,
  type SharingType,
} from '../../../lib/properties-api';
import { cn } from '../../../lib/utils';

const SHARING_OPTIONS: {
  value: SharingType;
  label: string;
  hint: string;
  iconBg: string;
  iconColor: string;
  Icon: LucideIcon;
}[] = [
  {
    value: 'single',
    label: 'Single',
    hint: '1 bed / private room',
    iconBg: 'bg-[#EDE9FE]',
    iconColor: 'text-[#6D4AFF]',
    Icon: BedSingle,
  },
  {
    value: 'double',
    label: 'Double',
    hint: '2 beds shared',
    iconBg: 'bg-[#DBEAFE]',
    iconColor: 'text-[#2563EB]',
    Icon: BedDouble,
  },
  {
    value: 'triple',
    label: 'Triple',
    hint: '3 beds shared',
    iconBg: 'bg-[#DCFCE7]',
    iconColor: 'text-[#059669]',
    Icon: Users,
  },
  {
    value: 'four',
    label: 'Four-sharing',
    hint: '4 beds shared',
    iconBg: 'bg-[#FEF3C7]',
    iconColor: 'text-[#D97706]',
    Icon: Users,
  },
];

interface RoomDraft {
  sharing_type: SharingType;
  monthly_rent: string;
  security_deposit: string;
  total_beds: string;
  available_beds: string;
  additional_charges: string;
  description: string;
}

const EMPTY_DRAFT: RoomDraft = {
  sharing_type: 'double',
  monthly_rent: '',
  security_deposit: '0',
  total_beds: '2',
  available_beds: '2',
  additional_charges: '',
  description: '',
};

export interface Step3RoomsPricingProps {
  rooms: RoomConfiguration[];
  onAddRoom: (payload: RoomConfigurationCreatePayload) => Promise<void>;
  onUpdateRoom: (roomId: string, payload: RoomConfigurationUpdatePayload) => Promise<void>;
  onRemoveRoom: (roomId: string) => Promise<void>;
  onPendingChange: (pending: boolean) => void;
  stepError: string | null;
  disabled?: boolean;
}

export function Step3RoomsPricing({
  rooms,
  onAddRoom,
  onUpdateRoom,
  onRemoveRoom,
  stepError,
  onPendingChange,
  disabled = false,
}: Step3RoomsPricingProps) {
  const activeRooms = rooms.filter((r) => r.is_active);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(activeRooms.length === 0);
  const [draft, setDraft] = useState<RoomDraft>(EMPTY_DRAFT);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof RoomDraft, string>>>({});
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pending = formOpen && (editingRoomId !== null || draft !== EMPTY_DRAFT);
  useEffect(() => {
    onPendingChange(pending || busy);
    return () => onPendingChange(false);
  }, [pending, busy, onPendingChange]);

  function openNewForm() {
    setEditingRoomId(null);
    setDraft(EMPTY_DRAFT);
    setFieldErrors({});
    setMutationError(null);
    setFormOpen(true);
  }

  function openEditForm(room: RoomConfiguration) {
    setEditingRoomId(room.id);
    setDraft({
      sharing_type: room.sharing_type,
      monthly_rent: String(room.monthly_rent),
      security_deposit: String(room.security_deposit),
      total_beds: String(room.total_beds),
      available_beds: String(room.available_beds),
      additional_charges: room.additional_charges ?? '',
      description: room.description ?? '',
    });
    setFieldErrors({});
    setMutationError(null);
    setFormOpen(true);
  }

  async function handleSaveRoom() {
    setMutationError(null);
    const parsed = roomFormSchema.safeParse({
      sharing_type: draft.sharing_type,
      monthly_rent: draft.monthly_rent.trim() === '' ? Number.NaN : Number(draft.monthly_rent),
      security_deposit: draft.security_deposit.trim() === '' ? 0 : Number(draft.security_deposit),
      total_beds: draft.total_beds.trim() === '' ? Number.NaN : Number(draft.total_beds),
      available_beds:
        draft.available_beds.trim() === '' ? Number.NaN : Number(draft.available_beds),
      additional_charges: draft.additional_charges.trim() || undefined,
      description: draft.description.trim() || undefined,
    });

    if (!parsed.success) {
      const nextErrors: Partial<Record<keyof RoomDraft, string>> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof RoomDraft | undefined;
        if (key && !nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setBusy(true);
    try {
      const payload = {
        sharing_type: parsed.data.sharing_type,
        monthly_rent: parsed.data.monthly_rent,
        security_deposit: parsed.data.security_deposit,
        total_beds: parsed.data.total_beds,
        available_beds: parsed.data.available_beds,
        additional_charges: parsed.data.additional_charges ?? null,
        description: parsed.data.description ?? null,
      };
      if (editingRoomId) {
        await onUpdateRoom(editingRoomId, payload);
      } else {
        await onAddRoom(payload);
      }
      setFormOpen(false);
      setEditingRoomId(null);
      setDraft(EMPTY_DRAFT);
    } catch (err) {
      setMutationError(err instanceof Error ? err.message : 'Could not save room configuration.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove(roomId: string) {
    setMutationError(null);
    setBusy(true);
    try {
      await onRemoveRoom(roomId);
      if (editingRoomId === roomId) {
        setEditingRoomId(null);
        setFormOpen(false);
      }
    } catch (err) {
      setMutationError(err instanceof Error ? err.message : 'Could not remove room configuration.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {stepError ? (
        <div
          role="alert"
          className="rounded-xl border border-[#DC2626]/40 bg-[#FEE2E2] px-4 py-3 text-sm font-medium text-[#B91C1C]"
        >
          {stepError}
        </div>
      ) : null}

      {activeRooms.length > 0 ? (
        <div className="space-y-3" aria-label="Saved room configurations">
          {activeRooms.map((room) => (
            <Card
              key={room.id}
              className={cn(
                'flex flex-col justify-between gap-4 rounded-2xl border border-l-4 bg-white p-4 shadow-xs transition-all hover:shadow-sm sm:flex-row sm:items-center',
                room.available_beds === 0
                  ? 'border-[#FECDD3] border-l-[#E11D48]'
                  : 'border-[#E3DFEF] border-l-[#0D9488]',
              )}
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      'flex h-8 w-8 items-center justify-center rounded-xl text-white shadow-xs',
                      room.available_beds === 0
                        ? 'bg-gradient-to-br from-[#E11D48] to-[#F43F5E]'
                        : 'bg-gradient-to-br from-[#0D9488] to-[#14B8A6]',
                    )}
                  >
                    <BedDouble className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <h3 className="font-heading text-base font-semibold text-[#1E1B4B]">
                    {sharingLabel(room.sharing_type)} room
                  </h3>
                  <Badge tone={room.available_beds === 0 ? 'error' : 'success'}>
                    {room.available_beds} / {room.total_beds} beds available
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold tabular-nums text-[#1E1B4B]">
                    {formatRupees(room.monthly_rent)} / month
                  </p>
                  <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[#475569]">
                    Deposit {formatRupees(room.security_deposit)}
                  </span>
                </div>
                {room.additional_charges ? (
                  <p className="text-xs text-[#64748B]">Extras: {room.additional_charges}</p>
                ) : null}
                {room.description ? (
                  <p className="text-xs text-[#64748B]">{room.description}</p>
                ) : null}
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="small"
                  variant="secondary"
                  disabled={disabled || busy}
                  onClick={() => openEditForm(room)}
                  className="min-h-[38px] rounded-xl border-[#DCD8EB] bg-white hover:border-[#C4B5FD] hover:bg-[#F8F7FD]"
                >
                  <Edit3 className="mr-1.5 h-3.5 w-3.5 text-[#5B3FF6]" aria-hidden="true" />
                  Edit
                </Button>
                <Button
                  type="button"
                  size="small"
                  variant="ghost"
                  disabled={disabled || busy}
                  onClick={() => void handleRemove(room.id)}
                  className="min-h-[38px] rounded-xl text-[#BE123C] hover:bg-[#FFF1F2]"
                >
                  <Trash2 className="mr-1.5 h-3.5 w-3.5 text-[#E11D48]" aria-hidden="true" />
                  Remove
                </Button>
              </div>
            </Card>
          ))}
        </div>
      ) : null}

      {mutationError ? (
        <p role="alert" className="text-xs font-medium text-[#B91C1C]">
          {mutationError}
        </p>
      ) : null}

      {!formOpen ? (
        <Button
          type="button"
          variant="secondary"
          disabled={disabled || busy}
          onClick={openNewForm}
          className="min-h-[46px] w-full justify-center rounded-2xl border-dashed border-[#A5B4FC] bg-[#F8F7FE] text-xs font-semibold text-[#4338CA] hover:border-[#5B3FF6] hover:bg-[#EFEAFE] sm:w-auto"
        >
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Add another room configuration
        </Button>
      ) : (
        <Card className="space-y-5 rounded-2xl border border-[#C7D2FE] bg-gradient-to-b from-[#F0FDFA]/50 via-[#FAF9FE] to-white p-4 shadow-xs sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-heading text-lg font-semibold text-[#1E1B4B]">
              {editingRoomId ? 'Edit room configuration' : 'Add a room configuration'}
            </h3>
            {activeRooms.length > 0 || pending ? (
              <Button
                type="button"
                size="small"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setFormOpen(false);
                  setEditingRoomId(null);
                  setFieldErrors({});
                }}
              >
                Cancel
              </Button>
            ) : null}
          </div>

          <fieldset className="space-y-2.5">
            <legend className="text-sm font-semibold text-[#1E1B4B]">
              Sharing type{' '}
              <span className="text-[#DC2626]" aria-hidden="true">
                *
              </span>
            </legend>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {SHARING_OPTIONS.map((opt) => {
                const selected = draft.sharing_type === opt.value;
                const Icon = opt.Icon;
                return (
                  <label
                    key={opt.value}
                    className={cn(
                      'flex min-h-[76px] cursor-pointer flex-col justify-between gap-2 rounded-xl border px-3 py-2.5 transition-all focus-within:ring-2 focus-within:ring-[#0D9488] motion-reduce:transition-none',
                      selected
                        ? 'border-[#0D9488] bg-[#F0FDFA] text-[#0F766E] shadow-xs ring-1 ring-[#0D9488]/20'
                        : 'border-[#E3DFEF] bg-white text-[#1E1B4B] hover:border-[#99F6E4]',
                    )}
                  >
                    <input
                      type="radio"
                      name="room_sharing_type"
                      value={opt.value}
                      checked={selected}
                      disabled={disabled || busy}
                      onChange={() => setDraft({ ...draft, sharing_type: opt.value })}
                      className="sr-only"
                    />
                    <span className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                          opt.iconBg,
                        )}
                        aria-hidden="true"
                      >
                        <Icon className={cn('h-4 w-4', opt.iconColor)} />
                      </span>
                      <span
                        className={cn(
                          'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors',
                          selected
                            ? 'border-[#0D9488] bg-[#0D9488] text-white'
                            : 'border-[#CBD5E1] bg-white',
                        )}
                        aria-hidden="true"
                      >
                        {selected ? <Check className="h-2.5 w-2.5 stroke-[3]" /> : null}
                      </span>
                    </span>
                    <span className="flex flex-col">
                      <span className="text-sm font-bold leading-tight">{opt.label}</span>
                      <span className="text-[11px] opacity-80">{opt.hint}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              id="room-monthly-rent"
              name="monthly_rent"
              label="Monthly rent (₹)"
              required
              inputMode="numeric"
              disabled={disabled || busy}
              value={draft.monthly_rent}
              {...(fieldErrors.monthly_rent ? { error: fieldErrors.monthly_rent } : {})}
              placeholder="e.g., 8500"
              onChange={(e) => setDraft({ ...draft, monthly_rent: e.target.value })}
            />

            <Input
              id="room-security-deposit"
              name="security_deposit"
              label="Security deposit (₹)"
              inputMode="numeric"
              disabled={disabled || busy}
              value={draft.security_deposit}
              {...(fieldErrors.security_deposit ? { error: fieldErrors.security_deposit } : {})}
              placeholder="0"
              onChange={(e) => setDraft({ ...draft, security_deposit: e.target.value })}
            />

            <Input
              id="room-total-beds"
              name="total_beds"
              label="Total beds in this room type"
              required
              inputMode="numeric"
              disabled={disabled || busy}
              value={draft.total_beds}
              {...(fieldErrors.total_beds ? { error: fieldErrors.total_beds } : {})}
              onChange={(e) => setDraft({ ...draft, total_beds: e.target.value })}
            />

            <Input
              id="room-available-beds"
              name="available_beds"
              label="Currently available beds"
              required
              inputMode="numeric"
              disabled={disabled || busy}
              value={draft.available_beds}
              {...(fieldErrors.available_beds ? { error: fieldErrors.available_beds } : {})}
              onChange={(e) => setDraft({ ...draft, available_beds: e.target.value })}
            />
          </div>

          <Input
            id="room-additional-charges"
            name="additional_charges"
            label="Additional charges (optional)"
            maxLength={500}
            disabled={disabled || busy}
            value={draft.additional_charges}
            {...(fieldErrors.additional_charges ? { error: fieldErrors.additional_charges } : {})}
            placeholder="e.g., Electricity billed per unit above 100 kWh"
            onChange={(e) => setDraft({ ...draft, additional_charges: e.target.value })}
          />

          <Textarea
            id="room-description"
            name="room_description"
            label="Room notes (optional)"
            rows={2}
            maxLength={1000}
            disabled={disabled || busy}
            value={draft.description}
            {...(fieldErrors.description ? { error: fieldErrors.description } : {})}
            placeholder="Attached bathroom, study desk, wardrobe, balcony..."
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
          />

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="primary"
              loading={busy}
              disabled={disabled}
              onClick={() => void handleSaveRoom()}
              className="min-h-[44px] rounded-xl bg-gradient-to-r from-[#0D9488] to-[#059669] px-5 text-white shadow-sm hover:brightness-105"
            >
              {editingRoomId ? 'Save room changes' : 'Save room configuration'}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
