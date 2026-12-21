import { VISIT_STATUS_LABELS, type VisitStatus } from '../../../../visits';
import { Badge } from '../ui/badge';
import { VISIT_STATUS_TONES } from './visit-status';

export function VisitStatusBadge({ status }: { status: VisitStatus }) {
  return <Badge tone={VISIT_STATUS_TONES[status]}>{VISIT_STATUS_LABELS[status]}</Badge>;
}
