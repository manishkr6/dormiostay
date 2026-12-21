import type { VisitRole, VisitStatus } from '../../../../visits';

/** Badge colours from the Frontend Specification; the status is always written out as well. */
export const VISIT_STATUS_TONES: Record<
  VisitStatus,
  'neutral' | 'success' | 'warning' | 'error' | 'info'
> = {
  pending: 'warning',
  reschedule_requested: 'info',
  accepted: 'success',
  confirmed: 'success',
  completed: 'success',
  rejected: 'error',
  cancelled: 'error',
  no_show: 'neutral',
};

export const VISIT_NEXT_STEPS: Record<VisitRole, Partial<Record<VisitStatus, string>>> = {
  tenant: {
    pending: 'Waiting for the owner to reply.',
    reschedule_requested: 'The owner suggested a new time. Confirm it or cancel the visit.',
  },
  owner: {
    reschedule_requested: 'Waiting for the student to confirm your suggested time or cancel.',
  },
};

export function visitCardId(visitId: string) {
  return `visit-${visitId}`;
}
