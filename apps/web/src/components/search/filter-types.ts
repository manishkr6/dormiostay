import { type CatalogFilters } from '../../../../catalog-filters';
export interface FilterState extends CatalogFilters {
  sharing: string;
  maxBudget: number;
  amenities: string[];
  gender: string;
  verifiedOnly: boolean;
  maxDistanceMeters: number;
  sortBy: 'recommended' | 'price-asc' | 'price-desc' | 'distance';
}

export const INITIAL_FILTERS: FilterState = {
  locationId: null,
  categoryId: null,
  sharing: 'All',
  maxBudget: 0,
  amenities: [],
  gender: 'All',
  verifiedOnly: false,
  maxDistanceMeters: 0,
  sortBy: 'recommended',
};
