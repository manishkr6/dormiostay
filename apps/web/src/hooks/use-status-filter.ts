import { useState } from 'react';
import { useSearchParams } from 'react-router';

/**
 * Keeps an Admin queue's status filter in `?status=`, so links, Back and Forward select it. An
 * unknown value falls back without changing the URL. The page restarts whenever the status changes.
 */
export function useStatusFilter<T extends string>(allowed: readonly T[], fallback: T) {
  const [params, setParams] = useSearchParams();
  const requested = params.get('status');
  const status = allowed.find((value) => value === requested) ?? fallback;
  const [paging, setPaging] = useState({ status, page: 1 });
  // Also covers Back and Forward: the old status's page is dropped, not kept for a later return.
  if (paging.status !== status) setPaging({ status, page: 1 });

  return {
    status,
    page: paging.status === status ? paging.page : 1,
    setPage: (page: number) => setPaging({ status, page }),
    setStatus: (next: T) => {
      setPaging({ status, page: 1 });
      if (requested === next) return;
      setParams((previous) => {
        const updated = new URLSearchParams(previous);
        updated.set('status', next);
        return updated;
      });
    },
  };
}
