import { Link } from 'react-router';
import { Modal } from '../ui/modal';
import { Button } from '../ui/button';

export interface AuthGateModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  propertyName?: string | null;
  /** Optional action-specific explanation (T-27 Request Visit / Report). */
  description?: string;
  /** Safe in-app path to return to after signing in (validated again by the auth routes). */
  returnTo?: string;
}

export function AuthGateModal({
  open,
  onOpenChange,
  propertyName,
  description,
  returnTo,
}: AuthGateModalProps) {
  const linkState = returnTo ? { from: returnTo } : undefined;
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      trigger={<span className="hidden" aria-hidden="true" />}
      title="Sign in to continue"
      description={
        description ??
        (propertyName
          ? `Create a free DormioStay student account or sign in to save ${propertyName} when saved lists launch.`
          : 'Create a free DormioStay student account or sign in to continue.')
      }
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Keep browsing
          </Button>
          <Link
            to="/login"
            state={linkState}
            onClick={() => onOpenChange(false)}
            className="inline-flex items-center justify-center rounded-full border border-border px-4 py-2 text-sm font-semibold text-ink hover:bg-surface-muted"
          >
            Sign in
          </Link>
          <Link
            to="/signup"
            state={linkState}
            onClick={() => onOpenChange(false)}
            className="inline-flex items-center justify-center rounded-full bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700"
          >
            Create account
          </Link>
        </div>
      }
    >
      <p className="text-sm text-muted">
        You can browse all approved stays, filter by budget or campus, and share search links
        without signing in.
      </p>
    </Modal>
  );
}
