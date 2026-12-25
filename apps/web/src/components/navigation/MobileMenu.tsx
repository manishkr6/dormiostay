import { useId, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Link, useLocation } from 'react-router';
import {
  Bell,
  CalendarClock,
  ChevronRight,
  Heart,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  Plus,
  Shield,
  User,
  X,
  type LucideIcon,
} from 'lucide-react';
import { LEGAL_DOCUMENTS, SUPPORT_EMAIL } from '../../../../legal-content';
import type { UserResponse, UserRole } from '../../lib/auth-api';
import { useOptionalNotifications } from '../../lib/notifications-context';
import { POPULAR_AREAS, useLocalityHref } from '../../lib/use-locality-href';
import { cn } from '../../lib/utils';
import { BrandWordmark } from '../brand/BrandWordmark';

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2';
const ROUND_BUTTON = cn(
  'inline-flex shrink-0 items-center justify-center rounded-full border border-[#E7E5F0] bg-[#F4F3F8] transition hover:bg-[#EAE7F5] active:scale-95',
  FOCUS_RING,
);
const PRIMARY_ACTION = cn(
  'flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#6D4AFF] text-[15px] font-semibold text-white shadow-[0_6px_20px_rgba(91,74,246,0.28)] transition hover:bg-[#5B38F5] active:scale-[0.99]',
  FOCUS_RING,
);
const SECONDARY_ACTION = cn(
  'flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#DCD9EA] bg-white text-sm font-semibold text-[#1E1B4B] transition hover:bg-[#F7F6FA] active:scale-[0.99]',
  FOCUS_RING,
);
const FOOTER_LINK = cn('rounded-sm py-1 hover:text-[#1E1B4B] hover:underline', FOCUS_RING);

const ROLE_LABELS: Record<UserRole, string> = {
  tenant: 'Student',
  owner: 'Property owner',
  admin: 'Admin',
};

export interface MobileMenuLink {
  to: string;
  label: string;
  hint: string;
  icon: LucideIcon;
}

export interface MobileMenuProps {
  links: readonly MobileMenuLink[];
  /** The signed-in user, or `null` for guests. */
  user: UserResponse | null;
  fullName: string | null;
  accountPath: string;
  accountLabel: string;
  listPropertyPath: string;
  onSignOut: () => void;
}

/** Hamburger button and slide-in menu of the public header, shown below `lg`. */
export function MobileMenu(props: MobileMenuProps) {
  const [open, setOpen] = useState(false);
  const leaving = useRef(false);
  const { pathname } = useLocation();

  // The next page takes focus itself, so only a link to the same page gives it back to the button.
  const follow = (to: string) => {
    leaving.current = to.split(/[?#]/)[0] !== pathname;
    setOpen(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          aria-label="Open navigation menu"
          className={cn(ROUND_BUTTON, 'h-10 w-10 text-[#1E1B4B]')}
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="menu-backdrop fixed inset-0 z-[60] bg-[#0F172A]/40 backdrop-blur-[3px]" />
        <Dialog.Content
          aria-label="DormioStay menu"
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            if (leaving.current) event.preventDefault();
            leaving.current = false;
          }}
          className="menu-panel fixed right-0 top-0 z-[61] flex h-[100dvh] w-[86vw] max-w-[360px] flex-col overflow-hidden rounded-l-[24px] bg-white text-[#1E1B4B] shadow-[-16px_0_48px_rgba(15,23,42,0.16)] focus:outline-none"
        >
          <MenuContent
            {...props}
            pathname={pathname}
            onFollow={follow}
            onSignOut={() => {
              setOpen(false);
              props.onSignOut();
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function MenuContent({
  links,
  user,
  fullName,
  accountPath,
  accountLabel,
  listPropertyPath,
  onSignOut,
  pathname,
  onFollow,
}: MobileMenuProps & { pathname: string; onFollow: (to: string) => void }) {
  const localityHref = useLocalityHref();
  const unread = useOptionalNotifications()?.unreadCount ?? 0;
  const row = (link: MobileMenuLink) => (
    <MenuRow key={link.to} {...link} active={pathname === link.to} onFollow={onFollow} />
  );
  const accountLinks = user ? accountLinksFor(user.role, unread) : [];

  return (
    <>
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#E7E5F0] px-5 pt-[max(0.875rem,env(safe-area-inset-top))] pb-3.5">
        <Dialog.Title className="sr-only">DormioStay menu</Dialog.Title>
        <div className="flex min-w-0 items-center gap-2.5 [--brand-wordmark-dormio-light:#1E1B4B]">
          <img
            src="/assets/dormiostay-logo.png"
            alt=""
            width={40}
            height={40}
            className="h-10 w-10 shrink-0 rounded-full object-cover ring-1 ring-[#E7E5F0]"
          />
          <span className="flex min-w-0 flex-col leading-none">
            <BrandWordmark variant="light" size="sm" showPeriod />
            <span className="mt-1.5 whitespace-nowrap text-[9px] font-medium uppercase tracking-[0.1em] text-[#64748B] max-[359px]:tracking-[0.04em]">
              PGS · HOSTELS · CO-LIVING
            </span>
          </span>
        </div>
        <Dialog.Close asChild>
          <button
            type="button"
            aria-label="Close menu"
            className={cn(ROUND_BUTTON, 'h-9 w-9 text-[#334155]')}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </Dialog.Close>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 py-4">
        {user && <UserCard user={user} fullName={fullName} />}

        <SectionLabel>EXPLORE</SectionLabel>
        {/* Grows on tall phones, so no gap is left above the buttons. */}
        <nav aria-label="Mobile navigation" className="mt-2 flex grow flex-col gap-1">
          {links.map(row)}
        </nav>

        {accountLinks.length > 0 && (
          <Divided>
            <SectionLabel>ACCOUNT</SectionLabel>
            <nav aria-label="Account" className="mt-2 flex flex-col gap-1">
              {accountLinks.map(row)}
            </nav>
          </Divided>
        )}

        {!user && (
          <Divided>
            <SectionLabel>POPULAR AREAS</SectionLabel>
            <ul className="mt-2.5 flex flex-wrap gap-2 px-2">
              {POPULAR_AREAS.map(({ name, label }) => {
                const to = localityHref(name);
                return (
                  <li key={name}>
                    <Link
                      to={to}
                      onClick={() => onFollow(to)}
                      className={cn(
                        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E7E5F0] bg-[#F7F6FA] px-3 py-1.5 text-[12.5px] font-medium text-[#334155] transition-colors hover:border-[#D4CCFA] hover:bg-[#EFEBFD]',
                        FOCUS_RING,
                      )}
                    >
                      <MapPin className="h-3.5 w-3.5 text-[#6D4AFF]" aria-hidden="true" />
                      {label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Divided>
        )}
      </div>

      <footer className="shrink-0 border-t border-[#E7E5F0] bg-[#FAF9FC] px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex flex-col gap-2.5">
          {user ? (
            <>
              <Link
                to={accountPath}
                onClick={() => onFollow(accountPath)}
                className={PRIMARY_ACTION}
              >
                {user.role === 'admin' ? (
                  <Shield className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <User className="h-4 w-4" aria-hidden="true" />
                )}
                {accountLabel}
              </Link>
              <button type="button" onClick={onSignOut} className={SECONDARY_ACTION}>
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign Out
              </button>
            </>
          ) : (
            <>
              <Link
                to={listPropertyPath}
                onClick={() => onFollow(listPropertyPath)}
                className={PRIMARY_ACTION}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                List Your Property
              </Link>
              <Link to="/login" onClick={() => onFollow('/login')} className={SECONDARY_ACTION}>
                <LogIn className="h-4 w-4" aria-hidden="true" />
                Sign In
              </Link>
            </>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 text-[11.5px] text-[#64748B]">
          <a href={`mailto:${SUPPORT_EMAIL}`} className={FOOTER_LINK}>
            {SUPPORT_EMAIL}
          </a>
          <span className="flex gap-3">
            {[
              { to: LEGAL_DOCUMENTS.terms.path, label: 'Terms' },
              { to: LEGAL_DOCUMENTS.privacy.path, label: 'Privacy' },
            ].map(({ to, label }) => (
              <Link key={to} to={to} onClick={() => onFollow(to)} className={FOOTER_LINK}>
                {label}
              </Link>
            ))}
          </span>
        </div>
      </footer>
    </>
  );
}

function accountLinksFor(role: UserRole, unread: number): MobileMenuLink[] {
  if (role === 'admin') return [];
  const notifications = {
    to: `/${role}/notifications`,
    label: 'Notifications',
    hint: unread > 0 ? `${unread} unread` : 'Updates on your account',
    icon: Bell,
  };
  if (role === 'owner') return [notifications];
  return [
    { to: '/tenant/saved', label: 'Saved Stays', hint: 'Places you want to compare', icon: Heart },
    { to: '/tenant/visits', label: 'Visits', hint: 'Your visit requests', icon: CalendarClock },
    notifications,
  ];
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="px-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#64748B]">
      {children}
    </p>
  );
}

function Divided({ children }: { children: ReactNode }) {
  return (
    <div className="mt-4">
      <div className="mx-2 mb-4 border-t border-[#E7E5F0]" />
      {children}
    </div>
  );
}

function MenuRow({
  to,
  label,
  hint,
  icon: Icon,
  active,
  onFollow,
}: MobileMenuLink & { active: boolean; onFollow: (to: string) => void }) {
  const id = useId();
  return (
    <Link
      to={to}
      onClick={() => onFollow(to)}
      aria-current={active ? 'page' : undefined}
      aria-labelledby={`${id}-label`}
      aria-describedby={`${id}-hint`}
      className={cn(
        'flex max-h-20 min-h-[58px] grow items-center gap-3.5 rounded-2xl border px-3 py-2.5 transition active:scale-[0.99] max-[389px]:gap-2.5 max-[389px]:px-2',
        active ? 'border-[#DDD6FE] bg-[#F3F0FF]' : 'border-transparent hover:bg-[#F7F6FA]',
        FOCUS_RING,
      )}
    >
      <span
        className={cn(
          'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
          active ? 'bg-[#6D4AFF] text-white' : 'bg-[#F4F3F8] text-[#475569]',
        )}
      >
        <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span
          id={`${id}-label`}
          className="block text-[15px] font-semibold leading-5 text-[#1E1B4B]"
        >
          {label}
        </span>
        <span
          id={`${id}-hint`}
          className="block text-balance text-xs leading-4 text-[#64748B] max-[389px]:text-[11.5px]"
        >
          {hint}
        </span>
      </span>
      <ChevronRight
        className={cn('h-4 w-4 shrink-0', active ? 'text-[#6D4AFF]' : 'text-[#94A3B8]')}
        aria-hidden="true"
      />
    </Link>
  );
}

function UserCard({ user, fullName }: { user: UserResponse; fullName: string | null }) {
  const name = fullName || user.email;
  return (
    <div className="mb-4 flex items-center gap-3 rounded-2xl border border-[#E7E5F0] bg-[#FAF9FC] p-3">
      <span
        aria-hidden="true"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#EDE9FE] text-base font-semibold text-[#5B38F5]"
      >
        {name.charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-[#1E1B4B]">{name}</p>
        {fullName && <p className="truncate text-xs text-[#64748B]">{user.email}</p>}
        <span className="mt-1 inline-block rounded-full bg-[#EDE9FE] px-2 py-0.5 text-[10.5px] font-semibold text-[#5B38F5]">
          {ROLE_LABELS[user.role]}
        </span>
      </div>
    </div>
  );
}
