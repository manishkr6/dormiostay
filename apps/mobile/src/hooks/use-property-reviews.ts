import { useCallback, useEffect, useRef, useState } from 'react';
import {
  onlineManager,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { readOwnerProfile } from '../lib/owner-access';
import {
  describeWriteFailure,
  isUncertainWrite,
  listPropertyReviews,
  reviewRefusal,
  REVIEWS_MAX_OFFSET,
  REVIEWS_PAGE_SIZE,
  viewerRecognised,
} from '../lib/reviews-api';
import { canonicalId } from '../lib/response-validation';
import { useAuth, useOptionalAuth } from '../providers/auth-context';

const reviewsKey = (slug: string) => ['public', 'property-reviews', slug] as const;

/** Reloads a listing's reviews and the rating in its details. */
export function refreshReviews(client: QueryClient, slug: string): void {
  void client.invalidateQueries({ queryKey: reviewsKey(slug) });
  void client.invalidateQueries({ queryKey: ['public', 'property-detail', slug] });
}

/**
 * A listing's reviews as the current person sees them. `viewerKey` is the settled authorization
 * context of the screen, so an answer for one account is never shown to another.
 */
export function usePropertyReviews(slug: string, viewerKey: string) {
  const { status, user, sessionGeneration, credentialForUser } = useAuth();
  const query = useInfiniteQuery({
    queryKey: [...reviewsKey(slug), viewerKey],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      listPropertyReviews(
        slug,
        { limit: REVIEWS_PAGE_SIZE, offset: pageParam },
        user ? credentialForUser(user.id) : null,
        signal,
      ),
    getNextPageParam: (last) => {
      const next = last.offset + last.items.length;
      return last.items.length && next < last.total && next <= REVIEWS_MAX_OFFSET
        ? next
        : undefined;
    },
    enabled: status !== 'loading',
    retry: false,
    staleTime: 30_000,
    // Offline, fail visibly instead of pausing behind a skeleton; load again once connected.
    networkMode: 'always',
    refetchOnReconnect: true,
  });

  const first = query.data?.pages[0];
  const viewer = first?.viewer_state;
  const mine = viewer?.my_reviews ?? [];
  // A review posted while pages are being read moves the others along, so one can arrive twice.
  const seen = new Set(mine.map((review) => canonicalId(review.id)));
  const items = (query.data?.pages ?? [])
    .flatMap((page) => page.items)
    .filter((item) => {
      const id = canonicalId(item.id);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });

  // Replies need an approved application. If this read fails, the API still decides. It has its own
  // key: the Owner screens act on what they read under theirs.
  const isOwner = user?.role === 'owner' && viewer?.is_owner === true;
  const ownerId = isOwner ? user.id : '';
  const ownerProfile = useQuery({
    queryKey: ['owner-reply-access', ownerId, sessionGeneration],
    enabled: isOwner && status === 'authenticated',
    retry: false,
    queryFn: ({ signal }) => readOwnerProfile(credentialForUser(ownerId), ownerId, signal),
  });
  const application = ownerProfile.data?.account.owner_application_status;

  return {
    query,
    summary: first?.summary,
    viewer,
    mine,
    items,
    /** Signed in here, but the API answered as it does for a guest. */
    unrecognised:
      viewer !== undefined &&
      (user?.role === 'tenant' || user?.role === 'owner') &&
      !viewerRecognised(viewer),
    ownerNotApproved: isOwner && application !== undefined && application !== 'approved',
  };
}

/**
 * The account a review sheet was opened by. A session recheck of that account only hides the sheet
 * (`ready` is false). For any other account, role or session it is closed and its text is dropped.
 */
export function useSheetAccount(
  targetKey: string | null,
  role: 'tenant' | 'owner',
  onClose: () => void,
) {
  // Optional, like the screens that hold these sheets.
  const auth = useOptionalAuth();
  const user = auth?.user?.role === role ? auth.user : null;
  const scope = user ? `${user.id}:${auth?.sessionGeneration}` : null;
  const [opened, setOpened] = useState({ targetKey, scope });
  if (opened.targetKey !== targetKey) setOpened({ targetKey, scope });
  const open = opened.targetKey === targetKey ? opened : { targetKey, scope };
  const abandoned = targetKey !== null && (scope === null || open.scope !== scope);
  useEffect(() => {
    if (abandoned) onClose();
  }, [abandoned, onClose]);
  if (targetKey === null || !user || abandoned) return null;
  return { user, formKey: `${targetKey}:${scope}`, ready: auth?.status === 'authenticated' };
}

export type WritePhase = 'editing' | 'sending' | 'checking' | 'unconfirmed' | 'refused';
/** What a fresh read says about a write whose answer was lost. */
export type WriteCheck = 'applied' | 'not-applied' | 'conflict';
export interface ReviewWrite {
  send: (bearer: string) => Promise<unknown>;
  check: (bearer: string) => Promise<WriteCheck>;
  /** Shown when it is done. */
  done: string;
}

const CONFLICT = 'This review changed in the meantime. Close this window to see it as it is now.';

/**
 * Sends one write at a time. When the answer is lost (or says that the review already exists), it
 * reads the reviews again before anything can be sent a second time.
 */
export function useReviewWrite({
  slug,
  userId,
  kind,
  onDone,
}: {
  slug: string;
  userId: string;
  kind: 'review' | 'reply';
  onDone: (message: string) => void;
}) {
  const client = useQueryClient();
  const { credentialForUser } = useAuth();
  const [phase, setPhase] = useState<WritePhase>('editing');
  const [failure, setFailure] = useState<string | null>(null);
  const last = useRef<ReviewWrite | null>(null);
  // Set synchronously: a second tap can arrive before the disabled button is drawn.
  const busy = useRef(false);
  const mounted = useRef(false);
  const credential = useRef(credentialForUser);
  useEffect(() => {
    credential.current = credentialForUser;
  }, [credentialForUser]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const show = useCallback((next: WritePhase, message: string | null) => {
    if (!mounted.current) return;
    setPhase(next);
    setFailure(message);
  }, []);

  const applied = useCallback(
    (write: ReviewWrite) => {
      refreshReviews(client, slug);
      if (mounted.current) onDone(write.done);
    },
    [client, onDone, slug],
  );

  const verify = useCallback(
    async (write: ReviewWrite) => {
      show('checking', null);
      let result: WriteCheck;
      try {
        result = await write.check(credential.current(userId));
      } catch {
        // Not sent again until it is known: it may have been saved.
        refreshReviews(client, slug);
        return show(
          'unconfirmed',
          `We couldn’t confirm that your ${kind} change was saved. Check before you try again.`,
        );
      }
      if (result === 'applied') return applied(write);
      if (result === 'conflict') {
        refreshReviews(client, slug);
        return show('refused', CONFLICT);
      }
      show('editing', 'That didn’t go through, and nothing was saved. You can try again.');
    },
    [applied, client, kind, show, slug, userId],
  );

  const exclusively = useCallback(async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await work();
    } finally {
      busy.current = false;
    }
  }, []);

  const run = useCallback(
    (write: ReviewWrite) =>
      exclusively(async () => {
        if (!onlineManager.isOnline())
          return show(
            'editing',
            'You appear to be offline, so nothing was sent. Connect to the internet and try again.',
          );
        let bearer: string;
        try {
          bearer = credential.current(userId);
        } catch {
          return show(
            'editing',
            'We’re still checking your session, so nothing was sent. Try again in a moment.',
          );
        }
        last.current = write;
        show('sending', null);
        try {
          await write.send(bearer);
        } catch (error) {
          const exists =
            error instanceof Error && 'code' in error && error.code === 'REVIEW_ALREADY_EXISTS';
          if (exists || isUncertainWrite(error)) return verify(write);
          const refusal = reviewRefusal(error);
          if (refusal === null) return show('editing', describeWriteFailure(error, kind));
          refreshReviews(client, slug);
          return show('refused', refusal);
        }
        applied(write);
      }),
    [applied, client, exclusively, kind, show, slug, userId, verify],
  );

  const checkAgain = useCallback(
    () =>
      exclusively(async () => {
        if (last.current) await verify(last.current);
      }),
    [exclusively, verify],
  );

  return {
    phase,
    failure,
    setFailure,
    busy: phase === 'sending' || phase === 'checking',
    /** The fields may be changed: nothing is in flight or unsettled. */
    editable: phase === 'editing',
    run,
    checkAgain,
  };
}
