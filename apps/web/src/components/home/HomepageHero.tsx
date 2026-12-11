import { useState, type ReactNode } from 'react';
import { GraduationCap, Wallet, User, MapPin, ChevronDown, Sparkles } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface HomepageHeroProps {
  onSearchClick?: () => void;
  onQuickFilter?: (filterType: 'area' | 'sharing' | 'budget' | 'verified', value: string) => void;
  onOwnerClick?: () => void;
  children?: ReactNode;
  className?: string;
}

export function HomepageHero({ onQuickFilter, children, className }: HomepageHeroProps) {
  const [imageLoaded, setImageLoaded] = useState(false);
  const [activeQuickFilter, setActiveQuickFilter] = useState<string | null>(null);

  const quickFilterCards = [
    {
      id: 'near-campus',
      label: 'Near Campus',
      filterType: 'area' as const,
      value: '',
      icon: GraduationCap,
      bgColor: 'bg-[#F3F0FF] hover:bg-[#EDE9FE]',
      iconColor: 'text-[#7C3AED]',
      borderActive: 'border-[#7C3AED]',
    },
    {
      id: 'under-8k',
      label: 'Under ₹8,000',
      filterType: 'budget' as const,
      value: '8000',
      icon: Wallet,
      bgColor: 'bg-[#FFF7ED] hover:bg-[#FEF3C7]',
      iconColor: 'text-[#D97706]',
      borderActive: 'border-[#D97706]',
    },
    {
      id: 'girls-pg',
      label: 'Girls PG',
      filterType: 'sharing' as const,
      value: 'Girls',
      icon: User,
      bgColor: 'bg-[#FDF2F8] hover:bg-[#FCE7F3]',
      iconColor: 'text-[#DB2777]',
      borderActive: 'border-[#DB2777]',
    },
    {
      id: 'boys-pg',
      label: 'Boys PG',
      filterType: 'sharing' as const,
      value: 'Boys',
      icon: User,
      bgColor: 'bg-[#EFF6FF] hover:bg-[#E0F2FE]',
      iconColor: 'text-[#2563EB]',
      borderActive: 'border-[#2563EB]',
    },
  ];

  const handleCardClick = (
    id: string,
    filterType: 'area' | 'sharing' | 'budget' | 'verified',
    value: string,
  ) => {
    if (id === 'near-campus') {
      document.getElementById('search-area-select')?.focus();
      return;
    }
    if (activeQuickFilter === id) {
      setActiveQuickFilter(null);
      onQuickFilter?.(filterType, filterType === 'budget' ? '0' : 'All');
    } else {
      setActiveQuickFilter(id);
      onQuickFilter?.(filterType, value);
    }
  };

  return (
    <section
      aria-labelledby="hero-heading"
      className={cn(
        'relative bg-[#FFFFFF] border-b border-[#F1F5F9] overflow-hidden pt-6 pb-12 sm:pt-10 sm:pb-16',
        className,
      )}
    >
      <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-8">
        {/* Split Hero Layout: Left Content (60%) | Right Mountain Photography (40%) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Column: Headlines, Search Bar, Quick Filters */}
          <div className="lg:col-span-7 flex flex-col items-start text-left z-10">
            {/* Location Selector Pill & Prototype Badge */}
            <div className="flex flex-wrap items-center gap-2.5 mb-5">
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-1 text-xs font-bold text-[#1E293B] shadow-sm hover:bg-[#F1F5F9] transition-colors"
                aria-label="Location selector: Gangtok, Sikkim"
              >
                <MapPin className="h-3.5 w-3.5 text-[#7C3AED]" aria-hidden="true" />
                <span>Gangtok, Sikkim</span>
                <ChevronDown className="h-3 w-3 text-[#64748B]" aria-hidden="true" />
              </button>

              <div className="inline-flex items-center gap-1.5 rounded-full border border-primary-200 bg-[#F3F0FF] px-3 py-1 text-xs font-semibold text-[#7C3AED]">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                <span>Prototype Demonstration</span>
              </div>
            </div>

            {/* Primary Headline with Purple Accent and Curved Underline */}
            <h1
              id="hero-heading"
              className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-[#111827] leading-[1.12]"
            >
              Find a place that <br className="hidden sm:inline" />
              feels like{' '}
              <span className="relative inline-block text-[#7C3AED]">
                home.
                {/* Purple Curved Smile Underline */}
                <svg
                  className="absolute -bottom-2 left-0 w-full h-3 text-[#7C3AED]"
                  viewBox="0 0 100 12"
                  fill="none"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <path
                    d="M3 9 Q 50 1, 97 9"
                    stroke="currentColor"
                    strokeWidth="4"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            </h1>

            {/* Subtitle */}
            <p className="mt-5 text-base sm:text-lg font-medium text-[#4B5563] max-w-xl leading-relaxed">
              Discover verified PGs, hostels and student stays near your campus.
            </p>

            {/* Search Panel Component */}
            {children && <div className="mt-7 w-full">{children}</div>}

            {/* Quick Filter Shortcut Cards (4 pastel cards) */}
            <div className="mt-8 w-full">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                {quickFilterCards.map((card) => {
                  const isActive = activeQuickFilter === card.id;
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => handleCardClick(card.id, card.filterType, card.value)}
                      className={cn(
                        'flex flex-col items-center justify-center p-3.5 sm:p-4 rounded-2xl border transition-all cursor-pointer text-center',
                        card.bgColor,
                        isActive
                          ? cn('border-2 shadow-md scale-[1.02]', card.borderActive)
                          : 'border-transparent shadow-xs hover:shadow-sm',
                      )}
                    >
                      <div
                        className={cn(
                          'flex h-10 w-10 items-center justify-center rounded-xl bg-white/80 shadow-xs mb-2',
                          card.iconColor,
                        )}
                      >
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <span className="text-xs sm:text-sm font-bold text-[#1E293B] leading-tight">
                        {card.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column: High-Quality Sikkim Mountain & Campus Visual */}
          <div className="lg:col-span-5 relative mt-6 lg:mt-0">
            <div className="relative mx-auto w-full max-w-[480px] lg:max-w-none aspect-[4/3] sm:aspect-[16/11] rounded-3xl overflow-hidden shadow-2xl border-4 border-white bg-slate-100">
              <img
                src="https://upload.wikimedia.org/wikipedia/commons/a/ae/Kangchenjunga_from_Gangtok.jpg"
                alt="Kangchenjunga Himalayan mountain range at sunrise viewed from Gangtok, Sikkim"
                loading="eager"
                onLoad={() => setImageLoaded(true)}
                className={cn(
                  'h-full w-full object-cover object-center transition-all duration-700 ease-out',
                  imageLoaded ? 'opacity-100 scale-100' : 'opacity-0 scale-105',
                )}
              />

              {/* Soft Left & Bottom Gradient Vignette for Seamless Blending */}
              <div
                className="absolute inset-0 bg-gradient-to-r from-white/30 via-transparent to-transparent pointer-events-none"
                aria-hidden="true"
              />
              <div
                className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent pointer-events-none"
                aria-hidden="true"
              />

              {/* Verified Student Housing in East Sikkim Floating Tag */}
              <div className="absolute bottom-4 left-4 right-4 bg-white/95 backdrop-blur-md px-4 py-2.5 rounded-2xl border border-white/40 shadow-lg flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-2.5 w-2.5 rounded-full bg-[#16A34A] animate-pulse" />
                  <span className="text-xs font-bold text-[#111827]">
                    Kangchenjunga Viewpoint • Gangtok
                  </span>
                </div>
                <span className="text-[11px] font-semibold text-[#7C3AED] bg-[#F3F0FF] px-2 py-0.5 rounded-full">
                  East Sikkim
                </span>
              </div>

              {/* Photo Attribution Credit */}
              <div className="absolute top-3 right-3 text-[10px] text-white/70 bg-black/40 backdrop-blur-xs px-2 py-0.5 rounded border border-white/10">
                <span>Photo: Wikimedia (CC BY-SA 3.0)</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
