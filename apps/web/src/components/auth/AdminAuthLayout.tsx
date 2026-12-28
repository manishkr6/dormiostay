import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, ClipboardList, KeyRound, Lock, Shield, type LucideIcon } from 'lucide-react';
import { cn } from '../../lib/utils';
import { BrandWordmark } from '../brand/BrandWordmark';
import { PageHead } from '../seo/PageHead';

const POINTS: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: Shield,
    title: 'Two-step verification',
    text: 'TOTP authenticator or recovery code required',
  },
  {
    icon: ClipboardList,
    title: 'Full audit visibility',
    text: 'Every admin action logged with actor context',
  },
  {
    icon: KeyRound,
    title: 'Role-scoped access',
    text: 'Protected web-only sessions with instant revoke',
  },
];

function Mountains() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 640 220"
      preserveAspectRatio="xMidYMax slice"
      className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-[24%]! w-full! lg:block"
    >
      <path
        fill="#1b1c47"
        d="M0 150 70 112l42 22 78-64 46 34 84-92 70 78 46-28 82 70 44-24 78 52v100H0Z"
      />
      <path fill="#16173c" d="M0 184l96-50 58 30 92-66 74 54 66-34 88 58 70-32 96 46v30H0Z" />
      <path fill="#0c0d26" d="M0 204l120-28 104 20 116-30 110 28 98-18 92 24v20H0Z" />
    </svg>
  );
}

function BrandPanel({ secondStep }: { secondStep: boolean }) {
  return (
    <section
      aria-label="DormioStay Admin console"
      className="relative isolate flex shrink-0 flex-col overflow-hidden bg-console-night px-5 py-4 text-white sm:px-8 lg:sticky lg:top-0 lg:h-dvh lg:w-[44%] lg:px-10 lg:py-8 xl:px-12"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10"
        style={{
          backgroundImage:
            'radial-gradient(520px 380px at 22% 8%, rgba(109, 61, 245, 0.42), transparent 70%), radial-gradient(460px 420px at 92% 62%, rgba(109, 61, 245, 0.2), transparent 70%), radial-gradient(rgba(196, 181, 253, 0.13) 1px, transparent 1.2px)',
          backgroundSize: 'auto, auto, 22px 22px',
        }}
      />
      <Mountains />
      <div className="flex items-center gap-3">
        <img
          src="/assets/dormiostay-logo.png"
          alt=""
          width={48}
          height={48}
          className="h-10 w-10 rounded-full lg:h-12 lg:w-12"
        />
        <div className="flex flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1 lg:flex-col lg:items-start lg:justify-start">
          <BrandWordmark variant="dark" showPeriod />
          <span className="rounded-full border border-white/20 bg-white/8 px-2.5 text-[10px] leading-5 font-semibold tracking-[0.08em] text-white uppercase">
            Admin console
          </span>
        </div>
      </div>

      <div className="relative hidden flex-1 flex-col justify-center py-6 lg:flex">
        <h2 className="max-w-[500px] text-balance font-heading text-[32px]! leading-[1.2]! font-bold text-white xl:text-[40px]!">
          Protected access for DormioStay operations.
        </h2>
        <p className="m-0 mt-4 max-w-[42ch]! text-[15px] leading-6 text-[#c9c8e2]">
          Manage verified Sikkim student stays, host approvals, and live email delivery.
        </p>
        <ul className="m-0 mt-7 max-w-[440px] list-none space-y-3 p-0">
          {POINTS.map(({ icon: Icon, title, text }, i) => (
            <li
              key={title}
              className={cn(
                'flex items-center gap-3.5 rounded-2xl border border-white/12 bg-[#1a1b42]/70 p-3.5 backdrop-blur-sm transition-[border-color,box-shadow] duration-300',
                secondStep &&
                  i === 0 &&
                  'border-[#8b63ff] shadow-[0_0_0_1px_#8b63ff,0_0_28px_rgba(109,61,245,0.5)]',
              )}
            >
              <span
                aria-hidden="true"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/12 bg-white/8 text-[#d9d0ff]"
              >
                <Icon className="h-5 w-5" />
              </span>
              <span>
                <span className="block text-sm leading-5 font-semibold text-white">{title}</span>
                <span className="block text-[13px] leading-5 text-[#c9c8e2]">{text}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <p className="relative m-0 hidden max-w-none! items-center gap-2 border-t border-white/12 pt-4 text-[13px] leading-5 text-[#c9c8e2] lg:flex">
        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-console-ok" />
        Web-only admin portal · Asia/Kolkata (IST)
      </p>
    </section>
  );
}

export interface AdminAuthLayoutProps {
  /** Lights up the two-step card while the second step is on screen. */
  secondStep?: boolean;
  children: ReactNode;
}

export function AdminAuthLayout({ secondStep = false, children }: AdminAuthLayoutProps) {
  // Only what this page can know: whether it was itself loaded over TLS.
  const encrypted = window.location.protocol === 'https:';
  return (
    <div className="flex min-h-dvh flex-col bg-surface lg:flex-row">
      <PageHead
        title="Admin sign in"
        description="DormioStay Web-only administrator sign-in"
        noIndex
      />
      <BrandPanel secondStep={secondStep} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-console-line px-5 py-3 sm:px-8">
          <Link
            to="/"
            className="-ml-2 inline-flex min-h-9 items-center gap-2 rounded-lg px-2 text-[13px] font-medium text-console-muted no-underline transition-colors hover:text-console-accent-strong pointer-coarse:min-h-11"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to DormioStay
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-console-line bg-console-canvas px-3 text-xs leading-6 font-medium text-console-muted">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            {encrypted ? 'TLS Encrypted' : 'Protected session'}
          </span>
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          className="flex flex-1 items-center justify-center bg-console-canvas px-4 py-6 outline-none sm:px-8 sm:py-8"
        >
          <div className="w-full max-w-[500px] rounded-[20px] border border-console-line bg-surface p-5 shadow-[0_1px_2px_rgba(24,23,58,0.04),0_16px_40px_-12px_rgba(24,23,58,0.12)] sm:p-8">
            {children}
          </div>
        </main>
        <footer className="border-t border-console-line px-5 py-3 text-center text-xs leading-5 text-console-muted">
          DormioStay Security Operations · Authenticator app or recovery code required
        </footer>
      </div>
    </div>
  );
}
