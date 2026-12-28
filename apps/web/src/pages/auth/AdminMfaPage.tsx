import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AdminAuthLayout } from '../../components/auth/AdminAuthLayout';
import { AdminMfaFlow } from '../../components/auth/AdminMfaFlow';

export function AdminMfaPage() {
  const navigate = useNavigate();
  const [secondStep, setSecondStep] = useState(false);
  return (
    <AdminAuthLayout secondStep={secondStep}>
      <AdminMfaFlow
        onAuthenticated={() => navigate('/admin', { replace: true })}
        onSecondStep={setSecondStep}
      />
    </AdminAuthLayout>
  );
}

export default AdminMfaPage;
