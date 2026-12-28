// The hues of the Admin console, in one place: rows, cards, pills and avatars all read from here.
// Whole class names only: Tailwind does not see names that are put together at run time.
export type Hue = 'violet' | 'blue' | 'sky' | 'amber' | 'emerald' | 'rose' | 'slate';
export interface HueStyle {
  /** The left edge of a row. */
  rail: string;
  dot: string;
  /** Small surfaces with text: pills, badges, avatars. */
  soft: string;
  /** A whole row. */
  row: string;
  /** The top edge of a card. */
  bar: string;
  /** A solid square behind a white icon. */
  tile: string;
  /** A whole card. */
  wash: string;
}

export const HUES: Record<Hue, HueStyle> = {
  violet: {
    rail: 'before:bg-violet-500',
    dot: 'bg-violet-500',
    soft: 'border-violet-200 bg-violet-100 text-violet-800',
    row: 'bg-linear-to-r from-violet-50 to-violet-50/30 hover:to-violet-50',
    bar: 'from-violet-500 to-indigo-500',
    tile: 'from-violet-500 to-indigo-600 shadow-violet-500/25',
    wash: 'border-violet-100 from-violet-50/80 to-white',
  },
  blue: {
    rail: 'before:bg-blue-500',
    dot: 'bg-blue-500',
    soft: 'border-blue-200 bg-blue-100 text-blue-800',
    row: 'bg-linear-to-r from-blue-50 to-blue-50/30 hover:to-blue-50',
    bar: 'from-blue-500 to-sky-500',
    tile: 'from-blue-500 to-sky-600 shadow-blue-500/25',
    wash: 'border-blue-100 from-blue-50/80 to-white',
  },
  sky: {
    rail: 'before:bg-sky-500',
    dot: 'bg-sky-400',
    soft: 'border-sky-200 bg-sky-100 text-sky-800',
    row: 'bg-linear-to-r from-sky-50 to-sky-50/30 hover:to-sky-50',
    bar: 'from-sky-400 to-cyan-500',
    tile: 'from-sky-500 to-cyan-600 shadow-sky-500/25',
    wash: 'border-sky-100 from-sky-50/80 to-white',
  },
  amber: {
    rail: 'before:bg-amber-500',
    dot: 'bg-amber-500',
    soft: 'border-amber-200 bg-amber-100 text-amber-800',
    row: 'bg-linear-to-r from-amber-50 to-amber-50/30 hover:to-amber-50',
    bar: 'from-amber-500 to-orange-500',
    tile: 'from-amber-500 to-orange-600 shadow-amber-500/25',
    wash: 'border-amber-100 from-amber-50/80 to-white',
  },
  emerald: {
    rail: 'before:bg-emerald-500',
    dot: 'bg-emerald-500',
    soft: 'border-emerald-200 bg-emerald-100 text-emerald-800',
    row: 'bg-linear-to-r from-emerald-50 to-emerald-50/30 hover:to-emerald-50',
    bar: 'from-emerald-500 to-teal-500',
    tile: 'from-emerald-500 to-teal-600 shadow-emerald-500/25',
    wash: 'border-emerald-100 from-emerald-50/80 to-white',
  },
  rose: {
    rail: 'before:bg-rose-500',
    dot: 'bg-rose-500',
    soft: 'border-rose-200 bg-rose-100 text-rose-800',
    row: 'bg-linear-to-r from-rose-50 to-rose-50/30 hover:to-rose-50',
    bar: 'from-rose-500 to-pink-500',
    tile: 'from-rose-500 to-pink-600 shadow-rose-500/25',
    wash: 'border-rose-100 from-rose-50/80 to-white',
  },
  slate: {
    rail: 'before:bg-slate-500',
    dot: 'bg-slate-500',
    soft: 'border-slate-200 bg-slate-100 text-slate-800',
    row: 'bg-linear-to-r from-slate-50 to-slate-50/30 hover:to-slate-50',
    bar: 'from-slate-400 to-slate-600',
    tile: 'from-slate-400 to-slate-600 shadow-slate-500/25',
    wash: 'border-slate-100 from-slate-50/80 to-white',
  },
};

const ROLES = new Map<string, Hue>([
  ['admin', 'violet'],
  ['owner', 'blue'],
  ['tenant', 'emerald'],
]);
/** The tint of a role. The system, and a role that is not known here, are slate. */
export const roleTint = (role: string) => HUES[ROLES.get(role) ?? 'slate'].soft;
