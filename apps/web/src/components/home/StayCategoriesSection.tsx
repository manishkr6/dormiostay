import { Bed, User, Users, Building, ArrowRight } from 'lucide-react';
import { STAY_CATEGORIES, type StayCategory } from '../../fixtures/mock-listings';
import { cn } from '../../lib/utils';

export interface StayCategoriesSectionProps {
  onSelectCategory?: (category: StayCategory) => void;
  className?: string;
}

export function StayCategoriesSection({ onSelectCategory, className }: StayCategoriesSectionProps) {
  const getCategoryIcon = (iconName: string) => {
    switch (iconName) {
      case 'Bed':
        return <Bed className="h-4 w-4" aria-hidden="true" />;
      case 'User':
        return <User className="h-4 w-4" aria-hidden="true" />;
      case 'Users':
        return <Users className="h-4 w-4" aria-hidden="true" />;
      case 'Building':
      default:
        return <Building className="h-4 w-4" aria-hidden="true" />;
    }
  };

  return (
    <section
      id="stay-categories"
      aria-labelledby="categories-heading"
      className={cn('py-12 bg-[#FAFAFA] border-b border-[#F1F5F9]', className)}
    >
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-4">
          <div>
            <h2
              id="categories-heading"
              className="text-2xl sm:text-3xl font-extrabold text-[#111827] tracking-tight"
            >
              Explore your kind of stay
            </h2>
            <p className="mt-1 text-sm sm:text-base text-[#64748B]">
              Choose from gender-specific PGs, social co-living apartments, or budget student
              hostels.
            </p>
          </div>
        </div>

        {/* Categories Grid (4 cards) */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-6">
          {STAY_CATEGORIES.map((category) => (
            <button
              key={category.id}
              type="button"
              onClick={() => onSelectCategory?.(category)}
              className="group flex flex-col rounded-2xl overflow-hidden bg-white border border-[#E2E8F0] shadow-xs hover:shadow-md transition-all text-left cursor-pointer hover:-translate-y-1"
            >
              {/* Category Photography */}
              <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100">
                <img
                  src={category.image}
                  alt={`${category.name} student room`}
                  loading="lazy"
                  className="h-full w-full object-cover object-center group-hover:scale-105 transition-transform duration-500"
                />
              </div>

              {/* Pastel Category Footer */}
              <div
                className="flex items-center justify-between p-3.5 sm:p-4 transition-colors"
                style={{ backgroundColor: category.bgColor }}
              >
                <div className="flex items-center gap-2">
                  <span style={{ color: category.textColor }}>
                    {getCategoryIcon(category.iconName)}
                  </span>
                  <span
                    className="text-sm sm:text-base font-bold"
                    style={{ color: category.textColor }}
                  >
                    {category.name}
                  </span>
                </div>
                <ArrowRight
                  className="h-4 w-4 opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all"
                  style={{ color: category.textColor }}
                  aria-hidden="true"
                />
              </div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
