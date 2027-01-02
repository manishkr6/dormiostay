import { OwnReports } from '../../src/components/reports/OwnReports';
import { useAuth } from '../../src/providers/auth-context';

export default function OwnerReportsScreen() {
  const { user } = useAuth();
  if (user?.role !== 'owner') return null;
  return <OwnReports role="owner" variant="owner" />;
}
