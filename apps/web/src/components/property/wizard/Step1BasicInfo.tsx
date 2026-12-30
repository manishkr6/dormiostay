import { Building2, Check, Home, Users } from 'lucide-react';
import { Input } from '../../ui/input';
import { Textarea } from '../../ui/textarea';
import { Skeleton } from '../../ui/skeleton';
import { ErrorState } from '../../ui/error-state';
import { EmptyState } from '../../ui/empty-state';
import type { PublicPropertyCategory } from '../../../lib/master-data-api';
import { cn } from '../../../lib/utils';

export interface Step1BasicValues {
  name: string;
  category_id: string;
  description: string;
}

export interface Step1BasicInfoProps {
  values: Step1BasicValues;
  onChange: (next: Step1BasicValues) => void;
  errors: Partial<Record<keyof Step1BasicValues, string>>;
  categories: PublicPropertyCategory[];
  categoriesLoading: boolean;
  categoriesError: string | null;
  onRetryCategories: () => void;
  disabled?: boolean;
}

function categoryIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.includes('girl') || lower.includes('boy') || lower.includes('co')) {
    return Users;
  }
  if (lower.includes('hostel')) {
    return Building2;
  }
  return Home;
}

export function Step1BasicInfo({
  values,
  onChange,
  errors,
  categories,
  categoriesLoading,
  categoriesError,
  onRetryCategories,
  disabled = false,
}: Step1BasicInfoProps) {
  const nameDone = values.name.trim().length >= 3;
  const catDone = Boolean(values.category_id);
  const descDone = values.description.trim().length > 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_248px] xl:items-start">
        <div className="space-y-6">
          <div className="space-y-1.5">
            <Input
              id="wizard-property-name"
              name="name"
              label="Property name"
              required
              maxLength={160}
              value={values.name}
              disabled={disabled}
              {...(errors.name ? { error: errors.name } : {})}
              placeholder="e.g., Mountain View Residency"
              helper="Choose the name students and parents will recognize (3–160 characters)."
              onChange={(e) => onChange({ ...values, name: e.target.value })}
            />
          </div>

          <fieldset className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <legend className="text-sm font-semibold text-[#1E1B4B]">
                Property category{' '}
                <span className="text-[#DC2626]" aria-hidden="true">
                  *
                </span>
              </legend>
              <span className="text-[11px] font-medium text-[#64748B]">Pick 1 type</span>
            </div>
            <p className="text-xs text-[#64748B]">
              Select the accommodation type that best describes your building.
            </p>

            {categoriesLoading ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Skeleton label="Loading property categories" className="h-16 w-full rounded-xl" />
                <Skeleton label="Loading property categories" className="h-16 w-full rounded-xl" />
              </div>
            ) : categoriesError ? (
              <ErrorState
                title="Could not load property categories"
                description={categoriesError}
                onRetry={onRetryCategories}
              />
            ) : categories.length === 0 ? (
              <EmptyState
                title="No property categories available"
                description="Active property categories could not be found. Please retry or contact support."
                action={null}
              />
            ) : (
              <div
                role="radiogroup"
                aria-label="Property category"
                aria-invalid={Boolean(errors.category_id)}
                className="grid gap-3 sm:grid-cols-3"
              >
                {categories.map((cat) => {
                  const selected = values.category_id === cat.id;
                  const Icon = categoryIcon(cat.name);
                  const lower = cat.name.toLowerCase();
                  const hint = lower.includes('hostel')
                    ? 'Dorm & shared rooms'
                    : lower.includes('co')
                      ? 'Modern community stay'
                      : 'Homely paying guest';
                  return (
                    <label
                      key={cat.id}
                      className={cn(
                        'group relative flex min-h-[68px] cursor-pointer flex-row items-center justify-between gap-3 rounded-2xl border p-3.5 transition-all focus-within:ring-2 focus-within:ring-[#5B3FF6] focus-within:ring-offset-2 motion-reduce:transition-none sm:flex-col sm:items-start sm:justify-start sm:gap-2.5',
                        selected
                          ? 'border-[#5B3FF6] bg-gradient-to-br from-[#F5F3FF] via-white to-[#EEF2FF] text-[#1E1B4B] shadow-[0_8px_20px_-12px_rgba(91,63,246,0.45)] ring-1 ring-[#5B3FF6]/25'
                          : 'border-[#E3DFEF] bg-white text-[#1E1B4B] hover:-translate-y-0.5 hover:border-[#C4B5FD] hover:shadow-xs',
                        disabled && 'cursor-not-allowed opacity-60 hover:translate-y-0',
                      )}
                    >
                      <input
                        type="radio"
                        name="category_id"
                        value={cat.id}
                        aria-label={cat.name}
                        checked={selected}
                        disabled={disabled}
                        onChange={() => onChange({ ...values, category_id: cat.id })}
                        className="sr-only"
                      />
                      <span className="flex min-w-0 flex-1 items-center gap-3 sm:w-full sm:flex-col sm:items-start sm:gap-2.5">
                        <span className="flex items-center justify-between gap-2 sm:w-full">
                          <span
                            className={cn(
                              'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-all',
                              selected
                                ? 'bg-gradient-to-br from-[#5B3FF6] to-[#7C3AED] text-white shadow-sm'
                                : 'bg-[#F3F1FE] text-[#4338CA] group-hover:bg-[#E7E3FC]',
                            )}
                          >
                            <Icon className="h-4.5 w-4.5" aria-hidden="true" />
                          </span>
                          <span
                            aria-hidden="true"
                            className={cn(
                              'hidden h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors sm:flex',
                              selected
                                ? 'border-[#5B3FF6] bg-[#5B3FF6] text-white'
                                : 'border-[#CBD5E1] bg-white',
                            )}
                          >
                            {selected ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                          </span>
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-bold leading-tight">{cat.name}</span>
                          <span className="mt-0.5 block text-[11.5px] font-medium leading-snug text-[#64748B]">
                            {hint}
                          </span>
                        </span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors sm:hidden',
                          selected
                            ? 'border-[#5B3FF6] bg-[#5B3FF6] text-white'
                            : 'border-[#CBD5E1] bg-white',
                        )}
                      >
                        {selected ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}

            {values.category_id &&
              !categoriesLoading &&
              !categoriesError &&
              !categories.some((c) => c.id === values.category_id) && (
                <p>
                  Saved category is unavailable in the current catalog. Select an active category to
                  replace it.
                </p>
              )}
            {errors.category_id ? (
              <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                {errors.category_id}
              </p>
            ) : null}
          </fieldset>

          <Textarea
            id="wizard-property-description"
            name="description"
            label="Property description (optional)"
            rows={4}
            maxLength={4000}
            value={values.description}
            disabled={disabled}
            {...(errors.description ? { error: errors.description } : {})}
            placeholder="Share highlights such as walking distance to campus, quiet study atmosphere, meals, or caretaker availability."
            onChange={(e) => onChange({ ...values, description: e.target.value })}
          />
        </div>

        {/* Compact Sikkim visual card + live Step 1 checklist on wide desktop (xl+) */}
        <aside aria-label="Sikkim hosting guidance" className="hidden space-y-3 xl:block">
          <div className="overflow-hidden rounded-2xl border border-[#E3DFEF] bg-[#141236] text-white shadow-[0_14px_30px_-18px_rgba(20,18,54,0.65)]">
            <div className="relative h-36 overflow-hidden">
              <img
                src="/assets/sikkim-auth-bg.webp"
                alt=""
                width={758}
                height={1024}
                loading="lazy"
                className="h-full w-full object-cover object-center opacity-85"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#141236] via-[#141236]/40 to-transparent"
              />
              <span className="absolute left-3 top-3 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-white backdrop-blur-sm">
                Listing tip
              </span>
            </div>
            <div className="space-y-1.5 p-4 pt-2">
              <p className="font-heading text-[15px] font-semibold leading-snug text-white">
                Clear titles build student trust.
              </p>
              <p className="text-xs leading-relaxed text-white/80">
                Mention the neighbourhood or campus proximity in your description so relocating
                students can evaluate your stay quickly.
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-[#ECE9F6] bg-[#FAF9FE] p-3.5">
            <p className="mb-2 text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#64748B]">
              Step 1 checklist
            </p>
            <ul className="space-y-1.5 text-xs">
              {[
                { label: 'Property name', done: nameDone, optional: false },
                { label: 'Category selected', done: catDone, optional: false },
                { label: 'Description added', done: descDone, optional: true },
              ].map((row) => (
                <li key={row.label} className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      'flex items-center gap-2 font-medium',
                      row.done ? 'text-[#047857]' : 'text-[#475569]',
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-4 w-4 shrink-0 items-center justify-center rounded-full',
                        row.done ? 'bg-[#10B981] text-white' : 'border border-[#CBD5E1] bg-white',
                      )}
                    >
                      {row.done ? <Check className="h-2.5 w-2.5 stroke-[3]" /> : null}
                    </span>
                    {row.label}
                  </span>
                  {row.optional && !row.done ? (
                    <span className="text-[10px] text-[#94A3B8]">Optional</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
