import { usePublicMasterData } from './master-data-api';
import { buildSearchPath } from './search-params';

/** Town shortcuts offered to visitors. */
export const POPULAR_AREAS = [
  { name: 'Tadong', label: 'Tadong' },
  { name: 'Majitar', label: 'Majitar (SMIT)' },
  { name: 'Gangtok', label: 'Gangtok' },
  { name: 'Deorali', label: 'Deorali' },
  { name: 'Sichey', label: 'Sichey' },
  { name: 'Ranipool', label: 'Ranipool' },
] as const;

/** The footer has room for two more towns. */
export const FOOTER_AREAS = [
  ...POPULAR_AREAS,
  { name: 'Rangpo', label: 'Rangpo' },
  { name: 'MG Marg', label: 'MG Marg' },
] as const;

/** Search link for a town: by its catalog ID once that is known, and by name until then. */
export function useLocalityHref() {
  const { locations } = usePublicMasterData(['locations']);
  const known = locations.isError ? [] : (locations.data ?? []);
  return (name: string) => {
    const needle = name.toLowerCase();
    const match = known.find(
      (loc) =>
        loc.name.toLowerCase() === needle ||
        loc.aliases.some((alias) => alias.toLowerCase() === needle),
    );
    return buildSearchPath(match ? { location_id: match.id } : { location_query: name });
  };
}
