import { OwnReports } from '../../src/components/reports/OwnReports';
import { useAuth } from '../../src/providers/auth-context';

export default function TenantReportsScreen() {
  const { user } = useAuth();
  if (user?.role !== 'tenant') return null;
  return <OwnReports role="tenant" variant="tenant" />;
}
