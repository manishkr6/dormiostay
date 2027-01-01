import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  BedDouble,
  Coins,
  GraduationCap,
  Handshake,
  MapPin,
  Search,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { Button } from '../ui/button';
import { clampOverlayOpacity, usePublicHomeHero } from '../../lib/home-hero-api';
import { usePublicMasterData } from '../../lib/master-data-api';
import { usePublicPropertySearch } from '../../lib/public-discovery-api';
import type { GenderPolicy, SharingType } from '../../lib/properties-api';
import { buildSearchPath } from '../../lib/search-params';
import { useMediaQuery } from '../../lib/use-media-query';
import { cn } from '../../lib/utils';

export interface DiscoveryHeroProps {
  heroTitle?: string | null | undefined;
  heroSubtitle?: string | null | undefined;
  bottomSlot?: ReactNode;
}

type StayTypeTab = 'all' | 'pg' | 'hostel' | 'coliving';

const STAY_TYPE_TABS: readonly { id: StayTypeTab; label: string }[] = [
  { id: 'all', label: 'All Stays' },
  { id: 'pg', label: 'PGs' },
  { id: 'hostel', label: 'Hostels' },
  { id: 'coliving', label: 'Co-Living' },
];

// Phones show one line per pill: the title, or the subtitle where `phoneLabel` says so.
const TRUST_PILLS = [
  {
    title: 'Verified Stays',
    subtitle: 'Reviewed Listings',
    icon: ShieldCheck,
    iconBg: 'bg-[#6D4AFF]/25 text-[#C4B5FD]',
  },
  {
    title: 'Transparent Rent',
    subtitle: 'No Hidden Costs',
    icon: Coins,
    iconBg: 'bg-[#F59E0B]/20 text-[#FCD34D]',
  },
  {
    title: 'Campus-Focused',
    subtitle: 'SMIT, SU & ICFAI',
    phoneLabel: 'subtitle',
    icon: GraduationCap,
    iconBg: 'bg-[#3B82F6]/20 text-[#93C5FD]',
  },
  {
    title: 'Zero Brokerage',
    subtitle: 'Direct Host',
    icon: Handshake,
    iconBg: 'bg-[#EC4899]/20 text-[#F9A8D4]',
  },
] as const;

const BUDGETS = [4000, 6000, 8000, 10000, 15000] as const;

const CAMPUS_QUICK_JUMPS = [
  { label: 'Tadong', query: 'Tadong', kind: 'location' as const },
  {
    label: 'Majitar (SMIT)',
    query: 'SMIT',
    fallbackQuery: 'Majitar',
    kind: 'institution' as const,
  },
  { label: 'Deorali', query: 'Deorali', kind: 'location' as const },
  { label: 'MG Marg', query: 'MG Marg', kind: 'location' as const },
  { label: 'Ranipool', query: 'Ranipool', kind: 'location' as const },
  { label: 'Sichey', query: 'Sichey', kind: 'location' as const },
] as const;

export function DiscoveryHero({ heroTitle, heroSubtitle, bottomSlot }: DiscoveryHeroProps) {
  const navigate = useNavigate();
  // CSS cannot swap the text of a closed select.
  const compact = useMediaQuery('(max-width: 1279px)');
  const phone = useMediaQuery('(max-width: 639px)');
  const narrowPhone = useMediaQuery('(max-width: 359px)');
  const { locations, institutions } = usePublicMasterData(['locations', 'institutions']);
  const verifiedQuery = usePublicPropertySearch({ verified_only: true, page: 1 });

  const selectableLocations = useMemo(
    () =>
      (locations.isError ? [] : (locations.data ?? []))
        .filter((loc) => loc.type === 'city' || loc.type === 'neighbourhood')
        .slice()
        .sort((a, b) => a.display_order - b.display_order || a.name.localeCompare(b.name)),
    [locations.data, locations.isError],
  );

  const selectableInstitutions = useMemo(
    () =>
      (institutions.isError ? [] : (institutions.data ?? []))
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name)),
    [institutions.data, institutions.isError],
  );

  const [stayType, setStayType] = useState<StayTypeTab>('all');
  const [selectedTarget, setSelectedTarget] = useState('');
  const [roomType, setRoomType] = useState('');
  const [maxRent, setMaxRent] = useState('');

  // Dynamic seasonal hero theme (non-blocking; default background always stays ready underneath).
  const { data: heroTheme } = usePublicHomeHero('web');
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [failedThemeId, setFailedThemeId] = useState<string | null>(null);
  const [videoReadyId, setVideoReadyId] = useState<string | null>(null);
  const [videoFailedId, setVideoFailedId] = useState<string | null>(null);
  const [posterFailedId, setPosterFailedId] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const activeTheme = heroTheme && failedThemeId !== heroTheme.id ? heroTheme : null;
  const activeOpacity = activeTheme ? clampOverlayOpacity(activeTheme.overlay_opacity) : null;
  const greetingPrefix = activeTheme?.greeting_prefix?.trim() || null;
  const badgeText = activeTheme?.badge_text?.trim() || null;
  const shouldMountVideo =
    activeTheme?.media_type === 'video' && !reducedMotion && videoFailedId !== activeTheme.id;
  const showVideo = shouldMountVideo && videoReadyId === activeTheme.id;
  const posterUrl =
    activeTheme && posterFailedId !== activeTheme.id ? activeTheme.effective_poster_url : null;

  useEffect(() => {
    if (!activeTheme || !shouldMountVideo) return;
    const themeId = activeTheme.id;
    const ensurePlay = () => {
      const video = videoRef.current;
      if (!video) return;
      // Set DOM properties directly so Chromium autoplay never stalls on React's muted prop.
      video.defaultMuted = true;
      video.muted = true;
      if (video.readyState >= 2) {
        setVideoReadyId(themeId);
      }
      const result = video.play();
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
    };
    ensurePlay();

    const handleVisibility = () => {
      const video = videoRef.current;
      if (!video) return;
      if (document.hidden) {
        video.pause();
      } else {
        ensurePlay();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [activeTheme, shouldMountVideo]);

  const verifiedCount =
    !verifiedQuery.isError &&
    typeof verifiedQuery.data?.total === 'number' &&
    verifiedQuery.data.total > 0
      ? verifiedQuery.data.total
      : null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsedBudget = maxRent ? Number(maxRent) : null;
    const validBudget =
      parsedBudget !== null && Number.isFinite(parsedBudget) && parsedBudget > 0
        ? Math.round(parsedBudget)
        : null;

    let genderPolicy: GenderPolicy | null = null;
    let sharingType: SharingType | null = null;
    if (roomType.startsWith('gender:')) {
      genderPolicy = roomType.slice(7) as GenderPolicy;
    } else if (roomType.startsWith('sharing:')) {
      sharingType = roomType.slice(8) as SharingType;
    }

    const navOptions = stayType !== 'all' ? { state: { stayType } } : undefined;

    if (selectedTarget.startsWith('loc:')) {
      navigate(
        buildSearchPath({
          location_id: selectedTarget.slice(4),
          gender_policy: genderPolicy,
          sharing_type: sharingType,
          max_rent: validBudget,
        }),
        navOptions,
      );
      return;
    }
    if (selectedTarget.startsWith('inst:')) {
      navigate(
        buildSearchPath({
          institution_id: selectedTarget.slice(5),
          gender_policy: genderPolicy,
          sharing_type: sharingType,
          max_rent: validBudget,
          sort: 'distance',
        }),
        navOptions,
      );
      return;
    }
    navigate(
      buildSearchPath({
        gender_policy: genderPolicy,
        sharing_type: sharingType,
        max_rent: validBudget,
      }),
      navOptions,
    );
  };

  const handleQuickJump = (chip: (typeof CAMPUS_QUICK_JUMPS)[number]) => {
    const needle = chip.query.toLowerCase();
    if (chip.kind === 'institution') {
      const inst = selectableInstitutions.find(
        (item) =>
          item.name.toLowerCase().includes(needle) ||
          item.aliases.some((alias) => alias.toLowerCase().includes(needle)),
      );
      if (inst) {
        navigate(buildSearchPath({ institution_id: inst.id, sort: 'distance' }));
        return;
      }
      const fallbackNeedle = chip.fallbackQuery.toLowerCase();
      const loc = selectableLocations.find(
        (item) =>
          item.name.toLowerCase().includes(fallbackNeedle) ||
          item.aliases.some((alias) => alias.toLowerCase().includes(fallbackNeedle)),
      );
      if (loc) {
        navigate(buildSearchPath({ location_id: loc.id }));
        return;
      }
      navigate(buildSearchPath({ location_query: chip.fallbackQuery }));
      return;
    }

    const loc = selectableLocations.find(
      (item) =>
        item.name.toLowerCase() === needle ||
        item.name.toLowerCase().includes(needle) ||
        item.aliases.some((alias) => alias.toLowerCase().includes(needle)),
    );
    if (loc) {
      navigate(buildSearchPath({ location_id: loc.id }));
      return;
    }
    navigate(buildSearchPath({ location_query: chip.query }));
  };

  const handleScrollExplore = () => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const target =
      document.getElementById('all-pgs') ??
      document.getElementById('featured-stay') ??
      document.getElementById('how-it-works');
    if (!target) return;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  };

  return (
    <section
      aria-labelledby="hero-heading"
      className="relative -mt-[var(--page-inset)] flex min-h-[100svh] w-full flex-col justify-between overflow-hidden bg-[#141210] text-white"
    >
      <picture>
        <source media="(max-width: 639px)" srcSet="/assets/hero-bg-mobile.webp" />
        <img
          src="/assets/hero-bg.webp"
          alt="Sunlit student bedroom in Sikkim with wooden study desk and mountain valley view through the window"
          width={1344}
          height={756}
          loading="eager"
          decoding="async"
          fetchPriority="high"
          className="absolute inset-0 z-0 h-full w-full object-cover object-center"
        />
      </picture>

      {activeTheme && activeTheme.media_type === 'image' ? (
        <img
          key={activeTheme.id}
          src={activeTheme.effective_media_url}
          alt=""
          aria-hidden="true"
          decoding="async"
          onError={() => setFailedThemeId(activeTheme.id)}
          className="absolute inset-0 z-[1] h-full w-full object-cover object-center"
        />
      ) : null}

      {activeTheme && activeTheme.media_type === 'video' ? (
        <>
          {posterUrl ? (
            <img
              key={`poster-${activeTheme.id}`}
              src={posterUrl}
              alt=""
              aria-hidden="true"
              decoding="async"
              onError={() => setPosterFailedId(activeTheme.id)}
              className="absolute inset-0 z-[1] h-full w-full object-cover object-center"
            />
          ) : null}
          {shouldMountVideo ? (
            <video
              key={`video-${activeTheme.id}`}
              ref={videoRef}
              src={activeTheme.effective_media_url}
              poster={posterUrl ?? undefined}
              autoPlay
              muted
              loop
              playsInline
              preload="auto"
              aria-hidden="true"
              onLoadedData={() => setVideoReadyId(activeTheme.id)}
              onCanPlay={() => setVideoReadyId(activeTheme.id)}
              onPlaying={() => setVideoReadyId(activeTheme.id)}
              onError={() => {
                console.warn('Home hero video failed to load.', { themeId: activeTheme.id });
                setVideoFailedId(activeTheme.id);
                if (!posterUrl) setFailedThemeId(activeTheme.id);
              }}
              className={cn(
                'absolute inset-0 z-[2] h-full w-full object-cover object-center transition-opacity duration-500',
                showVideo ? 'opacity-100' : 'opacity-0',
              )}
            />
          ) : null}
        </>
      ) : null}

      {/* Neutral dark navy/indigo gradient scrim driven by overlay_opacity when a seasonal theme is active */}
      {activeOpacity !== null ? (
        <div
          aria-hidden="true"
          data-testid="hero-theme-scrim"
          className="pointer-events-none absolute inset-0 z-[3]"
          style={{
            background: `linear-gradient(180deg, rgba(16,14,42,${activeOpacity.toFixed(2)}) 0%, rgba(16,14,42,${Math.min(0.82, activeOpacity + 0.08).toFixed(2)}) 58%, rgba(16,14,42,${Math.min(0.88, activeOpacity + 0.16).toFixed(2)}) 100%)`,
          }}
        />
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[3] bg-[linear-gradient(90deg,rgba(12,12,14,0.74)_0%,rgba(12,12,14,0.52)_42%,rgba(12,12,14,0.16)_68%,transparent_100%)] max-sm:bg-[linear-gradient(180deg,rgba(12,12,14,0.58)_0%,rgba(12,12,14,0.45)_55%,rgba(12,12,14,0.25)_100%)]"
        />
      )}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-[3] h-28 bg-gradient-to-b from-black/35 via-transparent to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[3] h-32 bg-gradient-to-t from-black/45 via-transparent to-transparent"
      />

      <div className="relative z-10 mx-auto flex w-full max-w-[1280px] flex-1 flex-col justify-center px-4 pt-[calc(var(--page-inset)+0.75rem)] pb-2 sm:px-6 sm:pt-[calc(var(--page-inset)+1.25rem)] lg:px-8">
        {/* Top Row: Left Headline & Trust Pills + Right Floating Glass Card */}
        <div className="flex flex-col gap-3 sm:gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase leading-5 tracking-[0.12em] text-white/95 backdrop-blur-md sm:gap-2 sm:px-3.5 sm:text-xs sm:tracking-[0.14em]">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#C4B5FD]" aria-hidden="true" />
                <span className="sm:hidden">STUDENT STAYS ACROSS SIKKIM</span>
                <span className="hidden sm:inline">
                  SIKKIM&apos;S PREMIER STUDENT ACCOMMODATION FINDER
                </span>
              </div>
              {badgeText ? (
                <span
                  data-testid="hero-theme-badge"
                  className="inline-flex items-center whitespace-nowrap rounded-full border border-[#C4B5FD]/40 bg-[#6D4AFF]/30 px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.06em] text-white backdrop-blur-md"
                >
                  {badgeText}
                </span>
              ) : null}
            </div>

            {greetingPrefix ? (
              <p
                data-testid="hero-theme-greeting"
                className="mt-3 text-xs font-semibold uppercase tracking-[0.16em] text-[#E9D5FF] drop-shadow-[0_1px_6px_rgba(0,0,0,0.45)]"
              >
                {greetingPrefix}
              </p>
            ) : null}

            <h1
              id="hero-heading"
              className={cn(
                'font-heading text-[32px] font-semibold leading-[1.12] tracking-tight text-white drop-shadow-[0_2px_14px_rgba(0,0,0,0.38)] sm:text-5xl sm:leading-[1.05] lg:text-[3.45rem] xl:text-[4.15rem]',
                greetingPrefix ? 'mt-1.5' : 'mt-3.5 sm:mt-3',
              )}
            >
              {heroTitle && heroTitle !== 'Find a place that feels like home.' ? (
                heroTitle
              ) : (
                <>
                  Find a place that <br />
                  feels like <span className="italic text-[#F7C57C]">home.</span>
                </>
              )}
            </h1>

            <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-white/90 drop-shadow-[0_1px_8px_rgba(0,0,0,0.45)] sm:mt-2.5 sm:text-base sm:leading-relaxed lg:mt-3 lg:text-[17px]">
              {heroSubtitle ??
                'Curated PGs, hostels, and student co-living spaces across Sikkim, near your campus. Compare transparent rent and book a visit directly.'}
            </p>

            {/* Trust points: plain icon + label on phones, glass pills from sm up */}
            <div className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-2 sm:mt-4 sm:flex sm:flex-wrap sm:gap-2.5 lg:mt-5">
              {TRUST_PILLS.map((pill) => {
                const Icon = pill.icon;
                return (
                  <div
                    key={pill.title}
                    className="flex items-center gap-2 sm:rounded-full sm:border sm:border-white/20 sm:bg-white/10 sm:px-3 sm:py-1.5 sm:backdrop-blur-md"
                  >
                    <span
                      className={cn(
                        'flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
                        pill.iconBg,
                        'max-sm:h-3.5 max-sm:w-3.5 max-sm:bg-transparent',
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 leading-tight">
                      <p
                        className={cn(
                          'truncate text-[12px] font-medium text-white/95 sm:text-[11.5px] sm:font-semibold sm:text-white',
                          'phoneLabel' in pill && 'max-sm:hidden',
                        )}
                      >
                        {pill.title}
                      </p>
                      <p
                        className={cn(
                          'truncate text-[12px] font-medium text-white/95 sm:text-[10px] sm:font-normal sm:text-white/75',
                          !('phoneLabel' in pill) && 'max-sm:hidden',
                        )}
                      >
                        {pill.subtitle}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Verified stays card: desktop only, beside the window */}
          <div className="hidden shrink-0 pt-4 lg:flex">
            <div className="flex items-center gap-3 rounded-2xl border border-[#E7E5F0] bg-white px-3.5 py-2.5 shadow-[0_8px_24px_rgba(15,23,42,0.12)]">
              <img
                src="/assets/sikkim-mountain-thumb.webp"
                alt=""
                width={48}
                height={48}
                loading="eager"
                decoding="async"
                className="h-12 w-12 shrink-0 rounded-xl border border-[#E7E5F0] object-cover"
              />
              <div className="leading-snug">
                <p className="text-sm font-semibold text-[#1E1B4B]">
                  {verifiedCount !== null
                    ? `${verifiedCount} Verified ${verifiedCount === 1 ? 'Stay' : 'Stays'} across Sikkim`
                    : 'Verified Student Stays Across Sikkim'}
                </p>
                <p className="text-xs text-[#475569]">
                  Near SMIT, Sikkim Univ, ICFAI &amp; Gangtok
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Stay-Type Tabs + Search Bar */}
        <div className="mt-4 w-full sm:mt-5 lg:mt-6">
          <div
            role="tablist"
            aria-label="Stay type"
            className="inline-flex items-center gap-1 rounded-t-2xl border border-b-0 border-white/25 bg-black/35 p-1 backdrop-blur-md max-sm:max-w-full max-sm:gap-0.5 max-sm:overflow-x-auto max-sm:align-bottom max-sm:[scrollbar-width:none]"
          >
            {STAY_TYPE_TABS.map((tab) => {
              const selected = stayType === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setStayType(tab.id)}
                  className={cn(
                    'whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold sm:px-3.5 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]',
                    selected
                      ? 'bg-[#6D4AFF] text-white shadow-sm'
                      : 'text-white/85 hover:bg-white/10 hover:text-white',
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={handleSubmit}
            aria-label="Search student accommodations"
            className="w-full rounded-b-2xl rounded-tr-2xl border border-white/35 bg-white/95 p-3 text-ink shadow-[0_20px_50px_rgba(0,0,0,0.38)] backdrop-blur-md sm:rounded-full sm:rounded-tl-none sm:py-2 sm:pl-4 sm:pr-2"
          >
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-12 sm:items-center sm:gap-0 sm:max-lg:grid-cols-[minmax(0,4fr)_minmax(0,3fr)_minmax(0,3fr)_auto] sm:divide-x sm:divide-slate-200">
              {/* Column 1: Campus or Area */}
              <div className="col-span-2 flex min-w-0 items-center gap-2.5 px-3 py-1 max-sm:rounded-xl max-sm:border max-sm:border-[#E7E5F0] max-sm:py-2.5 sm:col-span-4 sm:max-lg:col-span-1">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EDE9FE] text-[#6D4AFF] max-sm:h-4 max-sm:w-4 max-sm:bg-transparent sm:max-lg:hidden">
                  <MapPin className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <label
                    htmlFor="hero-area-institution"
                    className="block text-xs font-bold text-ink"
                  >
                    Campus or Area
                  </label>
                  <select
                    id="hero-area-institution"
                    value={selectedTarget}
                    onChange={(e) => setSelectedTarget(e.target.value)}
                    className="mt-0.5 w-full truncate bg-transparent text-xs font-medium text-muted focus:text-ink focus:outline-none lg:text-sm"
                  >
                    <option value="">
                      {compact
                        ? 'SMIT, SU, ICFAI or Tadong'
                        : 'SMIT, Sikkim Univ, ICFAI, Tadong, Gangtok'}
                    </option>
                    {selectableLocations.length > 0 && (
                      <optgroup label="Areas & towns">
                        {selectableLocations.map((loc) => (
                          <option key={loc.id} value={`loc:${loc.id}`}>
                            {loc.name}
                            {loc.aliases.length > 0 ? ` (${loc.aliases[0]})` : ''}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {selectableInstitutions.length > 0 && (
                      <optgroup label="Campuses (sort by distance)">
                        {selectableInstitutions.map((inst) => (
                          <option key={inst.id} value={`inst:${inst.id}`}>
                            Near {inst.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              </div>

              {/* Column 2: Room Type */}
              <div className="flex min-w-0 items-center gap-2.5 px-3 py-1 max-sm:rounded-xl max-sm:border max-sm:border-[#E7E5F0] max-sm:px-2.5 max-sm:py-2 sm:col-span-3 sm:max-lg:col-span-1">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EDE9FE] text-[#6D4AFF] max-lg:hidden">
                  <BedDouble className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <label htmlFor="hero-room-type" className="block text-xs font-bold text-ink">
                    Room Type
                  </label>
                  <select
                    id="hero-room-type"
                    value={roomType}
                    onChange={(e) => setRoomType(e.target.value)}
                    className="mt-0.5 w-full truncate bg-transparent text-xs font-medium text-muted focus:text-ink focus:outline-none lg:text-sm"
                  >
                    <option value="">{narrowPhone ? 'All types' : 'Boys, Girls, Co-ed'}</option>
                    <optgroup label="Gender preference">
                      <option value="gender:boys">Boys Only</option>
                      <option value="gender:girls">Girls Only</option>
                      <option value="gender:coed">Co-ed</option>
                    </optgroup>
                    <optgroup label="Room sharing">
                      <option value="sharing:single">Single Room</option>
                      <option value="sharing:double">Double Sharing</option>
                      <option value="sharing:triple">Triple Sharing</option>
                      <option value="sharing:four">Four Sharing</option>
                    </optgroup>
                  </select>
                </div>
              </div>

              {/* Column 3: Monthly Budget */}
              <div className="flex min-w-0 items-center gap-2.5 px-3 py-1 max-sm:rounded-xl max-sm:border max-sm:border-[#E7E5F0] max-sm:px-2.5 max-sm:py-2 sm:col-span-3 sm:max-lg:col-span-1">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EDE9FE] text-[#6D4AFF] max-lg:hidden">
                  <Wallet className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <label htmlFor="hero-max-rent" className="block text-xs font-bold text-ink">
                    Monthly Budget
                  </label>
                  <select
                    id="hero-max-rent"
                    value={maxRent}
                    onChange={(e) => setMaxRent(e.target.value)}
                    className="mt-0.5 w-full truncate bg-transparent text-xs font-medium text-muted focus:text-ink focus:outline-none lg:text-sm"
                  >
                    <option value="">{phone ? '₹4k–₹8k/mo' : '₹4,000 – ₹8,000 /mo'}</option>
                    {BUDGETS.map((amount) => (
                      <option key={amount} value={amount}>
                        {`Up to ₹${amount.toLocaleString('en-IN')}${phone ? '' : ' / mo'}`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Column 4: Search CTA */}
              <div className="col-span-2 sm:pl-2 sm:max-lg:col-span-1">
                <Button
                  type="submit"
                  className="h-11 w-full justify-center max-sm:min-h-0 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#7C5CFC] to-[#6D4AFF] px-4 text-sm font-semibold text-white shadow-lg shadow-[#6D4AFF]/30 transition-all hover:from-[#6D4AFF] hover:to-[#5B38F5] sm:h-[54px] sm:rounded-full"
                >
                  <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Search Stays</span>
                </Button>
              </div>
            </div>
          </form>

          {/* Campus Quick-Jump Chips */}
          <div className="mt-4 sm:mt-3 sm:flex sm:flex-wrap sm:items-center sm:gap-2">
            <span className="mb-2 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/80 sm:mb-0 sm:inline-flex">
              <MapPin className="h-3 w-3 text-[#C4B5FD]" aria-hidden="true" />
              QUICK JUMP TO CAMPUS{phone ? '' : ':'}
            </span>
            {/* One swipeable row on phones; `contents` puts the chips back inline from sm up */}
            <div className="-mx-4 flex flex-nowrap gap-2 overflow-x-auto px-4 pt-0.5 pb-1 [scrollbar-width:none] sm:contents [&::-webkit-scrollbar]:hidden">
              {CAMPUS_QUICK_JUMPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => handleQuickJump(chip)}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-white/25 bg-white/10 px-3 py-1.5 sm:py-1 text-xs font-medium text-white/95 backdrop-blur-sm transition-colors hover:border-white/50 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
                >
                  <MapPin className="h-3 w-3 text-[#C4B5FD]" aria-hidden="true" />
                  <span>{chip.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Minimal Scroll-to-explore indicator above the bottom black strip */}
      <div className="relative z-10 flex justify-center pb-2">
        <button
          type="button"
          onClick={handleScrollExplore}
          className="group flex flex-col items-center gap-1 rounded-xl px-3 py-1 text-white/90 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C4B5FD]"
        >
          <span
            aria-hidden="true"
            className="flex h-6 w-[16px] justify-center rounded-full border-[1.75px] border-white/80 pt-1"
          >
            <span className="animate-scroll-dot h-1.5 w-1 rounded-full bg-white" />
          </span>
          <span className="text-[11px] font-medium tracking-wide text-white/85 group-hover:text-white">
            Scroll to explore stays
          </span>
        </button>
      </div>

      {bottomSlot ? <div className="relative z-20 shrink-0">{bottomSlot}</div> : null}
    </section>
  );
}
