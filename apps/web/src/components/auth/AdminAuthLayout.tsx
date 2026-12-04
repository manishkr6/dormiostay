import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Lock } from 'lucide-react';
import { PageHead } from '../seo/PageHead';

export interface AdminAuthLayoutProps {
  pageTitle?: string;
  children: ReactNode;
}

export function AdminAuthLayout({
  pageTitle = 'Administrator MFA',
  children,
}: AdminAuthLayoutProps) {
  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      <PageHead title={pageTitle} description="DormioStay Web-only Administrator MFA portal" />
      <div className="h-1.5 w-full bg-primary-900" aria-hidden="true" />

      <header className="mx-auto flex w-full max-w-[1040px] items-center justify-between px-5 pt-5 pb-2 sm:px-8">
        <Link
          to="/"
          className="inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold text-muted transition-colors hover:bg-surface-muted hover:text-primary-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 motion-reduce:transition-none"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to DormioStay</span>
        </Link>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-primary-900/15 bg-primary-100/70 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-primary-900">
          <Lock className="h-3 w-3" aria-hidden="true" />
          <span>Web-Only Admin Portal</span>
        </span>
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-1 items-center justify-center px-5 py-8 sm:px-8 outline-none"
      >
        <div className="w-full max-w-[460px] rounded-2xl border border-border bg-surface p-6 sm:p-8 shadow-card">
          {children}
        </div>
      </main>

      <footer className="px-5 pb-6 text-center text-xs text-muted">
        DormioStay Security Operations • Authenticator app or recovery code required
      </footer>
    </div>
  );
}
