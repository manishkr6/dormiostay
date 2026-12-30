import { visitDateBounds } from '../../../../visits';
import { Input } from '../ui/input';

/** Native date and time controls whose values are always read as India Standard Time. */
export function VisitDateTimeFields({
  date,
  time,
  now,
  disabled = false,
  dateError,
  timeError,
  onChange,
}: {
  date: string;
  time: string;
  now: number;
  disabled?: boolean;
  dateError?: string | undefined;
  timeError?: string | undefined;
  onChange: (change: { date?: string; time?: string }) => void;
}) {
  const bounds = visitDateBounds(now);
  return (
    <div className="grid gap-3.5 sm:grid-cols-2">
      <Input
        label="Date"
        type="date"
        required
        min={bounds.min}
        max={bounds.max}
        value={date}
        disabled={disabled}
        className="rounded-xl border-[#E6E2F5] bg-white text-sm font-medium text-[#231E5C] transition focus:border-[#5B3FF6] focus:outline-none focus:ring-2 focus:ring-[#5B3FF6]/15"
        onChange={(event) => onChange({ date: event.target.value })}
        helper="Within the next 30 days"
        {...(dateError ? { error: dateError } : {})}
      />
      <Input
        label="Time (IST)"
        type="time"
        required
        value={time}
        disabled={disabled}
        className="rounded-xl border-[#E6E2F5] bg-white text-sm font-medium text-[#231E5C] transition focus:border-[#5B3FF6] focus:outline-none focus:ring-2 focus:ring-[#5B3FF6]/15"
        onChange={(event) => onChange({ time: event.target.value })}
        helper="India Standard Time"
        {...(timeError ? { error: timeError } : {})}
      />
    </div>
  );
}
