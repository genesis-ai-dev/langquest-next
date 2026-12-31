// What sending a review writes, and what its toast says (screens/review.tsx,
// REV-3, REV-6, ADR-028; decisions.md 149). Pure, so it is tested
// (test/reviewSend.test.ts).
import { commands, type Card, type EventSpec, type Indexes, type LanguageState, type UsedReference } from '@langquest-next/core';
import { t } from '../i18n';
import type { Answers, Skips } from './capture';
import type { ReviewNote } from './reviewDraft';

/** A review being sent: Review it (`logged` false) or Already happened, and everything said, answered and noted in it. */
export interface ReviewSend {
  commandId: string;
  unitId: string;
  kindId: string;
  /** The version heard. */
  takeId: string;
  logged: boolean;
  outcome: 'looks_good' | 'needs_changes' | 'recorded';
  /** What was said about it, typed and aloud; empty and null when Looks good leaves it out. */
  text: string;
  commentHash: string | null;
  answers: Answers | undefined;
  skipped: Skips | undefined;
  /** The recordings said in it: answers, moments, a retelling, who listened. */
  artifacts: Card[];
  place: string;
  people: number;
  /** Already happened: who gave it, when it was one person. */
  givenBy: string;
  group: boolean;
  /** The request it answers. */
  request: { id: string } | undefined;
  /** Needs changes sent to whoever made the back translation it heard. */
  fixing: { id: string } | undefined;
  /** Already happened for a kind that makes content: what was recorded, and the newest content of the step it was made from. */
  makes: boolean;
  made: Card[];
  source: { id: string; takeId: string } | undefined;
  /** Every note made while reviewing. */
  notes: readonly ReviewNote[];
  /** What its Background offered and what was opened; none when it showed no Background. */
  used: UsedReference[];
}

/**
 * The events a review sends, in one step: its verdict (`recordReview`), or
 * what an Already happened check of a kind that makes content recorded
 * (`produceContent`); every note made while reviewing, naming the review
 * (decisions.md 149); and what its Background offered and what was opened
 * (docs/reference-material.md). Throws what the commands refuse.
 */
export function reviewSpecs(state: LanguageState, idx: Indexes, r: ReviewSend): EventSpec[] {
  const c = commands(state, idx);
  const { commandId, text, commentHash, artifacts, people, fixing, outcome } = r;
  const cleanA = r.answers;
  const cleanS = r.skipped;
  // The notes sent below say what to change, as the screen counts them (capture.ts `readiness`).
  const noted = r.notes.length > 0;
  let specs: EventSpec[];
  if (!r.logged) {
    specs = c.recordReview({
      commandId, takeIds: [r.takeId], kindId: r.kindId, outcome: outcome === 'needs_changes' ? 'needs_changes' : 'looks_good', via: 'app',
      ...(text ? { comment: text } : {}), ...(commentHash ? { commentBlobHash: commentHash } : {}),
      ...(cleanA ? { answers: cleanA } : {}), ...(cleanS ? { skipped: cleanS } : {}), ...(r.request ? { requestId: r.request.id } : {}),
      ...(people > 0 ? { people } : {}), ...(r.place ? { place: r.place } : {}), ...(artifacts.length ? { artifacts } : {}),
      ...(fixing && outcome === 'needs_changes' ? { of: fixing.id } : {}), noted
    });
  } else {
    // One passage, the one it is about (decision 128): another passage the session covered gets its own review there.
    const who = !r.group && r.givenBy.trim() ? { givenBy: r.givenBy.trim() } : {};
    const shared = {
      ...(cleanA ? { answers: cleanA } : {}), ...(cleanS ? { skipped: cleanS } : {}),
      ...who, ...(r.group && people > 0 ? { people } : {}), ...(r.place ? { place: r.place } : {})
    };
    const req = r.request;
    specs = r.makes
      ? c.produceContent({
        commandId, fromTakeId: r.takeId, kindId: r.kindId, cards: r.made, via: 'logged',
        ...(text ? { note: text } : {}), ...(commentHash ? { noteBlobHash: commentHash } : {}), ...shared, ...(req ? { requestId: req.id } : {}),
        ...(r.source && r.source.takeId === r.takeId ? { of: r.source.id } : {})
      })
      : c.recordReview({
        commandId, takeIds: [r.takeId], kindId: r.kindId, outcome: outcome === 'needs_changes' ? 'needs_changes' : 'looks_good', via: 'logged',
        ...(text ? { comment: text } : {}), ...(commentHash ? { commentBlobHash: commentHash } : {}), ...shared,
        ...(artifacts.length ? { artifacts } : {}), ...(req ? { requestId: req.id } : {}),
        ...(fixing && outcome === 'needs_changes' ? { of: fixing.id } : {}), noted
      });
  }
  // Everything noted in this review goes with it, in the same batch, and names it (decisions.md 149).
  const sent = specs.find((sp) => sp.type === 'v1.ReviewRecorded')?.payload as { reviewId: string } | undefined;
  if (sent) {
    specs = [...specs, ...r.notes.flatMap((n, i) => c.addNote({
      commandId: `${commandId}:note:${i}`, unitId: r.unitId, anchor: n.anchor, kindId: r.kindId, reviewId: sent.reviewId,
      ...(n.text ? { text: n.text } : {}), ...(n.hash ? { blobHash: n.hash } : {})
    }))];
  }
  // Each review of this passage names what its Background offered and what was opened.
  if (r.used.length) {
    specs = [...specs, ...specs.flatMap((sp) => {
      if (sp.type !== 'v1.ReviewRecorded') return [];
      const p = sp.payload as { reviewId: string; takeId: string };
      if (state.takes[p.takeId]?.unitId !== r.unitId) return [];
      return c.referencesUsed({ commandId, unitId: r.unitId, reviewId: p.reviewId, items: r.used });
    })];
  }
  return specs;
}

/**
 * What the toast says once a review is sent. Review it: who it went to
 * (`name`, in full), or that it is on the record when it is your own;
 * offline, that it goes when connected (decisions.md 166). Already happened:
 * that it is on the record, and at a checkpoint that only a check done in
 * the app opens the steps after it (decision 72).
 */
export function reviewSentText(c: {
  logged: boolean; outcome: ReviewSend['outcome']; mine: boolean; toMine: boolean; offline: boolean; name: string; checkpoint: boolean; check: string;
}): string {
  if (c.logged) return c.checkpoint && c.outcome === 'looks_good' ? t('review.screen.addedAtCheckpoint', { kind: c.check }) : t('review.screen.addedToRecord', { kind: c.check });
  const { name } = c;
  return c.outcome === 'looks_good'
    ? (c.mine ? t('review.screen.looksGoodOnRecord') : c.offline ? t('review.screen.looksGoodOffline', { name }) : t('review.screen.looksGoodSentTo', { name }))
    : (c.toMine ? t('review.screen.feedbackOnRecord') : c.offline ? t('review.screen.feedbackOffline', { name }) : t('review.screen.feedbackSentTo', { name }));
}
