import { Building2, CircleCheck, CircleSlash, Flag, House, Map, MapPinned } from 'lucide-react';
import type { LocationType } from '../../lib/master-data-api';
import type { StateStyle } from './host-styles';

export const MASTER_TABS = ['locations', 'institutions', 'amenities', 'categories'] as const;
export type MasterTab = (typeof MASTER_TABS)[number];
export const TAB_LABELS: { key: MasterTab; label: string }[] = [
  { key: 'locations', label: 'Locations' },
  { key: 'institutions', label: 'Institutions' },
  { key: 'amenities', label: 'Amenities' },
  { key: 'categories', label: 'Property Categories' },
];
/** One entry, and several, in a sentence. */
export const WORDS: Record<MasterTab, { one: string; many: string; search: string }> = {
  locations: { one: 'location', many: 'locations', search: 'name, parent or alias' },
  institutions: { one: 'institution', many: 'institutions', search: 'name, location or alias' },
  amenities: { one: 'amenity', many: 'amenities', search: 'name or icon' },
  categories: { one: 'category', many: 'categories', search: 'name' },
};

/** What the four kinds of entries have in common, and what only some of them have. */
export interface MasterItem {
  id: string;
  name: string;
  is_active: boolean;
  created_at: string;
  type?: LocationType;
  parent_id?: string | null;
  display_order?: number;
  location_id?: string;
  aliases?: string[];
  latitude?: number | null;
  longitude?: number | null;
  icon?: string | null;
}

/** From the top of the hierarchy down. The API wants a parent from a higher level. */
export const LEVELS: LocationType[] = ['country', 'state', 'district', 'city', 'neighbourhood'];
export const levelOf = (type: LocationType) => LEVELS.indexOf(type);
export const LEVEL: Record<LocationType, StateStyle> = {
  country: { label: 'Country', hue: 'slate', icon: Flag },
  state: { label: 'State', hue: 'violet', icon: Map },
  district: { label: 'District', hue: 'blue', icon: MapPinned },
  city: { label: 'City', hue: 'sky', icon: Building2 },
  neighbourhood: { label: 'Neighbourhood', hue: 'emerald', icon: House },
};
export const ACTIVE: StateStyle = { label: 'Active', hue: 'emerald', icon: CircleCheck };
export const INACTIVE: StateStyle = { label: 'Inactive', hue: 'slate', icon: CircleSlash };

/** What the API does once an entry is no longer active. Nothing is removed from any listing. */
export const DEACTIVATION: Record<MasterTab, string> = {
  locations:
    'Students can no longer search by it, and owners cannot choose it or submit a listing in it. Listings that are already public stay public.',
  institutions: 'Students can no longer search near it. No listing changes.',
  amenities:
    'It disappears from the search filters, from the listing form, and from the listings that have it.',
  categories:
    'Owners cannot choose it or submit a listing with it. Listings that are already public stay public.',
};

export type MasterSort = 'order' | 'name' | 'oldest' | 'newest';
const SORTS: { value: MasterSort; label: string }[] = [
  { value: 'order', label: 'Display order' },
  { value: 'name', label: 'Name (A–Z)' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'newest', label: 'Newest first' },
];
/** Only locations have a display order. The first one is the default. */
export const sortsOf = (tab: MasterTab) =>
  tab === 'locations' ? SORTS : SORTS.filter(({ value }) => value !== 'order');

const byName = (a: MasterItem, b: MasterItem) =>
  a.name.localeCompare(b.name, 'en-IN', { sensitivity: 'base' });
const COMPARE: Record<MasterSort, (a: MasterItem, b: MasterItem) => number> = {
  order: (a, b) => (a.display_order ?? 0) - (b.display_order ?? 0) || byName(a, b),
  name: byName,
  oldest: (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || byName(a, b),
  newest: (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || byName(a, b),
};
export const sorted = (items: MasterItem[], sort: MasterSort) => [...items].sort(COMPARE[sort]);

export interface TreeRow {
  item: MasterItem;
  depth: number;
}
/** Every parent directly before its children, and the children of one parent in the given order. */
export function treeOrder(items: MasterItem[], sort: MasterSort): TreeRow[] {
  const known = new Set(items.map((item) => item.id));
  const children = new globalThis.Map<string | null, MasterItem[]>();
  for (const item of sorted(items, sort)) {
    // An entry whose parent is not in the list still has to be shown.
    const parent = item.parent_id && known.has(item.parent_id) ? item.parent_id : null;
    children.set(parent, [...(children.get(parent) ?? []), item]);
  }
  const rows: TreeRow[] = [];
  const add = (parent: string | null, depth: number) => {
    for (const item of children.get(parent) ?? []) {
      rows.push({ item, depth });
      add(item.id, depth + 1);
    }
  };
  add(null, 0);
  return rows;
}

/** From the country down to the entry with this id. */
export function pathTo(id: string | null | undefined, byId: ReadonlyMap<string, MasterItem>) {
  const path: MasterItem[] = [];
  for (let item = id ? byId.get(id) : undefined; item && !path.includes(item);)
    item = (path.unshift(item), item.parent_id) ? byId.get(item.parent_id!) : undefined;
  return path;
}

/** Everything as the form holds it: text, until it is saved. */
export interface MasterForm {
  name: string;
  type: LocationType;
  parent_id: string;
  location_id: string;
  display_order: string;
  aliases: string[];
  latitude: string;
  longitude: string;
  icon: string;
  is_active: boolean;
}
export const EMPTY_FORM: MasterForm = {
  name: '',
  type: 'neighbourhood',
  parent_id: '',
  location_id: '',
  display_order: '0',
  aliases: [],
  latitude: '',
  longitude: '',
  icon: '',
  is_active: true,
};
export const formOf = (item: MasterItem): MasterForm => ({
  name: item.name,
  type: item.type ?? 'neighbourhood',
  parent_id: item.parent_id ?? '',
  location_id: item.location_id ?? '',
  display_order: String(item.display_order ?? 0),
  aliases: item.aliases ?? [],
  latitude: item.latitude == null ? '' : String(item.latitude),
  longitude: item.longitude == null ? '' : String(item.longitude),
  icon: item.icon ?? '',
  is_active: item.is_active,
});
export const isChanged = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

export interface FieldProblem {
  field: keyof MasterForm;
  text: string;
}
const NAME_MAX: Record<MasterTab, number> = {
  locations: 160,
  institutions: 200,
  amenities: 120,
  categories: 120,
};

/** The first thing in the form that the API would refuse. */
export function problemIn(tab: MasterTab, form: MasterForm): FieldProblem | null {
  const name = form.name.trim();
  if (!name) return { field: 'name', text: 'Name is required.' };
  if (name.length > NAME_MAX[tab])
    return { field: 'name', text: `Use at most ${NAME_MAX[tab]} characters.` };
  if (tab === 'amenities' && form.icon.trim().length > 80)
    return { field: 'icon', text: 'Use at most 80 characters.' };
  if (tab === 'amenities' || tab === 'categories') return null;
  if (tab === 'institutions' && !form.location_id)
    return { field: 'location_id', text: 'Choose a location.' };
  const order = Number(form.display_order);
  if (
    tab === 'locations' &&
    (!form.display_order.trim() || !Number.isInteger(order) || order < 0 || order > 10_000)
  )
    return { field: 'display_order', text: 'Use a whole number between 0 and 10000.' };
  if (form.aliases.length > 50) return { field: 'aliases', text: 'Use at most 50 aliases.' };
  if (form.aliases.some((alias) => alias.length > 120))
    return { field: 'aliases', text: 'Use at most 120 characters for an alias.' };
  for (const [field, label, limit] of [
    ['latitude', 'Latitude', 90],
    ['longitude', 'Longitude', 180],
  ] as const) {
    const value = Number(form[field]);
    if (!Number.isFinite(value) || Math.abs(value) > limit)
      return { field, text: `${label} must be between -${limit} and ${limit}.` };
  }
  if (!form.latitude.trim() !== !form.longitude.trim())
    return {
      field: form.latitude.trim() ? 'longitude' : 'latitude',
      text: 'Provide both latitude and longitude, or leave both blank.',
    };
  return null;
}

const coordinate = (value: string) => (value.trim() ? Number(value) : null);
const places = (form: MasterForm) => ({
  latitude: coordinate(form.latitude),
  longitude: coordinate(form.longitude),
  aliases: form.aliases,
});
/** The bodies that the API takes, from a form without problems. */
export const PAYLOADS = {
  locations: (form: MasterForm) => ({
    name: form.name.trim(),
    type: form.type,
    parent_id: form.parent_id || null,
    ...places(form),
    display_order: Number(form.display_order),
    is_active: form.is_active,
  }),
  institutions: (form: MasterForm) => ({
    name: form.name.trim(),
    location_id: form.location_id,
    ...places(form),
    is_active: form.is_active,
  }),
  amenities: (form: MasterForm) => ({
    name: form.name.trim(),
    icon: form.icon.trim() || null,
    is_active: form.is_active,
  }),
  categories: (form: MasterForm) => ({ name: form.name.trim(), is_active: form.is_active }),
};
/** Only what differs, so an edit does not undo what another Admin changed meanwhile. */
export function changesOnly<T extends object>(payload: T, item: MasterItem): Partial<T> {
  return Object.fromEntries(
    Object.entries(payload).filter(([key, value]) =>
      isChanged(value, item[key as keyof MasterItem] ?? null),
    ),
  ) as Partial<T>;
}

export const NEW = 'new';
export const ADD_BUTTON = 'master-add';
export const masterRowId = ({ id }: { id: string }) => (id === NEW ? ADD_BUTTON : `master-${id}`);
