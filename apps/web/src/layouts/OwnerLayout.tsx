import { Outlet } from 'react-router';
import { useOwnerLock } from '../lib/owner-lock';
import { LayoutFrame } from './LayoutFrame';
import { OwnerLockedShell } from './OwnerLockedShell';

export function OwnerLayout() {
  const { state } = useOwnerLock();
  if (state === 'open') return <LayoutFrame kind="Owner" />;
  return (
    <OwnerLockedShell>
      <Outlet />
    </OwnerLockedShell>
  );
}
