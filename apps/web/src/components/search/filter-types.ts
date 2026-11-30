export interface FilterState {
  area: string;
  sharing: string;
  maxBudget: number;
  amenities: string[];
  gender: string;
  verifiedOnly: boolean;
  maxDistanceMeters: number;
  sortBy: 'recommended' | 'price-asc' | 'price-desc' | 'distance';
}

export const INITIAL_FILTERS: FilterState = {
  area: 'All Areas',
  sharing: 'All',
  maxBudget: 0,
  amenities: [],
  gender: 'All',
  verifiedOnly: false,
  maxDistanceMeters: 0,
  sortBy: 'recommended',
};
