import { useState } from 'react';
import { useReviewWrite, useSheetAccount } from '../../hooks/use-property-reviews';
import {
  deleteOwnerReplyApi,
  findPublishedReview,
  putOwnerReplyApi,
  reviewTextError,
  type ReviewItem,
} from '../../lib/reviews-api';
import { Body } from '../ui';
import { InlineNotice } from '../visits/VisitStatusBadge';
import { DeleteAction, ReviewTextField, SheetFrame } from './SheetFrame';

export interface ReplyTarget {
  slug: string;
  review: ReviewItem;
}
type SheetProps = {
  target: ReplyTarget | null;
  onClose: () => void;
  onDone: (message: string) => void;
};

/** The owner's one public reply to a review: written, changed or removed. */
export function OwnerReplySheet({ target, onClose, onDone }: SheetProps) {
  const account = useSheetAccount(target?.review.id ?? null, 'owner', onClose);
  if (!target || !account) return null;
  return (
    <ReplyForm
      key={account.formKey}
      target={target}
      userId={account.user.id}
      verified={account.user.email_verified}
      ready={account.ready}
      onClose={onClose}
      onDone={onDone}
    />
  );
}

function ReplyForm({
  target: { slug, review },
  userId,
  verified,
  ready,
  onClose,
  onDone,
}: {
  target: ReplyTarget;
  userId: string;
  verified: boolean;
  ready: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [text, setText] = useState(review.owner_reply ?? '');
  const write = useReviewWrite({ slug, userId, kind: 'reply', onDone });
  const textError = reviewTextError(text, 'reply');

  /** `wanted` is the reply this change leaves behind. */
  const send = (
    wanted: string | null,
    request: (bearer: string) => Promise<unknown>,
    done: string,
  ) =>
    void write.run({
      send: request,
      check: async (bearer) => {
        const found = await findPublishedReview(slug, review.id, bearer);
        if (!found) return 'conflict';
        if (found.owner_reply === wanted) return 'applied';
        return found.owner_reply === review.owner_reply ? 'not-applied' : 'conflict';
      },
      done,
    });

  const submit = () => {
    const reply = text.trim();
    if (!reply) return write.setFailure('Write a reply first.');
    if (textError) return write.setFailure(textError);
    if (reply === review.owner_reply) return onClose();
    send(
      reply,
      (bearer) => putOwnerReplyApi(bearer, review.id, reply),
      review.owner_reply ? 'Your reply was updated.' : 'Your reply was posted.',
    );
  };

  // Hidden while the session is being rechecked; the text and any request in flight stay.
  if (!ready) return null;
  return (
    <SheetFrame
      title={review.owner_reply ? 'Edit your reply' : 'Reply to this review'}
      subtitle={`Review by ${review.reviewer_display_name}`}
      closeLabel="Close reply"
      onClose={onClose}
      phase={write.phase}
      failure={write.failure}
      onCheckAgain={() => void write.checkAgain()}
      submitLabel={review.owner_reply ? 'Save reply' : 'Post reply'}
      onSubmit={verified ? submit : null}
    >
      {review.comment ? <Body muted>“{review.comment}”</Body> : null}
      {verified ? (
        <ReviewTextField
          label="Your public reply"
          value={text}
          onChange={(value) => {
            setText(value);
            if (write.failure && write.editable) write.setFailure(null);
          }}
          editable={write.editable}
          error={textError}
        />
      ) : (
        <InlineNotice tone="info" message="Verify your email to reply to reviews." />
      )}
      {review.owner_reply ? (
        <DeleteAction
          label="Delete reply"
          question="Delete your reply? The review itself stays."
          confirmLabel="Yes, delete my reply"
          disabled={!write.editable}
          onConfirm={() =>
            send(
              null,
              (bearer) => deleteOwnerReplyApi(bearer, review.id),
              'Your reply was deleted.',
            )
          }
        />
      ) : null}
    </SheetFrame>
  );
}
