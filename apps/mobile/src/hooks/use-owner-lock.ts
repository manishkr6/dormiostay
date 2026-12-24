import { useAuth } from '../providers/auth-context';
import { ownerStage, type OwnerStage } from '../lib/owner-stage';
import { useOwnerAccess } from './use-owner-access';

/**
 * The onboarding lock of the signed-in account. `open` covers everyone it does not hold back:
 * guests, tenants, approved Owners, and unverified or restricted Owners, whom the layouts handle.
 */
export function useOwnerLock() {
  const { user } = useAuth();
  const access = useOwnerAccess();
  const applies = user?.role === 'owner' && user.status === 'active' && user.email_verified;
  const stage = applies ? ownerStage(access) : 'approved';
  const state: Exclude<OwnerStage, 'approved'> | 'open' = stage === 'approved' ? 'open' : stage;
  return { state, access };
}
