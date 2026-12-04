import { useNavigate } from 'react-router';
import { AdminAuthLayout } from '../../components/auth/AdminAuthLayout';
import { AdminMfaFlow } from '../../components/auth/AdminMfaFlow';

export function AdminMfaPage() {
  const navigate = useNavigate();
  return (
    <AdminAuthLayout pageTitle="Administrator MFA">
      <AdminMfaFlow onAuthenticated={() => navigate('/admin', { replace: true })} />
    </AdminAuthLayout>
  );
}

export default AdminMfaPage;
