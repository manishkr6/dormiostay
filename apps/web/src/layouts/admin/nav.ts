import {
  FileClock,
  Flag,
  House,
  Image as ImageIcon,
  LayoutDashboard,
  Mail,
  MapPin,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { AdminOverview } from '../../lib/admin-overview-api';
import type { ConsoleTone } from '../../lib/admin-console';

export interface AdminLink {
  to: string;
  label: string;
  icon: LucideIcon;
  iconColor: string;
  /** The colours of the badge. */
  badge?: string;
  /** The queue behind the badge. Locations have no count in the API, so they have no badge. */
  count?: keyof AdminOverview['counts'];
}
export const ADMIN_GROUPS: { title: string; links: AdminLink[] }[] = [
  {
    title: 'Overview',
    links: [
      { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, iconColor: 'text-violet-600' },
    ],
  },
  {
    title: 'Moderation',
    links: [
      {
        to: '/admin/hosts',
        label: 'Hosts',
        icon: Users,
        iconColor: 'text-blue-600',
        count: 'pending_hosts',
        badge: 'bg-blue-100 text-blue-900',
      },
      {
        to: '/admin/properties',
        label: 'Listings',
        icon: House,
        iconColor: 'text-amber-600',
        count: 'pending_listings',
        badge: 'bg-amber-100 text-amber-900',
      },
      {
        to: '/admin/reports',
        label: 'Reports',
        icon: Flag,
        iconColor: 'text-rose-600',
        count: 'open_reports',
        badge: 'bg-rose-100 text-rose-900',
      },
      { to: '/admin/locations', label: 'Locations', icon: MapPin, iconColor: 'text-emerald-600' },
    ],
  },
  {
    title: 'Appearance',
    links: [
      { to: '/admin/home-hero', label: 'Home Hero', icon: ImageIcon, iconColor: 'text-violet-600' },
    ],
  },
  {
    title: 'System',
    links: [
      { to: '/admin/email-status', label: 'Email status', icon: Mail, iconColor: 'text-teal-600' },
      { to: '/admin/audit', label: 'Audit log', icon: FileClock, iconColor: 'text-violet-600' },
    ],
  },
];
export const ADMIN_LINKS = ADMIN_GROUPS.flatMap((group) => group.links);
/** The page of a path, also for a path below it. */
export const adminPage = (pathname: string) =>
  ADMIN_LINKS.find((link) => link.to === pathname) ??
  ADMIN_LINKS.find((link) => link.to !== '/admin' && pathname.startsWith(`${link.to}/`));

export const TONE_DOTS: Record<ConsoleTone, string> = {
  ok: 'bg-console-ok',
  info: 'bg-info',
  warn: 'bg-console-warn',
  error: 'bg-error',
  off: 'bg-muted',
};
export const TONE_PILLS: Record<ConsoleTone, string> = {
  ok: 'bg-[#e6f7f1] text-[#065f46]',
  info: 'bg-info-bg text-(--color-info-text)',
  warn: 'bg-warning-bg text-warning-text',
  error: 'bg-error-bg text-(--color-error-text)',
  off: 'bg-[#eeedf5] text-console-muted',
};
