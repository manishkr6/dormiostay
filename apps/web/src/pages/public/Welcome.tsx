import { useNavigate } from 'react-router';
import { Search, ArrowRight } from 'lucide-react';
import { PageHead } from '../../components/seo/PageHead';
import { LegalLinks } from '../../components/navigation/LegalLinks';
import { BrandWordmark } from '../../components/brand/BrandWordmark';

export function Welcome() {
  const navigate = useNavigate();

  const handleGetStarted = () => {
    navigate('/signup');
  };

  const handleExplore = () => {
    try {
      localStorage.setItem('dormiostay_welcome_seen', 'true');
    } catch {
      // Graceful fallback for sandboxed/restricted environments
    }
    navigate('/');
  };

  const handleSignIn = () => {
    navigate('/login');
  };

  return (
    <div className="relative min-h-screen bg-[#F5F3FF] text-[#1E1B4B] flex flex-col justify-between overflow-x-hidden selection:bg-[#DDD6FE]">
      <PageHead
        title="Welcome to DormioStay — Verified Student Housing in Sikkim"
        description="Find verified PGs, hostels, and student co-living near Sikkim universities with transparent pricing and campus proximity."
      />

      {/* Decorative ambient background gradients */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className="absolute -top-24 -left-24 w-96 h-96 rounded-full bg-[#EDE9FE] opacity-60 blur-3xl" />
        <div className="absolute top-1/2 -right-24 w-80 h-80 rounded-full bg-[#DDD6FE] opacity-40 blur-3xl" />
        <div className="absolute -bottom-24 left-1/3 w-96 h-96 rounded-full bg-[#E0E7FF] opacity-50 blur-3xl" />
      </div>

      <main className="relative z-10 flex-1 flex items-center justify-center p-3 sm:p-6 lg:p-12">
        <div className="w-full max-w-5xl mx-auto">
          {/* Main Card Container */}
          <div className="bg-white/70 backdrop-blur-md rounded-3xl p-4 sm:p-8 lg:p-12 shadow-[0_12px_40px_rgba(109,40,217,0.08)] border border-purple-100/80">
            {/* Top Brand Header (Visible centered across all screens) */}
            <div className="flex flex-col items-center mb-6 sm:mb-8">
              <div className="w-20 h-20 sm:w-24 sm:h-24 mb-3 drop-shadow-md transition-transform hover:scale-105 duration-300">
                <img
                  src="/assets/dormiostay-logo.png"
                  alt="DormioStay Logo"
                  className="w-full h-full object-contain"
                />
              </div>

              <BrandWordmark variant="light" size="lg" />

              <div className="flex items-center gap-3 w-64 mt-2">
                <div className="flex-1 h-px bg-purple-200" />
                <span className="text-xs sm:text-sm font-semibold tracking-wide text-indigo-700 uppercase">
                  PGs • Hostels • Co-living
                </span>
                <div className="flex-1 h-px bg-purple-200" />
              </div>
            </div>

            {/* Content: Split on Desktop (lg), Vertical Mobile-First Flow on Mobile */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-12 items-center">
              {/* Desktop Left Column / Mobile Top: Headline & Description */}
              <div className="lg:col-span-6 flex flex-col items-center lg:items-start text-center lg:text-left order-1">
                <div className="mb-2">
                  <h1 className="text-2xl sm:text-4xl lg:text-5xl font-extrabold text-[#1E1B4B] tracking-tight leading-tight">
                    <span className="block sm:inline">Find your </span>
                    <span className="inline-block relative">
                      perfect{' '}
                      <span className="text-[#EA580C] relative inline-block">
                        stay.
                        {/* Curved orange smile underline */}
                        <svg
                          className="absolute -bottom-2 left-0 w-full h-3"
                          viewBox="0 0 72 12"
                          fill="none"
                          xmlns="http://www.w3.org/2000/svg"
                          aria-hidden="true"
                        >
                          <path
                            d="M2 3C22 11 50 11 70 3"
                            stroke="#EA580C"
                            strokeWidth="3.2"
                            strokeLinecap="round"
                          />
                        </svg>
                        {/* Three radiant orange sparks */}
                        <svg
                          className="absolute -top-3 -right-5 sm:-right-6 w-5 sm:w-6 h-5 sm:h-6"
                          viewBox="0 0 24 24"
                          fill="none"
                          xmlns="http://www.w3.org/2000/svg"
                          aria-hidden="true"
                        >
                          <line
                            x1="6"
                            y1="18"
                            x2="10"
                            y2="6"
                            stroke="#F97316"
                            strokeWidth="2.8"
                            strokeLinecap="round"
                          />
                          <line
                            x1="12"
                            y1="17"
                            x2="16"
                            y2="5"
                            stroke="#F97316"
                            strokeWidth="2.8"
                            strokeLinecap="round"
                          />
                          <line
                            x1="18"
                            y1="16"
                            x2="22"
                            y2="4"
                            stroke="#F97316"
                            strokeWidth="2.8"
                            strokeLinecap="round"
                          />
                        </svg>
                      </span>
                    </span>
                  </h1>
                </div>

                <p className="text-slate-600 text-sm sm:text-base lg:text-lg leading-relaxed max-w-md mb-2 lg:mb-8">
                  Discover verified PGs, hostels and student stays near your campus.
                </p>

                {/* Desktop-only Actions in Left Column */}
                <div className="hidden lg:flex w-full max-w-sm flex-col gap-3.5">
                  <button
                    type="button"
                    onClick={handleGetStarted}
                    className="w-full h-13 py-3.5 px-6 rounded-full bg-[#6D28D9] hover:bg-[#5B21B6] active:scale-[0.985] text-white font-bold text-base shadow-[0_6px_20px_rgba(109,40,217,0.35)] transition-all flex items-center justify-center gap-2 group cursor-pointer"
                  >
                    <span>Get Started</span>
                    <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                  </button>

                  <button
                    type="button"
                    onClick={handleExplore}
                    className="w-full h-13 py-3.5 px-6 rounded-full bg-white hover:bg-purple-50 active:scale-[0.985] text-[#6D28D9] font-bold text-base border-2 border-[#7C3AED] shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Search className="w-4 h-4 text-[#6D28D9]" />
                    <span>Explore Stays</span>
                  </button>

                  <div className="pt-2 text-center">
                    <button
                      type="button"
                      onClick={handleSignIn}
                      className="text-sm text-slate-600 hover:text-slate-900 transition-colors inline-block cursor-pointer"
                    >
                      Already have an account?{' '}
                      <span className="font-bold text-[#1E1B4B] underline decoration-[#EA580C] decoration-2 underline-offset-4">
                        Sign In
                      </span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Scenic Hero Card: order-2 on mobile, right column on desktop */}
              <div className="lg:col-span-6 flex justify-center order-2">
                <div className="relative w-full max-w-md lg:max-w-none rounded-3xl overflow-hidden shadow-xl border border-purple-100 bg-[#EDE9FE] transition-all duration-300 hover:shadow-2xl">
                  <img
                    src="/assets/welcome-hero.png"
                    alt="Scenic Sikkim Himalayan student accommodation terrace in Gangtok"
                    className="w-full h-auto object-cover aspect-[884/628]"
                  />
                </div>
              </div>

              {/* Mobile-only Actions: order-3 below the scenic artwork */}
              <div className="flex lg:hidden flex-col items-center w-full max-w-sm mx-auto gap-3.5 order-3 mt-2">
                <button
                  type="button"
                  onClick={handleGetStarted}
                  className="w-full h-12 py-3 px-6 rounded-full bg-[#6D28D9] hover:bg-[#5B21B6] active:scale-[0.985] text-white font-bold text-base shadow-[0_6px_20px_rgba(109,40,217,0.35)] transition-all flex items-center justify-center gap-2 group cursor-pointer"
                >
                  <span>Get Started</span>
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                </button>

                <button
                  type="button"
                  onClick={handleExplore}
                  className="w-full h-12 py-3 px-6 rounded-full bg-white hover:bg-purple-50 active:scale-[0.985] text-[#6D28D9] font-bold text-base border-2 border-[#7C3AED] shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Search className="w-4 h-4 text-[#6D28D9]" />
                  <span>Explore Stays</span>
                </button>

                <div className="pt-1 text-center">
                  <button
                    type="button"
                    onClick={handleSignIn}
                    className="text-sm text-slate-600 hover:text-slate-900 transition-colors inline-block cursor-pointer"
                  >
                    Already have an account?{' '}
                    <span className="font-bold text-[#1E1B4B] underline decoration-[#EA580C] decoration-2 underline-offset-4">
                      Sign In
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Subtle footer */}
      <footer className="relative z-10 py-4 text-center text-xs text-purple-900/60 font-medium">
        <LegalLinks
          className="mb-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4"
          linkClassName="inline-flex min-h-11 items-center text-[#312E81] underline-offset-4 hover:underline"
        />
        © 2026 DormioStay • Verified Sikkim Student Housing
      </footer>
    </div>
  );
}
