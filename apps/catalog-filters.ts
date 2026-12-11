// Both discovery clients use public catalog UUIDs. Display text may change independently.
export interface CatalogFilters {
  locationId: string | null;
  categoryId: string | null;
}

interface LocationLabel {
  id: string;
  name: string;
  type: string;
  parent_id: string | null;
}

export function locationLabels(rows: readonly LocationLabel[]): Map<string, string> {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.name, (counts.get(row.name) ?? 0) + 1);
  return new Map(
    rows.map((row) => {
      const parts = [row.name];
      if ((counts.get(row.name) ?? 0) > 1) {
        const visited = new Set([row.id]);
        let parentId = row.parent_id;
        while (parentId && !visited.has(parentId)) {
          visited.add(parentId);
          const parent = byId.get(parentId);
          if (!parent) {
            parts.push(`Parent ${parentId}`);
            break;
          }
          parts.push(
            (counts.get(parent.name) ?? 0) > 1 ? `${parent.name} (${parent.type})` : parent.name,
          );
          parentId = parent.parent_id;
        }
      }
      return [row.id, parts.join(' · ')];
    }),
  );
}

export function matchesCatalog(
  filters: CatalogFilters,
  listing: { locationId?: string; categoryId?: string },
) {
  return (
    (!filters.locationId || filters.locationId === listing.locationId) &&
    (!filters.categoryId || filters.categoryId === listing.categoryId)
  );
}
