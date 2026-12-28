import { useQuery } from '@tanstack/react-query';
import { getAdminPropertyDetail } from '../../lib/admin-properties-api';

/**
 * One listing in full. The rows use it too, for the photo, rent and locality that the list route
 * does not return, so a row that was shown opens at once.
 */
export function useListingDetail(
  adminId: string | undefined,
  id: string | null,
  { staleTime = 0 }: { staleTime?: number } = {},
) {
  return useQuery({
    queryKey: ['admin', adminId, 'property-detail', id],
    queryFn: ({ signal }) => getAdminPropertyDetail(id!, signal),
    enabled: id !== null,
    retry: false,
    staleTime,
  });
}
