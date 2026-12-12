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
  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_220px] xl:items-start">
        <div className="space-y-5">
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

          <fieldset className="space-y-2.5">
            <legend className="text-sm font-medium text-[#171923]">
              Property category <span aria-hidden="true">*</span>
            </legend>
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
                className="grid gap-3 sm:grid-cols-2"
              >
                {categories.map((cat) => {
                  const selected = values.category_id === cat.id;
                  const Icon = categoryIcon(cat.name);
                  return (
                    <label
                      key={cat.id}
                      className={cn(
                        'relative flex min-h-[56px] cursor-pointer items-center justify-between gap-3 rounded-[12px] border px-4 py-3 transition-colors focus-within:ring-2 focus-within:ring-[#6D4AFF] focus-within:ring-offset-2 motion-reduce:transition-none',
                        selected
                          ? 'border-[#6D4AFF] bg-[#F3F0FF] text-[#312E81]'
                          : 'border-[#E5E2DA] bg-white text-[#171923] hover:border-[#CFCABD]',
                        disabled && 'cursor-not-allowed opacity-60',
                      )}
                    >
                      <input
                        type="radio"
                        name="category_id"
                        value={cat.id}
                        checked={selected}
                        disabled={disabled}
                        onChange={() => onChange({ ...values, category_id: cat.id })}
                        className="sr-only"
                      />
                      <span className="flex items-center gap-3">
                        <span
                          className={cn(
                            'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                            selected ? 'bg-[#6D4AFF] text-white' : 'bg-[#F3F1EC] text-[#312E81]',
                          )}
                        >
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="text-sm font-semibold">{cat.name}</span>
                      </span>
                      {selected ? (
                        <Check className="h-4 w-4 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
                      ) : null}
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

        {/* Compact restrained Sikkim visual accent on wide desktop (xl+) */}
        <aside
          aria-label="Sikkim hosting guidance"
          className="hidden overflow-hidden rounded-[16px] border border-[#E5E2DA] bg-[#0F1026] text-white xl:block"
        >
          <div className="relative h-36 overflow-hidden">
            <img
              src="/assets/sikkim-auth-bg.webp"
              alt=""
              width={758}
              height={1024}
              loading="lazy"
              className="h-full w-full object-cover object-center opacity-80"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-[#0F1026] via-[#0F1026]/40 to-transparent"
            />
          </div>
          <div className="space-y-2 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C4B5FD]">
              Listing tip
            </p>
            <p className="font-heading text-base font-semibold leading-snug text-white">
              Clear titles build student trust.
            </p>
            <p className="text-xs leading-relaxed text-white/80">
              Mention the neighbourhood or campus proximity in your description so relocating
              students can evaluate your stay quickly.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
