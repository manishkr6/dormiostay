import { Heart, MapPin, Check, Wifi, Bed, UtensilsCrossed, ArrowRight } from 'lucide-react';
import { HANDPICKED_PROPERTIES, type PropertyListing } from '../../fixtures/mock-listings';
import { cn } from '../../lib/utils';

export interface HandpickedSectionProps {
  onSelectProperty?: (property: PropertyListing) => void;
  onToggleSave?: (propertyId: string) => void;
  savedIds?: Set<string>;
  onSeeAll?: () => void;
  className?: string;
}

export function HandpickedSection({
  onSelectProperty,
  onToggleSave,
  savedIds = new Set(),
  onSeeAll,
  className,
}: HandpickedSectionProps) {
  const properties = HANDPICKED_PROPERTIES.slice(0, 3);

  return (
    <section
      id="handpicked-stays"
      aria-labelledby="handpicked-heading"
      className={cn('py-12 bg-[#FFFFFF] border-b border-[#F1F5F9]', className)}
    >
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h2
              id="handpicked-heading"
              className="text-2xl sm:text-3xl font-extrabold text-[#111827] tracking-tight"
            >
              Handpicked for you
            </h2>
            <p className="mt-1 text-sm sm:text-base text-[#64748B]">
              Top-rated student stays with trusted amenities, transparent rent, and in-person
              verification.
            </p>
          </div>

          <button
            type="button"
            onClick={onSeeAll}
            className="inline-flex items-center gap-1.5 text-sm font-bold text-[#7C3AED] hover:text-[#6D28D9] transition-colors"
          >
            <span>See all</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Handpicked Properties Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {properties.map((property) => {
            const isSaved = savedIds.has(property.id);

            return (
              <div
                key={property.id}
                role="group"
                aria-label={property.name}
                className="group relative flex flex-col rounded-2xl overflow-hidden bg-white border border-[#E2E8F0] shadow-xs hover:shadow-lg transition-all"
              >
                {/* Thumbnail Image with Floating Badges & Save Heart */}
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-slate-100">
                  <img
                    src={property.coverImage}
                    alt={property.coverImageAlt}
                    loading="lazy"
                    className="h-full w-full object-cover object-center group-hover:scale-105 transition-transform duration-500"
                  />

                  {/* Top-Right Heart Save Button */}
                  <button
                    type="button"
                    aria-label={
                      isSaved
                        ? `Remove ${property.name} from saved`
                        : `Save ${property.name} to favorites`
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSave?.(property.id);
                    }}
                    className="absolute top-3 right-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/95 backdrop-blur-xs text-[#1E293B] shadow-md hover:scale-110 active:scale-95 transition-all"
                  >
                    <Heart
                      className={cn(
                        'h-4 w-4 transition-colors',
                        isSaved ? 'fill-[#EF4444] text-[#EF4444]' : 'text-[#1E293B]',
                      )}
                      aria-hidden="true"
                    />
                  </button>

                  {/* Verified Mint Badge on Thumbnail */}
                  {property.isVerified && (
                    <div className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-white/95 backdrop-blur-xs px-2.5 py-1 text-xs font-bold text-[#16A34A] shadow-xs">
                      <Check className="h-3 w-3 stroke-[2.8]" aria-hidden="true" />
                      <span>Verified</span>
                    </div>
                  )}
                </div>

                {/* Property Body Information */}
                <div className="p-5 flex-1 flex flex-col justify-between">
                  <div>
                    {/* Title & Locality */}
                    <h3 className="text-lg font-bold text-[#111827] group-hover:text-[#7C3AED] transition-colors">
                      {property.name}
                    </h3>
                    <div className="mt-1 flex items-center gap-1.5 text-xs text-[#64748B]">
                      <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{property.area}, Gangtok</span>
                    </div>

                    {/* Monthly Price */}
                    <div className="mt-3 flex items-baseline gap-1">
                      <span className="text-xl font-extrabold text-[#7C3AED]">
                        ₹{property.monthlyRent.toLocaleString('en-IN')}
                      </span>
                      <span className="text-xs font-medium text-[#64748B]">/ month</span>
                    </div>

                    {/* Amenities Summary */}
                    <div className="mt-4 flex items-center gap-4 text-xs font-medium text-[#64748B] pt-3 border-t border-[#F1F5F9]">
                      <div className="flex items-center gap-1">
                        <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Wi-Fi</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Bed className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Furnished</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <UtensilsCrossed className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Meals</span>
                      </div>
                    </div>
                  </div>

                  {/* View Details Action Button */}
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() => onSelectProperty?.(property)}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#F8FAFC] hover:bg-[#F3F0FF] border border-[#E2E8F0] hover:border-[#7C3AED]/30 py-2.5 text-xs font-bold text-[#1E293B] hover:text-[#7C3AED] transition-all"
                    >
                      <span>View details</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
