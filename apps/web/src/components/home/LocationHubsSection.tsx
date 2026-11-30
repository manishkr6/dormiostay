import { useState } from 'react';
import { MapPin, Compass, ExternalLink, Check, Mountain } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface LocationHub {
  id: string;
  name: string;
  tagline: string;
  campuses: string;
  image: string;
  imageAlt: string;
  attribution: string;
  license: string;
  licenseUrl: string;
  count: number;
}

const SIKKIM_LOCATION_HUBS: LocationHub[] = [
  {
    id: 'Tadong',
    name: 'Tadong & 5th Mile',
    tagline: 'Prime student hub with cafes, print shops, and shared taxi stands.',
    campuses: 'Walkable to ICFAI Sikkim & Central Referral Hospital',
    image:
      'https://upload.wikimedia.org/wikipedia/commons/4/47/Bird%27s_eye_view_of_Gangtok_City_from_Ganeshtok.jpg',
    imageAlt: 'Hillside view of Gangtok and Tadong residential neighborhoods',
    attribution: 'Photo: Subhrajyoti07 / Wikimedia Commons',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    count: 3,
  },
  {
    id: 'Majhitar',
    name: 'Majhitar Valley',
    tagline: 'Quiet riverside living along the Rangpo corridor, ideal for engineering students.',
    campuses: 'Adjacent to Sikkim Manipal Institute of Technology (SMIT)',
    image:
      'https://upload.wikimedia.org/wikipedia/commons/8/85/Kanchenjunga_Sunrise_from_Gnathnag_Valley_-_Sikkim.jpg',
    imageAlt: 'Misty mountain foothills overlooking the valley toward Majhitar',
    attribution: 'Photo: Wikimedia Commons contributor',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    count: 1,
  },
  {
    id: 'Ranipool',
    name: 'Ranipool Transit Junction',
    tagline: 'Affordable family-run homestays and hostels with direct Gangtok connectivity.',
    campuses: 'Regular shared cabs to Tadong campuses (10-15 mins)',
    image: 'https://upload.wikimedia.org/wikipedia/commons/b/b3/Sunrise_over_Kangchenjunga.jpg',
    imageAlt: 'Morning sun breaking over eastern Himalayan peaks above Ranipool',
    attribution: 'Photo: Wikimedia Commons / Himalayan Scenery',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
    count: 1,
  },
];

export interface LocationHubsSectionProps {
  onSelectArea?: (area: string) => void;
  selectedArea?: string;
  className?: string;
}

export function LocationHubsSection({
  onSelectArea,
  selectedArea,
  className,
}: LocationHubsSectionProps) {
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());

  const handleImageError = (id: string) => {
    setFailedImages((prev) => new Set(prev).add(id));
  };

  return (
    <section
      aria-labelledby="location-hubs-heading"
      className={cn('mx-auto max-w-[1240px] px-4 py-12 sm:px-6 lg:px-8', className)}
    >
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 border-b border-border/60 pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary-600">
            <Compass className="h-4 w-4" aria-hidden="true" />
            <span>Campus Localities</span>
          </div>
          <h2
            id="location-hubs-heading"
            className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-primary-900 mt-1"
          >
            Sikkim Student Hubs
          </h2>
          <p className="text-xs sm:text-sm text-muted mt-1 max-w-xl leading-relaxed">
            Explore authentic student localities across East Sikkim. Regional photography is
            credited under Creative Commons; individual student stays remain fictional prototype
            listings.
          </p>
        </div>

        <span className="text-xs font-semibold text-muted shrink-0 bg-surface-muted px-3 py-1 rounded-full border border-border/50">
          Editorial Regional Photography
        </span>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
        {SIKKIM_LOCATION_HUBS.map((hub) => {
          const isSelected = selectedArea === hub.id;
          const hasImageError = failedImages.has(hub.id);

          return (
            <article
              key={hub.id}
              tabIndex={0}
              role="button"
              aria-pressed={isSelected}
              onClick={() => onSelectArea?.(hub.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectArea?.(hub.id);
                }
              }}
              className={cn(
                'group relative flex flex-col justify-between overflow-hidden rounded-2xl border bg-surface transition-all duration-200 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 min-h-[360px]',
                isSelected
                  ? 'border-primary-600 ring-2 ring-primary-600/40 shadow-xl -translate-y-1'
                  : 'border-border shadow-sm hover:border-primary-400 hover:shadow-card hover:-translate-y-0.5',
              )}
            >
              <div>
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-primary-950">
                  {!hasImageError ? (
                    <img
                      src={hub.image}
                      alt={hub.imageAlt}
                      loading="lazy"
                      onError={() => handleImageError(hub.id)}
                      className="h-full w-full object-cover transition-transform duration-300 motion-safe:group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center bg-primary-900 text-white p-4">
                      <Mountain className="h-8 w-8 text-primary-300 mb-2" aria-hidden="true" />
                      <p className="text-xs font-semibold">{hub.name}</p>
                    </div>
                  )}

                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />

                  {/* Top Badge: Stays Count or Active Filter State */}
                  <div className="absolute top-3 left-3 flex items-center gap-2">
                    <span className="rounded-full bg-surface/90 px-2.5 py-1 text-[11px] font-bold text-primary-900 backdrop-blur-sm shadow-xs">
                      {hub.count} {hub.count === 1 ? 'Stay' : 'Stays'}
                    </span>
                    {isSelected && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-primary-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm">
                        <Check className="h-3 w-3" aria-hidden="true" />
                        <span>Selected</span>
                      </span>
                    )}
                  </div>

                  <div className="absolute bottom-3 left-3 right-3 text-white">
                    <h3 className="font-heading text-xl font-bold drop-shadow-md flex items-center gap-1.5">
                      <MapPin className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
                      <span>{hub.name}</span>
                    </h3>
                    <p className="text-xs text-white/95 line-clamp-1 mt-0.5 font-medium">
                      {hub.campuses}
                    </p>
                  </div>
                </div>

                <div className="p-4">
                  <p className="text-xs text-ink/80 leading-relaxed font-normal">{hub.tagline}</p>
                </div>
              </div>

              <div className="p-4 pt-0">
                <div className="pt-3 border-t border-border/50 flex items-center justify-between text-[10px] text-muted">
                  <span title={hub.attribution} className="truncate max-w-[190px]">
                    {hub.attribution}
                  </span>
                  <a
                    href={hub.licenseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="inline-flex items-center gap-0.5 text-primary-700 hover:text-primary-900 hover:underline font-bold shrink-0"
                    title={`View ${hub.license} license`}
                  >
                    <span>{hub.license}</span>
                    <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                  </a>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
