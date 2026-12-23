// Every note in the review, at the bottom of Listen and of Decide (Caleb,
// 2026-12-03): one list, so opening it on one shows it open on the other.
import type { Ctx } from '../shell/ctx';
import { FeedbackSection } from './lazyListen';
import { MomentList } from './review';
import type { ReviewNotes } from './useReviewNotes';
import type { Reviewing } from './useReviewing';

export function ReviewFeedback(props: { ctx: Ctx; r: Reviewing; n: ReviewNotes }) {
  const { ctx, r, n } = props;
  const { notes, moments } = r.said;
  if (r.makes) return null;
  return (
    <FeedbackSection ctx={ctx} notes={notes} look={n.look} check={r.check} open={n.feedbackOpen} onToggle={n.toggleFeedback} onEdit={n.edit}
      {...(moments.length ? { older: { count: moments.length, list: <MomentList ctx={ctx} moments={moments}
        onRemove={(h) => r.change((s) => ({ moments: s.moments.filter((x) => x.hash !== h) }))} /> } } : {})} />
  );
}
