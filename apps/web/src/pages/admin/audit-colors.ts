import {
  Building2,
  Cog,
  Flag,
  House,
  KeyRound,
  MapPin,
  ShieldCheck,
  UserCheck,
  type LucideIcon,
} from 'lucide-react';
import type { AuditLogItem } from '../../lib/admin-overview-api';
import { auditSubject, type AuditSubject } from '../../lib/audit-format';
import { HUES, type HueStyle } from '../../lib/console-colors';

const SUBJECTS: Record<AuditSubject, HueStyle & { icon: LucideIcon }> = {
  account: { ...HUES.violet, icon: ShieldCheck },
  recovery: { ...HUES.amber, icon: KeyRound },
  location: { ...HUES.emerald, icon: MapPin },
  category: { ...HUES.blue, icon: Building2 },
  listing: { ...HUES.blue, icon: House },
  host: { ...HUES.blue, icon: UserCheck },
  report: { ...HUES.rose, icon: Flag },
  other: { ...HUES.slate, icon: Cog },
};
/** The colours and the icon of a row. */
export const subjectStyle = (entry: AuditLogItem) => SUBJECTS[auditSubject(entry)];
